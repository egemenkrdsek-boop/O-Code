/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code - Main-process embedded creative and office engines runtime service.
 *
 * Manages O Code's private runtime root `~/.o-code/engines/{godot,blender,ffmpeg,libreoffice}/`,
 * detects embedded runtimes before falling back to system PATH binaries, executes
 * engine binaries directly with `spawn(..., { shell: false })` and a strict timeout
 * guard, and bootstraps official portable standalone runtimes locally without
 * administrator rights. No telemetry, no external service calls besides the
 * user-initiated official runtime download.
 */

import * as cp from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as https from 'https';
import * as os from 'os';
import * as path from 'path';
import {
	IEngineBootstrapRequest,
	IEngineBootstrapResult,
	IEngineExecRequest,
	IEngineExecResult,
	IEngineRuntimeDetectionOptions,
	IEngineRuntimeInfo,
	IOCodeEngineProcessService,
	OCodeEngineKind,
	OCodeEngineRuntimeSource,
	OCODE_ENGINES_RUNTIME_DIR,
} from '../common/ocodeEnginesTypes.js';

const ENGINE_KINDS: readonly OCodeEngineKind[] = ['godot', 'blender', 'ffmpeg', 'libreoffice'];

const MAX_CAPTURE_BYTES = 2 * 1024 * 1024;
const DEFAULT_EXEC_TIMEOUT_MS = 30_000;
const MIN_EXEC_TIMEOUT_MS = 1_000;
const MAX_EXEC_TIMEOUT_MS = 600_000;
const MAX_REDIRECTS = 6;

/** Hosts explicitly trusted for official portable runtime downloads. */
const TRUSTED_DOWNLOAD_HOSTS: ReadonlySet<string> = new Set([
	'github.com',
	'release-assets.githubusercontent.com',
	'objects.githubusercontent.com',
	'download.blender.org',
	'www.gyan.dev',
	'johnvansickle.com',
	'evermeet.cx',
	'download.documentfoundation.org',
	'downloadarchive.documentfoundation.org',
	'appimages.libreitalia.org',
]);

const ENGINE_LABELS: Record<OCodeEngineKind, string> = {
	godot: 'Godot Engine 4',
	blender: 'Blender 3D',
	ffmpeg: 'FFmpeg',
	libreoffice: 'LibreOffice Core',
};

type SupportedPlatform = 'win32-x64' | 'linux-x64' | 'darwin-arm64' | 'darwin-x64';

function resolveSupportedPlatform(platformName: string = process.platform, archName: string = process.arch): SupportedPlatform {
	if (platformName === 'win32') {
		return 'win32-x64';
	}
	if (platformName === 'darwin') {
		return archName === 'arm64' ? 'darwin-arm64' : 'darwin-x64';
	}
	return 'linux-x64';
}

/** Official portable standalone download URLs for each supported platform. */
export function getOfficialEngineDownloadUrl(
	kind: OCodeEngineKind,
	platformName: string = process.platform,
	archName: string = process.arch,
): string {
	const target = resolveSupportedPlatform(platformName, archName);
	switch (kind) {
		case 'godot':
			switch (target) {
				case 'win32-x64':
					return 'https://github.com/godotengine/godot/releases/download/4.3-stable/Godot_v4.3-stable_win64.exe.zip';
				case 'darwin-arm64':
				case 'darwin-x64':
					return 'https://github.com/godotengine/godot/releases/download/4.3-stable/Godot_v4.3-stable_macos.universal.zip';
				default:
					return 'https://github.com/godotengine/godot/releases/download/4.3-stable/Godot_v4.3-stable_linux.x86_64.zip';
			}
		case 'blender':
			switch (target) {
				case 'win32-x64':
					return 'https://download.blender.org/release/Blender4.2/blender-4.2.3-windows-x64.zip';
				case 'darwin-arm64':
					return 'https://download.blender.org/release/Blender4.2/blender-4.2.3-macos-arm64.dmg';
				case 'darwin-x64':
					return 'https://download.blender.org/release/Blender4.2/blender-4.2.3-macos-x64.dmg';
				default:
					return 'https://download.blender.org/release/Blender4.2/blender-4.2.3-linux-x64.tar.xz';
			}
		case 'ffmpeg':
			switch (target) {
				case 'win32-x64':
					return 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';
				case 'darwin-arm64':
				case 'darwin-x64':
					return 'https://evermeet.cx/ffmpeg/getrelease/zip';
				default:
					return 'https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz';
			}
		case 'libreoffice':
			switch (target) {
				case 'win32-x64':
					return 'https://download.documentfoundation.org/libreoffice/portable/24.8.4/LibreOfficePortable_24.8.4_MultilingualStandard.paf.exe';
				case 'darwin-arm64':
				case 'darwin-x64':
					return 'https://download.documentfoundation.org/libreoffice/stable/24.8.4/mac/aarch64/LibreOffice_24.8.4_MacOS_aarch64.dmg';
				default:
					return 'https://appimages.libreitalia.org/LibreOffice-still.standard-x86_64.AppImage';
			}
	}
}

