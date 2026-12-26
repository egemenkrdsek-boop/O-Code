/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code - Embedded Godot Engine, Blender 3D, Motion Video & LibreOffice
 * Document Cores workbench contribution. Registers the Activity Bar sidebar
 * launcher webview, the full interactive Creative & Office Engines Studio tab,
 * commands, configuration, and the renderer-side host bridge for local files
 * and IPC engine execution.
 *
 * Strict Zero Data Retention: all processing and generated artifacts stay on
 * the local machine; zero telemetry, zero external CDN scripts.
 */

import { Codicon } from '../../../../base/common/codicons.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { language } from '../../../../base/common/platform.js';
import { URI } from '../../../../base/common/uri.js';
import { decodeBase64, VSBuffer } from '../../../../base/common/buffer.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ConfigurationScope, Extensions as ConfigurationExtensions, IConfigurationNode, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import {
	IEngineBootstrapResult,
	IEngineExecResult,
	IEngineRuntimeInfo,
	IGodotProjectBundle,
	IGodotScene,
	IBlenderScene,
	ILibreOfficeDocument,
	ILibreOfficeOfficeBundle,
	ILibreOfficePresentation,
	ILibreOfficeSpreadsheet,
	IOCodeEngineProcessService,
	LibreOfficeAppMode,
	LibreOfficeConvertFormat,
	OCodeEngineKind,
	OCodeEnginesTabId,
} from '../../../../platform/ocode/common/ocodeEnginesTypes.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { ViewPaneContainer } from '../../../browser/parts/views/viewPaneContainer.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import {
	Extensions as ViewContainerExtensions,
	IViewContainersRegistry,
	IViewDescriptor,
	IViewsRegistry,
	ViewContainerLocation,
} from '../../../common/views.js';
import { ACTIVE_GROUP, IEditorService } from '../../../services/editor/common/editorService.js';
import { IOverlayWebview } from '../../webview/browser/webview.js';
import { WebviewInput } from '../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../webviewPanel/browser/webviewWorkbenchService.js';
import { WebviewViewPane } from '../../webviewView/browser/webviewViewPane.js';
import { IWebviewViewService, WebviewView } from '../../webviewView/browser/webviewViewService.js';
import { exportSceneObjBundle, exportSceneToBlenderPython, exportSceneToStl, generateBlenderFromPrompt, getBlenderSceneBaseName } from '../common/blenderCore.js';
import { generateGodotFromPrompt, scaffoldGodotProject, serializeTscn } from '../common/godotCore.js';
import { generateOfficeFromPrompt, serializeCsv, serializeFodp, serializeFods, serializeFodt, serializeWriterMarkdown } from '../common/libreofficeCore.js';
import { generateMotionFromPrompt } from '../common/motionCore.js';
import { renderEnginesLauncherHtml, renderEnginesStudioHtml } from './enginesStudioHtml.js';

export const OCODE_ENGINES_SIDEBAR_CONTAINER_ID = 'workbench.view.ocodeEngines';
export const OCODE_ENGINES_SIDEBAR_VIEW_ID = 'ocode.engines.launcher';
export const OCODE_ENGINES_STUDIO_VIEW_TYPE = 'ocode.engines.studio';

export const OCODE_SETTING_GODOT_PATH = 'ocode.engines.godotPath';
export const OCODE_SETTING_BLENDER_PATH = 'ocode.engines.blenderPath';
export const OCODE_SETTING_FFMPEG_PATH = 'ocode.engines.ffmpegPath';
export const OCODE_SETTING_LIBREOFFICE_PATH = 'ocode.engines.libreofficePath';

export const OCODE_COMMAND_OPEN_ENGINES_STUDIO = 'ocode.engines.openStudio';
export const OCODE_COMMAND_OPEN_GODOT = 'ocode.engines.openGodot';
export const OCODE_COMMAND_OPEN_BLENDER = 'ocode.engines.openBlender';
export const OCODE_COMMAND_OPEN_MOTION = 'ocode.engines.openMotion';
export const OCODE_COMMAND_OPEN_LIBREOFFICE = 'ocode.engines.openLibreOffice';
export const OCODE_COMMAND_DETECT_ENGINE_RUNTIMES = 'ocode.engines.detectRuntimes';

const OCODE_CATEGORY_LABEL = localize2('ocode.category', 'O Code');

const ENGINE_DISPLAY_NAMES: Record<OCodeEngineKind, string> = {
	godot: 'Godot',
	blender: 'Blender',
	ffmpeg: 'FFmpeg',
	libreoffice: 'LibreOffice',
};

const ENGINE_KINDS: readonly OCodeEngineKind[] = ['godot', 'blender', 'ffmpeg', 'libreoffice'];

//#region Activity Bar sidebar view container

const enginesViewIcon = registerIcon(
	'ocode-engines-view-icon',
	Codicon.layers,
	localize('ocode.engines.viewIcon', 'O Code Engines view icon'),
);

const viewContainersRegistry = Registry.as<IViewContainersRegistry>(ViewContainerExtensions.ViewContainersRegistry);
const viewsRegistry = Registry.as<IViewsRegistry>(ViewContainerExtensions.ViewsRegistry);

