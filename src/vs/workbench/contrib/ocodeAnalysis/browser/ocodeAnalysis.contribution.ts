/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code Analysis Modes - Activity Bar sidebar, interactive Analysis Studio editor
 * tab, Problems panel diagnostics, Second Brain export, Swarm hand-off, and
 * command palette actions.
 *
 * Every scan runs 100% locally on-device with Strict Zero Data Retention: no
 * network requests, no telemetry, and no external CDN resources.
 */

import { Codicon } from '../../../../base/common/codicons.js';
import { VSBuffer } from '../../../../base/common/buffer.js';
import { Event } from '../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { localize, localize2, type ILocalizedString } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IClipboardService } from '../../../../platform/clipboard/common/clipboardService.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ConfigurationScope, Extensions as ConfigurationExtensions, type IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { IFileService, type IFileStatWithMetadata } from '../../../../platform/files/common/files.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { type ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { MarkerSeverity, type IMarkerData, IMarkerService } from '../../../../platform/markers/common/markers.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import {
	getAnalysisModeTitle,
	isOCodeAnalysisMode,
	OCODE_ANALYSIS_DEFAULT_MAX_FILES,
	OCODE_ANALYSIS_MARKER_OWNER,
	OCODE_ANALYSIS_MAX_FILE_BYTES,
	OCODE_ANALYSIS_MAX_MAX_FILES,
	OCODE_ANALYSIS_MIN_MAX_FILES,
	OCODE_ANALYSIS_SIDEBAR_VIEW_ID,
	OCODE_ANALYSIS_STUDIO_VIEW_TYPE,
	OCODE_ANALYSIS_VIEW_CONTAINER_ID,
	OCODE_SETTING_ANALYSIS_MAX_FILES,
	type AnalysisSeverity,
	type IAnalysisFileInput,
	type IAnalysisReport,
	type OCodeAnalysisMode,
} from '../../../../platform/ocode/common/ocodeAnalysisTypes.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { ViewPaneContainer } from '../../../browser/parts/views/viewPaneContainer.js';
import { registerWorkbenchContribution2, WorkbenchPhase, type IWorkbenchContribution } from '../../../common/contributions.js';
import {
	Extensions as ViewContainerExtensions,
	ViewContainerLocation,
	type IViewContainersRegistry,
	type IViewDescriptor,
	type IViewsRegistry,
} from '../../../common/views.js';
import { ACTIVE_GROUP, IEditorService } from '../../../services/editor/common/editorService.js';
import { type IOverlayWebview } from '../../webview/browser/webview.js';
import { type WebviewInput } from '../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../webviewPanel/browser/webviewWorkbenchService.js';
import { WebviewViewPane } from '../../webviewView/browser/webviewViewPane.js';
import { IWebviewViewService, type WebviewView } from '../../webviewView/browser/webviewViewService.js';
import { buildSwarmFixBrief, formatReportAsMarkdown, runAnalysisByMode } from '../common/analyzers.js';
import {
	buildAnalysisSidebarHtml,
	buildAnalysisStudioHtml,
	getAnalysisStudioLabels,
	isOCodeTurkishLanguage,
	type IAnalysisStudioLabels,
} from './analysisStudioHtml.js';

export const OCODE_COMMAND_ANALYSIS_OPEN_STUDIO = 'ocode.analysis.openStudio';
export const OCODE_COMMAND_ANALYSIS_RUN_DEBUG = 'ocode.analysis.runDebug';
export const OCODE_COMMAND_ANALYSIS_RUN_TECH_DEBT = 'ocode.analysis.runTechDebt';
export const OCODE_COMMAND_ANALYSIS_RUN_SECURITY = 'ocode.analysis.runSecurity';
export const OCODE_COMMAND_ANALYSIS_RUN_ARCHITECTURE = 'ocode.analysis.runArchitecture';
export const OCODE_COMMAND_ANALYSIS_CLEAR_DIAGNOSTICS = 'ocode.analysis.clearDiagnostics';

const ANALYSIS_SIDEBAR_VIEW_ID = OCODE_ANALYSIS_SIDEBAR_VIEW_ID;
const ANALYSIS_VIEW_CONTAINER_ID = OCODE_ANALYSIS_VIEW_CONTAINER_ID;
const DEFAULT_BRAIN_VAULT_PATH = '.o-code/second-brain';

const analysisViewIcon = registerIcon(
	'ocode-analysis-view-icon',
	Codicon.shield,
	localize('ocode.analysis.viewIcon', 'O Code Analysis view icon'),
);

const ANALYSIS_CATEGORY = localize2('ocode.category', 'O Code');

function pickBilingual(english: string, turkish: string): string {
	return isOCodeTurkishLanguage() ? turkish : english;
}

function biLocalized(english: string, turkish: string): ILocalizedString {
	return { value: pickBilingual(english, turkish), original: english };
}

function createNonce(): string {
	return generateUuid().replace(/-/g, '');
}

function normalizePath(path: string): string {
	let normalized = path.replace(/\\/g, '/').trim();
	while (normalized.startsWith('./')) {
		normalized = normalized.slice(2);
	}
	return normalized;
}

function getPathBasename(path: string): string {
	const trimmed = path.replace(/\/+$/, '');
	const index = trimmed.lastIndexOf('/');
	return index === -1 ? trimmed : trimmed.slice(index + 1);
}

function comparePath(a: string, b: string): number {
	if (a < b) {
		return -1;
	}
	if (a > b) {
		return 1;
	}
	return 0;
}

// ----------------------------------------------------------------------------
// Workspace scanner (strictly local, bounded, fast)
// ----------------------------------------------------------------------------

const HIGH_PRIORITY_DIRECTORIES = new Set(['src', 'apps', 'app', 'lib', 'libs', 'packages', 'include', 'internal', 'cmd', 'pkg', 'common', 'server']);
const MEDIUM_PRIORITY_DIRECTORIES = new Set(['extensions', 'scripts', 'test', 'tests', 'examples', 'config', 'resources']);
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.git', '.build', 'dist', 'out', '.o-code', 'coverage', '.vscode-test', '.cache', '.hg', '.svn', '.next', '.nuxt', '.gradle', 'target', 'vendor', 'venv', '.venv', '__pycache__']);

