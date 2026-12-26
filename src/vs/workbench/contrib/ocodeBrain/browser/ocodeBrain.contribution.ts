/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code Second Brain ("Ikinci Beyin") workbench contribution.
 *
 * Wires:
 *  - Activity Bar container + sidebar WebviewView (`Second Brain`)
 *  - Full interactive Second Brain & Knowledge Graph Studio webview editor tab
 *  - Local workspace vault persistence at `.o-code/second-brain/` (Strict ZDR)
 *  - Commands for studio, new note, selection capture, workspace indexing,
 *    and programmatic context pack generation for Swarm / Analysis modes
 *  - Settings `ocode.brain.vaultPath` and `ocode.brain.maxIndexedFiles`
 */

import { VSBuffer } from '../../../../base/common/buffer.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Event } from '../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { language } from '../../../../base/common/platform.js';
import { extUri } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { ICodeEditorService } from '../../../../editor/browser/services/codeEditorService.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IClipboardService } from '../../../../platform/clipboard/common/clipboardService.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ConfigurationScope, Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { IFileService, type IFileStat } from '../../../../platform/files/common/files.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import {
	BRAIN_DEFAULT_MAX_INDEXED_FILES,
	BRAIN_DEFAULT_VAULT_PATH,
	type IBrainContextPack,
	type IBrainNote,
	type IBrainNoteDraft,
	type IBrainSearchHit,
} from '../../../../platform/ocode/common/ocodeBrainTypes.js';
import { IProgressService, ProgressLocation } from '../../../../platform/progress/common/progress.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { IWorkspaceContextService, type IWorkspaceFolder } from '../../../../platform/workspace/common/workspace.js';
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
import type { IOverlayWebview } from '../../webview/browser/webview.js';
import type { WebviewInput } from '../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../webviewPanel/browser/webviewWorkbenchService.js';
import { WebviewViewPane } from '../../webviewView/browser/webviewViewPane.js';
import { IWebviewViewService, type WebviewView } from '../../webviewView/browser/webviewViewService.js';
import {
	buildBrainSidebarHtml,
	buildBrainStudioHtml,
	getBrainStrings,
	parseBrainWebviewRequest,
	resolveBrainLocale,
	type IBrainSearchResultsMessage,
	type IBrainStateMessage,
	type IBrainToastMessage,
} from './brainStudioHtml.js';
import {
	createStarterBrainNotes,
	indexWorkspaceFile,
	isBrainIndexableWorkspaceFile,
	OCodeSecondBrainEngine,
	parseBrainMarkdown,
	serializeBrainMarkdown,
	shouldSkipBrainIndexPath,
} from '../common/brainEngine.js';

const BRAIN_CONTAINER_ID = 'workbench.view.ocodeBrain';
const BRAIN_SIDEBAR_VIEW_ID = 'ocode.brain.sidebar';
const BRAIN_STUDIO_VIEW_TYPE = 'ocode.brain.studio';

const OCODE_BRAIN_SETTING_VAULT_PATH = 'ocode.brain.vaultPath';
const OCODE_BRAIN_SETTING_MAX_INDEXED_FILES = 'ocode.brain.maxIndexedFiles';

const OCODE_BRAIN_COMMAND_OPEN_STUDIO = 'ocode.brain.openStudio';
const OCODE_BRAIN_COMMAND_NEW_NOTE = 'ocode.brain.newNote';
const OCODE_BRAIN_COMMAND_CAPTURE_SELECTION = 'ocode.brain.captureSelection';
const OCODE_BRAIN_COMMAND_INDEX_WORKSPACE = 'ocode.brain.indexWorkspace';
const OCODE_BRAIN_COMMAND_GET_CONTEXT_PACK = 'ocode.brain.getContextPack';

const MAX_INDEXED_FILE_BYTES = 512 * 1024;
const MAX_CONTEXT_PACK_TOP_K = 6;

interface IWorkspaceCandidate {
	readonly relativePath: string;
	readonly resource: URI;
}

interface IIndexSummary {
	readonly indexed: number;
	readonly scanned: number;
	readonly totalNotes: number;
}

interface IOpenStudioOptions {
	readonly noteId?: string;
	readonly newNote?: boolean;
}

function toErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
	const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
	return Math.min(max, Math.max(min, numeric));
}

function normalizeVaultRelativePath(value: unknown): string {
	const raw = typeof value === 'string' ? value.trim().replace(/\\/g, '/') : '';
	const segments = raw.split('/').map(segment => segment.trim()).filter(segment => segment.length > 0 && segment !== '.' && segment !== '..');
	if (segments.length === 0) {
		return BRAIN_DEFAULT_VAULT_PATH;
	}
	return segments.join('/');
}

