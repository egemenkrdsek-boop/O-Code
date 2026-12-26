/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import { existsSync } from 'fs';
import { Disposable, toDisposable } from '../../../base/common/lifecycle.js';
import { dirname, join, resolve } from '../../../base/common/path.js';
import { isWindows } from '../../../base/common/platform.js';
import { cwd, env } from '../../../base/common/process.js';
import { INativeEnvironmentService } from '../../environment/common/environment.js';
import { ILogService } from '../../log/common/log.js';
import {
	IOCodeRustCoreService,
	IRustCoreBuildInfo,
	IRustCoreStatus,
	IRustCoreVersionInfo,
	IRustRpcError,
	IRustRpcResponse,
	OCODE_RUST_CORE_MODULES,
	OCODE_RUST_CORE_POLICY,
	OCodeRustCoreMethod,
	OCodeRustJsonObject,
	OCodeRustJsonValue,
} from '../common/ocodeRustCore.js';

const BINARY_NAME = isWindows ? 'ocode-core.exe' : 'ocode-core';
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const MIN_REQUEST_TIMEOUT_MS = 250;
const STOP_GRACE_MS = 750;
const STDERR_TAIL_LIMIT = 16;
const MAX_PROBE_DEPTH = 5;

type ElectronProcess = NodeJS.Process & { readonly resourcesPath?: string };

interface IPendingRequest {
	readonly resolve: (response: IRustRpcResponse<OCodeRustJsonValue>) => void;
	readonly timer: ReturnType<typeof setTimeout>;
	readonly startedAt: number;
}

interface IRawRpcPayload {
	readonly id?: OCodeRustJsonValue;
	readonly result?: OCodeRustJsonValue;
	readonly error?: IRustRpcError;
}

function getResourcesPath(): string | undefined {
	const candidate = (process as ElectronProcess).resourcesPath;
	return typeof candidate === 'string' && candidate.length > 0 ? candidate : undefined;
}

function asJsonObject(value: OCodeRustJsonValue | undefined): OCodeRustJsonObject | undefined {
	if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
		return undefined;
	}
	return value as OCodeRustJsonObject;
}

function parseVersionInfo(raw: OCodeRustJsonObject): IRustCoreVersionInfo {
	const modulesRaw = raw['modules'];
	const modules = Array.isArray(modulesRaw)
		? modulesRaw.filter((item): item is string => typeof item === 'string')
		: [...OCODE_RUST_CORE_MODULES];
	const build = asJsonObject(raw['build']);
	const profile = build?.['profile'];
	const os = build?.['os'];
	const arch = build?.['arch'];
	const buildInfo: IRustCoreBuildInfo | undefined = typeof profile === 'string' && typeof os === 'string' && typeof arch === 'string'
		? { profile, os, arch }
		: undefined;
	return {
		name: typeof raw['name'] === 'string' ? raw['name'] : 'ocode-core',
		version: typeof raw['version'] === 'string' ? raw['version'] : 'unknown',
		rust: true,
		memorySafe: true,
		unsafeCodeForbidden: true,
		zdr: OCODE_RUST_CORE_POLICY,
		modules,
		build: buildInfo,
	};
}

/**
 * Main-process service managing the persistent `ocode-core --rpc` daemon.
 *
 * - Auto-discovers the bundled binary (`resources/app/bin/ocode-core[.exe]` or
 *   repo `rust/target/release/ocode-core[.exe]`, with `OCODE_RUST_CORE_BINARY` override).
 * - Correlates JSON-RPC requests by numeric id, guards timeouts and auto-restarts
 *   the daemon lazily after an unexpected exit.
 * - Disposes cleanly and keeps zero disk state.
 */
export class OCodeRustCoreService extends Disposable implements IOCodeRustCoreService {
	declare readonly _serviceBrand: undefined;

	private _child: ChildProcessWithoutNullStreams | undefined;
	private _startPromise: Promise<void> | undefined;
	private _stdoutBuffer = '';
	private _nextId = 1;
	private readonly _pending = new Map<number, IPendingRequest>();
	private _stderrTail: string[] = [];
	private _binaryPath: string | undefined;
	private _versionInfo: IRustCoreVersionInfo | undefined;
	private _lastRttMs: number | undefined;
	private _restarts = 0;
	private _hadChildExit = false;
	private readonly _timeoutMs: number;

	constructor(
		@ILogService private readonly logService: ILogService,
		@INativeEnvironmentService private readonly environmentService: INativeEnvironmentService,
	) {
		super();
		const configuredTimeout = Number(env['OCODE_RUST_CORE_TIMEOUT_MS']);
		this._timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout >= MIN_REQUEST_TIMEOUT_MS
			? configuredTimeout
			: DEFAULT_REQUEST_TIMEOUT_MS;
		this._register(toDisposable(() => this.killProcess()));
	}

