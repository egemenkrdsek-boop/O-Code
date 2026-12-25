/**
 * O Code — Stateless Zero Data Retention desktop & extension update endpoint.
 *
 * Routes:
 *   GET /functions/v1/updates?platform=win32-x64|darwin-arm64|darwin-x64|linux-x64&version=1.152.0
 *     -> VS Code-compatible update manifest JSON.
 *
 *   GET /functions/v1/updates/extensions-policy
 *     -> Open VSX gallery + automatic extension update policy JSON.
 *
 * Guarantees:
 *   - Reads the public GitHub Releases API for `egemenkrdsek-boop/O-Code` in memory.
 *   - ZERO database writes, ZERO client tracking, ZERO IP/UA/machine-ID logging.
 *   - Never forwards any inbound headers to GitHub.
 */

import {
	OCODE_ZDR_POLICY,
	sanitizeInboundRequest,
	zdrEmptyResponse,
	zdrErrorResponse,
	zdrJsonResponse,
	zdrOptionsResponse,
} from '../_shared/zdrHeaders.ts';

export const OCODE_REPOSITORY = 'egemenkrdsek-boop/O-Code';
export const OCODE_GITHUB_RELEASES_API = `https://api.github.com/repos/${OCODE_REPOSITORY}/releases/latest`;
export const OCODE_RELEASES_URL = `https://github.com/${OCODE_REPOSITORY}/releases`;
export const OCODE_FALLBACK_PRODUCT_VERSION = '1.152.0';

export const OCODE_SUPPORTED_PLATFORMS = Object.freeze([
	'win32-x64',
	'darwin-arm64',
	'darwin-x64',
	'linux-x64',
] as const);

export type OCodeUpdatePlatform = (typeof OCODE_SUPPORTED_PLATFORMS)[number];

export interface OCodeUpdateManifest {
	readonly url: string;
	readonly name: string;
	readonly version: string;
	readonly productVersion: string;
	readonly sha256hash: string;
	readonly zdr: true;
	readonly platform: OCodeUpdatePlatform;
	readonly updateAvailable: boolean;
	readonly releaseNotesUrl: string;
	readonly timestamp: number;
}

export interface OCodeExtensionsPolicyPayload {
	readonly product: 'O Code';
	readonly policy: typeof OCODE_ZDR_POLICY;
	readonly zdr: true;
	readonly dataStored: false;
	readonly telemetryAccepted: false;
	readonly autoUpdates: true;
	readonly extensionsGallery: {
		readonly provider: 'open-vsx';
		readonly serviceUrl: string;
		readonly itemUrl: string;
		readonly resourceUrlTemplate: string;
		readonly autoUpdates: true;
		readonly installedExtensionsStored: false;
		readonly extensionListsStored: false;
	};
	readonly timestamp: string;
}

interface GitHubReleaseAsset {
	readonly name?: string;
	readonly browser_download_url?: string;
	readonly size?: number;
	readonly digest?: string | null;
}

interface GitHubRelease {
	readonly tag_name?: string;
	readonly name?: string;
	readonly html_url?: string;
	readonly body?: string;
	readonly published_at?: string;
	readonly draft?: boolean;
	readonly prerelease?: boolean;
	readonly assets?: readonly GitHubReleaseAsset[];
}

export interface UpdatesHandlerOptions {
	readonly fetchImpl?: typeof fetch;
	readonly now?: () => Date;
}

const IGNORED_ASSET_PATTERN = /(\.sha256(\.txt)?$|\.sha512(\.txt)?$|(?:^|[-_.])sha256sums?\.txt$|\.blockmap$|\.ya?ml$|\.json$|\.sig$|\.asc$)/i;
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGitHubRelease(value: unknown): value is GitHubRelease {
	if (!isRecord(value)) {
		return false;
	}
	return typeof value['tag_name'] === 'string'
		|| typeof value['name'] === 'string'
		|| Array.isArray(value['assets']);
}