function chooseCodeFence(text: string): string {
	let fence = '```';
	while (text.includes(fence)) {
		fence += '`';
	}
	return fence;
}

function indexPriority(relativePath: string): number {
	const lower = relativePath.toLowerCase();
	const base = lower.split('/').pop() ?? lower;
	if (base === 'package.json') {
		return 0;
	}
	if (base === 'readme.md' || base === 'readme.markdown' || base.startsWith('readme.')) {
		return 1;
	}
	if (lower.includes('/adr') || /adr[-_]?\d+/i.test(base) || base.includes('decision')) {
		return 2;
	}
	if (base.endsWith('.md') || base.endsWith('.markdown')) {
		return 3;
	}
	if (base.endsWith('.gd') || base.endsWith('.py')) {
		return 4;
	}
	return 5;
}

// ---------------------------------------------------------------------------
// Local vault store (IFileService backed, 100% local, Strict ZDR)
// ---------------------------------------------------------------------------

/**
 * Persists Second Brain Markdown notes under `<workspace>/.o-code/second-brain/`.
 * When no workspace folder is open the store runs in ephemeral in-memory mode
 * and seeds the starter notes so the knowledge graph still works.
 */
class BrainVaultStore extends Disposable {

	private readonly engineInstance: OCodeSecondBrainEngine;
	private loadPromise: Promise<void> | undefined;

	constructor(
		private readonly fileService: IFileService,
		private readonly workspaceContextService: IWorkspaceContextService,
		private readonly configurationService: IConfigurationService,
		private readonly logService: ILogService,
	) {
		super();
		this.engineInstance = new OCodeSecondBrainEngine();
	}

	get engine(): OCodeSecondBrainEngine {
		return this.engineInstance;
	}

	get vaultPath(): string {
		return normalizeVaultRelativePath(this.configurationService.getValue<string>(OCODE_BRAIN_SETTING_VAULT_PATH));
	}

	get maxIndexedFiles(): number {
		return clampNumber(this.configurationService.getValue<number>(OCODE_BRAIN_SETTING_MAX_INDEXED_FILES), 1, 2000, BRAIN_DEFAULT_MAX_INDEXED_FILES);
	}

	get isEphemeral(): boolean {
		return !this.primaryFolder;
	}

	get workspaceName(): string {
		const folder = this.primaryFolder;
		if (folder) {
			return folder.name;
		}
		return resolveBrainLocale(language) === 'tr' ? 'Çalışma Alanı' : 'Workspace';
	}

	private get primaryFolder(): IWorkspaceFolder | undefined {
		const folders = this.workspaceContextService.getWorkspace().folders;
		return folders.length > 0 ? folders[0] : undefined;
	}

	private get vaultUri(): URI | undefined {
		const folder = this.primaryFolder;
		if (!folder) {
			return undefined;
		}
		return URI.joinPath(folder.uri, ...this.vaultPath.split('/').filter(Boolean));
	}

	ensureLoaded(): Promise<void> {
		if (!this.loadPromise) {
			this.loadPromise = this.loadFromDisk();
		}
		return this.loadPromise;
	}

	reload(): Promise<void> {
		if (!this.vaultUri && this.engineInstance.size > 0) {
			return Promise.resolve();
		}
		this.loadPromise = this.loadFromDisk();
		return this.loadPromise;
	}

	resetForWorkspaceChange(): Promise<void> {
		this.loadPromise = undefined;
		this.engineInstance.setNotes([]);
		return this.reload();
	}

	getNoteResource(note: IBrainNote): URI | undefined {
		const vaultUri = this.vaultUri;
		return vaultUri ? URI.joinPath(vaultUri, `${note.slug}.md`) : undefined;
	}

	async search(query: string, limit: number): Promise<IBrainSearchHit[]> {
		await this.ensureLoaded();
		return this.engineInstance.search(query, limit);
	}

	async buildContextPack(query: string, topK: number = MAX_CONTEXT_PACK_TOP_K): Promise<IBrainContextPack> {
		await this.ensureLoaded();
		return this.engineInstance.buildContextPack(query, topK);
	}

	async saveDraft(draft: IBrainNoteDraft): Promise<IBrainNote> {
		await this.ensureLoaded();
		const existing = draft.id ? this.engineInstance.getNote(draft.id) : undefined;
		const timestamp = new Date().toISOString();
		let saved: IBrainNote;
		if (existing) {
			saved = this.engineInstance.updateNote(existing.id, {
				title: draft.title,
				category: draft.category,
				tags: draft.tags,
				body: draft.body,
			}) ?? existing;
		} else {
			saved = this.engineInstance.createNote({
				title: draft.title,
				category: draft.category,
				tags: draft.tags,
				body: draft.body,
				createdAt: timestamp,
				updatedAt: timestamp,
			});
		}
		if (this.vaultUri) {
			try {
				await this.ensureVaultFolder();
				await this.writeNoteFile(saved);
			} catch (error) {
				this.logService.warn(`[O Code Second Brain] Failed to save note ${saved.slug}: ${toErrorMessage(error)}`);
			}
		}
		return saved;
	}