const TEXT_FILE_EXTENSIONS = new Set([
	'.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs',
	'.json', '.jsonc', '.py', '.gd', '.gdshader', '.sh', '.bash', '.zsh',
	'.ps1', '.psm1', '.bat', '.cmd', '.yml', '.yaml', '.toml', '.ini', '.cfg', '.conf', '.properties',
	'.md', '.markdown', '.txt', '.html', '.htm', '.css', '.scss', '.less',
	'.sql', '.rs', '.go', '.java', '.kt', '.kts', '.c', '.h', '.cc', '.cpp', '.hpp', '.cxx',
	'.cs', '.rb', '.php', '.swift', '.lua', '.vue', '.svelte', '.xml', '.graphql', '.gql',
	'.dockerfile', '.cmake', '.m', '.mm', '.pl', '.r', '.dart', '.ex', '.exs', '.erl', '.hs', '.clj', '.scala', '.fs', '.vb',
]);

const SPECIAL_TEXT_FILENAMES = new Set([
	'dockerfile', 'makefile', 'cmakelists.txt', 'rakefile', 'gemfile', 'procfile',
	'jenkinsfile', 'vagrantfile', 'license', 'notice', '.gitignore', '.gitattributes',
	'.npmrc', '.editorconfig', '.dockerignore', '.prettierrc', '.eslintrc',
]);

const SKIPPED_FILE_NAMES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'composer.lock', 'cargo.lock', 'poetry.lock', 'bun.lockb']);

function shouldSkipDirectory(name: string): boolean {
	const lower = name.toLowerCase();
	if (lower.startsWith('.')) {
		return true;
	}
	if (SKIPPED_DIRECTORIES.has(lower)) {
		return true;
	}
	return lower.startsWith('out-vscode') || lower.startsWith('out-');
}

function directoryPriority(name: string): number {
	const lower = name.toLowerCase();
	if (HIGH_PRIORITY_DIRECTORIES.has(lower)) {
		return 10;
	}
	if (MEDIUM_PRIORITY_DIRECTORIES.has(lower)) {
		return 6;
	}
	return 3;
}

function filePriority(path: string): number {
	const lower = path.toLowerCase();
	if (/\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|py|gd|go|rs|java|cs|cpp|cc|c|h|hpp)$/.test(lower)) {
		return 3;
	}
	if (/\.(?:json|jsonc|ya?ml|toml|sql|html|css|scss|sh|ps1|env)$/.test(lower)) {
		return 2;
	}
	return 1;
}

function isCandidateTextFile(name: string, size: number): boolean {
	if (size > OCODE_ANALYSIS_MAX_FILE_BYTES || size === 0) {
		return false;
	}
	const lower = name.toLowerCase();
	if (SKIPPED_FILE_NAMES.has(lower) || lower.endsWith('.min.js') || lower.endsWith('.min.css') || lower.endsWith('.map')) {
		return false;
	}
	if (SPECIAL_TEXT_FILENAMES.has(lower) || lower.startsWith('.env')) {
		return true;
	}
	const dotIndex = lower.lastIndexOf('.');
	if (dotIndex === -1) {
		return false;
	}
	return TEXT_FILE_EXTENSIONS.has(lower.slice(dotIndex));
}

function looksBinary(text: string): boolean {
	const sampleLength = Math.min(text.length, 1024);
	let suspicious = 0;
	for (let i = 0; i < sampleLength; i++) {
		const code = text.charCodeAt(i);
		if (code === 0) {
			return true;
		}
		if ((code < 9 || (code > 13 && code < 32)) && code !== 27) {
			suspicious++;
		}
	}
	return suspicious > sampleLength * 0.05;
}

async function readWorkspaceFile(fileService: IFileService, resource: URI, folderUri: URI): Promise<IAnalysisFileInput | undefined> {
	try {
		const content = await fileService.readFile(resource);
		const text = content.value.toString();
		if (text.length === 0 || text.length > OCODE_ANALYSIS_MAX_FILE_BYTES || looksBinary(text)) {
			return undefined;
		}
		const folderPath = folderUri.path.replace(/\/+$/, '');
		let relative = resource.path;
		if (relative.startsWith(`${folderPath}/`)) {
			relative = relative.slice(folderPath.length + 1);
		} else {
			relative = getPathBasename(resource.path);
		}
		return {
			relativePath: normalizePath(relative),
			uriString: resource.toString(),
			content: text,
		};
	} catch {
		return undefined;
	}
}

async function scanOpenEditors(fileService: IFileService, editorService: IEditorService, maxFiles: number): Promise<IAnalysisFileInput[]> {
	const files: IAnalysisFileInput[] = [];
	const seen = new Set<string>();
	const resources: URI[] = [];
	const activeResource = editorService.activeEditor?.resource;
	if (activeResource && activeResource.scheme !== 'untitled') {
		resources.push(activeResource);
	}
	for (const editor of editorService.visibleEditors) {
		if (editor.resource && editor.resource.scheme !== 'untitled') {
			resources.push(editor.resource);
		}
	}
	for (const resource of resources) {
		if (files.length >= maxFiles) {
			break;
		}
		const key = resource.toString();
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		try {
			const content = await fileService.readFile(resource);
			const text = content.value.toString();
			if (text.length === 0 || text.length > OCODE_ANALYSIS_MAX_FILE_BYTES || looksBinary(text)) {
				continue;
			}
			files.push({
				relativePath: getPathBasename(resource.path),
				uriString: resource.toString(),
				content: text,
			});
		} catch {
			// Ignore unreadable editors.
		}
	}
	return files;
}

interface IScanDirectory {
	readonly resource: URI;
	readonly folder: URI;
	readonly priority: number;
	readonly depth: number;
}

/**
 * Scans workspace folders breadth-first with source-directory prioritization,
 * capped by `maxFiles`. Skips VCS/build/vendor directories, hidden folders,
 * binary files, lockfiles, minified bundles, and files larger than 256 KB so
 * every scan completes in well under a second.
 */
