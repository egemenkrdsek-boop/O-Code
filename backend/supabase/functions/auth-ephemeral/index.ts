/**
 * O Code — Stateless ephemeral JWT verification endpoint.
 *
 * POST /functions/v1/auth-ephemeral  (or GET with Authorization: Bearer <jwt>)
 * - Verifies short-lived JWTs purely in memory using Web Crypto (HMAC-SHA-256).
 * - Gateway `verify_jwt = true` provides an initial check; this handler
 *   independently validates signature and expiration claims in memory.
 * - ZERO session creation, ZERO database writes, ZERO token/header/body logging.
 * - Never returns subject/email or any PII — only validity and expiry metadata.
 */

import {
	OCODE_ZDR_POLICY,
	sanitizeInboundRequest,
	zdrEmptyResponse,
	zdrErrorResponse,
	zdrJsonResponse,
	zdrOptionsResponse,
} from '../_shared/zdrHeaders.ts';

export const OCODE_MAX_AUTH_BODY_BYTES = 4096;
export const OCODE_EPHEMERAL_VERIFICATION_MODE = 'webcrypto-hs256-in-memory';

export type EphemeralJwtFailureReason =
	| 'malformed'
	| 'unsupported_algorithm'
	| 'missing_expiration'
	| 'expired'
	| 'not_yet_valid'
	| 'invalid_signature';

export interface EphemeralJwtVerification {
	readonly valid: boolean;
	readonly reason?: EphemeralJwtFailureReason;
	readonly expiresAt?: string;
}

export interface AuthEphemeralHandlerOptions {
	readonly jwtSecret?: string;
	readonly now?: () => Date;
	readonly cryptoImpl?: Crypto;
}

export interface EphemeralAuthSuccessPayload {
	readonly valid: true;
	readonly ephemeral: true;
	readonly policy: typeof OCODE_ZDR_POLICY;
	readonly dataStored: false;
	readonly telemetryAccepted: false;
	readonly sessionCreated: false;
	readonly databaseWrites: false;
	readonly verification: typeof OCODE_EPHEMERAL_VERIFICATION_MODE;
	readonly expiresAt: string;
	readonly timestamp: string;
}