const enginesContainer = viewContainersRegistry.registerViewContainer({
	id: OCODE_ENGINES_SIDEBAR_CONTAINER_ID,
	title: localize2('ocode.engines.container', 'O Code Engines'),
	icon: enginesViewIcon,
	ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [OCODE_ENGINES_SIDEBAR_CONTAINER_ID, { mergeViewWithContainerWhenSingleView: true }]),
	storageId: OCODE_ENGINES_SIDEBAR_CONTAINER_ID,
	hideIfEmpty: false,
	order: 10,
}, ViewContainerLocation.Sidebar);

const enginesLauncherView: IViewDescriptor = {
	id: OCODE_ENGINES_SIDEBAR_VIEW_ID,
	name: localize2('ocode.engines.launcher', 'O Code Engines'),
	containerIcon: enginesViewIcon,
	ctorDescriptor: new SyncDescriptor(WebviewViewPane),
	canToggleVisibility: true,
	canMoveView: false,
	openCommandActionDescriptor: {
		id: `${OCODE_ENGINES_SIDEBAR_VIEW_ID}.open`,
		title: localize2('ocode.engines.launcher', 'O Code Engines'),
	},
};

viewsRegistry.registerViews([enginesLauncherView], enginesContainer);

//#endregion

//#region Host bridge helpers

interface IStudioHostDeps {
	readonly webviewWorkbenchService: IWebviewWorkbenchService;
	readonly fileService: IFileService;
	readonly workspaceContextService: IWorkspaceContextService;
	readonly editorService: IEditorService;
	readonly notificationService: INotificationService;
	readonly configurationService: IConfigurationService;
	readonly engineService: IOCodeEngineProcessService;
}

interface IWorkspaceWriteResult {
	readonly root: string;
	readonly written: Array<{ readonly relativePath: string; readonly absolutePath: string }>;
}

interface IEngineRunSpec {
	readonly kind: OCodeEngineKind;
	readonly args: string[];
	readonly timeoutMs?: number;
	readonly label?: string;
}

interface IEngineActionOutcome {
	readonly ok: boolean;
	readonly result?: IEngineExecResult;
	readonly error?: string;
}

function getStudioHostDeps(accessor: ServicesAccessor): IStudioHostDeps {
	return {
		webviewWorkbenchService: accessor.get(IWebviewWorkbenchService),
		fileService: accessor.get(IFileService),
		workspaceContextService: accessor.get(IWorkspaceContextService),
		editorService: accessor.get(IEditorService),
		notificationService: accessor.get(INotificationService),
		configurationService: accessor.get(IConfigurationService),
		engineService: accessor.get(IOCodeEngineProcessService),
	};
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function toErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function isEngineKind(value: unknown): value is OCodeEngineKind {
	return value === 'godot' || value === 'blender' || value === 'ffmpeg' || value === 'libreoffice';
}

function isEnginesTabId(value: unknown): value is OCodeEnginesTabId {
	return value === 'godot' || value === 'blender' || value === 'motion' || value === 'libreoffice';
}

function isLibreOfficeMode(value: unknown): value is LibreOfficeAppMode {
	return value === 'writer' || value === 'calc' || value === 'impress';
}

const LIBREOFFICE_CONVERT_FORMATS: readonly LibreOfficeConvertFormat[] = ['pdf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'];

function isLibreOfficeConvertFormat(value: unknown): value is LibreOfficeConvertFormat {
	return typeof value === 'string' && (LIBREOFFICE_CONVERT_FORMATS as readonly string[]).includes(value);
}

function isGodotSceneLike(value: unknown): value is IGodotScene {
	const record = asRecord(value);
	return !!record && Array.isArray(record['nodes']);
}

function isGodotBundleLike(value: unknown): value is IGodotProjectBundle {
	const record = asRecord(value);
	if (!record) {
		return false;
	}
	const scene = asRecord(record['scene']);
	return !!scene && Array.isArray(scene['nodes']) && !!asRecord(record['files']);
}

function isBlenderSceneLike(value: unknown): value is IBlenderScene {
	const record = asRecord(value);
	if (!record) {
		return false;
	}
	return Array.isArray(record['objects']) && !!asRecord(record['camera']);
}

function uriToFsPath(uri: URI): string {
	return uri.scheme === 'file' ? uri.fsPath : uri.path;
}

function sanitizeRelativePath(relativePath: string): string | undefined {
	if (typeof relativePath !== 'string') {
		return undefined;
	}
	const normalized = relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
	if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
		return undefined;
	}
	const parts = normalized.split('/');
	if (parts.some(part => part === '' || part === '.' || part === '..' || part.includes('\0'))) {
		return undefined;
	}
	return normalized;
}

async function ensureParentFolders(deps: IStudioHostDeps, folderUri: URI, relativePath: string): Promise<URI> {
	const segments = relativePath.split('/');
	const fileName = segments.pop() ?? '';
	let current = folderUri;
	for (const segment of segments) {
		current = URI.joinPath(current, segment);
		if (!(await deps.fileService.exists(current))) {
			try {
				await deps.fileService.createFolder(current);
			} catch (error) {
				if (!(await deps.fileService.exists(current))) {
					throw error;
				}
			}
		}
	}
	return URI.joinPath(current, fileName);
}