	async deleteNote(id: string): Promise<boolean> {
		await this.ensureLoaded();
		const note = this.engineInstance.getNote(id);
		if (!note) {
			return false;
		}
		const vaultUri = this.vaultUri;
		if (vaultUri) {
			const resource = URI.joinPath(vaultUri, `${note.slug}.md`);
			try {
				if (await this.fileService.exists(resource)) {
					await this.fileService.del(resource, { useTrash: true, recursive: false });
				}
			} catch (error) {
				this.logService.warn(`[O Code Second Brain] Failed to delete note file ${note.slug}: ${toErrorMessage(error)}`);
			}
		}
		this.engineInstance.removeNote(note.id);
		return true;
	}

	async indexWorkspace(onProgress?: (indexed: number, total: number) => void): Promise<IIndexSummary> {
		await this.ensureLoaded();
		const folders = this.workspaceContextService.getWorkspace().folders;
		if (folders.length === 0) {
			return { indexed: 0, scanned: 0, totalNotes: this.engineInstance.size };
		}
		const limit = this.maxIndexedFiles;
		const maxCandidates = Math.max(limit * 4, 240);
		const candidates: IWorkspaceCandidate[] = [];
		for (const folder of folders) {
			if (candidates.length >= maxCandidates) {
				break;
			}
			await this.collectWorkspaceFiles(folder.uri, folder.name, candidates, maxCandidates);
		}
		candidates.sort((a, b) => (
			indexPriority(a.relativePath) - indexPriority(b.relativePath)
			|| a.relativePath.length - b.relativePath.length
			|| a.relativePath.localeCompare(b.relativePath)
		));
		const selected = candidates.slice(0, limit);
		const timestamp = new Date().toISOString();
		const prepared: IBrainNote[] = [];
		let indexedCount = 0;
		for (const candidate of selected) {
			try {
				const stat = await this.fileService.stat(candidate.resource);
				if (typeof stat.size === 'number' && stat.size > MAX_INDEXED_FILE_BYTES) {
					onProgress?.(indexedCount, selected.length);
					continue;
				}
				const content = await this.fileService.readFile(candidate.resource);
				const note = indexWorkspaceFile(candidate.relativePath, content.value.toString(), timestamp);
				if (note) {
					const existing = this.engineInstance.getNote(note.id);
					if (existing) {
						note.createdAt = existing.createdAt;
					}
					this.engineInstance.upsertNote(note);
					prepared.push(note);
					indexedCount++;
				}
			} catch (error) {
				this.logService.warn(`[O Code Second Brain] Failed to index ${candidate.relativePath}: ${toErrorMessage(error)}`);
			}
			onProgress?.(indexedCount, selected.length);
		}
		if (this.vaultUri && prepared.length > 0) {
			try {
				await this.ensureVaultFolder();
				for (const note of prepared) {
					await this.writeNoteFile(note);
				}
			} catch (error) {
				this.logService.warn(`[O Code Second Brain] Failed to write indexed notes: ${toErrorMessage(error)}`);
			}
		}
		return { indexed: indexedCount, scanned: selected.length, totalNotes: this.engineInstance.size };
	}

	private async loadFromDisk(): Promise<void> {
		const vaultUri = this.vaultUri;
		const loaded: IBrainNote[] = [];
		if (vaultUri && await this.fileService.exists(vaultUri)) {
			try {
				const stat = await this.fileService.resolve(vaultUri);
				for (const child of stat.children ?? []) {
					if (!child.isFile || !child.name.toLowerCase().endsWith('.md')) {
						continue;
					}
					try {
						const content = await this.fileService.readFile(child.resource);
						const slug = child.name.replace(/\.md$/i, '');
						const relative = `${this.vaultPath}/${child.name}`;
						loaded.push(parseBrainMarkdown(content.value.toString(), slug, relative));
					} catch (error) {
						this.logService.warn(`[O Code Second Brain] Failed to read note ${child.name}: ${toErrorMessage(error)}`);
					}
				}
			} catch (error) {
				this.logService.warn(`[O Code Second Brain] Failed to resolve vault folder: ${toErrorMessage(error)}`);
			}
		}
		if (loaded.length === 0) {
			const seeds = createStarterBrainNotes();
			const vaultRel = this.vaultPath;
			for (const seed of seeds) {
				seed.filePath = `${vaultRel}/${seed.slug}.md`;
			}
			this.engineInstance.setNotes(seeds);
			if (vaultUri) {
				await this.persistNotes(seeds);
			}
		} else {
			this.engineInstance.setNotes(loaded);
		}
	}