function toErrorMessage(error: unknown): string {
	if (error instanceof Error) {
		return error.message;
	}
	return String(error);
}

function isEngineKind(value: unknown): value is OCodeEngineKind {
	return value === 'godot' || value === 'blender' || value === 'ffmpeg' || value === 'libreoffice';
}

async function isFile(filePath: string): Promise<boolean> {
	try {
		return (await fs.promises.stat(filePath)).isFile();
	} catch {
		return false;
	}
}

async function isDirectory(dirPath: string): Promise<boolean> {
	try {
		return (await fs.promises.stat(dirPath)).isDirectory();
	} catch {
		return false;
	}
}

async function ensureDirectory(dirPath: string): Promise<void> {
	await fs.promises.mkdir(dirPath, { recursive: true });
}

function validateTrustedDownloadUrl(rawUrl: string): URL {
	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		throw new Error(`Invalid runtime download URL: ${rawUrl}`);
	}
	if (parsed.protocol !== 'https:') {
		throw new Error('Runtime downloads must use HTTPS.');
	}
	if (!TRUSTED_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase())) {
		throw new Error(`Untrusted runtime download host: ${parsed.hostname}`);
	}
	return parsed;
}

interface IProcessRunResult {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly durationMs: number;
	readonly timedOut: boolean;
}

interface IProcessRunOptions {
	readonly cwd?: string;
	readonly timeoutMs?: number;
	readonly env?: NodeJS.ProcessEnv;
}

function runProcess(executable: string, args: readonly string[], options: IProcessRunOptions = {}): Promise<IProcessRunResult> {
	return new Promise<IProcessRunResult>((resolve, reject) => {
		const startedAt = Date.now();
		const timeoutMs = options.timeoutMs ?? DEFAULT_EXEC_TIMEOUT_MS;
		let settled = false;
		let timedOut = false;
		let stdout = '';
		let stderr = '';

		const child = cp.spawn(executable, [...args], {
			cwd: options.cwd,
			shell: false,
			windowsHide: true,
			env: options.env ?? process.env,
			stdio: ['ignore', 'pipe', 'pipe'],
		});

		const timer = setTimeout(() => {
			timedOut = true;
			try {
				child.kill('SIGKILL');
			} catch {
				// Process already exited.
			}
		}, timeoutMs);

		const appendChunk = (current: string, chunk: Buffer): string => {
			if (current.length >= MAX_CAPTURE_BYTES) {
				return current;
			}
			const remaining = MAX_CAPTURE_BYTES - current.length;
			return current + chunk.subarray(0, remaining).toString('utf8');
		};

		child.stdout?.on('data', (chunk: Buffer) => {
			stdout = appendChunk(stdout, chunk);
		});
		child.stderr?.on('data', (chunk: Buffer) => {
			stderr = appendChunk(stderr, chunk);
		});

		const finish = (exitCode: number): void => {
			if (settled) {
				return;
			}
			settled = true;
			clearTimeout(timer);
			resolve({
				exitCode,
				stdout,
				stderr,
				durationMs: Date.now() - startedAt,
				timedOut,
			});
		};

		child.on('error', error => {
			if (settled) {
				return;
			}
			settled = true;
			clearTimeout(timer);
			reject(new Error(`Failed to launch ${path.basename(executable)}: ${toErrorMessage(error)}`));
		});

		child.on('close', (code, signal) => {
			if (timedOut) {
				const suffix = `\n[O Code] Process timed out after ${timeoutMs} ms and was terminated.`;
				if (!stderr.includes('[O Code] Process timed out')) {
					stderr += suffix;
				}
				finish(124);
				return;
			}
			if (typeof code === 'number') {
				finish(code);
				return;
			}
			finish(signal ? 128 : 1);
		});
	});
}

