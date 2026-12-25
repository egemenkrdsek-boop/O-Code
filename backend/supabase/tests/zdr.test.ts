/**
 * O Code — Strict Zero Data Retention (ZDR) automated test suite.
 *
 * Run with Node 24 type stripping:
 *   /opt/nvm/versions/node/v24.23.0/bin/node --experimental-strip-types --test backend/supabase/tests/zdr.test.ts
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webcrypto } from 'node:crypto';

import {
	buildZdrRequestHeaders,
	getOCodeZdrPolicySummary,
	OCODE_ZDR_HEADERS as CLIENT_ZDR_HEADERS,
	resolveSupabaseEndpoint,
} from '../../../src/vs/platform/ocode/common/ocodeBackend.ts';
import {
	OCODE_ZDR_POLICY,
	OCODE_ZDR_HEADERS,
	createZdrHeaders,
	sanitizeInboundRequest,
	zdrJsonResponse,
} from '../functions/_shared/zdrHeaders.ts';
import { createHealthPayload, handleHealthRequest } from '../functions/health/index.ts';
import { handleUpdatesRequest } from '../functions/updates/index.ts';
import { createZdrAttestation, handleZdrAttestationRequest } from '../functions/zdr-attestation/index.ts';
import { handleAuthEphemeralRequest, verifyEphemeralJwt } from '../functions/auth-ephemeral/index.ts';

const testsDir = dirname(fileURLToPath(import.meta.url));
const supabaseRoot = resolve(testsDir, '..');

function assertZdrHeaders(response: Response): void {
	assert.equal(response.headers.get('X-OCode-ZDR'), 'strict-zero-data-retention');
	assert.equal(response.headers.get('Cache-Control'), 'no-store, no-cache, must-revalidate, private');
	assert.equal(response.headers.get('Pragma'), 'no-cache');
	assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
	assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
}

function listTsFiles(dir: string): string[] {
	const files: string[] = [];
	for (const entry of readdirSync(dir)) {
		const fullPath = join(dir, entry);
		if (statSync(fullPath).isDirectory()) {
			files.push(...listTsFiles(fullPath));
		} else if (entry.endsWith('.ts')) {
			files.push(fullPath);
		}
	}
	return files;
}

// ---------------------------------------------------------------------------
// 1. Shared ZDR header middleware
// ---------------------------------------------------------------------------

test('shared ZDR headers enforce strict policy values', () => {
	assert.equal(OCODE_ZDR_POLICY, 'strict-zero-data-retention');
	assert.equal(OCODE_ZDR_HEADERS['X-OCode-ZDR'], 'strict-zero-data-retention');
	assert.equal(OCODE_ZDR_HEADERS['Cache-Control'], 'no-store, no-cache, must-revalidate, private');
	assert.equal(OCODE_ZDR_HEADERS['Pragma'], 'no-cache');
	assert.equal(OCODE_ZDR_HEADERS['X-Content-Type-Options'], 'nosniff');
	assert.equal(OCODE_ZDR_HEADERS['Referrer-Policy'], 'no-referrer');
});

test('zdrJsonResponse attaches ZDR headers and no-store cache controls', async () => {
	const response = zdrJsonResponse({ policy: 'strict-zero-data-retention', dataStored: false });
	assert.equal(response.status, 200);
	assertZdrHeaders(response);
	assert.equal(response.headers.get('Content-Type'), 'application/json; charset=utf-8');
	assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
	assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null);
	assert.deepEqual(await response.json(), { policy: 'strict-zero-data-retention', dataStored: false });
});

test('createZdrHeaders prevents callers from weakening enforced ZDR headers', () => {
	const headers = createZdrHeaders({
		'X-OCode-ZDR': 'none',
		'Cache-Control': 'public, max-age=3600',
		'Pragma': '',
		'X-Content-Type-Options': 'sniff',
		'Referrer-Policy': 'unsafe-url',
	});
	assert.equal(headers.get('X-OCode-ZDR'), 'strict-zero-data-retention');
	assert.equal(headers.get('Cache-Control'), 'no-store, no-cache, must-revalidate, private');
	assert.equal(headers.get('Pragma'), 'no-cache');
	assert.equal(headers.get('X-Content-Type-Options'), 'nosniff');
	assert.equal(headers.get('Referrer-Policy'), 'no-referrer');
});

test('sanitizeInboundRequest strips fingerprint headers, IPs, user-agent, machine IDs, and unknown query params', () => {
	const request = new Request(
		'https://o-code.supabase.co/functions/v1/updates?platform=win32-x64&version=1.152.0&email=user%40example.com',
		{
			method: 'GET',
			headers: {
				'x-forwarded-for': '203.0.113.42',
				'x-real-ip': '203.0.113.43',
				'user-agent': 'FingerprintUA/1.0',
				'x-machine-id': 'machine-secret-123',
				'x-client-id': 'client-secret-456',
				'x-telemetry-id': 'telemetry-secret-789',
				'cookie': 'session=cookie-secret',
				'authorization': 'Bearer super-secret-token',
				'x-ocode-zdr': 'strict-zero-data-retention',
			},
		},
	);

	const sanitized = sanitizeInboundRequest(request);
	assert.deepEqual(sanitized.query, { platform: 'win32-x64', version: '1.152.0' });
	assert.equal(sanitized.zdrAcknowledged, true);
	assert.equal(sanitized.hasAuthorization, true);
	assert.ok(sanitized.ignoredHeaderNames.includes('x-forwarded-for'));
	assert.ok(sanitized.ignoredHeaderNames.includes('x-real-ip'));
	assert.ok(sanitized.ignoredHeaderNames.includes('user-agent'));
	assert.ok(sanitized.ignoredHeaderNames.includes('x-machine-id'));

	const serialized = JSON.stringify(sanitized);
	for (const forbidden of [
		'203.0.113.42',
		'203.0.113.43',
		'FingerprintUA',
		'machine-secret-123',
		'client-secret-456',
		'telemetry-secret-789',
		'cookie-secret',
		'super-secret-token',
		'user@example.com',
	]) {
		assert.equal(serialized.includes(forbidden), false, `sanitized request leaked ${forbidden}`);
	}
	assert.equal('headers' in sanitized, false);
	assert.equal('body' in sanitized, false);
});

// ---------------------------------------------------------------------------
// 2. Stateless health endpoint
// ---------------------------------------------------------------------------

test('health endpoint returns stateless ZDR health payload', async () => {
	const payload = createHealthPayload('2026-12-25T00:00:00.000Z');
	assert.deepEqual(payload, {
		status: 'ok',
		product: 'O Code',
		policy: 'strict-zero-data-retention',
		dataStored: false,
		telemetryAccepted: false,
		timestamp: '2026-12-25T00:00:00.000Z',
	});

	const response = await handleHealthRequest(new Request('https://o-code.supabase.co/functions/v1/health'));
	assert.equal(response.status, 200);
	assertZdrHeaders(response);

	const body = await response.json();
	assert.equal(body.status, 'ok');
	assert.equal(body.product, 'O Code');
	assert.equal(body.policy, 'strict-zero-data-retention');
	assert.equal(body.dataStored, false);
	assert.equal(body.telemetryAccepted, false);
	assert.equal(typeof body.timestamp, 'string');
	assert.equal(Number.isNaN(Date.parse(body.timestamp)), false);
});

test('health endpoint rejects writes and handles preflight/HEAD statelessly', async () => {
	const postResponse = await handleHealthRequest(new Request('https://o-code.supabase.co/functions/v1/health', { method: 'POST' }));
	assert.equal(postResponse.status, 405);
	assertZdrHeaders(postResponse);
	const postBody = await postResponse.json();
	assert.equal(postBody.dataStored, false);
	assert.equal(postBody.error, 'method_not_allowed');

	const headResponse = await handleHealthRequest(new Request('https://o-code.supabase.co/functions/v1/health', { method: 'HEAD' }));
	assert.equal(headResponse.status, 200);
	assertZdrHeaders(headResponse);
	assert.equal(await headResponse.text(), '');

	const optionsResponse = await handleHealthRequest(new Request('https://o-code.supabase.co/functions/v1/health', { method: 'OPTIONS' }));
	assert.equal(optionsResponse.status, 204);
	assertZdrHeaders(optionsResponse);
	assert.equal(optionsResponse.headers.get('Access-Control-Allow-Origin'), '*');
});

// ---------------------------------------------------------------------------
// 3. ZDR attestation endpoint
// ---------------------------------------------------------------------------

test('ZDR attestation endpoint returns machine-readable guarantees', async () => {
	const response = await handleZdrAttestationRequest(new Request('https://o-code.supabase.co/functions/v1/zdr-attestation'));
	assert.equal(response.status, 200);
	assertZdrHeaders(response);

	const body = await response.json();
	assert.equal(body.product, 'O Code');
	assert.equal(body.policy, 'strict-zero-data-retention');
	assert.equal(body.dataStored, false);
	assert.equal(body.telemetryAccepted, false);
	assert.equal(body.telemetryEnabled, false);
	assert.equal(body.crashDumpUploadEnabled, false);
	assert.equal(body.crashReportingEnabled, false);
	assert.equal(body.promptRetentionEnabled, false);
	assert.equal(body.codeRetentionEnabled, false);
	assert.equal(body.chatHistoryRetentionEnabled, false);
	assert.equal(body.userAnalyticsEnabled, false);
	assert.equal(body.ipAddressLoggingEnabled, false);
	assert.equal(body.machineIdTrackingEnabled, false);
	assert.equal(body.ephemeralInMemoryOnly, true);
	assert.equal(body.databaseWritesEnabled, false);
	assert.equal(body.requestBodyLoggingEnabled, false);
	assert.equal(body.extensions.galleryProvider, 'open-vsx');
	assert.equal(body.extensions.autoUpdates, true);
	assert.equal(body.extensions.installedExtensionsStored, false);
	assert.equal(body.compliance.sqlFunction, 'public.verify_zdr_compliance');
	assert.equal(body.compliance.schemaGuardTrigger, 'trg_enforce_zdr_schema_guard');
	assert.deepEqual(body.compliance.allowedPublicTables, ['public.release_channels']);

	const staticAttestation = createZdrAttestation('2026-12-25T00:00:00.000Z');
	assert.equal(staticAttestation.timestamp, '2026-12-25T00:00:00.000Z');
});

test('ZDR attestation endpoint rejects non-read methods', async () => {
	const response = await handleZdrAttestationRequest(new Request('https://o-code.supabase.co/functions/v1/zdr-attestation', { method: 'POST' }));
	assert.equal(response.status, 405);
	assertZdrHeaders(response);
});

// ---------------------------------------------------------------------------
// 4. Stateless desktop & extension updates endpoint
// ---------------------------------------------------------------------------

const TEST_SHA_256 = 'a'.repeat(64);

const mockRelease = {
	tag_name: 'v1.153.0',
	name: 'O Code 1.153.0',
	html_url: 'https://github.com/egemenkrdsek-boop/O-Code/releases/tag/v1.153.0',
	published_at: '2026-12-20T12:00:00.000Z',
	body: 'Release notes with no user data.',
	assets: [
		{
			name: 'O-Code-1.153.0-win32-x64.exe',
			browser_download_url: 'https://github.com/egemenkrdsek-boop/O-Code/releases/download/v1.153.0/O-Code-1.153.0-win32-x64.exe',
			digest: `sha256:${TEST_SHA_256}`,
		},
		{
			name: 'O-Code-1.153.0-win32-x64.exe.sha256',
			browser_download_url: 'https://github.com/egemenkrdsek-boop/O-Code/releases/download/v1.153.0/O-Code-1.153.0-win32-x64.exe.sha256',
			digest: null,
		},
		{
			name: 'O-Code-1.153.0-darwin-arm64.zip',
			browser_download_url: 'https://github.com/egemenkrdsek-boop/O-Code/releases/download/v1.153.0/O-Code-1.153.0-darwin-arm64.zip',
			digest: `sha256:${'b'.repeat(64)}`,
		},
		{
			name: 'O-Code-1.153.0-darwin-x64.dmg',
			browser_download_url: 'https://github.com/egemenkrdsek-boop/O-Code/releases/download/v1.153.0/O-Code-1.153.0-darwin-x64.dmg',
			digest: `sha256:${'c'.repeat(64)}`,
		},
		{
			name: 'O-Code-1.153.0-linux-x64.tar.gz',
			browser_download_url: 'https://github.com/egemenkrdsek-boop/O-Code/releases/download/v1.153.0/O-Code-1.153.0-linux-x64.tar.gz',
			digest: `sha256:${'d'.repeat(64)}`,
		},
	],
};

function createMockFetch(capturedCalls: Array<{ url: string; init?: RequestInit }>, release: unknown = mockRelease, status = 200): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
		capturedCalls.push({ url, init });
		return new Response(JSON.stringify(release), {
			status,
			headers: { 'Content-Type': 'application/json' },
		});
	}) as typeof fetch;
}

test('updates endpoint returns VS Code-compatible ZDR update manifest and selects assets per platform', async () => {
	const expectedAssets: Record<string, { urlSuffix: string; digestChar: string }> = {
		'win32-x64': { urlSuffix: 'O-Code-1.153.0-win32-x64.exe', digestChar: 'a' },
		'darwin-arm64': { urlSuffix: 'O-Code-1.153.0-darwin-arm64.zip', digestChar: 'b' },
		'darwin-x64': { urlSuffix: 'O-Code-1.153.0-darwin-x64.dmg', digestChar: 'c' },
		'linux-x64': { urlSuffix: 'O-Code-1.153.0-linux-x64.tar.gz', digestChar: 'd' },
	};

	for (const [platform, expected] of Object.entries(expectedAssets)) {
		const calls: Array<{ url: string; init?: RequestInit }> = [];
		const request = new Request(
			`https://o-code.supabase.co/functions/v1/updates?platform=${platform}&version=1.152.0`,
			{
				method: 'GET',
				headers: {
					'x-machine-id': 'should-never-be-forwarded',
					'user-agent': 'ShouldNotReachGitHub/1.0',
					'cookie': 'secret=1',
				},
			},
		);
		const response = await handleUpdatesRequest(request, {
			fetchImpl: createMockFetch(calls),
			now: () => new Date('2026-12-25T00:00:00.000Z'),
		});

		assert.equal(response.status, 200);
		assertZdrHeaders(response);

		assert.equal(calls.length, 1);
		assert.equal(calls[0].url, 'https://api.github.com/repos/egemenkrdsek-boop/O-Code/releases/latest');
		assert.equal(calls[0].init?.method, 'GET');
		const outboundHeaders = new Headers(calls[0].init?.headers);
		assert.equal(outboundHeaders.get('User-Agent'), 'O-Code-ZDR-Update-Service');
		assert.equal(outboundHeaders.get('X-OCode-ZDR'), 'strict-zero-data-retention');
		assert.equal(outboundHeaders.get('x-machine-id'), null);
		assert.equal(outboundHeaders.get('user-agent'), 'O-Code-ZDR-Update-Service');
		assert.equal(outboundHeaders.get('cookie'), null);

		const manifest = await response.json();
		assert.equal(manifest.url, `https://github.com/egemenkrdsek-boop/O-Code/releases/download/v1.153.0/${expected.urlSuffix}`);
		assert.equal(manifest.name, 'O Code 1.153.0');
		assert.equal(manifest.version, '1.153.0');
		assert.equal(manifest.productVersion, '1.153.0');
		assert.equal(manifest.sha256hash, expected.digestChar.repeat(64));
		assert.equal(manifest.zdr, true);
		assert.equal(manifest.platform, platform);
		assert.equal(manifest.updateAvailable, true);
		assert.equal(manifest.timestamp, Date.parse('2026-12-20T12:00:00.000Z'));
	}
});

test('updates endpoint scores O Code Windows and Linux release assets cleanly', async () => {
	const release = {
		tag_name: 'v1.153.0',
		name: 'O Code 1.153.0',
		html_url: 'https://github.com/egemenkrdsek-boop/O-Code/releases/tag/v1.153.0',
		published_at: '2026-12-20T12:00:00.000Z',
		body: 'Release notes with no user data.',
		assets: [
			{
				name: 'SHA256SUMS.txt',
				browser_download_url: 'https://example.invalid/SHA256SUMS.txt',
				digest: null,
			},
			{
				name: 'O-Code-win32-x64-1.153.0.zip',
				browser_download_url: 'https://example.invalid/O-Code-win32-x64-1.153.0.zip',
				digest: `sha256:${'1'.repeat(64)}`,
			},
			{
				name: 'OCodeSetup-x64-1.153.0.exe',
				browser_download_url: 'https://example.invalid/OCodeSetup-x64-1.153.0.exe',
				digest: `sha256:${'3'.repeat(64)}`,
			},
			{
				name: 'OCodeUserSetup-x64-1.153.0.exe',
				browser_download_url: 'https://example.invalid/OCodeUserSetup-x64-1.153.0.exe',
				digest: `sha256:${'2'.repeat(64)}`,
			},
			{
				name: 'O-Code-1.153.0-x64.AppImage',
				browser_download_url: 'https://example.invalid/O-Code-1.153.0-x64.AppImage',
				digest: `sha256:${'4'.repeat(64)}`,
			},
			{
				name: 'o-code-linux-x64-1.153.0.tar.gz',
				browser_download_url: 'https://example.invalid/o-code-linux-x64-1.153.0.tar.gz',
				digest: `sha256:${'5'.repeat(64)}`,
			},
			{
				name: 'ocode_1.153.0-1700000000_amd64.deb',
				browser_download_url: 'https://example.invalid/ocode_1.153.0-1700000000_amd64.deb',
				digest: `sha256:${'6'.repeat(64)}`,
			},
			{
				name: 'ocode-1.153.0-1700000000.x86_64.rpm',
				browser_download_url: 'https://example.invalid/ocode-1.153.0-1700000000.x86_64.rpm',
				digest: `sha256:${'7'.repeat(64)}`,
			},
		],
	};

	const selected: Record<string, { url: string; sha256hash: string; updateAvailable: boolean }> = {};
	for (const platform of ['win32-x64', 'linux-x64', 'darwin-arm64'] as const) {
		const response = await handleUpdatesRequest(
			new Request(`https://o-code.supabase.co/functions/v1/updates?platform=${platform}&version=1.152.0`),
			{ fetchImpl: createMockFetch([], release), now: () => new Date('2026-12-25T00:00:00.000Z') },
		);
		assert.equal(response.status, 200);
		const manifest = await response.json();
		selected[platform] = { url: manifest.url, sha256hash: manifest.sha256hash, updateAvailable: manifest.updateAvailable };
	}

	assert.deepStrictEqual(selected, {
		'win32-x64': {
			url: 'https://example.invalid/OCodeUserSetup-x64-1.153.0.exe',
			sha256hash: '2'.repeat(64),
			updateAvailable: true,
		},
		'linux-x64': {
			url: 'https://example.invalid/O-Code-1.153.0-x64.AppImage',
			sha256hash: '4'.repeat(64),
			updateAvailable: true,
		},
		'darwin-arm64': {
			url: release.html_url,
			sha256hash: '',
			updateAvailable: true,
		},
	});
});

test('updates endpoint recognizes Linux distro packages when AppImage and tarball are absent', async () => {
	const release = {
		tag_name: 'v1.153.0',
		name: 'O Code 1.153.0',
		html_url: 'https://github.com/egemenkrdsek-boop/O-Code/releases/tag/v1.153.0',
		published_at: '2026-12-20T12:00:00.000Z',
		body: 'Release notes with no user data.',
		assets: [
			{
				name: 'ocode_1.153.0-1700000000_amd64.deb',
				browser_download_url: 'https://example.invalid/ocode_1.153.0-1700000000_amd64.deb',
				digest: `sha256:${'6'.repeat(64)}`,
			},
			{
				name: 'ocode-1.153.0-1700000000.x86_64.rpm',
				browser_download_url: 'https://example.invalid/ocode-1.153.0-1700000000.x86_64.rpm',
				digest: `sha256:${'7'.repeat(64)}`,
			},
		],
	};

	const response = await handleUpdatesRequest(
		new Request('https://o-code.supabase.co/functions/v1/updates?platform=linux-x64&version=1.152.0'),
		{ fetchImpl: createMockFetch([], release), now: () => new Date('2026-12-25T00:00:00.000Z') },
	);
	assert.equal(response.status, 200);
	const manifest = await response.json();
	assert.deepStrictEqual(
		{ url: manifest.url, sha256hash: manifest.sha256hash },
		{ url: 'https://example.invalid/ocode_1.153.0-1700000000_amd64.deb', sha256hash: '6'.repeat(64) },
	);
});

test('updates endpoint falls back cleanly when GitHub has no release or is unreachable', async () => {
	const calls: Array<{ url: string; init?: RequestInit }> = [];
	const response = await handleUpdatesRequest(
		new Request('https://o-code.supabase.co/functions/v1/updates?platform=linux-x64&version=1.152.0'),
		{
			fetchImpl: createMockFetch(calls, { message: 'Not Found' }, 404),
			now: () => new Date('2026-12-25T00:00:00.000Z'),
		},
	);
	assert.equal(response.status, 200);
	assertZdrHeaders(response);
	const manifest = await response.json();
	assert.equal(manifest.url, 'https://github.com/egemenkrdsek-boop/O-Code/releases');
	assert.equal(manifest.name, '1.152.0');
	assert.equal(manifest.version, '1.152.0');
	assert.equal(manifest.productVersion, '1.152.0');
	assert.equal(manifest.sha256hash, '');
	assert.equal(manifest.zdr, true);
	assert.equal(manifest.updateAvailable, false);
});

test('updates endpoint validates platform/version and rejects non-read methods', async () => {
	const badPlatform = await handleUpdatesRequest(
		new Request('https://o-code.supabase.co/functions/v1/updates?platform=plan9-mips&version=1.152.0'),
		{ fetchImpl: createMockFetch([]) },
	);
	assert.equal(badPlatform.status, 400);
	assertZdrHeaders(badPlatform);
	const badPlatformBody = await badPlatform.json();
	assert.equal(badPlatformBody.error, 'unsupported_platform');
	assert.deepEqual(badPlatformBody.supportedPlatforms, ['win32-x64', 'darwin-arm64', 'darwin-x64', 'linux-x64']);

	const badVersion = await handleUpdatesRequest(
		new Request('https://o-code.supabase.co/functions/v1/updates?platform=linux-x64&version=invalid%20version!!'),
		{ fetchImpl: createMockFetch([]) },
	);
	assert.equal(badVersion.status, 400);
	assertZdrHeaders(badVersion);
	assert.equal((await badVersion.json()).error, 'invalid_version');

	const badMethod = await handleUpdatesRequest(
		new Request('https://o-code.supabase.co/functions/v1/updates', { method: 'POST', body: '{}' }),
		{ fetchImpl: createMockFetch([]) },
	);
	assert.equal(badMethod.status, 405);
	assertZdrHeaders(badMethod);
});

test('updates/extensions-policy confirms Open VSX gallery and auto-updates without storing extension lists', async () => {
	const calls: Array<{ url: string; init?: RequestInit }> = [];
	const response = await handleUpdatesRequest(
		new Request('https://o-code.supabase.co/functions/v1/updates/extensions-policy'),
		{ fetchImpl: createMockFetch(calls), now: () => new Date('2026-12-25T00:00:00.000Z') },
	);
	assert.equal(response.status, 200);
	assertZdrHeaders(response);
	assert.equal(calls.length, 0, 'extensions policy must not call external APIs');

	const policy = await response.json();
	assert.equal(policy.product, 'O Code');
	assert.equal(policy.policy, 'strict-zero-data-retention');
	assert.equal(policy.zdr, true);
	assert.equal(policy.dataStored, false);
	assert.equal(policy.telemetryAccepted, false);
	assert.equal(policy.autoUpdates, true);
	assert.equal(policy.extensionsGallery.provider, 'open-vsx');
	assert.equal(policy.extensionsGallery.serviceUrl, 'https://open-vsx.org/vscode/gallery');
	assert.equal(policy.extensionsGallery.itemUrl, 'https://open-vsx.org/vscode/item');
	assert.equal(policy.extensionsGallery.autoUpdates, true);
	assert.equal(policy.extensionsGallery.installedExtensionsStored, false);
	assert.equal(policy.extensionsGallery.extensionListsStored, false);
	assert.equal(policy.timestamp, '2026-12-25T00:00:00.000Z');
});

// ---------------------------------------------------------------------------
// 5. Ephemeral stateless auth verification
// ---------------------------------------------------------------------------

const TEST_JWT_SECRET = 'unit-test-only-ephemeral-jwt-secret-not-production';
const TEST_NOW = new Date('2026-12-25T00:00:00.000Z');

function base64UrlEncode(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function signTestJwt(
	payload: Record<string, unknown>,
	secret: string,
	headerOverride: Record<string, unknown> = { alg: 'HS256', typ: 'JWT' },
): Promise<string> {
	const encoder = new TextEncoder();
	const header = base64UrlEncode(encoder.encode(JSON.stringify(headerOverride)));
	const body = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
	const key = await webcrypto.subtle.importKey(
		'raw',
		encoder.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign'],
	);
	const signature = await webcrypto.subtle.sign('HMAC', key, encoder.encode(`${header}.${body}`));
	return `${header}.${body}.${base64UrlEncode(new Uint8Array(signature))}`;
}

test('auth-ephemeral verifies valid short-lived JWT in memory with zero storage or PII echo', async () => {
	const nowSeconds = Math.floor(TEST_NOW.getTime() / 1000);
	const token = await signTestJwt(
		{
			sub: 'ephemeral-test-subject',
			email: 'user@example.com',
			role: 'ephemeral',
			exp: nowSeconds + 300,
			iat: nowSeconds,
		},
		TEST_JWT_SECRET,
	);

	const response = await handleAuthEphemeralRequest(
		new Request('https://o-code.supabase.co/functions/v1/auth-ephemeral', {
			method: 'GET',
			headers: {
				'authorization': `Bearer ${token}`,
				'x-forwarded-for': '198.51.100.10',
				'user-agent': 'FingerprintUA/2.0',
				'x-machine-id': 'machine-abc',
			},
		}),
		{ jwtSecret: TEST_JWT_SECRET, now: () => TEST_NOW },
	);

	assert.equal(response.status, 200);
	assertZdrHeaders(response);
	const body = await response.json();
	assert.equal(body.valid, true);
	assert.equal(body.ephemeral, true);
	assert.equal(body.policy, 'strict-zero-data-retention');
	assert.equal(body.dataStored, false);
	assert.equal(body.telemetryAccepted, false);
	assert.equal(body.sessionCreated, false);
	assert.equal(body.databaseWrites, false);
	assert.equal(body.verification, 'webcrypto-hs256-in-memory');
	assert.equal(body.expiresAt, new Date((nowSeconds + 300) * 1000).toISOString());
	assert.equal(body.timestamp, TEST_NOW.toISOString());

	const serialized = JSON.stringify(body);
	assert.equal(serialized.includes(token), false);
	assert.equal(serialized.includes('user@example.com'), false);
	assert.equal(serialized.includes('ephemeral-test-subject'), false);
	assert.equal(serialized.includes('198.51.100.10'), false);
});

test('auth-ephemeral accepts POST body token without logging or storing it', async () => {
	const nowSeconds = Math.floor(TEST_NOW.getTime() / 1000);
	const token = await signTestJwt({ exp: nowSeconds + 120 }, TEST_JWT_SECRET);
	const response = await handleAuthEphemeralRequest(
		new Request('https://o-code.supabase.co/functions/v1/auth-ephemeral', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ token }),
		}),
		{ jwtSecret: TEST_JWT_SECRET, now: () => TEST_NOW },
	);
	assert.equal(response.status, 200);
	assertZdrHeaders(response);
	const body = await response.json();
	assert.equal(body.valid, true);
	assert.equal(body.dataStored, false);
	assert.equal(body.sessionCreated, false);
});

test('auth-ephemeral rejects expired, forged, malformed, and missing tokens', async () => {
	const nowSeconds = Math.floor(TEST_NOW.getTime() / 1000);

	const expiredToken = await signTestJwt({ exp: nowSeconds - 1 }, TEST_JWT_SECRET);
	const expiredResponse = await handleAuthEphemeralRequest(
		new Request('https://o-code.supabase.co/functions/v1/auth-ephemeral', {
			method: 'GET',
			headers: { authorization: `Bearer ${expiredToken}` },
		}),
		{ jwtSecret: TEST_JWT_SECRET, now: () => TEST_NOW },
	);
	assert.equal(expiredResponse.status, 401);
	assertZdrHeaders(expiredResponse);
	const expiredBody = await expiredResponse.json();
	assert.equal(expiredBody.valid, false);
	assert.equal(expiredBody.error, 'expired');
	assert.equal(expiredBody.dataStored, false);

	const forgedToken = await signTestJwt({ exp: nowSeconds + 300 }, 'different-secret');
	const forgedResponse = await handleAuthEphemeralRequest(
		new Request('https://o-code.supabase.co/functions/v1/auth-ephemeral', {
			method: 'GET',
			headers: { authorization: `Bearer ${forgedToken}` },
		}),
		{ jwtSecret: TEST_JWT_SECRET, now: () => TEST_NOW },
	);
	assert.equal(forgedResponse.status, 401);
	assertZdrHeaders(forgedResponse);
	assert.equal((await forgedResponse.json()).error, 'invalid_signature');

	const missingTokenResponse = await handleAuthEphemeralRequest(
		new Request('https://o-code.supabase.co/functions/v1/auth-ephemeral', { method: 'GET' }),
		{ jwtSecret: TEST_JWT_SECRET, now: () => TEST_NOW },
	);
	assert.equal(missingTokenResponse.status, 401);
	assertZdrHeaders(missingTokenResponse);
	assert.equal((await missingTokenResponse.json()).error, 'missing_token');

	const malformedResponse = await handleAuthEphemeralRequest(
		new Request('https://o-code.supabase.co/functions/v1/auth-ephemeral', {
			method: 'GET',
			headers: { authorization: 'Bearer not.a.jwt.at.all' },
		}),
		{ jwtSecret: TEST_JWT_SECRET, now: () => TEST_NOW },
	);
	assert.equal(malformedResponse.status, 401);
	assertZdrHeaders(malformedResponse);
	assert.equal((await malformedResponse.json()).valid, false);

	const unsupportedAlgToken = await signTestJwt(
		{ exp: nowSeconds + 300 },
		TEST_JWT_SECRET,
		{ alg: 'HS512', typ: 'JWT' },
	);
	const unsupportedResponse = await handleAuthEphemeralRequest(
		new Request('https://o-code.supabase.co/functions/v1/auth-ephemeral', {
			method: 'GET',
			headers: { authorization: `Bearer ${unsupportedAlgToken}` },
		}),
		{ jwtSecret: TEST_JWT_SECRET, now: () => TEST_NOW },
	);
	assert.equal(unsupportedResponse.status, 401);
	assert.equal((await unsupportedResponse.json()).error, 'unsupported_algorithm');

	const noExpToken = await signTestJwt({ role: 'ephemeral' }, TEST_JWT_SECRET);
	const noExpVerification = await verifyEphemeralJwt(noExpToken, TEST_JWT_SECRET, TEST_NOW.getTime(), webcrypto as unknown as Crypto);
	assert.equal(noExpVerification.valid, false);
	assert.equal(noExpVerification.reason, 'missing_expiration');

	const noSecretResponse = await handleAuthEphemeralRequest(
		new Request('https://o-code.supabase.co/functions/v1/auth-ephemeral', {
			method: 'GET',
			headers: { authorization: `Bearer ${expiredToken}` },
		}),
		{ jwtSecret: '', now: () => TEST_NOW },
	);
	// If the environment has no SUPABASE_JWT_SECRET/JWT_SECRET configured, this is 503.
	if (process.env['SUPABASE_JWT_SECRET'] === undefined && process.env['JWT_SECRET'] === undefined) {
		assert.equal(noSecretResponse.status, 503);
		assertZdrHeaders(noSecretResponse);
		assert.equal((await noSecretResponse.json()).error, 'jwt_verification_not_configured');
	}
});

test('auth-ephemeral rejects oversized or invalid bodies and unsupported methods', async () => {
	const oversized = await handleAuthEphemeralRequest(
		new Request('https://o-code.supabase.co/functions/v1/auth-ephemeral', {
			method: 'POST',
			body: 'x'.repeat(5000),
		}),
		{ jwtSecret: TEST_JWT_SECRET, now: () => TEST_NOW },
	);
	assert.equal(oversized.status, 413);
	assertZdrHeaders(oversized);

	const invalidJson = await handleAuthEphemeralRequest(
		new Request('https://o-code.supabase.co/functions/v1/auth-ephemeral', {
			method: 'POST',
			body: '{invalid',
		}),
		{ jwtSecret: TEST_JWT_SECRET, now: () => TEST_NOW },
	);
	assert.equal(invalidJson.status, 400);
	assertZdrHeaders(invalidJson);

	const badMethod = await handleAuthEphemeralRequest(
		new Request('https://o-code.supabase.co/functions/v1/auth-ephemeral', { method: 'DELETE' }),
		{ jwtSecret: TEST_JWT_SECRET, now: () => TEST_NOW },
	);
	assert.equal(badMethod.status, 405);
	assertZdrHeaders(badMethod);
});

// ---------------------------------------------------------------------------
// 6. SQL migration & config.toml Zero Data Retention verification
// ---------------------------------------------------------------------------

test('SQL migration enforces Zero Data Retention and allows only public.release_channels', () => {
	const sql = readFileSync(join(supabaseRoot, 'migrations', '0001_zero_data_retention.sql'), 'utf8');

	// Only one table may ever be created, and it must be public.release_channels.
	const createTableMatches = [...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z0-9_."]+)/gi)];
	assert.equal(createTableMatches.length, 1, 'migration must create exactly one table');
	assert.equal(createTableMatches[0][1].toLowerCase(), 'public.release_channels');

	// Extract table definition and verify no forbidden user/PII columns exist.
	const tableBlockMatch = /create\s+table\s+(?:if\s+not\s+exists\s+)?public\.release_channels\s*\(([\s\S]*?)\);/i.exec(sql);
	assert.ok(tableBlockMatch, 'release_channels table definition must exist');
	const tableBlock = tableBlockMatch[1];
	for (const forbiddenColumn of ['email', 'user_id', 'machine_id', 'device_id', 'ip_address', 'prompt', 'chat_history', 'telemetry', 'session_id']) {
		assert.equal(new RegExp(`\\b${forbiddenColumn}\\b`, 'i').test(tableBlock), false, `forbidden column ${forbiddenColumn} found in release_channels`);
	}
	for (const requiredColumn of ['platform', 'version', 'download_url', 'sha256hash']) {
		assert.equal(new RegExp(`\\b${requiredColumn}\\b`, 'i').test(tableBlock), true, `required public release column ${requiredColumn} missing`);
	}

	// No rows are inserted by migrations.
	assert.equal(/\binsert\s+into\b/i.test(sql), false, 'ZDR migration must not insert user data');

	// Row-Level Security and grants.
	assert.match(sql, /alter\s+table\s+public\.release_channels\s+enable\s+row\s+level\s+security/i);
	assert.match(sql, /alter\s+table\s+public\.release_channels\s+force\s+row\s+level\s+security/i);
	assert.match(sql, /grant\s+select\s+on\s+table\s+public\.release_channels\s+to\s+anon,\s*authenticated/i);
	assert.match(sql, /revoke\s+all\s+on\s+table\s+public\.release_channels\s+from\s+public,\s*anon,\s*authenticated/i);
	assert.match(sql, /create\s+policy\s+"release_channels_public_read"[\s\S]*?for\s+select/i);
	assert.match(sql, /create\s+policy\s+"release_channels_deny_insert"[\s\S]*?for\s+insert/i);
	assert.match(sql, /create\s+policy\s+"release_channels_deny_update"[\s\S]*?for\s+update/i);
	assert.match(sql, /create\s+policy\s+"release_channels_deny_delete"[\s\S]*?for\s+delete/i);

	// Compliance function + expected JSONB keys.
	assert.match(sql, /create\s+or\s+replace\s+function\s+public\.verify_zdr_compliance\s*\(\s*\)\s*returns\s+jsonb/i);
	for (const key of ['policy', 'user_data_tables_count', 'telemetry_tables_count', 'pii_columns_detected', 'compliant']) {
		assert.ok(sql.includes(`'${key}'`), `verify_zdr_compliance missing key ${key}`);
	}
	assert.ok(sql.includes("'strict-zero-data-retention'"));
	assert.match(sql, /grant\s+execute\s+on\s+function\s+public\.verify_zdr_compliance\s*\(\s*\)\s+to\s+anon,\s*authenticated,\s*service_role/i);

	// Event trigger schema guardrail.
	assert.match(sql, /create\s+or\s+replace\s+function\s+public\.enforce_zdr_schema_guard\s*\(\s*\)\s*returns\s+event_trigger/i);
	assert.match(sql, /create\s+event\s+trigger\s+trg_enforce_zdr_schema_guard/i);
	assert.match(sql, /execute\s+function\s+public\.enforce_zdr_schema_guard\s*\(\s*\)/i);

	// Balanced dollar-quote blocks and transaction wrapper.
	const dollarQuotes = sql.match(/\$\$/g) ?? [];
	assert.equal(dollarQuotes.length % 2, 0, 'unbalanced $$ delimiters in SQL migration');
	assert.equal(dollarQuotes.length, 4, 'expected two PL/pgSQL function blocks');
	assert.match(sql, /^\s*begin;/im);
	assert.match(sql, /\bcommit;\s*$/im);
});

test('config.toml disables analytics/storage/auth retention and configures per-function verify_jwt', () => {
	const toml = readFileSync(join(supabaseRoot, 'config.toml'), 'utf8');
	assert.match(toml, /project_id\s*=\s*"o-code-zdr"/);
	assert.match(toml, /\[analytics\][\s\S]*?enabled\s*=\s*false/);
	assert.match(toml, /\[storage\][\s\S]*?enabled\s*=\s*false/);
	assert.match(toml, /\[realtime\][\s\S]*?enabled\s*=\s*false/);
	assert.match(toml, /\[auth\][\s\S]*?enabled\s*=\s*false/);
	assert.match(toml, /policy\s*=\s*"oneshot"/);

	for (const publicFunction of ['health', 'updates', 'zdr-attestation']) {
		const section = new RegExp(`\\[functions\\.${publicFunction}\\]([\\s\\S]*?)(?:\\n\\[|$)`).exec(toml);
		assert.ok(section, `missing [functions.${publicFunction}] section`);
		assert.match(section[1], /verify_jwt\s*=\s*false/);
	}

	const authSection = /\[functions\.auth-ephemeral\]([\s\S]*?)(?:\n\[|$)/.exec(toml);
	assert.ok(authSection, 'missing [functions.auth-ephemeral] section');
	assert.match(authSection[1], /verify_jwt\s*=\s*true/);
});

// ---------------------------------------------------------------------------
// 7. Static zero-logging / zero-database-write audit of Edge Functions
// ---------------------------------------------------------------------------

test('Edge Functions contain no console logging and no database/storage writes', () => {
	const functionFiles = listTsFiles(join(supabaseRoot, 'functions'));
	assert.ok(functionFiles.length >= 5, 'expected shared module and four Edge Functions');
	for (const file of functionFiles) {
		const source = readFileSync(file, 'utf8');
		assert.equal(/\bconsole\.(log|info|debug|warn|error|trace)\b/.test(source), false, `console logging found in ${file}`);
		assert.equal(/\bcreateClient\b/.test(source), false, `Supabase DB client found in ${file}`);
		assert.equal(/\b(supabase\.from|\.insert\s*\(|\.upsert\s*\(|\.delete\s*\(|\.update\s*\()/.test(source), false, `database write found in ${file}`);
	}
});

// ---------------------------------------------------------------------------
// 8. O Code desktop client helpers (browser-safe common module)
// ---------------------------------------------------------------------------

test('O Code client ZDR headers guarantee strict policy, DNT, and Sec-GPC', () => {
	assert.equal(CLIENT_ZDR_HEADERS['X-OCode-ZDR'], 'strict-zero-data-retention');
	assert.equal(CLIENT_ZDR_HEADERS['DNT'], '1');
	assert.equal(CLIENT_ZDR_HEADERS['Sec-GPC'], '1');
	assert.equal(CLIENT_ZDR_HEADERS['Cache-Control'], 'no-store, no-cache, must-revalidate, private');

	const headers = buildZdrRequestHeaders({
		'apikey': 'public-anon-key',
		'x-machine-id': 'machine-secret',
		'X-Telemetry-Id': 'telemetry-secret',
		'x-client-id': 'client-secret',
		'x-session-id': 'session-secret',
		'x-device-id': 'device-secret',
		'Cookie': 'session=abc',
		'User-Agent': 'FingerprintUA',
		'X-Forwarded-For': '203.0.113.9',
		'x-ocode-zdr': 'off',
		'DNT': '0',
		'Sec-GPC': '0',
	});

	assert.equal(headers['X-OCode-ZDR'], 'strict-zero-data-retention');
	assert.equal(headers['DNT'], '1');
	assert.equal(headers['Sec-GPC'], '1');
	assert.equal(headers['apikey'], 'public-anon-key');

	const serialized = JSON.stringify(headers);
	for (const forbidden of ['machine-secret', 'telemetry-secret', 'client-secret', 'session-secret', 'device-secret', 'session=abc', 'FingerprintUA', '203.0.113.9']) {
		assert.equal(serialized.includes(forbidden), false, `client header builder leaked ${forbidden}`);
	}
});

test('O Code ZDR policy summary reports enforced zero-retention guarantees', () => {
	const summary = getOCodeZdrPolicySummary();
	assert.equal(summary.policy, 'strict-zero-data-retention');
	assert.equal(summary.telemetryEnabled, false);
	assert.equal(summary.crashReportingEnabled, false);
	assert.equal(summary.crashDumpUploadEnabled, false);
	assert.equal(summary.promptRetentionEnabled, false);
	assert.equal(summary.codeRetentionEnabled, false);
	assert.equal(summary.userAnalyticsEnabled, false);
	assert.equal(summary.backendMode, 'stateless-zero-retention');
	assert.equal(summary.extensionsGallery, 'open-vsx');
	assert.equal(summary.extensionAutoUpdates, true);
});

test('resolveSupabaseEndpoint normalizes valid URLs and rejects unsafe configurations', () => {
	assert.equal(resolveSupabaseEndpoint('', 'health'), undefined);
	assert.equal(resolveSupabaseEndpoint('   ', 'health'), undefined);
	assert.equal(resolveSupabaseEndpoint('not-a-url', 'health'), undefined);
	assert.equal(resolveSupabaseEndpoint('http://example.com', 'health'), undefined);
	assert.equal(resolveSupabaseEndpoint('https://user:pass@example.supabase.co', 'health'), undefined);
	assert.equal(resolveSupabaseEndpoint('https://example.supabase.co?foo=bar', 'health'), undefined);
	assert.equal(resolveSupabaseEndpoint('https://example.supabase.co#frag', 'health'), undefined);

	assert.equal(
		resolveSupabaseEndpoint('https://demo.supabase.co/', 'health'),
		'https://demo.supabase.co/functions/v1/health',
	);
	assert.equal(
		resolveSupabaseEndpoint('https://demo.supabase.co', '/updates?platform=win32-x64'),
		undefined,
	);
	assert.equal(
		resolveSupabaseEndpoint('https://demo.supabase.co/functions/v1', 'zdr-attestation'),
		'https://demo.supabase.co/functions/v1/zdr-attestation',
	);
	assert.equal(
		resolveSupabaseEndpoint('http://localhost:54321', 'health'),
		'http://localhost:54321/functions/v1/health',
	);
	assert.equal(
		resolveSupabaseEndpoint('https://demo.supabase.co/', '../evil'),
		undefined,
	);
});