async function scanWorkspaceFiles(
	fileService: IFileService,
	workspaceService: IWorkspaceContextService,
	editorService: IEditorService,
	maxFiles: number,
): Promise<IAnalysisFileInput[]> {
	const folders = workspaceService.getWorkspace().folders;
	if (folders.length === 0) {
		return scanOpenEditors(fileService, editorService, maxFiles);
	}

	const files: IAnalysisFileInput[] = [];
	const pending: { readonly entry: IScanDirectory; readonly sequence: number }[] = [];
	let sequence = 0;
	for (const folder of folders) {
		pending.push({
			entry: { resource: folder.uri, folder: folder.uri, priority: 12, depth: 0 },
			sequence: sequence++,
		});
	}

	const visited = new Set<string>();
	while (pending.length > 0 && files.length < maxFiles) {
		let bestIndex = 0;
		for (let i = 1; i < pending.length; i++) {
			const candidate = pending[i];
			const best = pending[bestIndex];
			if (candidate.entry.priority > best.entry.priority || (candidate.entry.priority === best.entry.priority && candidate.sequence < best.sequence)) {
				bestIndex = i;
			}
		}
		const current = pending.splice(bestIndex, 1)[0].entry;
		const folderKey = current.resource.toString();
		if (visited.has(folderKey)) {
			continue;
		}
		visited.add(folderKey);

		let children: readonly IFileStatWithMetadata[] = [];
		try {
			const stat = await fileService.resolve(current.resource, { resolveMetadata: true });
			children = stat.children ?? [];
		} catch {
			continue;
		}

		const candidateFiles: { readonly resource: URI; readonly size: number }[] = [];
		const subdirectories: IScanDirectory[] = [];
		for (const child of children) {
			const name = getPathBasename(child.resource.path);
			if (child.isDirectory) {
				if (!shouldSkipDirectory(name)) {
					const nextDepth = current.depth + 1;
					subdirectories.push({
						resource: child.resource,
						folder: current.folder,
						priority: directoryPriority(name) - nextDepth * 2,
						depth: nextDepth,
					});
				}
			} else if (child.isFile) {
				const size = typeof child.size === 'number' ? child.size : -1;
				if (isCandidateTextFile(name, size)) {
					candidateFiles.push({ resource: child.resource, size });
				}
			}
		}

		candidateFiles.sort((a, b) => filePriority(b.resource.path) - filePriority(a.resource.path) || comparePath(a.resource.path, b.resource.path));
		for (const candidate of candidateFiles) {
			if (files.length >= maxFiles) {
				break;
			}
			const input = await readWorkspaceFile(fileService, candidate.resource, current.folder);
			if (input) {
				files.push(input);
			}
		}

		subdirectories.sort((a, b) => (b.priority - a.priority) || comparePath(a.resource.path, b.resource.path));
		for (const directory of subdirectories) {
			pending.push({ entry: directory, sequence: sequence++ });
		}
	}

	return files;
}

function resolveMaxFiles(configurationService: IConfigurationService): number {
	const configured = configurationService.getValue<number>(OCODE_SETTING_ANALYSIS_MAX_FILES);
	const value = typeof configured === 'number' && Number.isFinite(configured) ? Math.floor(configured) : OCODE_ANALYSIS_DEFAULT_MAX_FILES;
	return Math.max(OCODE_ANALYSIS_MIN_MAX_FILES, Math.min(OCODE_ANALYSIS_MAX_MAX_FILES, value));
}

// ----------------------------------------------------------------------------
// Runtime state and services
// ----------------------------------------------------------------------------

interface IAnalysisRuntimeServices {
	readonly webviewWorkbenchService: IWebviewWorkbenchService;
	readonly markerService: IMarkerService;
	readonly editorService: IEditorService;
	readonly fileService: IFileService;
	readonly workspaceService: IWorkspaceContextService;
	readonly configurationService: IConfigurationService;
	readonly notificationService: INotificationService;
	readonly clipboardService: IClipboardService;
	readonly commandService: ICommandService;
}

interface IStudioSession {
	readonly input: WebviewInput;
	readonly disposables: DisposableStore;
}

interface IWebviewMessage {
	readonly type: string;
	readonly mode?: string;
	readonly errorLog?: string;
	readonly filePath?: string;
	readonly line?: number;
	readonly column?: number;
	readonly message?: string;
	readonly busy?: boolean;
}

type WebviewPostMessage = { readonly type: string; readonly [key: string]: string | number | boolean | undefined | object };

function parseWebviewMessage(raw: object | undefined): IWebviewMessage | undefined {
	if (!raw) {
		return undefined;
	}
	const record = raw as {
		type?: string;
		mode?: string;
		errorLog?: string;
		filePath?: string;
		line?: number;
		column?: number;
		message?: string;
		busy?: boolean;
	};
	if (typeof record.type !== 'string') {
		return undefined;
	}
	return {
		type: record.type,
		...(typeof record.mode === 'string' ? { mode: record.mode } : {}),
		...(typeof record.errorLog === 'string' ? { errorLog: record.errorLog } : {}),
		...(typeof record.filePath === 'string' ? { filePath: record.filePath } : {}),
		...(typeof record.line === 'number' ? { line: record.line } : {}),
		...(typeof record.column === 'number' ? { column: record.column } : {}),
		...(typeof record.message === 'string' ? { message: record.message } : {}),
		...(typeof record.busy === 'boolean' ? { busy: record.busy } : {}),
	};
}

let activeStudioSession: IStudioSession | undefined;
let sidebarWebview: IOverlayWebview | undefined;
let lastActiveMode: OCodeAnalysisMode = 'debug';
let lastErrorLog = '';
const reportsByMode: Partial<Record<OCodeAnalysisMode, IAnalysisReport>> = {};
let lastScannedUriByPath = new Map<string, string>();
const publishedMarkerResources = new Set<string>();

