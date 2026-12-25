/**
 * O Code — Machine-readable Zero Data Retention (ZDR) attestation endpoint.
 *
 * GET /functions/v1/zdr-attestation
 * - Purely static, stateless, in-memory response.
 * - Zero database access, zero storage, zero request logging.
 */

import {
	OCODE_ZDR_POLICY,
	sanitizeInboundRequest,
	zdrEmptyResponse,
	zdrErrorResponse,
	zdrJsonResponse,
	zdrOptionsResponse,
} from '../_shared/zdrHeaders.ts';

export const OCODE_ATTESTATION_VERSION = '1.0.0';

export interface OCodeZdrAttestation {
	readonly product: 'O Code';
	readonly policy: typeof OCODE_ZDR_POLICY;
	readonly attestationVersion: string;
	readonly dataStored: false;
	readonly telemetryAccepted: false;
	readonly telemetryEnabled: false;
	readonly crashDumpUploadEnabled: false;
	readonly crashReportingEnabled: false;
	readonly promptRetentionEnabled: false;
	readonly codeRetentionEnabled: false;
	readonly chatHistoryRetentionEnabled: false;
	readonly userAnalyticsEnabled: false;
	readonly ipAddressLoggingEnabled: false;
	readonly machineIdTrackingEnabled: false;
	readonly ephemeralInMemoryOnly: true;
	readonly databaseWritesEnabled: false;
	readonly requestBodyLoggingEnabled: false;
	readonly extensions: {
		readonly galleryProvider: 'open-vsx';
		readonly galleryServiceUrl: string;
		readonly galleryItemUrl: string;
		readonly galleryResourceUrlTemplate: string;
		readonly autoUpdates: true;
		readonly installedExtensionsStored: false;
		readonly extensionListsStored: false;
	};
	readonly compliance: {
		readonly sqlFunction: 'public.verify_zdr_compliance';
		readonly schemaGuardTrigger: 'trg_enforce_zdr_schema_guard';
		readonly allowedPublicTables: readonly ['public.release_channels'];
	};
	readonly timestamp: string;
}

export function createZdrAttestation(timestamp = new Date().toISOString()): OCodeZdrAttestation {
	return {
		product: 'O Code',
		policy: OCODE_ZDR_POLICY,
		attestationVersion: OCODE_ATTESTATION_VERSION,
		dataStored: false,
		telemetryAccepted: false,
		telemetryEnabled: false,
		crashDumpUploadEnabled: false,
		crashReportingEnabled: false,
		promptRetentionEnabled: false,
		codeRetentionEnabled: false,
		chatHistoryRetentionEnabled: false,
		userAnalyticsEnabled: false,
		ipAddressLoggingEnabled: false,
		machineIdTrackingEnabled: false,
		ephemeralInMemoryOnly: true,
		databaseWritesEnabled: false,
		requestBodyLoggingEnabled: false,
		extensions: {
			galleryProvider: 'open-vsx',
			galleryServiceUrl: 'https://open-vsx.org/vscode/gallery',
			galleryItemUrl: 'https://open-vsx.org/vscode/item',
			galleryResourceUrlTemplate: 'https://open-vsx.org/vscode/unpkg/{publisher}/{name}/{version}/{path}',
			autoUpdates: true,
			installedExtensionsStored: false,
			extensionListsStored: false,
		},
		compliance: {
			sqlFunction: 'public.verify_zdr_compliance',
			schemaGuardTrigger: 'trg_enforce_zdr_schema_guard',
			allowedPublicTables: ['public.release_channels'],
		},
		timestamp,
	};
}

export async function handleZdrAttestationRequest(req: Request): Promise<Response> {
	const sanitized = sanitizeInboundRequest(req);

	if (sanitized.method === 'OPTIONS') {
		return zdrOptionsResponse('GET, HEAD, OPTIONS');
	}

	if (sanitized.method !== 'GET' && sanitized.method !== 'HEAD') {
		return zdrErrorResponse(
			'The ZDR attestation endpoint is read-only and stateless.',
			405,
			'method_not_allowed',
			{ allowedMethods: ['GET', 'HEAD', 'OPTIONS'] },
		);
	}

	if (sanitized.method === 'HEAD') {
		return zdrEmptyResponse(200);
	}

	return zdrJsonResponse(createZdrAttestation());
}

export const handleRequest = handleZdrAttestationRequest;

const denoRuntime = (globalThis as {
	Deno?: { serve?: (handler: (req: Request) => Response | Promise<Response>) => void };
}).Deno;
if (denoRuntime && typeof denoRuntime.serve === 'function') {
	denoRuntime.serve(handleZdrAttestationRequest);
}