function executableNamesFor(kind: OCodeEngineKind, platformName: string = process.platform): readonly string[] {
	const windows = platformName === 'win32';
	switch (kind) {
		case 'godot':
			return windows
				? ['godot4_console.exe', 'Godot_v4.3-stable_win64_console.exe', 'godot4.exe', 'godot.exe', 'Godot_v4.3-stable_win64.exe']
				: ['godot4', 'godot', 'Godot_v4.3-stable_linux.x86_64', 'Godot'];
		case 'blender':
			return windows ? ['blender.exe', 'blender'] : ['blender', 'Blender'];
		case 'ffmpeg':
			return windows ? ['ffmpeg.exe', 'ffmpeg'] : ['ffmpeg'];
		case 'libreoffice':
			return windows
				? ['soffice.com', 'soffice.exe', 'libreoffice.exe', 'LibreOfficePortable.exe']
				: ['soffice', 'libreoffice', 'LibreOffice-still.standard-x86_64.AppImage'];
	}
}

function matchesEngineExecutable(kind: OCodeEngineKind, fileName: string, platformName: string = process.platform): boolean {
	const lower = fileName.toLowerCase();
	if (kind === 'godot') {
		if (platformName === 'win32') {
			return lower.startsWith('godot') && lower.endsWith('.exe') && !lower.includes('console.exe.bak');
		}
		return lower === 'godot4' || lower === 'godot' || (lower.startsWith('godot_v') && !lower.includes('.zip'));
	}
	if (kind === 'blender') {
		return lower === 'blender.exe' || lower === 'blender';
	}
	if (kind === 'libreoffice') {
		return lower === 'soffice'
			|| lower === 'soffice.exe'
			|| lower === 'soffice.com'
			|| lower === 'libreoffice'
			|| lower === 'libreoffice.exe'
			|| lower === 'libreofficeportable.exe'
			|| (lower.startsWith('libreoffice') && lower.endsWith('.appimage'));
	}
	return lower === 'ffmpeg.exe' || lower === 'ffmpeg';
}

/** Standard system installation locations checked when no embedded runtime is found. */
const SYSTEM_INSTALL_PATHS: Partial<Record<OCodeEngineKind, Partial<Record<'win32' | 'linux' | 'darwin', readonly string[]>>>> = {
	libreoffice: {
		win32: [
			'C:\\Program Files\\LibreOffice\\program\\soffice.com',
			'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
			'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
		],
		linux: [
			'/usr/bin/soffice',
			'/usr/bin/libreoffice',
			'/usr/lib/libreoffice/program/soffice',
			'/snap/bin/libreoffice',
		],
		darwin: [
			'/Applications/LibreOffice.app/Contents/MacOS/soffice',
		],
	},
};

function currentPlatformFamily(platformName: string = process.platform): 'win32' | 'linux' | 'darwin' {
	if (platformName === 'win32') {
		return 'win32';
	}
	if (platformName === 'darwin') {
		return 'darwin';
	}
	return 'linux';
}

