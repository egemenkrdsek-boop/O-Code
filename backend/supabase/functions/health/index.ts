/**
 * O Code — Stateless Zero Data Retention health endpoint.
 *
 * GET /functions/v1/health
 * - Does not touch the database, storage, or logs.
 * - Never reads or retains IP addresses, User-Agent, machine IDs, or cookies.
 * - Returns a machine-readable health payload confirming strict ZDR mode.
 */

import {
	OCODE_ZDR_POLICY,
	sanitizeInboundRequest,
	zdrEmptyResponse,
	zdrErrorResponse,
	zdrJsonResponse,
	zdrOptionsResponse,
} from '../_shared/zdrHeaders.ts';

export const OCODE_HEALTH_PRODUCT = 'O Code';

export interface OCodeHealthPayload {
	readonly status: 'ok';
	readonly product: string;
	readonly policy: typeof OCODE_ZDR_POLICY;
	readonly dataStored: false;
	readonly telemetryAccepted: false;
	readonly timestamp: string;
}

export function createHealthPayload(timestamp = new Date().toISOString()): OCodeHealthPayload {
	return {
		status: 'ok',
		product: OCODE_HEALTH_PRODUCT,
		policy: OCODE_ZDR_POLICY,
		dataStored: false,
		telemetryAccepted: false,
		timestamp,
	};
}

export async function handleHealthRequest(req: Request): Promise<Response> {
	const sanitized = sanitizeInboundRequest(req);

	if (sanitized.method === 'OPTIONS') {
		return zdrOptionsResponse('GET, HEAD, OPTIONS');
	}

	if (sanitized.method !== 'GET' && sanitized.method !== 'HEAD') {
		return zdrErrorResponse(
			'The health endpoint is read-only and stateless.',
			405,
			'method_not_allowed',
			{ allowedMethods: ['GET', 'HEAD', 'OPTIONS'] },
		);
	}

	if (sanitized.method === 'HEAD') {
		return zdrEmptyResponse(200);
	}

	return zdrJsonResponse(createHealthPayload());
}

export const handleRequest = handleHealthRequest;

const denoRuntime = (globalThis as {
	Deno?: { serve?: (handler: (req: Request) => Response | Promise<Response>) => void };
}).Deno;
if (denoRuntime && typeof denoRuntime.serve === 'function') {
	denoRuntime.serve(handleHealthRequest);
}