	private async persistNotes(notes: readonly IBrainNote[]): Promise<void> {
		if (!this.vaultUri) {
			return;
		}
		try {
			await this.ensureVaultFolder();
			for (const note of notes) {
				await this.writeNoteFile(note);
			}
		} catch (error) {
			this.logService.warn(`[O Code Second Brain] Failed to persist starter notes: ${toErrorMessage(error)}`);
		}
	}

	private async ensureVaultFolder(): Promise<void> {
		const vaultUri = this.vaultUri;
		if (!vaultUri) {
			return;
		}
		if (!(await this.fileService.exists(vaultUri))) {
			await this.fileService.createFolder(vaultUri);
		}
	}

	private async writeNoteFile(note: IBrainNote): Promise<void> {
		const vaultUri = this.vaultUri;
		if (!vaultUri) {
			return;
		}
		const resource = URI.joinPath(vaultUri, `${note.slug}.md`);
		await this.fileService.writeFile(resource, VSBuffer.fromString(serializeBrainMarkdown(note)));
	}

	private async collectWorkspaceFiles(folderUri: URI, folderName: string, out: IWorkspaceCandidate[], maxCandidates: number): Promise<void> {
		const walk = async (dirUri: URI, relativeDir: string): Promise<void> => {
			if (out.length >= maxCandidates) {
				return;
			}
			let stat: IFileStat;
			try {
				stat = await this.fileService.resolve(dirUri);
			} catch (error) {
				this.logService.warn(`[O Code Second Brain] Failed to scan folder ${relativeDir || '.'}: ${toErrorMessage(error)}`);
				return;
			}
			const directories: { uri: URI; relativePath: string }[] = [];
			for (const child of stat.children ?? []) {
				const relativePath = relativeDir ? `${relativeDir}/${child.name}` : child.name;
				if (shouldSkipBrainIndexPath(relativePath)) {
					continue;
				}
				if (child.isDirectory) {
					directories.push({ uri: child.resource, relativePath });
				} else if (child.isFile && isBrainIndexableWorkspaceFile(relativePath)) {
					out.push({ relativePath: `${folderName}/${relativePath}`, resource: child.resource });
					if (out.length >= maxCandidates) {
						return;
					}
				}
			}
			for (const directory of directories) {
				if (out.length >= maxCandidates) {
					return;
				}
				await walk(directory.uri, directory.relativePath);
			}
		};
		await walk(folderUri, '');
	}
}

// ---------------------------------------------------------------------------
// Controller (webviews, commands, persistence orchestration)
// ---------------------------------------------------------------------------

let activeBrainController: BrainController | undefined;

class BrainController extends Disposable {

	private readonly store: BrainVaultStore;
	private sidebarWebview: IOverlayWebview | undefined;
	private readonly sidebarDisposables = this._register(new MutableDisposable<DisposableStore>());
	private studioInput: WebviewInput | undefined;
	private studioWebview: IOverlayWebview | undefined;
	private studioReady = false;
	private pendingNewNote = false;
	private pendingSelectNoteId: string | undefined;
	private readonly studioDisposables = this._register(new MutableDisposable<DisposableStore>());

	constructor(
		private readonly webviewViewService: IWebviewViewService,
		private readonly webviewWorkbenchService: IWebviewWorkbenchService,
		fileService: IFileService,
		private readonly workspaceContextService: IWorkspaceContextService,
		configurationService: IConfigurationService,
		private readonly editorService: IEditorService,
		private readonly codeEditorService: ICodeEditorService,
		private readonly notificationService: INotificationService,
		private readonly progressService: IProgressService,
		private readonly clipboardService: IClipboardService,
		private readonly logService: ILogService,
	) {
		super();
		this.store = this._register(new BrainVaultStore(fileService, workspaceContextService, configurationService, logService));
	}

	registerSidebarResolver(): void {
		this._register(this.webviewViewService.register(BRAIN_SIDEBAR_VIEW_ID, {
			resolve: async (webviewView: WebviewView): Promise<void> => {
				this.attachSidebar(webviewView);
			},
		}));
	}