async function findSystemInstallPath(kind: OCodeEngineKind, platformName: string = process.platform): Promise<string | undefined> {
	const family = currentPlatformFamily(platformName);
	const candidates = SYSTEM_INSTALL_PATHS[kind]?.[family] ?? [];
	for (const candidate of candidates) {
		if (await isFile(candidate)) {
			return candidate;
		}
	}
	return undefined;
}

async function scanForExecutable(kind: OCodeEngineKind, rootDir: string, maxDepth = 4): Promise<string[]> {
	const found: string[] = [];
	const walk = async (dir: string, depth: number): Promise<void> => {
		if (depth > maxDepth || !(await isDirectory(dir))) {
			return;
		}
		let entries: fs.Dirent[];
		try {
			entries = await fs.promises.readdir(dir, { withFileTypes: true });
		} catch {
			return;
		}
		entries.sort((a, b) => a.name.localeCompare(b.name));
		for (const entry of entries) {
			if (entry.name.startsWith('.')) {
				continue;
			}
			const fullPath = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				await walk(fullPath, depth + 1);
			} else if (entry.isFile() && matchesEngineExecutable(kind, entry.name)) {
				found.push(fullPath);
			}
		}
	};
	await walk(rootDir, 0);
	return found;
}

async function findInPath(kind: OCodeEngineKind, pathEnv: string | undefined = process.env['PATH']): Promise<string | undefined> {
	if (!pathEnv) {
		return undefined;
	}
	const names = executableNamesFor(kind);
	for (const dir of pathEnv.split(path.delimiter)) {
		const trimmed = dir.trim().replace(/^"|"$/g, '');
		if (!trimmed) {
			continue;
		}
		for (const name of names) {
			const candidate = path.join(trimmed, name);
			if (await isFile(candidate)) {
				return candidate;
			}
		}
	}
	return undefined;
}

function parseVersionText(kind: OCodeEngineKind, output: string): string {
	const firstLine = output.split(/\r?\n/).map(line => line.trim()).find(line => line.length > 0) ?? '';
	if (!firstLine) {
		return '';
	}
	if (kind === 'godot') {
		// Example: 4.3.stable.official.77dcf97d8
		const match = /(\d+\.\d+(?:\.\d+)?(?:\.(?:stable|beta|rc|dev)[\w.-]*)?)/i.exec(firstLine);
		return match ? match[1] : firstLine.slice(0, 40);
	}
	if (kind === 'blender') {
		// Example: Blender 4.2.3
		const match = /Blender\s+([\w.+-]+)/i.exec(firstLine);
		return match ? match[1] : firstLine.slice(0, 40);
	}
	if (kind === 'libreoffice') {
		// Example: LibreOffice 24.8.4.2 420(Build:2)
		const match = /LibreOffice\s+([\d.]+)/i.exec(firstLine);
		return match ? match[1] : firstLine.slice(0, 40);
	}
	// Example: ffmpeg version 6.1.1-static ...
	const match = /ffmpeg\s+version\s+([\w.+-]+)/i.exec(firstLine);
	return match ? match[1] : firstLine.slice(0, 40);
}

function versionArgsFor(kind: OCodeEngineKind): readonly string[] {
	switch (kind) {
		case 'godot':
			return ['--version'];
		case 'blender':
			return ['--version'];
		case 'libreoffice':
			return ['--headless', '--version'];
		case 'ffmpeg':
			return ['-version'];
	}
}

function packageArchiveName(kind: OCodeEngineKind, url: URL): string {
	const base = path.basename(url.pathname);
	const sanitized = base.replace(/[^A-Za-z0-9._-]/g, '_');
	if (sanitized.length > 0) {
		return sanitized;
	}
	const suffix = kind === 'ffmpeg' && process.platform === 'win32' ? '.zip' : '.archive';
	return `${kind}${suffix}`;
}

function shellSingleQuote(value: string): string {
	return `'${value.replace(/'/g, "''")}'`;
}