export interface EphemeralAuthFailurePayload {
	readonly valid: false;
	readonly ephemeral: true;
	readonly policy: typeof OCODE_ZDR_POLICY;
	readonly dataStored: false;
	readonly telemetryAccepted: false;
	readonly sessionCreated: false;
	readonly databaseWrites: false;
	readonly error: EphemeralJwtFailureReason | 'missing_token' | 'jwt_verification_not_configured';
	readonly timestamp: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function base64UrlToBytes(input: string): Uint8Array {
	const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
	const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
	const binary = atob(padded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

function bytesToUtf8(bytes: Uint8Array): string {
	return new TextDecoder().decode(bytes);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	return copy.buffer;
}

/**
 * Verifies an HS256 JWT in memory using Web Crypto and expiration claims.
 * Never logs the token and never persists anything.
 */
export async function verifyEphemeralJwt(
	token: string,
	secret: string,
	nowMs = Date.now(),
	cryptoImpl: Crypto = crypto,
): Promise<EphemeralJwtVerification> {
	if (!token || !secret) {
		return { valid: false, reason: 'malformed' };
	}

	const parts = token.split('.');
	if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
		return { valid: false, reason: 'malformed' };
	}

	let header: unknown;
	let payload: unknown;
	try {
		header = JSON.parse(bytesToUtf8(base64UrlToBytes(parts[0])));
		payload = JSON.parse(bytesToUtf8(base64UrlToBytes(parts[1])));
	} catch {
		return { valid: false, reason: 'malformed' };
	}

	if (!isRecord(header) || !isRecord(payload)) {
		return { valid: false, reason: 'malformed' };
	}

	if (header['alg'] !== 'HS256') {
		return { valid: false, reason: 'unsupported_algorithm' };
	}

	const exp = payload['exp'];
	if (typeof exp !== 'number' || !Number.isFinite(exp)) {
		return { valid: false, reason: 'missing_expiration' };
	}

	const nowSeconds = Math.floor(nowMs / 1000);
	if (exp <= nowSeconds) {
		return { valid: false, reason: 'expired' };
	}

	const nbf = payload['nbf'];
	if (typeof nbf === 'number' && Number.isFinite(nbf) && nbf > nowSeconds + 5) {
		return { valid: false, reason: 'not_yet_valid' };
	}

	try {
		const encoder = new TextEncoder();
		const key = await cryptoImpl.subtle.importKey(
			'raw',
			encoder.encode(secret),
			{ name: 'HMAC', hash: 'SHA-256' },
			false,
			['verify'],
		);
		const signingInput = encoder.encode(`${parts[0]}.${parts[1]}`);
		const signature = base64UrlToBytes(parts[2]);
		const verified = await cryptoImpl.subtle.verify(
			'HMAC',
			key,
			toArrayBuffer(signature),
			toArrayBuffer(signingInput),
		);
		if (!verified) {
			return { valid: false, reason: 'invalid_signature' };
		}
	} catch {
		return { valid: false, reason: 'invalid_signature' };
	}

	return {
		valid: true,
		expiresAt: new Date(exp * 1000).toISOString(),
	};
}

function readRuntimeSecret(name: string): string | undefined {
	const deno = (globalThis as { Deno?: { env?: { get?: (key: string) => string | undefined } } }).Deno;
	const denoValue = deno?.env?.get?.(name);
	if (denoValue) {
		return denoValue;
	}
	const nodeProcess = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
	const nodeValue = nodeProcess?.env?.[name];
	return nodeValue || undefined;
}

function extractBearerToken(req: Request): { readonly token?: string; readonly malformedHeader: boolean } {
	const authorization = req.headers.get('authorization');
	if (!authorization) {
		return { malformedHeader: false };
	}
	const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
	if (!match) {
		return { malformedHeader: true };
	}
	const token = match[1].trim();
	return token ? { token, malformedHeader: false } : { malformedHeader: true };
}

async function extractBodyToken(req: Request): Promise<{ readonly token?: string; readonly errorResponse?: Response }> {
	let rawBody = '';
	try {
		rawBody = await req.text();
	} catch {
		return { errorResponse: zdrErrorResponse('Unable to read request body.', 400, 'invalid_body') };
	}
	if (rawBody.length > OCODE_MAX_AUTH_BODY_BYTES) {
		return { errorResponse: zdrErrorResponse('Request body exceeds maximum allowed size.', 413, 'payload_too_large') };
	}
	if (!rawBody.trim()) {
		return {};
	}
	try {
		const parsed: unknown = JSON.parse(rawBody);
		if (isRecord(parsed) && typeof parsed['token'] === 'string') {
			const token = parsed['token'].trim();
			return token ? { token } : {};
		}
		return {};
	} catch {
		return { errorResponse: zdrErrorResponse('Invalid JSON request body.', 400, 'invalid_json') };
	}
}

export async function handleAuthEphemeralRequest(
	req: Request,
	options: AuthEphemeralHandlerOptions = {},
): Promise<Response> {
	const sanitized = sanitizeInboundRequest(req);

	if (sanitized.method === 'OPTIONS') {
		return zdrOptionsResponse('GET, POST, OPTIONS');
	}

	if (sanitized.method !== 'GET' && sanitized.method !== 'POST') {
		return zdrErrorResponse(
			'The ephemeral auth verification endpoint is stateless and accepts GET or POST only.',
			405,
			'method_not_allowed',
			{ allowedMethods: ['GET', 'POST', 'OPTIONS'] },
		);
	}

	const now = options.now?.() ?? new Date();
	const failurePayload = (error: EphemeralAuthFailurePayload['error']): EphemeralAuthFailurePayload => ({
		valid: false,
		ephemeral: true,
		policy: OCODE_ZDR_POLICY,
		dataStored: false,
		telemetryAccepted: false,
		sessionCreated: false,
		databaseWrites: false,
		error,
		timestamp: now.toISOString(),
	});

	const bearer = extractBearerToken(req);
	if (bearer.malformedHeader) {
		return zdrJsonResponse(failurePayload('missing_token'), 401);
	}

	let token = bearer.token;
	if (!token && sanitized.method === 'POST') {
		const bodyResult = await extractBodyToken(req);
		if (bodyResult.errorResponse) {
			return bodyResult.errorResponse;
		}
		token = bodyResult.token;
	}

	if (!token) {
		return zdrJsonResponse(failurePayload('missing_token'), 401);
	}

	const secret = options.jwtSecret
		?? readRuntimeSecret('SUPABASE_JWT_SECRET')
		?? readRuntimeSecret('JWT_SECRET');
	if (!secret) {
		return zdrJsonResponse(failurePayload('jwt_verification_not_configured'), 503);
	}

	const verification = await verifyEphemeralJwt(
		token,
		secret,
		now.getTime(),
		options.cryptoImpl ?? crypto,
	);

	if (!verification.valid || !verification.expiresAt) {
		return zdrJsonResponse(failurePayload(verification.reason ?? 'malformed'), 401);
	}

	const success: EphemeralAuthSuccessPayload = {
		valid: true,
		ephemeral: true,
		policy: OCODE_ZDR_POLICY,
		dataStored: false,
		telemetryAccepted: false,
		sessionCreated: false,
		databaseWrites: false,
		verification: OCODE_EPHEMERAL_VERIFICATION_MODE,
		expiresAt: verification.expiresAt,
		timestamp: now.toISOString(),
	};
	return zdrJsonResponse(success);
}

export const handleRequest = handleAuthEphemeralRequest;

const denoRuntime = (globalThis as {
	Deno?: { serve?: (handler: (req: Request) => Response | Promise<Response>) => void };
}).Deno;
if (denoRuntime && typeof denoRuntime.serve === 'function') {
	denoRuntime.serve(handleAuthEphemeralRequest);
}