function getLatestReport(): IAnalysisReport | undefined {
	const active = reportsByMode[lastActiveMode];
	if (active) {
		return active;
	}
	for (const mode of ['debug', 'tech-debt', 'security', 'architecture'] as const) {
		const candidate = reportsByMode[mode];
		if (candidate) {
			return candidate;
		}
	}
	return undefined;
}

async function postStudioMessage(message: WebviewPostMessage): Promise<void> {
	const session = activeStudioSession;
	if (!session) {
		return;
	}
	try {
		await session.input.webview.postMessage(message);
	} catch {
		// Webview disposed while posting.
	}
}

async function postSidebarMessage(message: WebviewPostMessage): Promise<void> {
	if (!sidebarWebview) {
		return;
	}
	try {
		await sidebarWebview.postMessage(message);
	} catch {
		// Sidebar disposed while posting.
	}
}

// ----------------------------------------------------------------------------
// Problems panel diagnostics
// ----------------------------------------------------------------------------

function severityToMarkerSeverity(severity: AnalysisSeverity): MarkerSeverity {
	switch (severity) {
		case 'critical':
		case 'high':
			return MarkerSeverity.Error;
		case 'medium':
			return MarkerSeverity.Warning;
		case 'low':
		case 'info':
			return MarkerSeverity.Info;
	}
}

function publishAnalysisMarkers(markerService: IMarkerService, report: IAnalysisReport, files: readonly IAnalysisFileInput[]): void {
	const uriByPath = new Map<string, string>();
	const contentByPath = new Map<string, string>();
	for (const file of files) {
		const key = normalizePath(file.relativePath);
		if (file.uriString) {
			uriByPath.set(key, file.uriString);
		}
		contentByPath.set(key, file.content);
	}
	lastScannedUriByPath = uriByPath;

	const markersByUri = new Map<string, { resource: URI; markers: IMarkerData[] }>();
	for (const file of files) {
		if (file.uriString) {
			markersByUri.set(file.uriString, { resource: URI.parse(file.uriString), markers: [] });
		}
	}
	const sourceLabel = pickBilingual('O Code Analysis', 'O Code Çözümlemesi');

	for (const finding of report.findings) {
		const key = normalizePath(finding.filePath);
		const uriString = uriByPath.get(key);
		if (!uriString) {
			continue;
		}
		const resource = URI.parse(uriString);
		let bucket = markersByUri.get(uriString);
		if (!bucket) {
			bucket = { resource, markers: [] };
			markersByUri.set(uriString, bucket);
		}
		const content = contentByPath.get(key) ?? '';
		const lines = content.split(/\r\n|\r|\n/);
		const lineCount = Math.max(1, lines.length);
		const startLineNumber = Math.max(1, Math.min(lineCount, Math.floor(finding.line) || 1));
		const lineLength = (lines[startLineNumber - 1] ?? '').length;
		const startColumn = Math.max(1, Math.min(lineLength + 1, Math.floor(finding.column) || 1));
		let endLineNumber = finding.endLine ? Math.max(startLineNumber, Math.min(lineCount, Math.floor(finding.endLine))) : startLineNumber;
		const endLineLength = (lines[endLineNumber - 1] ?? '').length;
		let endColumn = finding.endColumn ? Math.max(1, Math.floor(finding.endColumn)) : startColumn + 1;
		endLineNumber = Math.max(startLineNumber, Math.min(lineCount, endLineNumber));
		endColumn = Math.min(Math.max(endLineLength + 1, startColumn + 1), Math.max(startColumn + 1, endColumn));
		if (endLineNumber === startLineNumber && endColumn <= startColumn) {
			endColumn = startColumn + 1;
		}
		bucket.markers.push({
			severity: severityToMarkerSeverity(finding.severity),
			message: `${finding.title}: ${finding.message} - ${finding.remediation}`,
			source: sourceLabel,
			code: finding.ruleId,
			startLineNumber,
			startColumn,
			endLineNumber,
			endColumn,
		});
	}

	for (const oldUri of [...publishedMarkerResources]) {
		if (!markersByUri.has(oldUri)) {
			markerService.changeOne(OCODE_ANALYSIS_MARKER_OWNER, URI.parse(oldUri), []);
			publishedMarkerResources.delete(oldUri);
		}
	}
	for (const [uriString, bucket] of markersByUri) {
		markerService.changeOne(OCODE_ANALYSIS_MARKER_OWNER, bucket.resource, bucket.markers);
		if (bucket.markers.length > 0) {
			publishedMarkerResources.add(uriString);
		} else {
			publishedMarkerResources.delete(uriString);
		}
	}
}

function clearAnalysisDiagnostics(services: IAnalysisRuntimeServices): void {
	const resources = new Set<string>(publishedMarkerResources);
	for (const marker of services.markerService.read({ owner: OCODE_ANALYSIS_MARKER_OWNER })) {
		resources.add(marker.resource.toString());
	}
	const uris: URI[] = [];
	for (const uriString of resources) {
		try {
			uris.push(URI.parse(uriString));
		} catch {
			// Ignore malformed URIs.
		}
	}
	if (uris.length > 0) {
		services.markerService.remove(OCODE_ANALYSIS_MARKER_OWNER, uris);
	}
	publishedMarkerResources.clear();
}

// ----------------------------------------------------------------------------
// Analysis Studio editor tab
// ----------------------------------------------------------------------------