	private attachSidebar(webviewView: WebviewView): void {
		const webview = webviewView.webview;
		const locale = resolveBrainLocale(language);
		const strings = getBrainStrings(locale);
		const disposables = new DisposableStore();
		this.sidebarDisposables.value = disposables;
		this.sidebarWebview = webview;
		webview.contentOptions = { ...webview.contentOptions, allowScripts: true };
		webview.setHtml(buildBrainSidebarHtml({
			locale,
			workspaceName: this.store.workspaceName,
			vaultPath: this.store.vaultPath,
			ephemeral: this.store.isEphemeral,
		}));
		disposables.add(webview.onMessage(event => {
			void this.handleRequest(event.message, webview, strings);
		}));
		const cleanup = (): void => {
			if (this.sidebarWebview === webview) {
				this.sidebarWebview = undefined;
			}
			disposables.dispose();
		};
		disposables.add(webview.onDidDispose(cleanup));
		disposables.add(webviewView.onDispose(cleanup));
		disposables.add(webviewView.onDidChangeVisibility(visible => {
			if (visible && this.sidebarWebview === webview) {
				void this.store.reload().then(() => this.sendState(webview));
			}
		}));
	}

	async openStudio(options: IOpenStudioOptions = {}): Promise<void> {
		await this.store.ensureLoaded();
		if (options.noteId) {
			this.pendingSelectNoteId = options.noteId;
		}
		if (options.newNote) {
			this.pendingNewNote = true;
		}
		if (this.studioInput && this.studioWebview) {
			this.webviewWorkbenchService.revealWebview(this.studioInput, ACTIVE_GROUP, false);
			if (this.studioReady) {
				await this.sendState(this.studioWebview);
				await this.flushStudioIntent(this.studioWebview);
			}
			return;
		}
		const locale = resolveBrainLocale(language);
		const strings = getBrainStrings(locale);
		const title = strings.studioTitle;
		const input = this.webviewWorkbenchService.openWebview(
			{
				providedViewType: BRAIN_STUDIO_VIEW_TYPE,
				title,
				options: { retainContextWhenHidden: true },
				contentOptions: { allowScripts: true, localResourceRoots: [] },
				extension: undefined,
			},
			BRAIN_STUDIO_VIEW_TYPE,
			title,
			Codicon.book,
			{ group: ACTIVE_GROUP, preserveFocus: false }
		);
		this.studioInput = input;
		this.studioWebview = input.webview;
		this.studioReady = false;
		const disposables = new DisposableStore();
		this.studioDisposables.value = disposables;
		input.webview.setHtml(buildBrainStudioHtml({
			locale,
			workspaceName: this.store.workspaceName,
			vaultPath: this.store.vaultPath,
			ephemeral: this.store.isEphemeral,
		}));
		disposables.add(input.webview.onMessage(event => {
			void this.handleRequest(event.message, input.webview, strings);
		}));
		const cleanup = (): void => {
			if (this.studioInput === input) {
				this.studioInput = undefined;
				this.studioWebview = undefined;
				this.studioReady = false;
				this.pendingNewNote = false;
				this.pendingSelectNoteId = undefined;
				disposables.dispose();
			}
		};
		disposables.add(Event.once(input.webview.onDidDispose)(cleanup));
		disposables.add(Event.once(input.onWillDispose)(cleanup));
	}

	async captureSelection(): Promise<void> {
		const editor = this.codeEditorService.getActiveCodeEditor() ?? this.codeEditorService.getFocusedCodeEditor();
		if (!editor || !editor.hasModel()) {
			this.notificationService.warn(localize('ocode.brain.captureNoEditor', 'O Code Second Brain: Open a text editor and select text to capture a note.'));
			return;
		}
		const selection = editor.getSelection();
		if (!selection || selection.isEmpty()) {
			this.notificationService.warn(localize('ocode.brain.captureNoSelection', 'O Code Second Brain: Select text in the active editor to capture it into the Second Brain.'));
			return;
		}
		const model = editor.getModel();
		const selectedText = model.getValueInRange(selection);
		if (!selectedText.trim()) {
			this.notificationService.warn(localize('ocode.brain.captureEmpty', 'O Code Second Brain: The selected text is empty.'));
			return;
		}
		const resource = this.editorService.activeEditor?.resource ?? model.uri;
		const folder = this.workspaceContextService.getWorkspaceFolder(resource);
		const relativePath = folder ? (extUri.relativePath(folder.uri, resource) ?? resource.path) : resource.path;
		const fileName = resource.path.split('/').filter(Boolean).pop() ?? 'selection';
		const languageId = model.getLanguageId();
		const fence = chooseCodeFence(selectedText);
		const startLine = selection.startLineNumber;
		const endLine = selection.endLineNumber;
		const lineRange = startLine === endLine ? `Line ${startLine}` : `Lines ${startLine}-${endLine}`;
		const title = `Captured Selection from ${fileName}`;
		const body = [
			`# ${title}`,
			'',
			`Source: \`${relativePath}\` (${lineRange})`,
			'',
			`${fence}${languageId}`,
			selectedText.replace(/\s+$/, ''),
			fence,
			'',
		].join('\n');
		const saved = await this.store.saveDraft({
			title,
			category: 'snippet',
			tags: ['capture', 'selection', languageId],
			body,
		});
		await this.broadcastState();
		this.notificationService.info(localize(
			'ocode.brain.captureSaved',
			'O Code Second Brain: Captured Selection from {0} to {1}/{2}.md.',
			fileName,
			this.store.vaultPath,
			saved.slug
		));
		await this.openStudio({ noteId: saved.id });
	}