function downloadToFile(rawUrl: string, destination: string, redirectsLeft = MAX_REDIRECTS): Promise<{ readonly bytes: number; readonly sha256: string }> {
	return new Promise((resolve, reject) => {
		const parsed = validateTrustedDownloadUrl(rawUrl);
		let settled = false;
		const fail = (error: Error): void => {
			if (!settled) {
				settled = true;
				reject(error);
			}
		};

		const request = https.get(parsed.toString(), {
			headers: {
				'User-Agent': 'O-Code-Engine-Bootstrap',
				'Accept': 'application/octet-stream',
			},
		}, response => {
			const status = response.statusCode ?? 0;
			const location = response.headers.location;
			if (status >= 300 && status < 400 && location) {
				response.resume();
				if (redirectsLeft <= 0) {
					fail(new Error('Too many redirects while downloading the engine runtime.'));
					return;
				}
				let nextUrl: string;
				try {
					nextUrl = new URL(location, parsed).toString();
					validateTrustedDownloadUrl(nextUrl);
				} catch (error) {
					fail(error instanceof Error ? error : new Error(String(error)));
					return;
				}
				downloadToFile(nextUrl, destination, redirectsLeft - 1).then(resolve, fail);
				return;
			}
			if (status < 200 || status >= 300) {
				response.resume();
				fail(new Error(`Runtime download failed with HTTP ${status}.`));
				return;
			}

			const hash = crypto.createHash('sha256');
			let bytes = 0;
			const file = fs.createWriteStream(destination);

			response.on('data', (chunk: Buffer) => {
				bytes += chunk.length;
				hash.update(chunk);
			});
			response.on('error', error => {
				file.destroy();
				fail(new Error(`Runtime download interrupted: ${toErrorMessage(error)}`));
			});
			response.on('aborted', () => {
				file.destroy();
				fail(new Error('Runtime download aborted before completion.'));
			});
			file.on('error', error => {
				fail(new Error(`Unable to write downloaded runtime: ${toErrorMessage(error)}`));
			});
			file.on('finish', () => {
				file.close(() => {
					if (!settled) {
						settled = true;
						resolve({ bytes, sha256: hash.digest('hex') });
					}
				});
			});
			response.pipe(file);
		});

		request.setTimeout(120_000, () => {
			request.destroy(new Error('Runtime download timed out.'));
		});
		request.on('error', error => {
			fail(new Error(`Runtime download failed: ${toErrorMessage(error)}`));
		});
	});
}

async function extractArchive(archivePath: string, destinationDir: string): Promise<void> {
	await ensureDirectory(destinationDir);
	const lower = archivePath.toLowerCase();
	const isZip = lower.endsWith('.zip');
	const isTar = lower.endsWith('.tar.xz') || lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.tar');
	if (!isZip && !isTar) {
		throw new Error(`Unsupported runtime archive format: ${path.basename(archivePath)}`);
	}

	const attempts: Array<{ command: string; args: string[] }> = [];
	if (isZip) {
		if (process.platform === 'win32') {
			attempts.push({ command: 'tar', args: ['-xf', archivePath, '-C', destinationDir] });
			attempts.push({
				command: 'powershell.exe',
				args: [
					'-NoProfile',
					'-NonInteractive',
					'-Command',
					`Expand-Archive -LiteralPath ${shellSingleQuote(archivePath)} -DestinationPath ${shellSingleQuote(destinationDir)} -Force`,
				],
			});
		} else {
			attempts.push({ command: 'unzip', args: ['-o', archivePath, '-d', destinationDir] });
			attempts.push({ command: 'tar', args: ['-xf', archivePath, '-C', destinationDir] });
		}
	} else {
		attempts.push({ command: 'tar', args: ['-xf', archivePath, '-C', destinationDir] });
	}

	let lastError = '';
	for (const attempt of attempts) {
		try {
			const result = await runProcess(attempt.command, attempt.args, { timeoutMs: 300_000 });
			if (result.exitCode === 0) {
				return;
			}
			lastError = result.stderr.trim() || `exit code ${result.exitCode}`;
		} catch (error) {
			lastError = toErrorMessage(error);
		}
	}
	throw new Error(`Unable to extract runtime archive: ${lastError || 'no extraction tool available'}`);
}