async function openOrRevealAnalysisStudio(services: IAnalysisRuntimeServices, mode: OCodeAnalysisMode, options?: { readonly focus?: boolean }): Promise<void> {
	lastActiveMode = mode;
	const existing = activeStudioSession;
	if (existing) {
		services.webviewWorkbenchService.revealWebview(existing.input, ACTIVE_GROUP, options?.focus === false);
		await postStudioMessage({ type: 'reports', reports: { ...reportsByMode }, mode });
		return;
	}

	const isTr = isOCodeTurkishLanguage();
	const labels = getAnalysisStudioLabels(isTr);
	const title = labels.appTitle;
	const nonce = createNonce();
	const html = buildAnalysisStudioHtml({
		nonce,
		initialMode: mode,
		initialReports: { ...reportsByMode },
		initialErrorLog: lastErrorLog,
		isTurkish: isTr,
	});
	const input = services.webviewWorkbenchService.openWebview(
		{
			providedViewType: OCODE_ANALYSIS_STUDIO_VIEW_TYPE,
			title,
			options: {
				retainContextWhenHidden: true,
				enableFindWidget: false,
				allowFullscreen: true,
			},
			contentOptions: {
				allowScripts: true,
				allowForms: false,
				localResourceRoots: [],
			},
			extension: undefined,
		},
		OCODE_ANALYSIS_STUDIO_VIEW_TYPE,
		title,
		Codicon.shield,
		{ group: ACTIVE_GROUP, preserveFocus: options?.focus === false },
	);

	const disposables = new DisposableStore();
	const session: IStudioSession = { input, disposables };
	activeStudioSession = session;
	const cleanup = (): void => {
		if (activeStudioSession === session) {
			activeStudioSession = undefined;
		}
		disposables.dispose();
	};
	disposables.add(Event.once(input.onWillDispose)(cleanup));
	disposables.add(Event.once(input.webview.onDidDispose)(cleanup));
	disposables.add(input.webview.onMessage(event => {
		const message = parseWebviewMessage(event.message);
		if (message) {
			void handleStudioMessage(message, services);
		}
	}));
	input.webview.setHtml(html);
}

async function openFindingLocation(services: IAnalysisRuntimeServices, message: IWebviewMessage): Promise<void> {
	const filePath = message.filePath;
	if (!filePath) {
		return;
	}
	const key = normalizePath(filePath);
	let uri: URI | undefined;
	const uriString = lastScannedUriByPath.get(key);
	if (uriString) {
		uri = URI.parse(uriString);
	} else if (filePath === 'error.log' || filePath.startsWith('/') || /^[A-Za-z]:[\\/]/.test(filePath)) {
		services.notificationService.warn(pickBilingual(
			'No source file matched this stack frame.',
			'Bu yığın çerçevesiyle eşleşen kaynak dosya bulunamadı.',
		));
		return;
	} else {
		const folder = services.workspaceService.getWorkspace().folders[0];
		if (folder) {
			const safeSegments = filePath.replace(/\\/g, '/').split('/').filter(segment => segment.length > 0 && segment !== '.' && segment !== '..');
			uri = URI.joinPath(folder.uri, ...safeSegments);
		}
	}
	if (!uri) {
		services.notificationService.warn(pickBilingual(
			'Cannot open finding location: no workspace folder is open.',
			'Bulgu konumu açılamıyor: açık bir çalışma alanı klasörü yok.',
		));
		return;
	}
	const line = Math.max(1, Math.floor(message.line ?? 1));
	const column = Math.max(1, Math.floor(message.column ?? 1));
	await services.editorService.openEditor({
		resource: uri,
		options: {
			selection: { startLineNumber: line, startColumn: column },
		},
	});
}

function resolveVaultSegments(configurationService: IConfigurationService): string[] {
	const configured = configurationService.getValue<string>('ocode.brain.vaultPath');
	const raw = typeof configured === 'string' && configured.trim().length > 0 ? configured.trim() : DEFAULT_BRAIN_VAULT_PATH;
	const segments = raw
		.replace(/\\/g, '/')
		.split('/')
		.filter(segment => segment.length > 0 && segment !== '.' && segment !== '..' && /^[A-Za-z0-9._-]+$/.test(segment));
	return segments.length > 0 ? segments : ['.o-code', 'second-brain'];
}

async function saveReportToSecondBrain(services: IAnalysisRuntimeServices, mode: OCodeAnalysisMode, labels: IAnalysisStudioLabels): Promise<void> {
	const isTr = isOCodeTurkishLanguage();
	const report = reportsByMode[mode];
	if (!report) {
		await postStudioMessage({ type: 'status', message: labels.statusNoReport, busy: false, isError: true });
		return;
	}
	const modeTitle = getAnalysisModeTitle(mode, isTr);
	const generatedAt = new Date().toISOString();
	const slug = `analysis-${mode}-${generatedAt.replace(/[:.]/g, '-')}`;
	const markdown = [
		'---',
		`title: "O Code ${modeTitle} Report"`,
		'type: analysis-report',
		`mode: ${mode}`,
		`generatedAt: ${generatedAt}`,
		`score: ${report.score}`,
		`grade: ${report.grade}`,
		`tags: [ocode, analysis, ${mode}]`,
		'zdr: strict-zero-data-retention',
		'---',
		'',
		formatReportAsMarkdown(report),
	].join('\n');

	const primaryFolder = services.workspaceService.getWorkspace().folders[0];
	if (primaryFolder) {
		try {
			const vaultSegments = resolveVaultSegments(services.configurationService);
			const vaultUri = URI.joinPath(primaryFolder.uri, ...vaultSegments);
			if (!(await services.fileService.exists(vaultUri))) {
				await services.fileService.createFolder(vaultUri);
			}
			const targetUri = URI.joinPath(vaultUri, `${slug}.md`);
			await services.fileService.writeFile(targetUri, VSBuffer.fromString(markdown));
			await postStudioMessage({ type: 'status', message: labels.statusSavedBrain, busy: false });
			await postSidebarMessage({ type: 'status', message: labels.statusSavedBrain, busy: false });
			services.notificationService.info(pickBilingual(
				`Analysis report saved to Second Brain: ${slug}.md`,
				`Çözümleme raporu İkinci Beyne kaydedildi: ${slug}.md`,
			));
			await services.editorService.openEditor({ resource: targetUri, options: { pinned: true } });
			return;
		} catch {
			// Fall through to clipboard and untitled markdown fallback.
		}
	}

	await services.clipboardService.writeText(markdown);
	await services.editorService.openEditor({ contents: markdown, languageId: 'markdown', options: { pinned: true } });
	await postStudioMessage({ type: 'status', message: labels.statusBrainFallback, busy: false });
	await postSidebarMessage({ type: 'status', message: labels.statusBrainFallback, busy: false });
	services.notificationService.info(pickBilingual(
		'No workspace vault available. The analysis report was opened as untitled Markdown and copied to the clipboard.',
		'Çalışma alanı kasası kullanılamıyor. Çözümleme raporu adsız Markdown olarak açıldı ve panoya kopyalandı.',
	));
}