function requireWorkspaceFolder(deps: IStudioHostDeps): URI {
	const folder = deps.workspaceContextService.getWorkspace().folders[0];
	if (!folder) {
		throw new Error(localize('ocode.engines.workspaceRequired', 'Open a folder or workspace first to write files.'));
	}
	return folder.uri;
}

async function writeWorkspaceTextFiles(deps: IStudioHostDeps, files: Record<string, string>): Promise<IWorkspaceWriteResult> {
	const folderUri = requireWorkspaceFolder(deps);
	const written: Array<{ relativePath: string; absolutePath: string }> = [];
	for (const [rawPath, content] of Object.entries(files)) {
		const relativePath = sanitizeRelativePath(rawPath);
		if (!relativePath) {
			throw new Error(`Invalid output path: ${rawPath}`);
		}
		const targetUri = await ensureParentFolders(deps, folderUri, relativePath);
		await deps.fileService.writeFile(targetUri, VSBuffer.fromString(content));
		written.push({ relativePath, absolutePath: uriToFsPath(targetUri) });
	}
	return { root: uriToFsPath(folderUri), written };
}

async function writeWorkspaceBinaryFile(deps: IStudioHostDeps, relativePath: string, buffer: VSBuffer): Promise<{ readonly root: string; readonly relativePath: string; readonly absolutePath: string }> {
	const folderUri = requireWorkspaceFolder(deps);
	const safePath = sanitizeRelativePath(relativePath);
	if (!safePath) {
		throw new Error(`Invalid output path: ${relativePath}`);
	}
	const targetUri = await ensureParentFolders(deps, folderUri, safePath);
	await deps.fileService.writeFile(targetUri, buffer);
	return { root: uriToFsPath(folderUri), relativePath: safePath, absolutePath: uriToFsPath(targetUri) };
}

async function detectEngineRuntimes(deps: IStudioHostDeps): Promise<IEngineRuntimeInfo[]> {
	const overrides: Partial<Record<OCodeEngineKind, string>> = {
		godot: deps.configurationService.getValue<string>(OCODE_SETTING_GODOT_PATH)?.trim() || undefined,
		blender: deps.configurationService.getValue<string>(OCODE_SETTING_BLENDER_PATH)?.trim() || undefined,
		ffmpeg: deps.configurationService.getValue<string>(OCODE_SETTING_FFMPEG_PATH)?.trim() || undefined,
		libreoffice: deps.configurationService.getValue<string>(OCODE_SETTING_LIBREOFFICE_PATH)?.trim() || undefined,
	};
	try {
		return await deps.engineService.detectRuntimes({ overrides });
	} catch {
		return ENGINE_KINDS.map(kind => ({
			kind,
			available: false,
			source: 'builtin-viewport' as const,
			executablePath: '',
			version: '',
			runtimeDir: '',
			downloadUrl: '',
		}));
	}
}

function postToWebview(webview: IOverlayWebview, message: unknown): void {
	webview.postMessage(message).then(undefined, () => undefined);
}

function substituteTokens(args: readonly string[], workspaceRoot: string, filePath: string | undefined): string[] {
	return args.map(arg => arg
		.replace(/\{workspace\}/g, workspaceRoot)
		.replace(/\{file\}/g, filePath ?? ''));
}

function parseRunAfter(raw: unknown): IEngineRunSpec | undefined {
	const record = asRecord(raw);
	if (!record || !isEngineKind(record['kind'])) {
		return undefined;
	}
	const rawArgs = record['args'];
	if (!Array.isArray(rawArgs) || rawArgs.some(arg => typeof arg !== 'string')) {
		return undefined;
	}
	const timeoutMs = typeof record['timeoutMs'] === 'number' && Number.isFinite(record['timeoutMs']) ? record['timeoutMs'] : undefined;
	const label = typeof record['label'] === 'string' ? record['label'] : undefined;
	return { kind: record['kind'], args: rawArgs as string[], timeoutMs, label };
}

async function executeEngineAction(deps: IStudioHostDeps, spec: { readonly kind: OCodeEngineKind; readonly args: string[]; readonly cwd?: string; readonly timeoutMs?: number }): Promise<IEngineActionOutcome> {
	const runtimes = await detectEngineRuntimes(deps);
	const runtime = runtimes.find(candidate => candidate.kind === spec.kind);
	if (!runtime || !runtime.available || !runtime.executablePath) {
		return {
			ok: false,
			error: localize(
				'ocode.engines.runtimeMissing',
				'{0} is not installed. Install the embedded runtime from the Studio or configure ocode.engines.{1}Path.',
				ENGINE_DISPLAY_NAMES[spec.kind],
				spec.kind,
			),
		};
	}
	try {
		const result = await deps.engineService.executeEngine({
			kind: spec.kind,
			args: spec.args,
			cwd: spec.cwd,
			timeoutMs: spec.timeoutMs,
			executablePath: runtime.executablePath,
		});
		return { ok: result.exitCode === 0, result };
	} catch (error) {
		return { ok: false, error: toErrorMessage(error) };
	}
}