function isSupportedPlatform(value: string): value is OCodeUpdatePlatform {
	return (OCODE_SUPPORTED_PLATFORMS as readonly string[]).includes(value);
}

function normalizeVersion(raw: string | undefined): string {
	if (!raw) {
		return '';
	}
	const trimmed = raw.trim().replace(/^[vV](?=\d)/, '');
	return VERSION_PATTERN.test(trimmed) ? trimmed : '';
}

function compareVersions(a: string, b: string): number {
	const [aCore, aPre] = a.split('-', 2);
	const [bCore, bPre] = b.split('-', 2);
	const aParts = aCore.split('.').map(part => Number.parseInt(part, 10));
	const bParts = bCore.split('.').map(part => Number.parseInt(part, 10));
	const length = Math.max(aParts.length, bParts.length);
	for (let i = 0; i < length; i++) {
		const aValue = Number.isNaN(aParts[i] ?? 0) ? 0 : (aParts[i] ?? 0);
		const bValue = Number.isNaN(bParts[i] ?? 0) ? 0 : (bParts[i] ?? 0);
		if (aValue !== bValue) {
			return aValue > bValue ? 1 : -1;
		}
	}
	if (aPre && !bPre) {
		return -1;
	}
	if (!aPre && bPre) {
		return 1;
	}
	if (aPre && bPre && aPre !== bPre) {
		return aPre > bPre ? 1 : -1;
	}
	return 0;
}

function scoreAsset(name: string, platform: OCodeUpdatePlatform): number {
	if (IGNORED_ASSET_PATTERN.test(name)) {
		return -1;
	}
	const lower = name.toLowerCase();
	let score = 0;

	if (platform === 'win32-x64') {
		// Never select non-Windows packages for the Windows update manifest.
		if (/\.(deb|rpm|appimage|dmg|pkg|tar\.gz|tgz)$/i.test(lower) || lower.includes('linux') || lower.includes('darwin') || lower.includes('macos')) {
			return -1;
		}
		if (lower.includes('arm64') || lower.includes('aarch64')) {
			return -1;
		}
		if (lower.includes('win32') || lower.includes('win64') || lower.includes('windows') || lower.includes('win-')) {
			score += 4;
		}
		if (lower.includes('x64') || lower.includes('amd64') || lower.includes('x86_64')) {
			score += 2;
		}
		// Prefer the per-user Inno Setup installer (the standard Windows update artifact),
		// then the system installer, then the portable ZIP.
		if (lower.includes('usersetup')) {
			score += 6;
		} else if (lower.includes('setup') || lower.includes('installer')) {
			score += 4;
		}
		if (/\.(exe|msi)$/i.test(lower)) {
			score += 5;
		} else if (/\.zip$/i.test(lower)) {
			score += 1;
		}
	} else if (platform === 'darwin-arm64' || platform === 'darwin-x64') {
		if (/\.(deb|rpm|appimage|exe|msi|tar\.gz|tgz)$/i.test(lower) || lower.includes('linux') || lower.includes('win32') || lower.includes('windows')) {
			return -1;
		}
		if (lower.includes('darwin') || lower.includes('mac') || lower.includes('macos')) {
			score += 4;
		}
		const wantsArm = platform === 'darwin-arm64';
		const hasArm = lower.includes('arm64') || lower.includes('aarch64');
		const hasX64 = lower.includes('x64') || lower.includes('amd64') || lower.includes('intel');
		if (wantsArm && hasArm) {
			score += 3;
		} else if (!wantsArm && hasX64 && !hasArm) {
			score += 3;
		} else if (wantsArm && hasX64) {
			return -1;
		} else if (!wantsArm && hasArm) {
			return -1;
		} else if (!wantsArm) {
			score -= 1;
		}
		if (/\.(dmg|zip)$/i.test(lower)) {
			score += 2;
		}
	} else {
		// Never select non-Linux packages for the Linux update manifest.
		if (/\.(exe|msi|dmg|pkg)$/i.test(lower) || lower.includes('win32') || lower.includes('windows') || lower.includes('darwin') || lower.includes('macos')) {
			return -1;
		}
		if ((lower.includes('arm64') || lower.includes('aarch64')) && !lower.includes('x64') && !lower.includes('amd64') && !lower.includes('x86_64')) {
			return -1;
		}
		// Recognize Linux packages even when the archive name omits "linux" (AppImage, .deb, .rpm).
		if (lower.includes('linux') || /\.(appimage|deb|rpm)$/i.test(lower)) {
			score += 4;
		}
		if (lower.includes('x64') || lower.includes('amd64') || lower.includes('x86_64')) {
			score += 1;
		}
		// Prefer the single-file AppImage, then the portable tarball, then distro packages.
		if (/\.appimage$/i.test(lower)) {
			score += 5;
		} else if (/\.(tar\.gz|tgz)$/i.test(lower)) {
			score += 4;
		} else if (/\.deb$/i.test(lower)) {
			score += 3;
		} else if (/\.rpm$/i.test(lower)) {
			score += 2;
		} else if (/\.zip$/i.test(lower)) {
			score += 1;
		}
	}

	return score;
}