async function sendReportToSwarm(services: IAnalysisRuntimeServices, mode: OCodeAnalysisMode, labels: IAnalysisStudioLabels): Promise<void> {
	const report = reportsByMode[mode];
	if (!report) {
		await postStudioMessage({ type: 'status', message: labels.statusNoReport, busy: false, isError: true });
		return;
	}
	const brief = buildSwarmFixBrief(report);
	const spawnCommand = CommandsRegistry.getCommand('ocode.swarm.spawnSubagent');
	if (spawnCommand) {
		try {
			await services.commandService.executeCommand('ocode.swarm.spawnSubagent', {
				prompt: brief,
				modeKey: mode,
				source: 'ocode.analysis',
				files: [...new Set(report.findings.map(finding => finding.filePath))].slice(0, 50),
			});
			await postStudioMessage({ type: 'status', message: labels.statusSwarm, busy: false });
			await postSidebarMessage({ type: 'status', message: labels.statusSwarm, busy: false });
			services.notificationService.info(pickBilingual('Fix brief sent to the O Code Swarm.', 'Düzeltme özeti O Code Sürüsüne gönderildi.'));
			return;
		} catch {
			// Fall through to clipboard hand-off.
		}
	}

	await services.clipboardService.writeText(brief);
	const openCommand = CommandsRegistry.getCommand('ocode.swarm.openStudio');
	if (openCommand) {
		try {
			await services.commandService.executeCommand('ocode.swarm.openStudio', { prompt: brief, source: 'ocode.analysis' });
			await postStudioMessage({ type: 'status', message: labels.statusSwarmCopied, busy: false });
			await postSidebarMessage({ type: 'status', message: labels.statusSwarmCopied, busy: false });
			services.notificationService.info(pickBilingual(
				'The fix brief was copied to the clipboard and Swarm Studio was opened.',
				'Düzeltme özeti panoya kopyalandı ve Sürü Stüdyosu açıldı.',
			));
			return;
		} catch {
			// Fall through to clipboard-only hand-off.
		}
	}

	await postStudioMessage({ type: 'status', message: labels.statusSwarmFallback, busy: false });
	await postSidebarMessage({ type: 'status', message: labels.statusSwarmFallback, busy: false });
	services.notificationService.info(pickBilingual(
		'Swarm Studio is not available in this build. The fix brief was copied to your clipboard.',
		'Bu derlemede Sürü Stüdyosu kullanılamıyor. Düzeltme özeti panonuza kopyalandı.',
	));
}

async function runAndPresentAnalysis(
	services: IAnalysisRuntimeServices,
	mode: OCodeAnalysisMode,
	errorLogInput?: string,
	options?: { readonly openStudio?: boolean; readonly focusStudio?: boolean; readonly notify?: boolean },
): Promise<IAnalysisReport | undefined> {
	const isTr = isOCodeTurkishLanguage();
	const labels = getAnalysisStudioLabels(isTr);
	if (typeof errorLogInput === 'string' && mode === 'debug') {
		lastErrorLog = errorLogInput;
	}

	await postStudioMessage({ type: 'status', message: labels.statusAnalyzing, busy: true });
	await postSidebarMessage({ type: 'status', message: labels.statusAnalyzing, busy: true });

	const maxFiles = resolveMaxFiles(services.configurationService);
	const files = await scanWorkspaceFiles(services.fileService, services.workspaceService, services.editorService, maxFiles);

	if (files.length === 0) {
		const emptyMessage = pickBilingual(
			'No workspace files found. Open a folder or an editor to analyze.',
			'Çalışma alanı dosyası bulunamadı. Çözümlemek için bir klasör veya düzenleyici açın.',
		);
		await postStudioMessage({ type: 'status', message: emptyMessage, busy: false, isError: true });
		await postSidebarMessage({ type: 'status', message: emptyMessage, busy: false });
		services.notificationService.warn(emptyMessage);
		return undefined;
	}

	const logForRun = mode === 'debug' ? (errorLogInput ?? lastErrorLog) : undefined;
	const report = runAnalysisByMode(mode, files, logForRun);
	reportsByMode[mode] = report;
	lastActiveMode = mode;

	publishAnalysisMarkers(services.markerService, report, files);

	if (options?.openStudio !== false) {
		await openOrRevealAnalysisStudio(services, mode, { focus: options?.focusStudio !== false });
	}
	await postStudioMessage({ type: 'report', report, mode });
	await postSidebarMessage({
		type: 'sidebarState',
		report,
		busy: false,
		status: labels.statusReportLoaded,
	});

	if (options?.notify !== false) {
		const summaryText = isTr
			? `${getAnalysisModeTitle(mode, true)} tamamlandı: puan ${report.score} (${report.grade}), ${report.findings.length} bulgu.`
			: `${getAnalysisModeTitle(mode, false)} complete: score ${report.score} (${report.grade}), ${report.findings.length} finding(s).`;
		services.notificationService.info(summaryText);
	}
	return report;
}

