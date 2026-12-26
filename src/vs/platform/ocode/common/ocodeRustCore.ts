/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code native Rust Core Engine contract and pure types.
 *
 * Pure module with no Node-only imports so it is safe to use from browser,
 * workbench and main-process layers. The native `ocode-core` binary runs as a
 * persistent NDJSON JSON-RPC 2.0 stdio daemon (`--rpc`) with zero disk state.
 */

import { createDecorator } from '../../instantiation/common/instantiation.js';

export const OCODE_RUST_CORE_IPC_CHANNEL = 'ocodeRustCore';
export const OCODE_RUST_CORE_POLICY = 'strict-zero-data-retention' as const;

export const OCODE_RUST_CORE_MODULES = [
	'ocode-json',
	'ocode-zdr',
	'ocode-titlecase',
	'ocode-brain',
	'ocode-analysis',
	'ocode-swarm',
	'ocode-engines',
	'ocode-core',
] as const;

export const OCODE_RUST_CORE_METHODS = [
	'ping',
	'version',
	'titlecase',
	'analyze',
	'brain.index',
	'brain.search',
	'swarm.plan',
	'swarm.checkLocks',
	'engines.godot',
	'engines.blender',
	'engines.motion',
	'engines.libreoffice',
	'zdr.audit',
] as const;

export type OCodeRustCoreMethod = typeof OCODE_RUST_CORE_METHODS[number];

export type OCodeRustJsonPrimitive = string | number | boolean | null;
export type OCodeRustJsonValue = OCodeRustJsonPrimitive | readonly OCodeRustJsonValue[] | { readonly [key: string]: OCodeRustJsonValue };
export type OCodeRustJsonObject = { readonly [key: string]: OCodeRustJsonValue };

export interface IRustCoreBuildInfo {
	readonly profile: string;
	readonly os: string;
	readonly arch: string;
}

export interface IRustCoreVersionInfo {
	readonly name: string;
	readonly version: string;
	readonly rust: true;
	readonly memorySafe: true;
	readonly unsafeCodeForbidden: true;
	readonly zdr: typeof OCODE_RUST_CORE_POLICY;
	readonly modules: readonly string[];
	readonly build?: IRustCoreBuildInfo;
}

export interface IRustCorePingResult {
	readonly pong: true;
	readonly timestampMs: number;
	readonly uptimeMs: number;
	readonly zdr: typeof OCODE_RUST_CORE_POLICY;
	readonly zeroDiskState: true;
	readonly memorySafe: true;
}

export interface IRustRpcError {
	readonly code: number;
	readonly message: string;
	readonly data?: OCodeRustJsonValue;
}

export interface IRustRpcResponse<T extends OCodeRustJsonValue = OCodeRustJsonObject> {
	readonly jsonrpc: '2.0';
	readonly id: number | string | null;
	readonly result?: T;
	readonly error?: IRustRpcError;
	readonly rttMs?: number;
}

export interface IRustCoreStatus {
	readonly available: boolean;
	readonly binaryPath?: string;
	readonly version?: string;
	readonly rust: true;
	readonly memorySafe: true;
	readonly unsafeCodeForbidden: true;
	readonly zdr: typeof OCODE_RUST_CORE_POLICY;
	readonly modules: readonly string[];
	readonly build?: IRustCoreBuildInfo;
	readonly pid?: number;
	readonly rttMs?: number;
	readonly restarts: number;
	readonly error?: string;
	readonly checkedAt: number;
}

export interface IRustTitleCaseResult {
	readonly text: string;
	readonly original: string;
	readonly locale: 'tr' | 'en';
	readonly turkish: boolean;
	readonly changed: boolean;
	readonly sentence: boolean;
	readonly technical: boolean;
}

export interface IOCodeRustCoreService {
	readonly _serviceBrand: undefined;

	/**
	 * Returns live native Rust engine availability, version, loaded crates,
	 * memory-safety guarantee and real ping round-trip latency.
	 */
	getStatus(): Promise<IRustCoreStatus>;

	/**
	 * Sends a JSON-RPC 2.0 request to the persistent `ocode-core --rpc` daemon.
	 */
	rpc<T extends OCodeRustJsonValue = OCodeRustJsonObject>(method: OCodeRustCoreMethod | string, params?: OCodeRustJsonObject): Promise<IRustRpcResponse<T>>;

	/**
	 * Runs a live `ping` against the native core and returns fresh status metrics.
	 */
	ping(): Promise<IRustCoreStatus>;

	/**
	 * Gracefully stops the persistent daemon; it auto-restarts on the next request.
	 */
	stop(): Promise<void>;
}

export const IOCodeRustCoreService = createDecorator<IOCodeRustCoreService>('ocodeRustCoreService');