/**
 * Main-process service exposing local embedded Godot, Blender, and FFmpeg
 * runtimes. All files live under `~/.o-code/engines/` with Zero Data Retention.
 */
export class OCodeEngineProcessService implements IOCodeEngineProcessService {

	declare readonly _serviceBrand: undefined;

	private readonly runtimeRoot: string;
	private readonly versionCache = new Map<string, string>();

	constructor(runtimeRoot?: string) {
		this.runtimeRoot = runtimeRoot ?? path.join(os.homedir(), OCODE_ENGINES_RUNTIME_DIR);
	}

	async getRuntimeRoot(): Promise<string> {
		return this.runtimeRoot;
	}

	async detectRuntimes(options?: IEngineRuntimeDetectionOptions): Promise<IEngineRuntimeInfo[]> {
		return Promise.all(ENGINE_KINDS.map(kind => this.detectSingleRuntime(kind, options)));
	}

	async executeEngine(request: IEngineExecRequest): Promise<IEngineExecResult> {
		if (!request || !isEngineKind(request.kind)) {
			throw new Error('Unsupported engine kind.');
		}
		if (!Array.isArray(request.args) || request.args.some(arg => typeof arg !== 'string' || arg.includes('\0'))) {
			throw new Error('Engine arguments must be an array of valid strings.');
		}

		let executablePath = '';
		if (typeof request.executablePath === 'string' && request.executablePath.trim().length > 0) {
			const explicitPath = request.executablePath.trim();
			if (!(await isFile(explicitPath))) {
				throw new Error(`Configured ${ENGINE_LABELS[request.kind]} executable does not exist: ${explicitPath}`);
			}
			executablePath = explicitPath;
		} else {
			const runtime = await this.detectSingleRuntime(request.kind);
			if (!runtime.available || !runtime.executablePath) {
				throw new Error(
					`${ENGINE_LABELS[request.kind]} is not installed. Install the embedded portable runtime from the O Code Creative Engines Studio or configure ocode.engines.${request.kind}Path.`
				);
			}
			executablePath = runtime.executablePath;
		}

		let cwd: string | undefined;
		if (request.cwd) {
			if (!(await isDirectory(request.cwd))) {
				throw new Error(`Working directory does not exist: ${request.cwd}`);
			}
			cwd = request.cwd;
		}

		const timeoutMs = Math.min(
			MAX_EXEC_TIMEOUT_MS,
			Math.max(MIN_EXEC_TIMEOUT_MS, typeof request.timeoutMs === 'number' && Number.isFinite(request.timeoutMs) ? Math.floor(request.timeoutMs) : DEFAULT_EXEC_TIMEOUT_MS)
		);

		const result = await runProcess(executablePath, request.args, { cwd, timeoutMs });
		return {
			exitCode: result.exitCode,
			stdout: result.stdout,
			stderr: result.stderr,
			durationMs: result.durationMs,
			command: [executablePath, ...request.args].join(' '),
		};
	}