	async getStatus(): Promise<IRustCoreStatus> {
		const checkedAt = Date.now();
		const binaryPath = this.resolveBinaryPath();
		if (!binaryPath) {
			return {
				available: false,
				rust: true,
				memorySafe: true,
				unsafeCodeForbidden: true,
				zdr: OCODE_RUST_CORE_POLICY,
				modules: [...OCODE_RUST_CORE_MODULES],
				restarts: this._restarts,
				error: `ocode-core binary not found (expected ${BINARY_NAME} in resources/app/bin or rust/target/release)`,
				checkedAt,
			};
		}

		if (!this._versionInfo) {
			const versionResponse = await this.rpc('version');
			if (versionResponse.error || !versionResponse.result) {
				const message = versionResponse.error?.message ?? 'version request returned no result';
				return {
					available: false,
					binaryPath,
					rust: true,
					memorySafe: true,
					unsafeCodeForbidden: true,
					zdr: OCODE_RUST_CORE_POLICY,
					modules: [...OCODE_RUST_CORE_MODULES],
					restarts: this._restarts,
					error: message,
					checkedAt,
				};
			}
			this._versionInfo = parseVersionInfo(versionResponse.result);
		}

		const pingResponse = await this.rpc('ping', {});
		const pingResult = pingResponse.result;
		const available = !pingResponse.error && pingResult !== undefined && pingResult['pong'] === true;
		const result: IRustCoreStatus = {
			available,
			binaryPath,
			version: this._versionInfo.version,
			rust: true,
			memorySafe: true,
			unsafeCodeForbidden: true,
			zdr: OCODE_RUST_CORE_POLICY,
			modules: this._versionInfo.modules,
			build: this._versionInfo.build,
			pid: this._child?.pid,
			rttMs: pingResponse.rttMs ?? this._lastRttMs,
			restarts: this._restarts,
			checkedAt: Date.now(),
		};
		if (!available) {
			return {
				...result,
				error: pingResponse.error?.message ?? 'ping request did not return pong',
			};
		}
		return result;
	}

	async ping(): Promise<IRustCoreStatus> {
		return this.getStatus();
	}

	async rpc<T extends OCodeRustJsonValue = OCodeRustJsonObject>(method: OCodeRustCoreMethod | string, params?: OCodeRustJsonObject): Promise<IRustRpcResponse<T>> {
		const response = await this.sendRequest(method, params);
		if (response.result !== undefined) {
			return { ...response, result: response.result as T };
		}
		return response as IRustRpcResponse<T>;
	}

	async stop(): Promise<void> {
		const child = this._child;
		if (!child) {
			this.resetConnectionState();
			return;
		}
		this.rejectAllPending(new Error('ocode-core stopped'));
		await new Promise<void>(resolvePromise => {
			let done = false;
			let timer: ReturnType<typeof setTimeout> | undefined;
			const finish = () => {
				if (done) {
					return;
				}
				done = true;
				if (timer) {
					clearTimeout(timer);
				}
				resolvePromise();
			};
			timer = setTimeout(() => {
				if (!child.killed) {
					try {
						child.kill('SIGKILL');
					} catch {
						// Process already gone.
					}
				}
				finish();
			}, STOP_GRACE_MS);
			if (child.exitCode !== null || child.signalCode !== null) {
				finish();
				return;
			}
			child.once('exit', finish);
			try {
				child.stdin.end();
				child.kill();
			} catch {
				finish();
			}
		});
		this.resetConnectionState();
	}

	private resetConnectionState(): void {
		if (this._child) {
			const child = this._child;
			this._child = undefined;
			try {
				child.stdin.end();
				child.kill();
			} catch {
				// Process already gone.
			}
		}
		this._stdoutBuffer = '';
		this._stderrTail = [];
		this._versionInfo = undefined;
		this._binaryPath = undefined;
		this._lastRttMs = undefined;
		this._hadChildExit = false;
		this._startPromise = undefined;
	}

	private killProcess(): void {
		const child = this._child;
		this._child = undefined;
		this.rejectAllPending(new Error('ocode-core disposed'));
		if (child) {
			try {
				child.stdin.end();
			} catch {
				// Ignore closed stdin.
			}
			try {
				child.kill();
			} catch {
				// Ignore already exited process.
			}
		}
	}

	private resolveBinaryPath(): string | undefined {
		if (this._binaryPath && existsSync(this._binaryPath)) {
			return this._binaryPath;
		}
		for (const candidate of this.collectBinaryCandidates()) {
			if (existsSync(candidate)) {
				this._binaryPath = candidate;
				return candidate;
			}
		}
		this._binaryPath = undefined;
		return undefined;
	}