function selectReleaseAsset(assets: readonly GitHubReleaseAsset[], platform: OCodeUpdatePlatform): GitHubReleaseAsset | undefined {
	let bestAsset: GitHubReleaseAsset | undefined;
	let bestScore = 0;
	for (const asset of assets) {
		if (typeof asset.name !== 'string' || typeof asset.browser_download_url !== 'string') {
			continue;
		}
		const score = scoreAsset(asset.name, platform);
		if (score > bestScore) {
			bestScore = score;
			bestAsset = asset;
		}
	}
	return bestAsset;
}

function extractSha256(asset: GitHubReleaseAsset | undefined, body: string): string {
	const digest = asset?.digest?.trim() ?? '';
	const digestMatch = /^sha256:([0-9a-fA-F]{64})$/.exec(digest);
	if (digestMatch) {
		return digestMatch[1].toLowerCase();
	}

	const assetName = asset?.name?.trim();
	const lines = body ? body.split(/\r?\n/) : [];
	if (assetName) {
		const matchingLine = lines.find(line => line.toLowerCase().includes(assetName.toLowerCase()));
		const lineHash = matchingLine ? /\b[0-9a-fA-F]{64}\b/.exec(matchingLine) : null;
		if (lineHash) {
			return lineHash[0].toLowerCase();
		}
	}

	const bodyHash = /\bsha256\s*[:=]?\s*([0-9a-fA-F]{64})\b/i.exec(body);
	if (bodyHash) {
		return bodyHash[1].toLowerCase();
	}
	return '';
}

function buildUpdateManifest(
	release: GitHubRelease | undefined,
	platform: OCodeUpdatePlatform,
	requestedVersion: string,
	now: Date,
): OCodeUpdateManifest {
	const latestVersion = normalizeVersion(release?.tag_name ?? release?.name) || requestedVersion || OCODE_FALLBACK_PRODUCT_VERSION;
	const assets = release?.assets ?? [];
	const asset = selectReleaseAsset(assets, platform);
	const releaseUrl = release?.html_url?.trim() || OCODE_RELEASES_URL;
	const publishedMs = release?.published_at ? Date.parse(release.published_at) : Number.NaN;

	return {
		url: asset?.browser_download_url?.trim() || releaseUrl,
		name: release?.name?.trim() || latestVersion,
		version: latestVersion,
		productVersion: latestVersion,
		sha256hash: extractSha256(asset, release?.body ?? ''),
		zdr: true,
		platform,
		updateAvailable: compareVersions(latestVersion, requestedVersion) > 0,
		releaseNotesUrl: releaseUrl,
		timestamp: Number.isNaN(publishedMs) ? now.getTime() : publishedMs,
	};
}