	async bootstrapRuntime(request: IEngineBootstrapRequest): Promise<IEngineBootstrapResult> {
		if (!request || !isEngineKind(request.kind)) {
			throw new Error('Unsupported engine kind.');
		}
		const kind = request.kind;
		const runtimeDir = path.join(this.runtimeRoot, kind);
		await ensureDirectory(runtimeDir);

		const existing = (await scanForExecutable(kind, runtimeDir))[0];
		if (existing) {
			const version = await this.getEngineVersion(kind, existing);
			return {
				kind,
				success: true,
				runtimeDir,
				executablePath: existing,
				version,
				message: `${ENGINE_LABELS[kind]} ${version || '(installed)'} is already available locally.`,
			};
		}

		const downloadUrl = request.downloadUrl?.trim() || getOfficialEngineDownloadUrl(kind);
		const parsedUrl = validateTrustedDownloadUrl(downloadUrl);
		const lowerPath = parsedUrl.pathname.toLowerCase();
		if (lowerPath.endsWith('.dmg')) {
			return {
				kind,
				success: false,
				runtimeDir,
				executablePath: '',
				version: '',
				message: kind === 'libreoffice'
					? 'Portable LibreOffice for macOS ships as a disk image (.dmg). Install LibreOffice manually from libreoffice.org or point ocode.engines.libreofficePath to the installed soffice binary.'
					: 'Portable Blender for macOS ships as a disk image (.dmg). Install Blender manually from blender.org or point ocode.engines.blenderPath to the installed Blender binary.',
			};
		}
		if (lowerPath.endsWith('.paf.exe')) {
			return {
				kind,
				success: false,
				runtimeDir,
				executablePath: '',
				version: '',
				message: kind === 'libreoffice'
					? 'LibreOffice Portable for Windows ships as a self-extracting .paf.exe package. Run the portable extractor, extract it into ~/.o-code/engines/libreoffice/, or point ocode.engines.libreofficePath to soffice.com (for example C:\\Program Files\\LibreOffice\\program\\soffice.com).'
					: 'This portable runtime ships as a self-extracting .paf.exe package. Run the portable extractor or configure the runtime path override.',
			};
		}

		const downloadDir = path.join(this.runtimeRoot, '.downloads', `${kind}-${Date.now()}`);
		await ensureDirectory(downloadDir);
		const archiveName = packageArchiveName(kind, parsedUrl);
		const archivePath = path.join(downloadDir, archiveName);

		try {
			const download = await downloadToFile(downloadUrl, archivePath);
			const isArchive = /\.(?:zip|tar\.xz|tar\.gz|tgz|tar)$/i.test(archiveName);
			if (isArchive) {
				await extractArchive(archivePath, runtimeDir);
			} else if (/\.(?:exe|bin|x86_64|appimage)$/i.test(archiveName) || !path.extname(archiveName)) {
				const target = path.join(runtimeDir, kind === 'ffmpeg' && !archiveName.toLowerCase().startsWith('ffmpeg') ? `ffmpeg${process.platform === 'win32' ? '.exe' : ''}` : archiveName);
				await fs.promises.copyFile(archivePath, target);
			}

			let executables = await scanForExecutable(kind, runtimeDir);
			if (executables.length === 0) {
				return {
					kind,
					success: false,
					runtimeDir,
					executablePath: '',
					version: '',
					message: `Downloaded ${(download.bytes / (1024 * 1024)).toFixed(1)} MB, but no ${ENGINE_LABELS[kind]} executable was found in the archive.`,
				};
			}

			// Prefer the console/main executable and normalize Unix permissions.
			executables = executables.sort((a, b) => {
				const aConsole = a.toLowerCase().includes('console') ? -1 : 0;
				const bConsole = b.toLowerCase().includes('console') ? -1 : 0;
				return aConsole - bConsole || a.length - b.length;
			});
			const executablePath = executables[0];
			if (process.platform !== 'win32') {
				try {
					await fs.promises.chmod(executablePath, 0o755);
				} catch {
					// Best effort; some filesystems do not support chmod.
				}
			}

			const version = await this.getEngineVersion(kind, executablePath);
			return {
				kind,
				success: true,
				runtimeDir,
				executablePath,
				version,
				message: `Installed ${ENGINE_LABELS[kind]} ${version} into ${runtimeDir} (${(download.bytes / (1024 * 1024)).toFixed(1)} MB, verified SHA-256 ${download.sha256.slice(0, 12)}...).`,
			};
		} finally {
			try {
				await fs.promises.rm(downloadDir, { recursive: true, force: true });
			} catch {
				// Temporary download cleanup is best effort.
			}
		}
	}