async function handleStudioMessage(message: IWebviewMessage, services: IAnalysisRuntimeServices): Promise<void> {
	const labels = getAnalysisStudioLabels(isOCodeTurkishLanguage());
	switch (message.type) {
		case 'ready': {
			await postStudioMessage({ type: 'reports', reports: { ...reportsByMode }, mode: lastActiveMode });
			await postStudioMessage({ type: 'status', message: labels.statusReady, busy: false });
			break;
		}
		case 'run': {
			const mode = message.mode && isOCodeAnalysisMode(message.mode) ? message.mode : lastActiveMode;
			if (typeof message.errorLog === 'string') {
				lastErrorLog = message.errorLog;
			}
			await runAndPresentAnalysis(services, mode, mode === 'debug' ? lastErrorLog : undefined, { openStudio: false, notify: false });
			break;
		}
		case 'openLocation': {
			await openFindingLocation(services, message);
			break;
		}
		case 'clearDiagnostics': {
			clearAnalysisDiagnostics(services);
			await postStudioMessage({ type: 'status', message: labels.statusCleared, busy: false });
			await postSidebarMessage({ type: 'status', message: labels.statusCleared, busy: false });
			services.notificationService.info(pickBilingual('Analysis diagnostics cleared.', 'Çözümleme tanılamaları temizlendi.'));
			break;
		}
		case 'saveToSecondBrain': {
			const mode = message.mode && isOCodeAnalysisMode(message.mode) ? message.mode : lastActiveMode;
			await saveReportToSecondBrain(services, mode, labels);
			break;
		}
		case 'fixWithSwarm': {
			const mode = message.mode && isOCodeAnalysisMode(message.mode) ? message.mode : lastActiveMode;
			await sendReportToSwarm(services, mode, labels);
			break;
		}
		case 'copyMarkdown': {
			const mode = message.mode && isOCodeAnalysisMode(message.mode) ? message.mode : lastActiveMode;
			const report = reportsByMode[mode];
			if (!report) {
				await postStudioMessage({ type: 'status', message: labels.statusNoReport, busy: false, isError: true });
				return;
			}
			await services.clipboardService.writeText(formatReportAsMarkdown(report));
			await postStudioMessage({ type: 'status', message: labels.statusCopied, busy: false });
			await postSidebarMessage({ type: 'status', message: labels.statusCopied, busy: false });
			services.notificationService.info(pickBilingual('Analysis report Markdown copied to clipboard.', 'Çözümleme raporu Markdown panoya kopyalandı.'));
			break;
		}
		case 'exportMarkdown': {
			const mode = message.mode && isOCodeAnalysisMode(message.mode) ? message.mode : lastActiveMode;
			const report = reportsByMode[mode];
			if (!report) {
				await postStudioMessage({ type: 'status', message: labels.statusNoReport, busy: false, isError: true });
				return;
			}
			await services.editorService.openEditor({ contents: formatReportAsMarkdown(report), languageId: 'markdown', options: { pinned: true } });
			await postStudioMessage({ type: 'status', message: labels.statusExported, busy: false });
			break;
		}
	}
}

async function handleSidebarMessage(message: IWebviewMessage, services: IAnalysisRuntimeServices): Promise<void> {
	const labels = getAnalysisStudioLabels(isOCodeTurkishLanguage());
	switch (message.type) {
		case 'ready': {
			const latest = getLatestReport();
			await postSidebarMessage(latest
				? { type: 'sidebarState', report: latest, busy: false, status: labels.statusReady }
				: { type: 'sidebarState', busy: false, status: labels.statusReady });
			break;
		}
		case 'openStudio': {
			await openOrRevealAnalysisStudio(services, lastActiveMode, { focus: true });
			break;
		}
		case 'clearDiagnostics': {
			clearAnalysisDiagnostics(services);
			await postSidebarMessage({ type: 'status', message: labels.statusCleared, busy: false });
			await postStudioMessage({ type: 'status', message: labels.statusCleared, busy: false });
			services.notificationService.info(pickBilingual('Analysis diagnostics cleared.', 'Çözümleme tanılamaları temizlendi.'));
			break;
		}
		case 'run': {
			const mode = message.mode && isOCodeAnalysisMode(message.mode) ? message.mode : lastActiveMode;
			await runAndPresentAnalysis(services, mode, mode === 'debug' ? lastErrorLog : undefined, { openStudio: true, focusStudio: true, notify: false });
			break;
		}
	}
}

function getRuntimeServices(accessor: ServicesAccessor): IAnalysisRuntimeServices {
	return {
		webviewWorkbenchService: accessor.get(IWebviewWorkbenchService),
		markerService: accessor.get(IMarkerService),
		editorService: accessor.get(IEditorService),
		fileService: accessor.get(IFileService),
		workspaceService: accessor.get(IWorkspaceContextService),
		configurationService: accessor.get(IConfigurationService),
		notificationService: accessor.get(INotificationService),
		clipboardService: accessor.get(IClipboardService),
		commandService: accessor.get(ICommandService),
	};
}

// ----------------------------------------------------------------------------
// Activity Bar sidebar webview contribution
// ----------------------------------------------------------------------------

export class OCodeAnalysisContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.ocodeAnalysis';

	private readonly sidebarDisposables = this._register(new MutableDisposable<DisposableStore>());

	constructor(
		@IWebviewViewService private readonly webviewViewService: IWebviewViewService,
		@IWebviewWorkbenchService webviewWorkbenchService: IWebviewWorkbenchService,
		@IMarkerService markerService: IMarkerService,
		@IEditorService editorService: IEditorService,
		@IFileService fileService: IFileService,
		@IWorkspaceContextService workspaceService: IWorkspaceContextService,
		@IConfigurationService configurationService: IConfigurationService,
		@INotificationService notificationService: INotificationService,
		@IClipboardService clipboardService: IClipboardService,
		@ICommandService commandService: ICommandService,
	) {
		super();
		const services: IAnalysisRuntimeServices = {
			webviewWorkbenchService,
			markerService,
			editorService,
			fileService,
			workspaceService,
			configurationService,
			notificationService,
			clipboardService,
			commandService,
		};
		this._register(this.webviewViewService.register(ANALYSIS_SIDEBAR_VIEW_ID, {
			resolve: async (webviewView, token) => {
				if (token.isCancellationRequested) {
					return;
				}
				await this.resolveSidebarView(webviewView, services);
			},
		}));
		this._register(toDisposable(() => {
			clearAnalysisDiagnostics(services);
		}));
	}

	private async resolveSidebarView(webviewView: WebviewView, services: IAnalysisRuntimeServices): Promise<void> {
		const isTr = isOCodeTurkishLanguage();
		const latest = getLatestReport();
		const nonce = createNonce();
		const disposables = new DisposableStore();
		this.sidebarDisposables.value = disposables;
		const webview = webviewView.webview;
		sidebarWebview = webview;
		disposables.add(toDisposable(() => {
			if (sidebarWebview === webview) {
				sidebarWebview = undefined;
			}
		}));
		disposables.add(webviewView.onDispose(() => {
			if (this.sidebarDisposables.value === disposables) {
				this.sidebarDisposables.clear();
			}
		}));
		disposables.add(webview.onMessage(event => {
			const message = parseWebviewMessage(event.message);
			if (message) {
				void handleSidebarMessage(message, services);
			}
		}));
		webview.setHtml(buildAnalysisSidebarHtml({
			nonce,
			...(latest ? { initialReport: latest } : {}),
			isTurkish: isTr,
		}));
	}
}