	private collectBinaryCandidates(): string[] {
		const candidates: string[] = [];
		const seen = new Set<string>();
		const add = (candidate: string | undefined) => {
			if (!candidate) {
				return;
			}
			const normalized = resolve(candidate);
			if (!seen.has(normalized)) {
				seen.add(normalized);
				candidates.push(normalized);
			}
		};

		const override = env['OCODE_RUST_CORE_BINARY']?.trim();
		if (override) {
			add(override);
		}

		const resourcesPath = getResourcesPath();
		if (resourcesPath) {
			add(join(resourcesPath, 'app', 'bin', BINARY_NAME));
			add(join(resourcesPath, 'bin', BINARY_NAME));
		}

		const appRoot = this.environmentService.appRoot;
		if (appRoot) {
			add(join(appRoot, 'bin', BINARY_NAME));
			add(join(dirname(appRoot), 'bin', BINARY_NAME));
			add(join(appRoot, 'resources', 'app', 'bin', BINARY_NAME));
			let current = resolve(appRoot);
			for (let depth = 0; depth <= MAX_PROBE_DEPTH; depth++) {
				add(join(current, 'rust', 'target', 'release', BINARY_NAME));
				add(join(current, 'rust', 'target', 'debug', BINARY_NAME));
				const parent = dirname(current);
				if (parent === current) {
					break;
				}
				current = parent;
			}
		}

		let current = resolve(cwd());
		for (let depth = 0; depth <= MAX_PROBE_DEPTH; depth++) {
			add(join(current, 'rust', 'target', 'release', BINARY_NAME));
			add(join(current, 'rust', 'target', 'debug', BINARY_NAME));
			const parent = dirname(current);
			if (parent === current) {
				break;
			}
			current = parent;
		}
		return candidates;
	}

	private ensureStarted(): Promise<void> {
		if (this._child && !this._child.killed && this._child.exitCode === null && this._child.signalCode === null) {
			return Promise.resolve();
		}
		if (this._startPromise) {
			return this._startPromise;
		}
		const start = this.startProcess();
		this._startPromise = start;
		const clearStart = () => {
			if (this._startPromise === start) {
				this._startPromise = undefined;
			}
		};
		start.then(clearStart, clearStart);
		return start;
	}

	private startProcess(): Promise<void> {
		const binaryPath = this.resolveBinaryPath();
		if (!binaryPath) {
			return Promise.reject(new Error(`ocode-core binary not found (expected ${BINARY_NAME} in resources/app/bin or rust/target/release)`));
		}
		return new Promise<void>((resolvePromise, rejectPromise) => {
			let settled = false;
			const settleOk = () => {
				if (!settled) {
					settled = true;
					resolvePromise();
				}
			};
			const settleErr = (error: Error) => {
				if (!settled) {
					settled = true;
					rejectPromise(error);
				}
			};
			let child: ChildProcessWithoutNullStreams;
			try {
				child = spawn(binaryPath, ['--rpc'], {
					stdio: 'pipe',
					windowsHide: true,
					env: { ...process.env, OCODE_ZDR_POLICY: OCODE_RUST_CORE_POLICY },
				});
			} catch (error) {
				settleErr(error instanceof Error ? error : new Error(String(error)));
				return;
			}
			if (this._hadChildExit) {
				this._hadChildExit = false;
				this._restarts += 1;
			}
			this._child = child;
			this._stdoutBuffer = '';
			this._stderrTail = [];
			child.stdout.setEncoding('utf8');
			child.stderr.setEncoding('utf8');
			child.stdout.on('data', (chunk: string) => this.handleStdout(chunk));
			child.stderr.on('data', (chunk: string) => this.handleStderr(chunk));
			child.stdin.on('error', error => {
				this.logService.trace('[ocode-core] stdin error', error);
			});
			child.once('spawn', () => {
				this.logService.info(`[ocode-core] started pid=${child.pid ?? -1} binary=${binaryPath}`);
				settleOk();
			});
			child.on('error', error => {
				this.logService.warn('[ocode-core] process error', error);
				if (this._child === child) {
					this._child = undefined;
				}
				this.rejectAllPending(new Error(`ocode-core process error: ${error.message}`));
				settleErr(error);
			});
			child.once('exit', (code, signal) => {
				this.logService.info(`[ocode-core] exited code=${code ?? 'null'} signal=${signal ?? 'null'}`);
				if (this._child === child) {
					this._child = undefined;
				}
				this._stdoutBuffer = '';
				this._hadChildExit = true;
				this.rejectAllPending(new Error(`ocode-core exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`));
				const detail = this._stderrTail.length > 0 ? `: ${this._stderrTail[this._stderrTail.length - 1]}` : '';
				settleErr(new Error(`ocode-core exited before startup${detail}`));
			});
		});
	}