function createExtensionsPolicyPayload(now: Date): OCodeExtensionsPolicyPayload {
	return {
		product: 'O Code',
		policy: OCODE_ZDR_POLICY,
		zdr: true,
		dataStored: false,
		telemetryAccepted: false,
		autoUpdates: true,
		extensionsGallery: {
			provider: 'open-vsx',
			serviceUrl: 'https://open-vsx.org/vscode/gallery',
			itemUrl: 'https://open-vsx.org/vscode/item',
			resourceUrlTemplate: 'https://open-vsx.org/vscode/unpkg/{publisher}/{name}/{version}/{path}',
			autoUpdates: true,
			installedExtensionsStored: false,
			extensionListsStored: false,
		},
		timestamp: now.toISOString(),
	};
}

async function fetchLatestRelease(fetchImpl: typeof fetch): Promise<GitHubRelease | undefined> {
	try {
		const response = await fetchImpl(OCODE_GITHUB_RELEASES_API, {
			method: 'GET',
			headers: {
				'Accept': 'application/vnd.github+json',
				'User-Agent': 'O-Code-ZDR-Update-Service',
				'X-GitHub-Api-Version': '2022-11-28',
				'X-OCode-ZDR': OCODE_ZDR_POLICY,
			},
			cache: 'no-store',
		});
		if (!response.ok) {
			return undefined;
		}
		const payload: unknown = await response.json();
		if (!isGitHubRelease(payload) || payload.draft === true) {
			return undefined;
		}
		return payload;
	} catch {
		// Stateless fallback: never log headers, URLs with query params, or errors.
		return undefined;
	}
}

export async function handleUpdatesRequest(req: Request, options: UpdatesHandlerOptions = {}): Promise<Response> {
	const sanitized = sanitizeInboundRequest(req);

	if (sanitized.method === 'OPTIONS') {
		return zdrOptionsResponse('GET, HEAD, OPTIONS');
	}

	if (sanitized.method !== 'GET' && sanitized.method !== 'HEAD') {
		return zdrErrorResponse(
			'The updates endpoint is read-only and stateless.',
			405,
			'method_not_allowed',
			{ allowedMethods: ['GET', 'HEAD', 'OPTIONS'] },
		);
	}

	const now = options.now?.() ?? new Date();

	if (sanitized.path.endsWith('/extensions-policy')) {
		if (sanitized.method === 'HEAD') {
			return zdrEmptyResponse(200);
		}
		return zdrJsonResponse(createExtensionsPolicyPayload(now));
	}

	const rawPlatform = (sanitized.query['platform'] ?? '').trim().toLowerCase();
	const platform: OCodeUpdatePlatform | undefined = rawPlatform === ''
		? 'linux-x64'
		: isSupportedPlatform(rawPlatform) ? rawPlatform : undefined;

	if (!platform) {
		return zdrErrorResponse(
			'Unsupported platform parameter.',
			400,
			'unsupported_platform',
			{ supportedPlatforms: [...OCODE_SUPPORTED_PLATFORMS] },
		);
	}

	const rawVersion = sanitized.query['version'];
	const requestedVersion = rawVersion === undefined || rawVersion.trim() === ''
		? OCODE_FALLBACK_PRODUCT_VERSION
		: normalizeVersion(rawVersion);

	if (!requestedVersion) {
		return zdrErrorResponse('Invalid version parameter.', 400, 'invalid_version');
	}

	if (sanitized.method === 'HEAD') {
		return zdrEmptyResponse(200);
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	const release = await fetchLatestRelease(fetchImpl);
	const manifest = buildUpdateManifest(release, platform, requestedVersion, now);
	return zdrJsonResponse(manifest);
}

export const handleRequest = handleUpdatesRequest;

const denoRuntime = (globalThis as {
	Deno?: { serve?: (handler: (req: Request) => Response | Promise<Response>) => void };
}).Deno;
if (denoRuntime && typeof denoRuntime.serve === 'function') {
	denoRuntime.serve(handleUpdatesRequest);
}