// ----------------------------------------------------------------------------
// Configuration
// ----------------------------------------------------------------------------

const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
configurationRegistry.registerConfiguration({
	id: 'ocode.analysis',
	title: localize('ocode.analysis.configuration.title', 'O Code Analysis Modes'),
	type: 'object',
	properties: {
		[OCODE_SETTING_ANALYSIS_MAX_FILES]: {
			type: 'number',
			default: OCODE_ANALYSIS_DEFAULT_MAX_FILES,
			minimum: OCODE_ANALYSIS_MIN_MAX_FILES,
			maximum: OCODE_ANALYSIS_MAX_MAX_FILES,
			scope: ConfigurationScope.WINDOW,
			markdownDescription: localize(
				'ocode.analysis.maxFiles.description',
				'Maximum number of workspace files scanned locally per analysis run (default 150). Scanning stays on-device with Strict Zero Data Retention and skips build, vendor, binary, and oversized files.'
			),
		},
	},
});

// ----------------------------------------------------------------------------
// Activity Bar view container and webview view
// ----------------------------------------------------------------------------

const viewContainersRegistry = Registry.as<IViewContainersRegistry>(ViewContainerExtensions.ViewContainersRegistry);
const viewsRegistry = Registry.as<IViewsRegistry>(ViewContainerExtensions.ViewsRegistry);

const analysisViewContainer = viewContainersRegistry.registerViewContainer({
	id: ANALYSIS_VIEW_CONTAINER_ID,
	title: biLocalized('Analysis Modes', 'Çözümleme Kipleri'),
	icon: analysisViewIcon,
	ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [ANALYSIS_VIEW_CONTAINER_ID, { mergeViewWithContainerWhenSingleView: true }]),
	storageId: ANALYSIS_VIEW_CONTAINER_ID,
	hideIfEmpty: false,
	order: 9,
}, ViewContainerLocation.Sidebar);

const analysisViewDescriptor: IViewDescriptor = {
	id: ANALYSIS_SIDEBAR_VIEW_ID,
	name: biLocalized('Analysis Modes', 'Çözümleme Kipleri'),
	containerIcon: analysisViewIcon,
	ctorDescriptor: new SyncDescriptor(WebviewViewPane),
	canToggleVisibility: true,
	canMoveView: true,
	openCommandActionDescriptor: {
		id: `${ANALYSIS_SIDEBAR_VIEW_ID}.open`,
		title: biLocalized('Analysis Modes', 'Çözümleme Kipleri'),
		order: 1,
	},
};
viewsRegistry.registerViews([analysisViewDescriptor], analysisViewContainer);

// ----------------------------------------------------------------------------
// Command Palette actions
// ----------------------------------------------------------------------------

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_ANALYSIS_OPEN_STUDIO,
			title: biLocalized('Open Analysis Modes Studio', 'Çözümleme Kipleri Stüdyosunu Aç'),
			category: ANALYSIS_CATEGORY,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		await openOrRevealAnalysisStudio(getRuntimeServices(accessor), lastActiveMode, { focus: true });
	}
});

function registerAnalysisRunAction(id: string, mode: OCodeAnalysisMode, englishTitle: string, turkishTitle: string): void {
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id,
				title: biLocalized(englishTitle, turkishTitle),
				category: ANALYSIS_CATEGORY,
				f1: true,
			});
		}

		async run(accessor: ServicesAccessor): Promise<void> {
			const services = getRuntimeServices(accessor);
			await runAndPresentAnalysis(services, mode, mode === 'debug' ? lastErrorLog : undefined, { openStudio: true, focusStudio: true, notify: true });
		}
	});
}

registerAnalysisRunAction(OCODE_COMMAND_ANALYSIS_RUN_DEBUG, 'debug', 'Run Debug Analysis', 'Hata Ayıklama Çözümlemesi Çalıştır');
registerAnalysisRunAction(OCODE_COMMAND_ANALYSIS_RUN_TECH_DEBT, 'tech-debt', 'Run Technical Debt Analysis', 'Teknik Borç Çözümlemesi Çalıştır');
registerAnalysisRunAction(OCODE_COMMAND_ANALYSIS_RUN_SECURITY, 'security', 'Run Security Analysis', 'Güvenlik Çözümlemesi Çalıştır');
registerAnalysisRunAction(OCODE_COMMAND_ANALYSIS_RUN_ARCHITECTURE, 'architecture', 'Run Architecture Analysis', 'Mimari ve Performans Çözümlemesi Çalıştır');

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_ANALYSIS_CLEAR_DIAGNOSTICS,
			title: biLocalized('Clear Analysis Diagnostics', 'Çözümleme Tanılamalarını Temizle'),
			category: ANALYSIS_CATEGORY,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const services = getRuntimeServices(accessor);
		const labels = getAnalysisStudioLabels(isOCodeTurkishLanguage());
		clearAnalysisDiagnostics(services);
		await postStudioMessage({ type: 'status', message: labels.statusCleared, busy: false });
		await postSidebarMessage({ type: 'status', message: labels.statusCleared, busy: false });
		services.notificationService.info(pickBilingual('Analysis diagnostics cleared.', 'Çözümleme tanılamaları temizlendi.'));
	}
});

registerWorkbenchContribution2(OCodeAnalysisContribution.ID, OCodeAnalysisContribution, WorkbenchPhase.AfterRestored);