	async indexWorkspaceFromCommand(): Promise<void> {
		await this.runIndexWorkspace();
	}

	async getContextPack(query: string): Promise<IBrainContextPack> {
		return this.store.buildContextPack(query ?? '', MAX_CONTEXT_PACK_TOP_K);
	}

	async handleWorkspaceFoldersChanged(): Promise<void> {
		await this.store.resetForWorkspaceChange();
		await this.broadcastState();
	}

	private async handleRequest(raw: unknown, webview: IOverlayWebview, strings: ReturnType<typeof getBrainStrings>): Promise<void> {
		const request = parseBrainWebviewRequest(raw);
		if (!request) {
			return;
		}
		const isStudio = webview === this.studioWebview;
		switch (request.type) {
			case 'ready': {
				if (isStudio) {
					this.studioReady = true;
				}
				await this.sendState(webview);
				if (isStudio) {
					await this.flushStudioIntent(webview);
				}
				break;
			}
			case 'refresh': {
				await this.store.reload();
				await this.sendState(webview);
				if (isStudio) {
					await this.flushStudioIntent(webview);
				}
				break;
			}
			case 'search': {
				const hits = await this.store.search(request.query, request.limit ?? 25);
				const response: IBrainSearchResultsMessage = {
					type: 'searchResults',
					requestId: request.requestId,
					query: request.query,
					hits,
				};
				await this.safePost(webview, response);
				break;
			}
			case 'saveNote': {
				const saved = await this.store.saveDraft(request.note);
				if (isStudio) {
					this.studioReady = true;
				}
				await this.broadcastState(isStudio ? { selectedNoteId: saved.id } : {});
				await this.postToast(webview, strings.savedToast, 'success');
				break;
			}
			case 'deleteNote': {
				await this.store.deleteNote(request.noteId);
				await this.broadcastState();
				await this.postToast(webview, strings.deletedToast, 'success');
				break;
			}
			case 'openNoteFile': {
				await this.openNoteFile(request.noteId);
				break;
			}
			case 'openStudio': {
				await this.openStudio({ noteId: request.noteId });
				break;
			}
			case 'newNote': {
				await this.openStudio({ newNote: true });
				break;
			}
			case 'indexWorkspace': {
				await this.runIndexWorkspace(webview, strings);
				break;
			}
			case 'copyContextPack': {
				const pack = await this.store.buildContextPack(request.query ?? '');
				await this.clipboardService.writeText(pack.markdown);
				await this.postToast(webview, strings.copiedToast, 'success');
				break;
			}
		}
	}

	private async flushStudioIntent(webview: IOverlayWebview): Promise<void> {
		if (this.pendingSelectNoteId) {
			const noteId = this.pendingSelectNoteId;
			this.pendingSelectNoteId = undefined;
			await this.safePost(webview, { type: 'selectNote', noteId });
		}
		if (this.pendingNewNote) {
			this.pendingNewNote = false;
			await this.safePost(webview, { type: 'newNote' });
		}
	}

	private async broadcastState(options: { readonly selectedNoteId?: string } = {}): Promise<void> {
		await this.store.ensureLoaded();
		if (this.studioWebview && this.studioReady) {
			await this.sendState(this.studioWebview, options.selectedNoteId);
		}
		if (this.sidebarWebview) {
			await this.sendState(this.sidebarWebview);
		}
	}

	private async sendState(webview: IOverlayWebview, selectedNoteId?: string): Promise<void> {
		const message: IBrainStateMessage = {
			type: 'brainState',
			notes: this.store.engine.notes,
			graph: this.store.engine.buildKnowledgeGraph(),
			tags: this.store.engine.getTags().map(entry => entry.tag),
			workspaceName: this.store.workspaceName,
			vaultPath: this.store.vaultPath,
			ephemeral: this.store.isEphemeral,
			locale: resolveBrainLocale(language),
			...(selectedNoteId ? { selectedNoteId } : {}),
		};
		await this.safePost(webview, message);
	}

	private async safePost(webview: IOverlayWebview, message: unknown): Promise<void> {
		try {
			await webview.postMessage(message);
		} catch (error) {
			this.logService.warn(`[O Code Second Brain] Failed to post webview message: ${toErrorMessage(error)}`);
		}
	}

	private async postToast(webview: IOverlayWebview, message: string, kind: IBrainToastMessage['kind']): Promise<void> {
		if (!message) {
			return;
		}
		const toast: IBrainToastMessage = { type: 'toast', message, kind };
		await this.safePost(webview, toast);
	}