function postEngineResult(webview: IOverlayWebview, kind: OCodeEngineKind, label: string | undefined, outcome: IEngineActionOutcome, extra?: { readonly outputPath?: string; readonly renderPath?: string }): void {
	postToWebview(webview, {
		type: 'engineResult',
		kind,
		label,
		ok: outcome.ok,
		result: outcome.result ?? { exitCode: -1, stdout: '', stderr: '', durationMs: 0, command: `${kind}` },
		error: outcome.error,
		outputPath: extra?.outputPath,
		renderPath: extra?.renderPath,
	});
}

function broadcastRuntimes(runtimes: IEngineRuntimeInfo[]): void {
	if (activeSidebarWebview) {
		postToWebview(activeSidebarWebview, { type: 'runtimes', runtimes });
	}
	if (activeStudioWebview) {
		postToWebview(activeStudioWebview, { type: 'runtimes', runtimes });
	}
}

//#region LibreOffice office bundle helpers

interface IOfficeBundlePayload {
	readonly mode: LibreOfficeAppMode;
	readonly slug: string;
	readonly title: string;
	readonly document?: ILibreOfficeDocument;
	readonly spreadsheet?: ILibreOfficeSpreadsheet;
	readonly presentation?: ILibreOfficePresentation;
}

function isLibreOfficeDocumentLike(value: unknown): value is ILibreOfficeDocument {
	const record = asRecord(value);
	return !!record && typeof record['title'] === 'string' && Array.isArray(record['sections']);
}

function isLibreOfficeSpreadsheetLike(value: unknown): value is ILibreOfficeSpreadsheet {
	const record = asRecord(value);
	return !!record && Array.isArray(record['columns']) && typeof record['rows'] === 'number' && !!asRecord(record['cells']);
}

function isLibreOfficePresentationLike(value: unknown): value is ILibreOfficePresentation {
	const record = asRecord(value);
	return !!record && typeof record['title'] === 'string' && Array.isArray(record['slides']);
}