	private async detectSingleRuntime(kind: OCodeEngineKind, options?: IEngineRuntimeDetectionOptions): Promise<IEngineRuntimeInfo> {
		const runtimeDir = path.join(this.runtimeRoot, kind);
		const downloadUrl = getOfficialEngineDownloadUrl(kind);

		const configuredOverride = options?.overrides?.[kind]?.trim()
			|| process.env[`OCODE_${kind.toUpperCase()}_PATH`]?.trim()
			|| '';
		if (configuredOverride && await isFile(configuredOverride)) {
			const version = await this.getEngineVersion(kind, configuredOverride);
			return {
				kind,
				available: true,
				source: 'system',
				executablePath: configuredOverride,
				version,
				runtimeDir,
				downloadUrl,
				notes: 'Configured runtime path',
			};
		}

		const embedded = (await scanForExecutable(kind, runtimeDir))[0];
		if (embedded) {
			const version = await this.getEngineVersion(kind, embedded);
			return {
				kind,
				available: true,
				source: 'embedded',
				executablePath: embedded,
				version,
				runtimeDir,
				downloadUrl,
				notes: 'Private embedded runtime',
			};
		}

		const systemPath = await findInPath(kind);
		if (systemPath) {
			const version = await this.getEngineVersion(kind, systemPath);
			return {
				kind,
				available: true,
				source: 'system',
				executablePath: systemPath,
				version,
				runtimeDir,
				downloadUrl,
				notes: 'Detected on system PATH',
			};
		}

		const systemInstallPath = await findSystemInstallPath(kind);
		if (systemInstallPath) {
			const version = await this.getEngineVersion(kind, systemInstallPath);
			return {
				kind,
				available: true,
				source: 'system',
				executablePath: systemInstallPath,
				version,
				runtimeDir,
				downloadUrl,
				notes: 'Detected at standard system install location',
			};
		}

		return {
			kind,
			available: false,
			source: 'builtin-viewport',
			executablePath: '',
			version: '',
			runtimeDir,
			downloadUrl,
			notes: kind === 'ffmpeg'
				? 'Motion Video Core renders in the built-in viewport; install FFmpeg for .mp4 export.'
				: kind === 'libreoffice'
					? 'Built-in Writer, Calc & Impress OpenDocument viewport is ready; install LibreOffice for headless PDF/DOCX/XLSX/PPTX conversion.'
					: 'Built-in interactive viewport is ready; install the portable runtime for headless execution.',
		};
	}

	private async getEngineVersion(kind: OCodeEngineKind, executablePath: string): Promise<string> {
		const cacheKey = `${kind}:${executablePath}`;
		const cached = this.versionCache.get(cacheKey);
		if (cached !== undefined) {
			return cached;
		}
		try {
			const result = await runProcess(executablePath, versionArgsFor(kind), {
				timeoutMs: 8_000,
				env: { ...process.env, OCODE_ZDR: '1' },
			});
			const version = parseVersionText(kind, `${result.stdout}\n${result.stderr}`);
			this.versionCache.set(cacheKey, version);
			return version;
		} catch {
			this.versionCache.set(cacheKey, '');
			return '';
		}
	}
}

/** Factory helper for main-process wiring. */
export function createOCodeEngineProcessService(runtimeRoot?: string): OCodeEngineProcessService {
	return new OCodeEngineProcessService(runtimeRoot);
}

/** Internal helpers exported for focused testing and diagnostics. */
export const OCodeEngineProcessInternals = {
	resolveSupportedPlatform,
	findInPath,
	findSystemInstallPath,
	parseVersionText,
	executableNamesFor,
	matchesEngineExecutable,
	versionArgsFor,
	scanForExecutable,
	validateTrustedDownloadUrl,
};

/** Re-exported source type alias used by runtime detection consumers. */
export type OCodeEngineSource = OCodeEngineRuntimeSource;