	private handleStdout(chunk: string): void {
		this._stdoutBuffer += chunk;
		let newlineIndex = this._stdoutBuffer.indexOf('\n');
		while (newlineIndex !== -1) {
			const line = this._stdoutBuffer.slice(0, newlineIndex).replace(/\r$/, '');
			this._stdoutBuffer = this._stdoutBuffer.slice(newlineIndex + 1);
			if (line.trim().length > 0) {
				this.handleResponseLine(line);
			}
			newlineIndex = this._stdoutBuffer.indexOf('\n');
		}
	}

	private handleResponseLine(line: string): void {
		let parsed: IRawRpcPayload;
		try {
			parsed = JSON.parse(line) as IRawRpcPayload;
		} catch (error) {
			this.logService.warn('[ocode-core] invalid JSON response line', error);
			return;
		}
		if (!parsed || typeof parsed !== 'object') {
			return;
		}
		const rawId = parsed.id;
		if (typeof rawId !== 'number') {
			this.logService.trace('[ocode-core] ignoring response without numeric id', parsed.error?.message ?? '');
			return;
		}
		const pending = this._pending.get(rawId);
		if (!pending) {
			return;
		}
		this._pending.delete(rawId);
		clearTimeout(pending.timer);
		const rttMs = Math.max(0, Date.now() - pending.startedAt);
		this._lastRttMs = rttMs;
		const response: IRustRpcResponse<OCodeRustJsonValue> = {
			jsonrpc: '2.0',
			id: rawId,
			rttMs,
			...(parsed.result !== undefined ? { result: parsed.result } : {}),
			...(parsed.error ? { error: parsed.error } : {}),
		};
		pending.resolve(response);
	}

	private handleStderr(chunk: string): void {
		for (const line of chunk.split('\n')) {
			const trimmed = line.trim();
			if (!trimmed) {
				continue;
			}
			this._stderrTail.push(trimmed.length > 400 ? `${trimmed.slice(0, 400)}...` : trimmed);
			if (this._stderrTail.length > STDERR_TAIL_LIMIT) {
				this._stderrTail.shift();
			}
			this.logService.warn(`[ocode-core stderr] ${trimmed}`);
		}
	}

	private rejectAllPending(error: Error): void {
		for (const [id, pending] of this._pending) {
			clearTimeout(pending.timer);
			pending.resolve({
				jsonrpc: '2.0',
				id,
				error: { code: -32000, message: error.message },
				rttMs: Math.max(0, Date.now() - pending.startedAt),
			});
		}
		this._pending.clear();
	}

	private async sendRequest(method: OCodeRustCoreMethod | string, params?: OCodeRustJsonObject): Promise<IRustRpcResponse<OCodeRustJsonValue>> {
		try {
			await this.ensureStarted();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			return { jsonrpc: '2.0', id: null, error: { code: -32000, message }, rttMs: 0 };
		}
		const child = this._child;
		if (!child || child.stdin.destroyed || child.stdin.writableEnded) {
			return { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'ocode-core stdin is not writable' }, rttMs: 0 };
		}
		const id = this._nextId++;
		const startedAt = Date.now();
		const payload: Record<string, OCodeRustJsonValue> = { jsonrpc: '2.0', id, method };
		if (params !== undefined) {
			payload['params'] = params;
		}
		const responsePromise = new Promise<IRustRpcResponse<OCodeRustJsonValue>>(resolvePromise => {
			const timer = setTimeout(() => {
				if (this._pending.delete(id)) {
					resolvePromise({
						jsonrpc: '2.0',
						id,
						error: { code: -32001, message: `ocode-core request '${method}' timed out after ${this._timeoutMs}ms` },
						rttMs: Date.now() - startedAt,
					});
				}
			}, this._timeoutMs);
			this._pending.set(id, { resolve: resolvePromise, timer, startedAt });
		});
		try {
			child.stdin.write(`${JSON.stringify(payload)}\n`);
		} catch (error) {
			const pending = this._pending.get(id);
			if (pending) {
				this._pending.delete(id);
				clearTimeout(pending.timer);
				pending.resolve({
					jsonrpc: '2.0',
					id: null,
					error: { code: -32000, message: `failed to write to ocode-core: ${error instanceof Error ? error.message : String(error)}` },
					rttMs: 0,
				});
			}
		}
		return responsePromise;
	}
}