function sanitizeOfficeSlug(raw: string, fallback: string): string {
	const slug = String(raw ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
	return slug || fallback;
}

function parseOfficePayload(raw: unknown): IOfficeBundlePayload | undefined {
	const record = asRecord(raw);
	if (!record || !isLibreOfficeMode(record['mode'])) {
		return undefined;
	}
	const mode = record['mode'];
	const slug = sanitizeOfficeSlug(typeof record['slug'] === 'string' ? record['slug'] : '', `ocode-${mode}`);
	const title = typeof record['title'] === 'string' && record['title'].trim() ? record['title'].trim() : 'O Code Office Document';
	if (mode === 'writer' && isLibreOfficeDocumentLike(record['document'])) {
		return { mode, slug, title, document: record['document'] };
	}
	if (mode === 'calc' && isLibreOfficeSpreadsheetLike(record['spreadsheet'])) {
		return { mode, slug, title, spreadsheet: record['spreadsheet'] };
	}
	if (mode === 'impress' && isLibreOfficePresentationLike(record['presentation'])) {
		return { mode, slug, title, presentation: record['presentation'] };
	}
	return undefined;
}

function serializeOfficePayloadFiles(payload: IOfficeBundlePayload): { readonly files: Record<string, string>; readonly primaryFile: string } {
	const folder = `ocode-office/${payload.slug}`;
	if (payload.mode === 'writer' && payload.document) {
		return {
			files: {
				[`${folder}/${payload.slug}.fodt`]: serializeFodt(payload.document),
				[`${folder}/${payload.slug}.md`]: serializeWriterMarkdown(payload.document),
			},
			primaryFile: `${folder}/${payload.slug}.fodt`,
		};
	}
	if (payload.mode === 'calc' && payload.spreadsheet) {
		return {
			files: {
				[`${folder}/${payload.slug}.fods`]: serializeFods(payload.spreadsheet),
				[`${folder}/${payload.slug}.csv`]: serializeCsv(payload.spreadsheet),
			},
			primaryFile: `${folder}/${payload.slug}.fods`,
		};
	}
	if (payload.mode === 'impress' && payload.presentation) {
		return {
			files: {
				[`${folder}/${payload.slug}.fodp`]: serializeFodp(payload.presentation),
			},
			primaryFile: `${folder}/${payload.slug}.fodp`,
		};
	}
	throw new Error('Invalid office bundle payload.');
}

function parentDirectoryOf(filePath: string): string {
	const index = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
	return index >= 0 ? filePath.slice(0, index) : filePath;
}

//#endregion

//#endregion

//#region Studio singleton & message handling

let activeSidebarWebview: IOverlayWebview | undefined;
let activeStudioWebview: IOverlayWebview | undefined;
let studioWebviewInput: WebviewInput | undefined;
let pendingStudioTab: OCodeEnginesTabId = 'godot';

function openOCodeEnginesStudio(deps: IStudioHostDeps, initialTab: OCodeEnginesTabId = 'godot'): void {
	if (studioWebviewInput && !studioWebviewInput.isDisposed()) {
		deps.webviewWorkbenchService.revealWebview(studioWebviewInput, ACTIVE_GROUP, false);
		postToWebview(studioWebviewInput.webview, { type: 'selectTab', tab: initialTab });
		return;
	}

	const title = localize('ocode.engines.studio.title', 'O Code Creative Engines Studio');
	const input = deps.webviewWorkbenchService.openWebview(
		{
			providedViewType: OCODE_ENGINES_STUDIO_VIEW_TYPE,
			title,
			options: { retainContextWhenHidden: true, enableFindWidget: false },
			contentOptions: { allowScripts: true, allowForms: false, localResourceRoots: [] },
			extension: undefined,
		},
		OCODE_ENGINES_STUDIO_VIEW_TYPE,
		title,
		Codicon.layers,
		{ preserveFocus: false },
	);

	studioWebviewInput = input;
	activeStudioWebview = input.webview;
	pendingStudioTab = initialTab;
	const disposables = new DisposableStore();

	input.onWillDispose(() => {
		if (studioWebviewInput === input) {
			studioWebviewInput = undefined;
		}
		if (activeStudioWebview === input.webview) {
			activeStudioWebview = undefined;
		}
		disposables.dispose();
	});

	input.webview.setHtml(renderEnginesStudioHtml(language));
	disposables.add(input.webview.onMessage(event => {
		void handleStudioMessage(event.message, deps, input.webview);
	}));
}

async function handleStudioMessage(raw: unknown, deps: IStudioHostDeps, webview: IOverlayWebview): Promise<void> {
	const message = asRecord(raw);
	if (!message || typeof message['type'] !== 'string') {
		return;
	}
	const type = message['type'];
	activeStudioWebview = webview;

	try {
		switch (type) {
			case 'ready': {
				const runtimes = await detectEngineRuntimes(deps);
				broadcastRuntimes(runtimes);
				postToWebview(webview, { type: 'selectTab', tab: pendingStudioTab });
				pendingStudioTab = 'godot';
				break;
			}
			case 'detectRuntimes': {
				const runtimes = await detectEngineRuntimes(deps);
				broadcastRuntimes(runtimes);
				break;
			}
			case 'godotProject': {
				const prompt = typeof message['prompt'] === 'string' ? message['prompt'].trim() : '';
				let bundle: IGodotProjectBundle;
				if (prompt) {
					bundle = generateGodotFromPrompt(prompt);
				} else {
					const rawTemplate = message['template'];
					const template = rawTemplate === '3d-arena' || rawTemplate === 'topdown-rpg' || rawTemplate === 'ai-sandbox' ? rawTemplate : '2d-platformer';
					const rawName = typeof message['projectName'] === 'string' ? message['projectName'].trim() : '';
					const projectName = rawName || `O Code ${template === '2d-platformer' ? '2D Platformer' : template === '3d-arena' ? '3D Arena' : template === 'topdown-rpg' ? 'Topdown RPG' : 'AI Sandbox'}`;
					bundle = scaffoldGodotProject(projectName, template);
				}
				postToWebview(webview, { type: 'godotProject', bundle });
				break;
			}
			case 'writeGodotProject': {
				const rawBundle = message['bundle'];
				if (!isGodotBundleLike(rawBundle)) {
					throw new Error('Invalid Godot project payload.');
				}
				const rawScene = message['scene'];
				const scene = isGodotSceneLike(rawScene) ? rawScene : rawBundle.scene;
				const files: Record<string, string> = {};
				for (const [key, value] of Object.entries(rawBundle.files)) {
					if (typeof value === 'string') {
						files[key] = value;
					}
				}
				files['scenes/main.tscn'] = serializeTscn(scene);
				const result = await writeWorkspaceTextFiles(deps, files);
				postToWebview(webview, { type: 'filesWritten', tag: 'godot-project', root: result.root, paths: result.written.map(entry => entry.relativePath) });
				const runAfter = parseRunAfter(message['runAfter']);
				if (runAfter) {
					const args = substituteTokens(runAfter.args, result.root, undefined);
					const outcome = await executeEngineAction(deps, { kind: runAfter.kind, args, cwd: result.root, timeoutMs: runAfter.timeoutMs });
					postEngineResult(webview, runAfter.kind, runAfter.label, outcome);
				}
				break;
			}
			case 'blenderPrompt': {
				const prompt = typeof message['prompt'] === 'string' ? message['prompt'].trim() : '';
				if (!prompt) {
					throw new Error('Prompt is required.');
				}
				const result = generateBlenderFromPrompt(prompt);
				postToWebview(webview, { type: 'blenderScene', result });
				break;
			}
			case 'blenderPython': {
				const scene = message['scene'];
				if (!isBlenderSceneLike(scene)) {
					throw new Error('Invalid Blender scene payload.');
				}
				const requestId = typeof message['requestId'] === 'number' ? message['requestId'] : 0;
				const script = exportSceneToBlenderPython(scene);
				postToWebview(webview, { type: 'blenderPythonResult', requestId, script });
				break;
			}
			case 'blenderExport': {
				const scene = message['scene'];
				if (!isBlenderSceneLike(scene)) {
					throw new Error('Invalid Blender scene payload.');
				}
				const format = typeof message['format'] === 'string' ? message['format'] : '';
				const baseName = getBlenderSceneBaseName(scene);
				let files: Record<string, string>;
				let primaryRelative = '';
				if (format === 'obj') {
					const bundle = exportSceneObjBundle(scene);
					primaryRelative = `exports/${bundle.objFileName}`;
					files = {
						[primaryRelative]: bundle.obj,
						[`exports/${bundle.mtlFileName}`]: bundle.mtl,
					};
				} else if (format === 'stl') {
					primaryRelative = `exports/${baseName}.stl`;
					files = { [primaryRelative]: exportSceneToStl(scene) };
				} else if (format === 'python') {
					primaryRelative = `exports/${baseName}.py`;
					files = { [primaryRelative]: exportSceneToBlenderPython(scene) };
				} else {
					throw new Error(`Unsupported Blender export format: ${format}`);
				}
				const result = await writeWorkspaceTextFiles(deps, files);
				postToWebview(webview, { type: 'filesWritten', tag: 'blender-export', root: result.root, paths: result.written.map(entry => entry.relativePath) });
				const runAfter = parseRunAfter(message['runAfter']);
				if (runAfter) {
					const primaryWritten = result.written.find(entry => entry.relativePath === primaryRelative);
					const absoluteFilePath = primaryWritten?.absolutePath ?? '';
					const args = substituteTokens(runAfter.args, result.root, absoluteFilePath);
					const outcome = await executeEngineAction(deps, { kind: runAfter.kind, args, cwd: result.root, timeoutMs: runAfter.timeoutMs });
					let renderPath: string | undefined;
					if (outcome.ok && runAfter.kind === 'blender' && absoluteFilePath) {
						const renderAbsolute = absoluteFilePath.replace(/\.py$/i, '_render.png');
						const renderRelative = primaryRelative.replace(/\.py$/i, '_render.png');
						try {
							const renderUri = URI.file(renderAbsolute);
							if (await deps.fileService.exists(renderUri)) {
								renderPath = renderRelative;
								await deps.editorService.openEditor({ resource: renderUri, options: { pinned: false } });
							}
						} catch {
							// Opening the rendered image is best effort.
						}
					}
					postEngineResult(webview, runAfter.kind, runAfter.label, outcome, { renderPath });
				}
				break;
			}
			case 'motionPrompt': {
				const prompt = typeof message['prompt'] === 'string' ? message['prompt'].trim() : '';
				if (!prompt) {
					throw new Error('Prompt is required.');
				}
				const composition = generateMotionFromPrompt(prompt);
				postToWebview(webview, { type: 'motionComposition', composition });
				break;
			}
			case 'generateOffice': {
				const prompt = typeof message['prompt'] === 'string' ? message['prompt'].trim() : '';
				const preferredMode = isLibreOfficeMode(message['mode']) ? message['mode'] : undefined;
				const bundle: ILibreOfficeOfficeBundle = generateOfficeFromPrompt(prompt, preferredMode);
				postToWebview(webview, { type: 'officeBundle', bundle });
				break;
			}
			case 'writeOfficeBundle': {
				const payload = parseOfficePayload(message['payload'] ?? message['bundle']);
				if (!payload) {
					throw new Error('Invalid office bundle payload.');
				}
				const { files } = serializeOfficePayloadFiles(payload);
				const result = await writeWorkspaceTextFiles(deps, files);
				postToWebview(webview, {
					type: 'filesWritten',
					tag: 'office-bundle',
					slug: payload.slug,
					root: result.root,
					paths: result.written.map(entry => entry.relativePath),
				});
				break;
			}
			case 'convertOffice': {
				const payload = parseOfficePayload(message['payload'] ?? message['bundle']);
				if (!payload) {
					throw new Error('Invalid office bundle payload.');
				}
				const format: LibreOfficeConvertFormat = isLibreOfficeConvertFormat(message['format'])
					? message['format']
					: 'pdf';
				const { files, primaryFile } = serializeOfficePayloadFiles(payload);
				const result = await writeWorkspaceTextFiles(deps, files);
				const primaryWritten = result.written.find(entry => entry.relativePath === primaryFile);
				const inputAbsolute = primaryWritten?.absolutePath ?? '';
				const baseRelative = primaryFile.replace(/\.[A-Za-z0-9]+$/, '');
				const outputRelative = `${baseRelative}.${format}`;
				const outputAbsolute = inputAbsolute.replace(/\.[A-Za-z0-9]+$/, `.${format}`);
				const outcome = await executeEngineAction(deps, {
					kind: 'libreoffice',
					args: ['--headless', '--convert-to', format, '--outdir', parentDirectoryOf(inputAbsolute), inputAbsolute],
					timeoutMs: 180_000,
				});
				let finalOutcome = outcome;
				let outputPath: string | undefined;
				if (outcome.ok) {
					let exists = false;
					try {
						exists = await deps.fileService.exists(URI.file(outputAbsolute));
					} catch {
						exists = false;
					}
					if (exists) {
						outputPath = outputRelative;
						if (format === 'pdf') {
							try {
								await deps.editorService.openEditor({ resource: URI.file(outputAbsolute), options: { pinned: false } });
							} catch {
								// Opening the converted PDF is best effort.
							}
						}
					} else {
						finalOutcome = {
							ok: false,
							result: outcome.result,
							error: 'LibreOffice conversion finished without producing the output file.',
						};
					}
				}
				postEngineResult(webview, 'libreoffice', `office-${format}`, finalOutcome, { outputPath });
				break;
			}
			case 'writeText': {
				const relativePath = typeof message['path'] === 'string' ? message['path'] : '';
				const content = typeof message['content'] === 'string' ? message['content'] : '';
				const safePath = sanitizeRelativePath(relativePath);
				if (!safePath) {
					throw new Error(`Invalid output path: ${relativePath}`);
				}
				const result = await writeWorkspaceTextFiles(deps, { [safePath]: content });
				postToWebview(webview, {
					type: 'filesWritten',
					tag: typeof message['tag'] === 'string' ? message['tag'] : undefined,
					slug: typeof message['slug'] === 'string' ? message['slug'] : undefined,
					root: result.root,
					paths: [safePath],
				});
				break;
			}
			case 'writeBinary': {
				const relativePath = typeof message['path'] === 'string' ? message['path'] : '';
				const base64 = typeof message['base64'] === 'string' ? message['base64'] : '';
				if (!base64) {
					throw new Error('Empty binary payload.');
				}
				const buffer = decodeBase64(base64);
				const result = await writeWorkspaceBinaryFile(deps, relativePath, buffer);
				postToWebview(webview, {
					type: 'filesWritten',
					tag: typeof message['tag'] === 'string' ? message['tag'] : undefined,
					slug: typeof message['slug'] === 'string' ? message['slug'] : undefined,
					root: result.root,
					paths: [result.relativePath],
				});
				break;
			}
			case 'runEngine': {
				const rawKind = message['kind'];
				if (!isEngineKind(rawKind)) {
					throw new Error('Unsupported engine kind.');
				}
				const rawArgs = message['args'];
				if (!Array.isArray(rawArgs) || rawArgs.some(arg => typeof arg !== 'string')) {
					throw new Error('Engine arguments must be strings.');
				}
				const cwdRelative = typeof message['cwdRelative'] === 'string' ? sanitizeRelativePath(message['cwdRelative']) : undefined;
				let cwd: string | undefined;
				let workspaceRoot = '';
				const folder = deps.workspaceContextService.getWorkspace().folders[0];
				if (folder) {
					workspaceRoot = uriToFsPath(folder.uri);
					cwd = cwdRelative ? uriToFsPath(URI.joinPath(folder.uri, cwdRelative)) : workspaceRoot;
				}
				const args = substituteTokens(rawArgs as string[], workspaceRoot, undefined);
				const timeoutMs = typeof message['timeoutMs'] === 'number' ? message['timeoutMs'] : undefined;
				const label = typeof message['label'] === 'string' ? message['label'] : undefined;
				const outputPath = typeof message['outputPath'] === 'string' ? message['outputPath'] : undefined;
				const outcome = await executeEngineAction(deps, { kind: rawKind, args, cwd, timeoutMs });
				postEngineResult(webview, rawKind, label, outcome, { outputPath });
				break;
			}
			case 'bootstrapRuntime': {
				const rawKind = message['kind'];
				if (!isEngineKind(rawKind)) {
					throw new Error('Unsupported engine kind.');
				}
				let bootstrapResult: IEngineBootstrapResult;
				try {
					bootstrapResult = await deps.engineService.bootstrapRuntime({ kind: rawKind });
				} catch (error) {
					bootstrapResult = {
						kind: rawKind,
						success: false,
						runtimeDir: '',
						executablePath: '',
						version: '',
						message: toErrorMessage(error),
					};
				}
				postToWebview(webview, { type: 'bootstrapResult', kind: rawKind, result: bootstrapResult });
				const runtimes = await detectEngineRuntimes(deps);
				broadcastRuntimes(runtimes);
				break;
			}
			default:
				break;
		}
	} catch (error) {
		postToWebview(webview, { type: 'error', message: toErrorMessage(error) });
	}
}

//#endregion

//#region Contribution

export class OCodeEnginesContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.ocodeEngines';

	constructor(
		@IWebviewViewService private readonly webviewViewService: IWebviewViewService,
		@IWebviewWorkbenchService private readonly webviewWorkbenchService: IWebviewWorkbenchService,
		@IFileService private readonly fileService: IFileService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@IEditorService private readonly editorService: IEditorService,
		@INotificationService private readonly notificationService: INotificationService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IOCodeEngineProcessService private readonly engineService: IOCodeEngineProcessService,
	) {
		super();
		this._register(this.webviewViewService.register(OCODE_ENGINES_SIDEBAR_VIEW_ID, {
			resolve: async (webviewView: WebviewView) => {
				await this.resolveSidebarView(webviewView);
			},
		}));
	}

	private getHostDeps(): IStudioHostDeps {
		return {
			webviewWorkbenchService: this.webviewWorkbenchService,
			fileService: this.fileService,
			workspaceContextService: this.workspaceContextService,
			editorService: this.editorService,
			notificationService: this.notificationService,
			configurationService: this.configurationService,
			engineService: this.engineService,
		};
	}

	private async resolveSidebarView(webviewView: WebviewView): Promise<void> {
		const disposables = new DisposableStore();
		webviewView.onDispose(() => {
			if (activeSidebarWebview === webviewView.webview) {
				activeSidebarWebview = undefined;
			}
			disposables.dispose();
		});

		activeSidebarWebview = webviewView.webview;
		webviewView.webview.setHtml(renderEnginesLauncherHtml(language));

		disposables.add(webviewView.webview.onMessage(async event => {
			const message = asRecord(event.message);
			if (!message || typeof message['type'] !== 'string') {
				return;
			}
			const deps = this.getHostDeps();
			if (message['type'] === 'ready' || message['type'] === 'detectRuntimes') {
				const runtimes = await detectEngineRuntimes(deps);
				postToWebview(webviewView.webview, { type: 'runtimes', runtimes });
			} else if (message['type'] === 'openTab') {
				const tab = isEnginesTabId(message['tab']) ? message['tab'] : 'godot';
				openOCodeEnginesStudio(deps, tab);
			}
		}));
	}
}