	private async openNoteFile(noteId: string): Promise<void> {
		await this.store.ensureLoaded();
		const note = this.store.engine.getNote(noteId);
		if (!note) {
			return;
		}
		const resource = this.store.getNoteResource(note);
		if (resource) {
			await this.editorService.openEditor({ resource, options: { pinned: true } });
			return;
		}
		await this.editorService.openEditor({
			resource: undefined,
			contents: serializeBrainMarkdown(note),
			languageId: 'markdown',
			options: { pinned: true },
		});
	}

	private async runIndexWorkspace(webview?: IOverlayWebview, strings?: ReturnType<typeof getBrainStrings>): Promise<void> {
		const ui = strings ?? getBrainStrings(resolveBrainLocale(language));
		if (this.store.isEphemeral) {
			this.notificationService.warn(localize('ocode.brain.indexNoWorkspace', 'O Code Second Brain: Open a folder or workspace before indexing workspace files.'));
			if (webview) {
				await this.postToast(webview, ui.noWorkspaceToast, 'error');
			}
			await this.broadcastState();
			return;
		}
		let summary: IIndexSummary;
		try {
			summary = await this.progressService.withProgress({
				location: ProgressLocation.Notification,
				title: localize('ocode.brain.indexingProgress', 'Indexing Workspace into Second Brain...'),
			}, async progress => {
				return this.store.indexWorkspace((indexed, total) => {
					progress.report({ message: localize('ocode.brain.indexingDetail', '{0} / {1} Files', String(indexed), String(total)) });
				});
			});
		} catch (error) {
			this.logService.warn(`[O Code Second Brain] Workspace indexing failed: ${toErrorMessage(error)}`);
			this.notificationService.warn(localize('ocode.brain.indexFailed', 'O Code Second Brain: Workspace indexing failed. {0}', toErrorMessage(error)));
			if (webview) {
				await this.postToast(webview, ui.indexedEmptyToast, 'error');
			}
			await this.broadcastState();
			return;
		}
		await this.broadcastState();
		if (summary.indexed === 0) {
			if (webview) {
				await this.postToast(webview, ui.indexedEmptyToast, 'info');
			}
			this.notificationService.info(localize('ocode.brain.indexedEmpty', 'O Code Second Brain: No Indexable Files Were Found in the Workspace ({0} Files Scanned).', String(summary.scanned)));
		} else {
			if (webview) {
				await this.postToast(webview, `${ui.indexedToast} (${summary.indexed})`, 'success');
			}
			this.notificationService.info(localize('ocode.brain.indexedResult', 'O Code Second Brain: Indexed {0} Workspace Files into {1} Local Notes.', String(summary.indexed), String(summary.totalNotes)));
		}
	}
}

function resolveBrainController(accessor: ServicesAccessor): BrainController {
	if (activeBrainController) {
		return activeBrainController;
	}
	return new BrainController(
		accessor.get(IWebviewViewService),
		accessor.get(IWebviewWorkbenchService),
		accessor.get(IFileService),
		accessor.get(IWorkspaceContextService),
		accessor.get(IConfigurationService),
		accessor.get(IEditorService),
		accessor.get(ICodeEditorService),
		accessor.get(INotificationService),
		accessor.get(IProgressService),
		accessor.get(IClipboardService),
		accessor.get(ILogService),
	);
}

export class OCodeBrainContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.ocodeBrain';

	constructor(
		@IWebviewViewService webviewViewService: IWebviewViewService,
		@IWebviewWorkbenchService webviewWorkbenchService: IWebviewWorkbenchService,
		@IFileService fileService: IFileService,
		@IWorkspaceContextService workspaceContextService: IWorkspaceContextService,
		@IConfigurationService configurationService: IConfigurationService,
		@IEditorService editorService: IEditorService,
		@ICodeEditorService codeEditorService: ICodeEditorService,
		@INotificationService notificationService: INotificationService,
		@IProgressService progressService: IProgressService,
		@IClipboardService clipboardService: IClipboardService,
		@ILogService logService: ILogService,
	) {
		super();
		const controller = new BrainController(
			webviewViewService,
			webviewWorkbenchService,
			fileService,
			workspaceContextService,
			configurationService,
			editorService,
			codeEditorService,
			notificationService,
			progressService,
			clipboardService,
			logService,
		);
		this._register(controller);
		controller.registerSidebarResolver();
		activeBrainController = controller;
		this._register(toDisposable(() => {
			if (activeBrainController === controller) {
				activeBrainController = undefined;
			}
		}));
		this._register(workspaceContextService.onDidChangeWorkspaceFolders(() => {
			void controller.handleWorkspaceFoldersChanged();
		}));
	}
}

