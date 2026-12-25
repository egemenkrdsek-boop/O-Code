/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code — Strict Zero Data Retention (ZDR) backend contract and pure helpers.
 *
 * This module has zero Node-only imports so it is safe to use from both browser
 * and desktop workbench layers. Every outbound request header set built here
 * guarantees `X-OCode-ZDR`, `DNT: 1`, and `Sec-GPC: 1` while removing machine,
 * device, session, telemetry, cookie, and fingerprint headers.
 */

export const OCODE_ZDR_POLICY = 'strict-zero-data-retention' as const;
export type OCodeZdrPolicyMode = typeof OCODE_ZDR_POLICY;

export const OCODE_ZDR_HEADERS: Readonly<Record<string, string>> = Object.freeze({
	'X-OCode-ZDR': OCODE_ZDR_POLICY,
	'DNT': '1',
	'Sec-GPC': '1',
	'Cache-Control': 'no-store, no-cache, must-revalidate, private',
	'Pragma': 'no-cache',
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'no-referrer',
});

export type OCodeBackendMode = 'stateless-supabase' | 'local-only';
export type OCodeUpdatePlatform = 'win32-x64' | 'darwin-arm64' | 'darwin-x64' | 'linux-x64';

export interface IOCodeZdrPolicy {
	readonly policy: OCodeZdrPolicyMode;
	readonly telemetryEnabled: false;
	readonly crashReportingEnabled: false;
	readonly crashDumpUploadEnabled: false;
	readonly promptRetentionEnabled: false;
	readonly codeRetentionEnabled: false;
	readonly userAnalyticsEnabled: false;
	readonly backendMode: 'stateless-zero-retention';
	readonly extensionsGallery: 'open-vsx';
	readonly extensionAutoUpdates: true;
}

export interface IOCodeBackendHealth {
	readonly status: 'ok' | 'offline' | 'error';
	readonly product: string;
	readonly policy: OCodeZdrPolicyMode;
	readonly dataStored: false;
	readonly telemetryAccepted: false;
	readonly timestamp: string;
	readonly endpointConfigured: boolean;
	readonly mode: OCodeBackendMode;
}

export interface IOCodeUpdateInfo {
	readonly url: string;
	readonly name: string;
	readonly version: string;
	readonly productVersion: string;
	readonly sha256hash: string;
	readonly zdr: true;
	readonly platform: OCodeUpdatePlatform;
	readonly updateAvailable?: boolean;
	readonly releaseNotesUrl?: string;
	readonly timestamp?: number;
}

const ENFORCED_ZDR_HEADER_NAMES: ReadonlySet<string> = new Set(
	Object.keys(OCODE_ZDR_HEADERS).map(name => name.toLowerCase()),
);

const BLOCKED_FINGERPRINT_HEADER_PATTERN = /^(?:user-agent|cookie|referer|origin|x-forwarded-for|x-real-ip|x-client-ip|forwarded|cf-connecting-ip|true-client-ip|sec-ch-ua(?:-mobile|-platform)?)$/i;
const BLOCKED_IDENTIFIER_HEADER_PATTERN = /(?:machine|device|telemetry|session|client[-_]?id|fingerprint|installation|instance[-_]?id)/i;
const SAFE_ENDPOINT_PATH_PATTERN = /^[A-Za-z0-9][A-Za-z0-9/_-]{0,127}$/;

/**
 * Returns a fresh header map for an outbound O Code backend request.
 *
 * Safety guarantees:
 *  - Always includes `X-OCode-ZDR: strict-zero-data-retention`, `DNT: 1`, and
 *    `Sec-GPC: 1` (callers can never override or weaken these).
 *  - Strips machine, device, session, client, telemetry, fingerprint, cookie,
 *    referer, origin, `User-Agent`, and IP-forwarding headers.
 *  - Keeps only non-identifying caller headers (e.g. `apikey`, `Authorization`).
 */
export function buildZdrRequestHeaders(extraHeaders?: Readonly<Record<string, string | undefined>>): Record<string, string> {
	const headers: Record<string, string> = {};

	if (extraHeaders) {
		for (const [rawName, value] of Object.entries(extraHeaders)) {
			const name = rawName.trim();
			if (!name || typeof value !== 'string') {
				continue;
			}
			const lowerName = name.toLowerCase();
			if (ENFORCED_ZDR_HEADER_NAMES.has(lowerName)) {
				continue;
			}
			if (BLOCKED_FINGERPRINT_HEADER_PATTERN.test(name) || BLOCKED_IDENTIFIER_HEADER_PATTERN.test(name)) {
				continue;
			}
			headers[name] = value;
		}
	}

	for (const [name, value] of Object.entries(OCODE_ZDR_HEADERS)) {
		headers[name] = value;
	}

	return headers;
}

/** Returns the immutable Strict Zero Data Retention policy summary for O Code. */
export function getOCodeZdrPolicySummary(): IOCodeZdrPolicy {
	return {
		policy: OCODE_ZDR_POLICY,
		telemetryEnabled: false,
		crashReportingEnabled: false,
		crashDumpUploadEnabled: false,
		promptRetentionEnabled: false,
		codeRetentionEnabled: false,
		userAnalyticsEnabled: false,
		backendMode: 'stateless-zero-retention',
		extensionsGallery: 'open-vsx',
		extensionAutoUpdates: true,
	};
}

/** Creates the local-only Zero Data Retention health status used when no backend URL is configured. */
export function createLocalOnlyBackendHealth(timestamp = new Date().toISOString()): IOCodeBackendHealth {
	return {
		status: 'offline',
		product: 'O Code',
		policy: OCODE_ZDR_POLICY,
		dataStored: false,
		telemetryAccepted: false,
		timestamp,
		endpointConfigured: false,
		mode: 'local-only',
	};
}

/**
 * Resolves an optional Supabase project URL and Edge Function path into a
 * normalized `.../functions/v1/<path>` endpoint.
 *
 * Rejects empty/invalid URLs, embedded credentials, non-HTTPS origins (except
 * localhost HTTP for local development), query strings, fragments, and unsafe
 * path segments.
 */
export function resolveSupabaseEndpoint(configuredUrl: string, endpointPath?: string): string | undefined {
	const trimmed = typeof configuredUrl === 'string' ? configuredUrl.trim() : '';
	if (!trimmed) {
		return undefined;
	}

	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return undefined;
	}

	if (parsed.username || parsed.password) {
		return undefined;
	}

	const isLocalHttp = parsed.protocol === 'http:' && (
		parsed.hostname === 'localhost'
		|| parsed.hostname === '127.0.0.1'
		|| parsed.hostname === '::1'
		|| parsed.hostname === '[::1]'
	);
	if (parsed.protocol !== 'https:' && !isLocalHttp) {
		return undefined;
	}

	if (parsed.search || parsed.hash) {
		return undefined;
	}

	const basePath = parsed.pathname.replace(/\/+$/, '');
	const base = `${parsed.origin}${basePath}`;

	if (endpointPath === undefined) {
		return base;
	}

	const cleanPath = endpointPath.trim().replace(/^\/+/, '').replace(/\/+$/, '');
	if (!cleanPath) {
		return base;
	}

	if (!SAFE_ENDPOINT_PATH_PATTERN.test(cleanPath) || cleanPath.includes('..') || cleanPath.includes('//')) {
		return undefined;
	}

	return base.endsWith('/functions/v1') ? `${base}/${cleanPath}` : `${base}/functions/v1/${cleanPath}`;
}