registerWorkbenchContribution2(OCodeEnginesContribution.ID, OCodeEnginesContribution, WorkbenchPhase.AfterRestored);

//#endregion

//#region Configuration & actions

const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
const enginesConfiguration: IConfigurationNode = {
	id: 'ocode',
	title: localize('ocode.configuration.title', 'O Code'),
	type: 'object',
	properties: {
		[OCODE_SETTING_GODOT_PATH]: {
			type: 'string',
			default: '',
			scope: ConfigurationScope.MACHINE,
			markdownDescription: localize(
				'ocode.engines.godotPath.description',
				'Optional path to a Godot 4 executable. Leave empty to auto-detect the embedded runtime in `~/.o-code/engines/godot/` or `godot4`/`godot` on PATH.',
			),
		},
		[OCODE_SETTING_BLENDER_PATH]: {
			type: 'string',
			default: '',
			scope: ConfigurationScope.MACHINE,
			markdownDescription: localize(
				'ocode.engines.blenderPath.description',
				'Optional path to a Blender executable. Leave empty to auto-detect the embedded runtime in `~/.o-code/engines/blender/` or `blender` on PATH.',
			),
		},
		[OCODE_SETTING_FFMPEG_PATH]: {
			type: 'string',
			default: '',
			scope: ConfigurationScope.MACHINE,
			markdownDescription: localize(
				'ocode.engines.ffmpegPath.description',
				'Optional path to an FFmpeg executable used for `.mp4` video export. Leave empty to auto-detect the embedded runtime in `~/.o-code/engines/ffmpeg/` or `ffmpeg` on PATH.',
			),
		},
		[OCODE_SETTING_LIBREOFFICE_PATH]: {
			type: 'string',
			default: '',
			scope: ConfigurationScope.MACHINE,
			markdownDescription: localize(
				'ocode.engines.libreofficePath.description',
				'Optional path to a LibreOffice executable (`soffice.com` or `soffice`) used for headless PDF / DOCX / XLSX / PPTX conversion. Leave empty to auto-detect the embedded runtime in `~/.o-code/engines/libreoffice/`, standard system install locations, or `soffice`/`libreoffice` on PATH.',
			),
		},
	},
};
configurationRegistry.registerConfiguration(enginesConfiguration);

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_OPEN_ENGINES_STUDIO,
			title: localize2('ocode.engines.openStudio.title', 'Open Creative Engines Studio'),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	run(accessor: ServicesAccessor): void {
		openOCodeEnginesStudio(getStudioHostDeps(accessor), 'godot');
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_OPEN_GODOT,
			title: localize2('ocode.engines.openGodot.title', 'Open Godot Engine Core'),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	run(accessor: ServicesAccessor): void {
		openOCodeEnginesStudio(getStudioHostDeps(accessor), 'godot');
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_OPEN_BLENDER,
			title: localize2('ocode.engines.openBlender.title', 'Open Blender 3D Core'),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	run(accessor: ServicesAccessor): void {
		openOCodeEnginesStudio(getStudioHostDeps(accessor), 'blender');
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_OPEN_MOTION,
			title: localize2('ocode.engines.openMotion.title', 'Open Motion Video Core'),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	run(accessor: ServicesAccessor): void {
		openOCodeEnginesStudio(getStudioHostDeps(accessor), 'motion');
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_OPEN_LIBREOFFICE,
			title: localize2('ocode.engines.openLibreOffice.title', 'Open LibreOffice Document Core'),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	run(accessor: ServicesAccessor): void {
		openOCodeEnginesStudio(getStudioHostDeps(accessor), 'libreoffice');
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_DETECT_ENGINE_RUNTIMES,
			title: localize2('ocode.engines.detectRuntimes.title', 'Detect Embedded Engine Runtimes'),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const deps = getStudioHostDeps(accessor);
		const runtimes = await detectEngineRuntimes(deps);
		broadcastRuntimes(runtimes);
		const parts = runtimes.map(runtime => {
			const name = ENGINE_DISPLAY_NAMES[runtime.kind];
			if (runtime.available) {
				const source = runtime.source === 'embedded'
					? localize('ocode.engines.runtimeSourceEmbedded', 'Embedded')
					: localize('ocode.engines.runtimeSourceSystem', 'System');
				return `${name}: ${runtime.version || 'OK'} (${source})`;
			}
			return `${name}: ${localize('ocode.engines.runtimeNotInstalled', 'Not Installed')}`;
		});
		deps.notificationService.info(localize(
			'ocode.engines.detect.summary',
			'Embedded Engine Runtimes — {0}',
			parts.join('  |  '),
		));
	}
});

//#endregion
