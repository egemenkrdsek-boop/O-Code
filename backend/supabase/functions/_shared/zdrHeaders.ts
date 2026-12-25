/**
 * O Code — Strict Zero Data Retention (ZDR) shared middleware.
 *
 * Every Edge Function response MUST pass through these helpers so that:
 *   - All responses carry strict no-store / no-referrer / nosniff ZDR headers.
 *   - Inbound client fingerprinting headers (IP, User-Agent, machine ID, etc.)
 *     are ignored and never retained or logged.
 *   - No request bodies, headers, or IP addresses are ever written to logs.
 */

export const OCODE_ZDR_POLICY = 'strict-zero-data-retention' as const;
export type OCodeZdrPolicy = typeof OCODE_ZDR_POLICY;

export const OCODE_ZDR_HEADERS: Readonly<Record<string, string>> = Object.freeze({
	'X-OCode-ZDR': OCODE_ZDR_POLICY,
	'Cache-Control': 'no-store, no-cache, must-revalidate, private',
	'Pragma': 'no-cache',
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'no-referrer',
});

export const OCODE_CORS_HEADERS: Readonly<Record<string, string>> = Object.freeze({
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
	'Access-Control-Allow-Headers': 'Authorization, apikey, Content-Type, X-OCode-ZDR, DNT, Sec-GPC',
	'Access-Control-Max-Age': '600',
});

/**
 * Client fingerprinting and telemetry headers that are always ignored and
 * stripped from sanitized request metadata.
 */
export const OCODE_IGNORED_REQUEST_HEADERS: readonly string[] = Object.freeze([
	'x-forwarded-for',
	'x-real-ip',
	'user-agent',
	'x-machine-id',
	'x-client-id',
	'x-device-id',
	'x-session-id',
	'x-telemetry-id',
	'x-request-id',
	'cf-connecting-ip',
	'true-client-ip',
	'x-client-ip',
	'forwarded',
	'cookie',
	'referer',
	'origin',
	'sec-ch-ua',
	'sec-ch-ua-mobile',
	'sec-ch-ua-platform',
]);

/** Query parameters that are non-identifying and safe to read per request. */
export const OCODE_SAFE_QUERY_PARAMS: readonly string[] = Object.freeze(['platform', 'version', 'channel']);

export interface SanitizedInboundRequest {
	readonly method: string;
	readonly origin: string;
	readonly path: string;
	readonly query: Readonly<Record<string, string>>;
	readonly hasAuthorization: boolean;
	readonly zdrAcknowledged: boolean;
	readonly hasBody: boolean;
	/** Names only — never values — of client fingerprinting headers that were ignored. */
	readonly ignoredHeaderNames: readonly string[];
	readonly receivedAt: string;
}

function parseRequestUrl(rawUrl: string): URL {
	try {
		return new URL(rawUrl);
	} catch {
		return new URL('https://invalid.local/');
	}
}

/**
 * Returns a minimal, non-identifying structural view of an inbound request.
 *
 * It intentionally ignores/strips:
 *   - x-forwarded-for, x-real-ip, forwarded, cf-connecting-ip, true-client-ip
 *   - user-agent and client-hint fingerprinting headers
 *   - x-machine-id, x-device-id, x-client-id, x-session-id, x-telemetry-id
 *   - cookies, referer, origin
 *   - request bodies and any non-allowlisted query parameters
 *
 * The returned object never contains raw headers, IP addresses, bodies, or PII,
 * making it safe to use with structured diagnostics (and this module never
 * writes request metadata to the console).
 */
export function sanitizeInboundRequest(
	req: Request,
	allowedQueryParams: readonly string[] = OCODE_SAFE_QUERY_PARAMS,
): SanitizedInboundRequest {
	const url = parseRequestUrl(req.url);
	const allowed = new Set(allowedQueryParams.map(name => name.toLowerCase()));
	const query: Record<string, string> = {};
	for (const [rawKey, value] of url.searchParams.entries()) {
		const key = rawKey.toLowerCase();
		if (allowed.has(key) && value.length > 0 && value.length <= 128) {
			query[key] = value;
		}
	}

	const ignoredHeaderNames: string[] = [];
	for (const headerName of OCODE_IGNORED_REQUEST_HEADERS) {
		if (req.headers.has(headerName)) {
			ignoredHeaderNames.push(headerName);
		}
	}

	const method = req.method.toUpperCase();
	return {
		method,
		origin: url.origin,
		path: url.pathname,
		query,
		hasAuthorization: req.headers.has('authorization'),
		zdrAcknowledged: req.headers.get('x-ocode-zdr')?.trim().toLowerCase() === OCODE_ZDR_POLICY,
		hasBody: method !== 'GET' && method !== 'HEAD',
		ignoredHeaderNames,
		receivedAt: new Date().toISOString(),
	};
}

/**
 * Creates a Headers object with enforced ZDR + CORS headers. ZDR headers are
 * applied last so callers (or inbound values) can never weaken or remove them.
 */
export function createZdrHeaders(extraHeaders?: HeadersInit): Headers {
	const headers = new Headers(extraHeaders);
	for (const [name, value] of Object.entries(OCODE_CORS_HEADERS)) {
		if (!headers.has(name)) {
			headers.set(name, value);
		}
	}
	for (const [name, value] of Object.entries(OCODE_ZDR_HEADERS)) {
		headers.set(name, value);
	}
	return headers;
}

/** Creates a JSON response with mandatory ZDR headers and no-store caching. */
export function zdrJsonResponse(body: unknown, status = 200, extraHeaders?: HeadersInit): Response {
	const headers = createZdrHeaders(extraHeaders);
	if (!headers.has('Content-Type')) {
		headers.set('Content-Type', 'application/json; charset=utf-8');
	}
	return new Response(JSON.stringify(body), { status, headers });
}

/** Creates an empty (204/HEAD) response with mandatory ZDR headers. */
export function zdrEmptyResponse(status = 204, extraHeaders?: HeadersInit): Response {
	return new Response(null, { status, headers: createZdrHeaders(extraHeaders) });
}

/** Creates a stateless error response that never echoes client identifiers. */
export function zdrErrorResponse(
	message: string,
	status: number,
	code: string,
	details?: Record<string, unknown>,
): Response {
	return zdrJsonResponse({
		...(details ?? {}),
		error: code,
		message,
		policy: OCODE_ZDR_POLICY,
		dataStored: false,
		telemetryAccepted: false,
	}, status);
}

/** Creates a CORS preflight response for a stateless ZDR endpoint. */
export function zdrOptionsResponse(allowMethods = 'GET, HEAD, POST, OPTIONS'): Response {
	return zdrEmptyResponse(204, { 'Access-Control-Allow-Methods': allowMethods });
}