// ---------------------------------------------------------------------------
// Activity Bar container + sidebar WebviewView
// ---------------------------------------------------------------------------

const brainViewIcon = registerIcon(
	'ocode-brain-view-icon',
	Codicon.book,
	localize('ocode.brain.viewIcon', 'View icon of the Second Brain view.')
);

const viewContainersRegistry = Registry.as<IViewContainersRegistry>(ViewContainerExtensions.ViewContainersRegistry);
const viewsRegistry = Registry.as<IViewsRegistry>(ViewContainerExtensions.ViewsRegistry);

const brainContainer = viewContainersRegistry.registerViewContainer({
	id: BRAIN_CONTAINER_ID,
	title: localize2('ocode.brain.containerTitle', 'Second Brain'),
	icon: brainViewIcon,
	ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [BRAIN_CONTAINER_ID, { mergeViewWithContainerWhenSingleView: true }]),
	storageId: BRAIN_CONTAINER_ID,
	hideIfEmpty: true,
	order: 8,
}, ViewContainerLocation.Sidebar);

const brainViewDescriptor: IViewDescriptor = {
	id: BRAIN_SIDEBAR_VIEW_ID,
	name: localize2('ocode.brain.sidebarTitle', 'Second Brain'),
	containerIcon: brainViewIcon,
	ctorDescriptor: new SyncDescriptor(WebviewViewPane),
	canToggleVisibility: true,
	canMoveView: true,
	openCommandActionDescriptor: {
		id: `${BRAIN_SIDEBAR_VIEW_ID}.open`,
		title: localize2('ocode.brain.sidebarTitle', 'Second Brain'),
	},
};
viewsRegistry.registerViews([brainViewDescriptor], brainContainer);

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
configurationRegistry.registerConfiguration({
	id: 'ocode.brain',
	title: localize('ocode.brain.configuration.title', 'O Code Second Brain'),
	type: 'object',
	properties: {
		[OCODE_BRAIN_SETTING_VAULT_PATH]: {
			type: 'string',
			default: BRAIN_DEFAULT_VAULT_PATH,
			scope: ConfigurationScope.RESOURCE,
			markdownDescription: localize(
				'ocode.brain.vaultPath.description',
				'Workspace-relative folder where O Code Second Brain Markdown notes are stored locally. Notes never leave this device under Strict Zero Data Retention.'
			),
		},
		[OCODE_BRAIN_SETTING_MAX_INDEXED_FILES]: {
			type: 'number',
			default: BRAIN_DEFAULT_MAX_INDEXED_FILES,
			minimum: 1,
			maximum: 2000,
			scope: ConfigurationScope.RESOURCE,
			markdownDescription: localize(
				'ocode.brain.maxIndexedFiles.description',
				'Maximum number of workspace files read when running `O Code: Index Workspace into Second Brain`.'
			),
		},
	},
});

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

const brainActionCategory = localize2('ocode.brain.category', 'O Code');

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_BRAIN_COMMAND_OPEN_STUDIO,
			title: localize2('ocode.brain.openStudio.title', 'Open Second Brain Studio'),
			category: brainActionCategory,
			icon: Codicon.book,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const controller = resolveBrainController(accessor);
		await controller.openStudio();
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_BRAIN_COMMAND_NEW_NOTE,
			title: localize2('ocode.brain.newNote.title', 'Create Second Brain Note'),
			category: brainActionCategory,
			icon: Codicon.add,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const controller = resolveBrainController(accessor);
		await controller.openStudio({ newNote: true });
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_BRAIN_COMMAND_CAPTURE_SELECTION,
			title: localize2('ocode.brain.captureSelection.title', 'Capture Editor Selection to Second Brain'),
			category: brainActionCategory,
			icon: Codicon.selection,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const controller = resolveBrainController(accessor);
		await controller.captureSelection();
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_BRAIN_COMMAND_INDEX_WORKSPACE,
			title: localize2('ocode.brain.indexWorkspace.title', 'Index Workspace into Second Brain'),
			category: brainActionCategory,
			icon: Codicon.sync,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const controller = resolveBrainController(accessor);
		await controller.indexWorkspaceFromCommand();
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_BRAIN_COMMAND_GET_CONTEXT_PACK,
			title: localize2('ocode.brain.getContextPack.title', 'Get Second Brain Context Pack'),
			category: brainActionCategory,
			icon: Codicon.note,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor, query?: unknown): Promise<string> {
		const controller = resolveBrainController(accessor);
		const queryText = typeof query === 'string' ? query : '';
		const pack = await controller.getContextPack(queryText);
		return pack.markdown;
	}
});

registerWorkbenchContribution2(OCodeBrainContribution.ID, OCodeBrainContribution, WorkbenchPhase.AfterRestored);

