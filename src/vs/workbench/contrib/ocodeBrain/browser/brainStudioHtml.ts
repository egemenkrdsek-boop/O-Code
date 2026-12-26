/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code Second Brain ("Ikinci Beyin") webview HTML builders.
 *
 * Pure string builders with zero DOM, Node, or workbench dependencies so they
 * can be unit tested in Node. Everything is self-contained: no external CDNs,
 * fonts, or scripts. All styling uses the O Code palette:
 *   #000000 / #0A0A0A / #111111 / #1F1F1F / #2A2A2A / #FFFFFF / #E5E5E5 / #FF0000.
 *
 * Both the sidebar view and the full studio editor communicate with the host
 * through `postMessage` using the request/response contracts below.
 */

import {
	isBrainNoteCategory,
	type BrainNoteCategory,
	type IBrainGraph,
	type IBrainNote,
	type IBrainNoteDraft,
	type IBrainSearchHit,
} from '../../../../platform/ocode/common/ocodeBrainTypes.js';

export type BrainStudioLocale = 'en' | 'tr';

export interface IBrainUiOptions {
	readonly locale?: BrainStudioLocale;
	readonly workspaceName?: string;
	readonly vaultPath?: string;
	readonly ephemeral?: boolean;
	readonly nonce?: string;
}

export interface IBrainStateMessage {
	readonly type: 'brainState';
	readonly notes: IBrainNote[];
	readonly graph: IBrainGraph;
	readonly tags: string[];
	readonly workspaceName: string;
	readonly vaultPath: string;
	readonly ephemeral: boolean;
	readonly locale: BrainStudioLocale;
	readonly selectedNoteId?: string;
}

export interface IBrainSearchResultsMessage {
	readonly type: 'searchResults';
	readonly requestId: number;
	readonly query: string;
	readonly hits: IBrainSearchHit[];
}

export interface IBrainToastMessage {
	readonly type: 'toast';
	readonly message: string;
	readonly kind: 'info' | 'success' | 'error';
}

export interface IBrainSelectNoteMessage {
	readonly type: 'selectNote';
	readonly noteId: string;
}

export interface IBrainNewNoteMessage {
	readonly type: 'newNote';
}

export type BrainWebviewResponse =
	| IBrainStateMessage
	| IBrainSearchResultsMessage
	| IBrainToastMessage
	| IBrainSelectNoteMessage
	| IBrainNewNoteMessage;

export type BrainWebviewRequest =
	| { readonly type: 'ready' }
	| { readonly type: 'refresh' }
	| { readonly type: 'search'; readonly requestId: number; readonly query: string; readonly limit?: number }
	| { readonly type: 'saveNote'; readonly note: IBrainNoteDraft }
	| { readonly type: 'deleteNote'; readonly noteId: string }
	| { readonly type: 'openNoteFile'; readonly noteId: string }
	| { readonly type: 'openStudio'; readonly noteId?: string }
	| { readonly type: 'newNote' }
	| { readonly type: 'indexWorkspace' }
	| { readonly type: 'copyContextPack'; readonly query?: string };

/**
 * Detects the UI locale from the platform language tag. Turkish tags such as
 * `tr`, `tr-TR`, and `tr_TR` map to Oz Turkce; everything else falls back to
 * English.
 */
export function resolveBrainLocale(language: string | undefined): BrainStudioLocale {
	return (language ?? '').toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

const BRAIN_STRINGS_EN = {
	studioTitle: 'Second Brain Studio',
	studioSubtitle: 'Local Knowledge Graph & Context Packs',
	zdrBadge: 'Local-Only ZDR',
	ephemeralBadge: 'Ephemeral Session',
	vaultLabel: 'Vault',
	newNote: 'New Note',
	indexWorkspace: 'Index Workspace',
	indexing: 'Indexing...',
	copyContextPack: 'Copy Context Pack',
	openInEditor: 'Open in Editor',
	openNoteFile: 'Open Markdown File',
	saveNote: 'Save Note',
	deleteNote: 'Delete Note',
	searchPlaceholder: 'Search Notes (BM25)...',
	clearSearch: 'Clear Search',
	allTags: 'All Tags',
	notesHeading: 'Notes',
	searchResults: 'Search Results',
	recentNotes: 'Recent Notes',
	statsNotes: 'Notes',
	scoreLabel: 'Score',
	statsLinks: 'Links',
	statsTags: 'Tags',
	statsOrphans: 'Orphans',
	graphHeading: 'Knowledge Graph',
	selectNodeHint: 'Drag to Pan · Scroll to Zoom · Click to Open',
	legendWikilink: 'Wikilink',
	legendSharedTag: 'Shared Tag',
	legendOrphan: 'Orphan',
	zoomIn: 'Zoom In',
	zoomOut: 'Zoom Out',
	resetView: 'Reset View',
	pausePhysics: 'Pause Physics',
	resumePhysics: 'Resume Physics',
	editorHeading: 'Note Editor',
	titleLabel: 'Title',
	titlePlaceholder: 'Note Title',
	category: 'Category',
	tagsLabel: 'Tags',
	tagsPlaceholder: 'Tags (Comma Separated)',
	bodyLabel: 'Body',
	bodyPlaceholder: 'Write Markdown here. Link notes with [[Wikilinks]].',
	slugLabel: 'Slug',
	autoSlug: 'Auto-Generated',
	wikilinksHint: 'Tip: Type [[note-slug]] to link another note.',
	outgoingLinks: 'Outgoing Wikilinks',
	incomingBacklinks: 'Incoming Backlinks',
	sharedTagNotes: 'Related by Tag',
	noLinks: 'No Wikilinks Yet',
	noBacklinks: 'No Backlinks Yet',
	noRelated: 'No Related Notes',
	emptySelection: 'Select a Note or Create a New One',
	emptySelectionHint: 'Click a node in the graph, pick a note from the list, or start a fresh note.',
	emptyVaultHint: 'Create your first note or index the workspace.',
	noNotes: 'No Notes Found',
	noSearchResults: 'No Matching Notes',
	saved: 'Saved',
	unsaved: 'Unsaved Changes',
	titleRequired: 'A note title is required.',
	confirmDelete: 'Delete This Note?',
	savedToast: 'Note Saved Locally',
	deletedToast: 'Note Deleted',
	copiedToast: 'Context Pack Copied',
	indexedToast: 'Workspace Indexed',
	indexedEmptyToast: 'No Indexable Files Found',
	noWorkspaceToast: 'Open a Workspace First',
	openStudio: 'Open Graph Studio',
	zdrFooter: 'Local-First Vault - Zero Data Retention',
	catArchitecture: 'Architecture',
	catDecision: 'Decision',
	catSnippet: 'Snippet',
	catDebug: 'Debug',
	catSecurity: 'Security',
	catGame: 'Game',
	cat3d: '3D',
	catMotion: 'Motion',
	catNote: 'Note',
} as const;

type BrainStringKey = keyof typeof BRAIN_STRINGS_EN;

const BRAIN_STRINGS_TR: Record<BrainStringKey, string> = {
	studioTitle: 'İkinci Beyin Stüdyosu',
	studioSubtitle: 'Yerel Bilgi Grafiği ve Bağlam Paketleri',
	zdrBadge: 'Yerel ZDR',
	ephemeralBadge: 'Geçici Oturum',
	vaultLabel: 'Kasa',
	newNote: 'Yeni Not',
	indexWorkspace: 'Çalışma Alanını Dizinle',
	indexing: 'Dizinleniyor...',
	copyContextPack: 'Bağlam Paketini Kopyala',
	openInEditor: 'Düzenleyicide Aç',
	openNoteFile: 'Markdown Dosyasını Aç',
	saveNote: 'Notu Kaydet',
	deleteNote: 'Notu Sil',
	searchPlaceholder: 'Notlarda Ara (BM25)...',
	clearSearch: 'Aramayı Temizle',
	allTags: 'Tüm Etiketler',
	notesHeading: 'Notlar',
	searchResults: 'Arama Sonuçları',
	recentNotes: 'Son Notlar',
	statsNotes: 'Notlar',
	scoreLabel: 'Puan',
	statsLinks: 'Bağlantılar',
	statsTags: 'Etiketler',
	statsOrphans: 'Yetimler',
	graphHeading: 'Bilgi Grafiği',
	selectNodeHint: 'Gezinmek İçin Kaydır · Yakınlaştırmak İçin Tekerlek · Açmak İçin Tıkla',
	legendWikilink: 'Vikibağlantı',
	legendSharedTag: 'Ortak Etiket',
	legendOrphan: 'Yetim',
	zoomIn: 'Yakınlaştır',
	zoomOut: 'Uzaklaştır',
	resetView: 'Görünümü Sıfırla',
	pausePhysics: 'Fiziği Duraklat',
	resumePhysics: 'Fiziği Sürdür',
	editorHeading: 'Not Düzenleyici',
	titleLabel: 'Başlık',
	titlePlaceholder: 'Not Başlığı',
	category: 'Kategori',
	tagsLabel: 'Etiketler',
	tagsPlaceholder: 'Etiketler (Virgülle Ayrılmış)',
	bodyLabel: 'İçerik',
	bodyPlaceholder: 'Markdown Yazın. Notları [[Bağlantılar]] ile Birbirine Bağlayın.',
	slugLabel: 'Kısa Ad',
	autoSlug: 'Otomatik',
	wikilinksHint: 'İpucu: Başka bir nota bağlanmak için [[not-adi]] yazın.',
	outgoingLinks: 'Giden Bağlantılar',
	incomingBacklinks: 'Gelen Geri Bağlantılar',
	sharedTagNotes: 'Etiketle İlgili Notlar',
	noLinks: 'Henüz Bağlantı Yok',
	noBacklinks: 'Henüz Geri Bağlantı Yok',
	noRelated: 'İlgili Not Yok',
	emptySelection: 'Bir Not Seçin veya Yeni Not Oluşturun',
	emptySelectionHint: 'Grafikten bir düğüme tıklayın, listeden not seçin ya da yeni bir not başlatın.',
	emptyVaultHint: 'İlk notunuzu oluşturun ya da çalışma alanını dizinleyin.',
	noNotes: 'Not Bulunamadı',
	noSearchResults: 'Eşleşen Not Yok',
	saved: 'Kaydedildi',
	unsaved: 'Kaydedilmemiş Değişiklik',
	titleRequired: 'Not başlığı gerekli.',
	confirmDelete: 'Bu Notu Sil?',
	savedToast: 'Not Yerel Olarak Kaydedildi',
	deletedToast: 'Not Silindi',
	copiedToast: 'Bağlam Paketi Kopyalandı',
	indexedToast: 'Çalışma Alanı Dizinlendi',
	indexedEmptyToast: 'Dizinlenecek Dosya Bulunamadı',
	noWorkspaceToast: 'Önce bir Çalışma Alanı Açın',
	openStudio: 'Grafik Stüdyosunu Aç',
	zdrFooter: 'Yerel Kasa - Sıfır Veri Saklama',
	catArchitecture: 'Mimari',
	catDecision: 'Karar',
	catSnippet: 'Kod Parçası',
	catDebug: 'Hata Ayıklama',
	catSecurity: 'Güvenlik',
	catGame: 'Oyun',
	cat3d: '3B',
	catMotion: 'Hareket',
	catNote: 'Not',
};

/** Returns the bilingual UI string table for the given locale. */
export function getBrainStrings(locale: BrainStudioLocale): Record<BrainStringKey, string> {
	return locale === 'tr' ? BRAIN_STRINGS_TR : BRAIN_STRINGS_EN;
}

const CATEGORY_LABEL_KEYS: Readonly<Record<BrainNoteCategory, BrainStringKey>> = {
	architecture: 'catArchitecture',
	decision: 'catDecision',
	snippet: 'catSnippet',
	debug: 'catDebug',
	security: 'catSecurity',
	game: 'catGame',
	'3d': 'cat3d',
	motion: 'catMotion',
	note: 'catNote',
};

/** Returns the localized display label for a note category. */
export function getBrainCategoryLabel(category: BrainNoteCategory, locale: BrainStudioLocale): string {
	return getBrainStrings(locale)[CATEGORY_LABEL_KEYS[category]];
}

let nonceCounter = 0;

function createBrainCspNonce(): string {
	nonceCounter++;
	let nonce = '';
	for (let i = 0; i < 4; i++) {
		nonce += Math.random().toString(36).slice(2, 10);
	}
	return `${nonce}${Date.now().toString(36)}${nonceCounter.toString(36)}`;
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function safeJsonForScript(value: unknown): string {
	const json = JSON.stringify(value);
	return (json ?? 'null')
		.replace(/</g, '\\u003c')
		.replace(/>/g, '\\u003e')
		.replace(/&/g, '\\u0026')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');
}

function buildCsp(nonce: string): string {
	return `default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'none'; font-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

interface IRawBrainWebviewMessage {
	readonly type?: unknown;
	readonly requestId?: unknown;
	readonly query?: unknown;
	readonly limit?: unknown;
	readonly note?: unknown;
	readonly noteId?: unknown;
}

interface IRawBrainNoteDraft {
	readonly id?: unknown;
	readonly title?: unknown;
	readonly category?: unknown;
	readonly tags?: unknown;
	readonly body?: unknown;
}

/**
 * Validates and narrows an untrusted message received from a webview into a
 * typed {@link BrainWebviewRequest}. Returns `undefined` for unknown shapes.
 */
export function parseBrainWebviewRequest(raw: unknown): BrainWebviewRequest | undefined {
	if (!isRecord(raw)) {
		return undefined;
	}
	const message: IRawBrainWebviewMessage = {
		type: raw.type,
		requestId: raw.requestId,
		query: raw.query,
		limit: raw.limit,
		note: raw.note,
		noteId: raw.noteId,
	};
	if (typeof message.type !== 'string') {
		return undefined;
	}
	switch (message.type) {
		case 'ready':
			return { type: 'ready' };
		case 'refresh':
			return { type: 'refresh' };
		case 'newNote':
			return { type: 'newNote' };
		case 'indexWorkspace':
			return { type: 'indexWorkspace' };
		case 'search': {
			if (typeof message.requestId !== 'number' || typeof message.query !== 'string') {
				return undefined;
			}
			return typeof message.limit === 'number'
				? { type: 'search', requestId: message.requestId, query: message.query, limit: message.limit }
				: { type: 'search', requestId: message.requestId, query: message.query };
		}
		case 'saveNote': {
			if (!isRecord(message.note)) {
				return undefined;
			}
			const rawNote = message.note;
			const note: IRawBrainNoteDraft = {
				id: rawNote.id,
				title: rawNote.title,
				category: rawNote.category,
				tags: rawNote.tags,
				body: rawNote.body,
			};
			if (typeof note.title !== 'string' || typeof note.body !== 'string') {
				return undefined;
			}
			const category = isBrainNoteCategory(note.category) ? note.category : 'note';
			const tags = Array.isArray(note.tags)
				? note.tags.filter((tag): tag is string => typeof tag === 'string')
				: [];
			const draft: IBrainNoteDraft = typeof note.id === 'string' && note.id.trim()
				? { id: note.id, title: note.title, category, tags, body: note.body }
				: { title: note.title, category, tags, body: note.body };
			return { type: 'saveNote', note: draft };
		}
		case 'deleteNote': {
			if (typeof message.noteId !== 'string' || !message.noteId.trim()) {
				return undefined;
			}
			return { type: 'deleteNote', noteId: message.noteId };
		}
		case 'openNoteFile': {
			if (typeof message.noteId !== 'string' || !message.noteId.trim()) {
				return undefined;
			}
			return { type: 'openNoteFile', noteId: message.noteId };
		}
		case 'openStudio': {
			return typeof message.noteId === 'string' && message.noteId.trim()
				? { type: 'openStudio', noteId: message.noteId }
				: { type: 'openStudio' };
		}
		case 'copyContextPack': {
			return typeof message.query === 'string'
				? { type: 'copyContextPack', query: message.query }
				: { type: 'copyContextPack' };
		}
		default:
			return undefined;
	}
}

// ---------------------------------------------------------------------------
// Shared CSS (O Code palette only: black panels, white text, crimson accent)
// ---------------------------------------------------------------------------

const BRAIN_SHARED_CSS = String.raw`
* { box-sizing: border-box; }
html, body {
	margin: 0;
	padding: 0;
	background: #000000;
	color: #E5E5E5;
	font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;
	font-size: 13px;
	line-height: 1.45;
	color-scheme: dark;
}
::selection { background: rgba(255, 0, 0, 0.35); color: #FFFFFF; }
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-track { background: #0A0A0A; }
::-webkit-scrollbar-thumb { background: #2A2A2A; border-radius: 6px; border: 2px solid #0A0A0A; }
::-webkit-scrollbar-thumb:hover { background: #FF0000; }
:focus-visible { outline: 1px solid #FF0000; outline-offset: 1px; }
.hidden { display: none !important; }
.muted { color: #E5E5E5; opacity: 0.6; }
.mono { font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; }

.pill {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	max-width: 240px;
	padding: 3px 9px;
	border: 1px solid #2A2A2A;
	border-radius: 999px;
	background: #111111;
	color: #E5E5E5;
	font-size: 11px;
	font-weight: 600;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.pill-crimson {
	border-color: rgba(255, 0, 0, 0.55);
	background: rgba(255, 0, 0, 0.12);
	color: #FFFFFF;
}

.btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	max-width: 100%;
	overflow: hidden;
	text-overflow: ellipsis;
	padding: 6px 12px;
	border: 1px solid #2A2A2A;
	border-radius: 4px;
	background: #111111;
	color: #FFFFFF;
	font-family: inherit;
	font-size: 12px;
	font-weight: 600;
	line-height: 1.2;
	white-space: nowrap;
	cursor: pointer;
	transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
}
.btn:hover:not(:disabled) { background: #1F1F1F; border-color: #FF0000; }
.btn:active:not(:disabled) { background: #000000; }
.btn:disabled { opacity: 0.38; cursor: not-allowed; }
.btn-primary { background: #FF0000; border-color: #FF0000; color: #FFFFFF; }
.btn-primary:hover:not(:disabled) { background: rgba(255, 0, 0, 0.82); border-color: #FF0000; }
.btn-primary:active:not(:disabled) { background: rgba(255, 0, 0, 0.7); }
.btn-danger { color: #FF0000; border-color: rgba(255, 0, 0, 0.5); background: #111111; }
.btn-danger:hover:not(:disabled) { background: rgba(255, 0, 0, 0.16); border-color: #FF0000; }
.btn-danger.armed { background: #FF0000; border-color: #FF0000; color: #FFFFFF; }
.btn-icon { min-width: 28px; padding: 4px 8px; font-size: 14px; }
.btn.active { border-color: #FF0000; color: #FF0000; }

.input {
	width: 100%;
	min-width: 0;
	padding: 7px 10px;
	border: 1px solid #2A2A2A;
	border-radius: 4px;
	background: #0A0A0A;
	color: #FFFFFF;
	font-family: inherit;
	font-size: 12px;
	line-height: 1.4;
	outline: none;
	transition: border-color 120ms ease, box-shadow 120ms ease;
}
.input:hover { border-color: #1F1F1F; }
.input:focus { border-color: #FF0000; box-shadow: 0 0 0 1px #FF0000; }
.input::placeholder { color: rgba(229, 229, 229, 0.42); }
input[type='search']::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; }
.input[readonly] { color: #E5E5E5; opacity: 0.75; }
.select { appearance: none; cursor: pointer; }
.textarea {
	resize: vertical;
	min-height: 140px;
	height: 180px;
	max-height: 280px;
	font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
	font-size: 12px;
	line-height: 1.55;
	tab-size: 2;
}

.tag-chips {
	display: flex;
	flex-wrap: wrap;
	gap: 5px;
	padding: 8px 10px;
	border-bottom: 1px solid #1F1F1F;
}
.tag-chips:empty { display: none; }
.tag-chip {
	padding: 2px 8px;
	border: 1px solid #2A2A2A;
	border-radius: 999px;
	background: #0A0A0A;
	color: #E5E5E5;
	font-family: inherit;
	font-size: 11px;
	cursor: pointer;
	transition: border-color 120ms ease, background 120ms ease, color 120ms ease;
}
.tag-chip:hover { border-color: #FF0000; color: #FFFFFF; }
.tag-chip.active { border-color: #FF0000; background: rgba(255, 0, 0, 0.18); color: #FFFFFF; }

.cat-badge {
	display: inline-block;
	padding: 1px 6px;
	border: 1px solid #2A2A2A;
	border-radius: 3px;
	color: #E5E5E5;
	font-size: 9px;
	font-weight: 700;
	letter-spacing: 0.05em;
	white-space: nowrap;
}
.note-item.selected .cat-badge,
.note-item:hover .cat-badge { border-color: #FF0000; color: #FFFFFF; }

.note-list {
	flex: 1;
	min-height: 0;
	overflow-y: auto;
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 8px;
}
.note-item {
	display: flex;
	flex-direction: column;
	gap: 4px;
	width: 100%;
	padding: 8px 10px;
	border: 1px solid #1F1F1F;
	border-left: 2px solid #2A2A2A;
	border-radius: 4px;
	background: #0A0A0A;
	color: #E5E5E5;
	font-family: inherit;
	text-align: left;
	cursor: pointer;
	transition: border-color 120ms ease, background 120ms ease;
}
.note-item:hover { background: #111111; border-color: #2A2A2A; border-left-color: #FF0000; }
.note-item.selected {
	background: #111111;
	border-color: rgba(255, 0, 0, 0.45);
	border-left-color: #FF0000;
	box-shadow: inset 0 0 0 1px rgba(255, 0, 0, 0.16);
}
.note-item-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.note-item-title {
	color: #FFFFFF;
	font-size: 12px;
	font-weight: 600;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.note-item-snippet {
	color: #E5E5E5;
	opacity: 0.66;
	font-size: 11px;
	display: -webkit-box;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
	overflow: hidden;
}
.note-item-meta { display: flex; align-items: center; gap: 6px; font-size: 10px; color: #E5E5E5; opacity: 0.52; }

.toast {
	position: fixed;
	left: 50%;
	bottom: 18px;
	z-index: 50;
	max-width: 70%;
	padding: 8px 16px;
	border: 1px solid #2A2A2A;
	border-radius: 4px;
	background: #111111;
	color: #FFFFFF;
	font-size: 12px;
	font-weight: 600;
	box-shadow: 0 8px 24px rgba(0, 0, 0, 0.7);
	opacity: 0;
	transform: translate(-50%, 8px);
	pointer-events: none;
	transition: opacity 160ms ease, transform 160ms ease;
}
.toast.visible { opacity: 1; transform: translate(-50%, 0); }
.toast-success { border-color: #FF0000; }
.toast-error { border-color: #FF0000; background: #000000; color: #FF0000; }
`;

const BRAIN_STUDIO_CSS = String.raw`
html, body { height: 100%; overflow: hidden; }
.studio { display: flex; flex-direction: column; height: 100%; min-height: 0; background: #000000; }
.topbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px 8px;
	padding: 10px 14px;
	background: #0A0A0A;
	border-bottom: 1px solid #1F1F1F;
	flex: none;
}
.brand { display: flex; align-items: center; min-width: 0; flex: 0 1 auto; }
.brand-text { display: flex; flex-direction: column; min-width: 0; }
.brand-title { margin: 0; font-size: 14px; font-weight: 700; color: #FFFFFF; letter-spacing: 0.01em; white-space: nowrap; }
.brand-subtitle { font-size: 10px; color: #E5E5E5; opacity: 0.55; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.topbar-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-left: auto; min-width: 0; }
.topbar-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; flex: 0 1 auto; }
.workspace { flex: 1; min-height: 0; min-width: 0; display: grid; grid-template-columns: 292px minmax(240px, 1fr) 410px; overflow: hidden; }
.panel { min-width: 0; min-height: 0; display: flex; flex-direction: column; background: #0A0A0A; border-right: 1px solid #1F1F1F; }
.panel:last-child { border-right: none; }
.panel-heading {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 6px 8px;
	padding: 9px 12px;
	border-bottom: 1px solid #1F1F1F;
	background: #111111;
	color: #FFFFFF;
	font-size: 11px;
	font-weight: 700;
	letter-spacing: 0.06em;
	flex: none;
	min-width: 0;
}
.notes-panel { overflow: hidden; }
.search-row { display: flex; gap: 4px; padding: 8px 8px 6px; align-items: center; }
.search-input { flex: 1; }
.stats-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; padding: 0 8px 8px; }
.stat {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 1px;
	padding: 5px 2px;
	border: 1px solid #1F1F1F;
	border-radius: 4px;
	background: #000000;
	font-size: 10px;
	color: #E5E5E5;
	min-width: 0;
}
.stat strong { color: #FFFFFF; font-size: 13px; line-height: 1.1; }
.stat strong.crimson { color: #FF0000; }
.empty-list { padding: 22px 14px; text-align: center; color: #E5E5E5; opacity: 0.6; font-size: 12px; }
.graph-panel { overflow: hidden; }
.graph-title { white-space: nowrap; flex-shrink: 0; }
.graph-controls { display: inline-flex; align-items: center; flex-wrap: nowrap; gap: 4px; flex-shrink: 0; }
.graph-controls .btn { padding: 3px 8px; font-size: 11px; }
.graph-controls .btn-icon { min-width: 26px; padding: 3px 6px; font-size: 13px; line-height: 1.1; }
.canvas-wrap { position: relative; flex: 1 1 auto; min-height: 0; background: #000000; overflow: hidden; }
#graph-canvas {
	position: absolute;
	inset: 0;
	width: 100%;
	height: 100%;
	display: block;
	background: #000000;
	cursor: grab;
	touch-action: none;
}
.graph-legend {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 6px 12px;
	padding: 6px 12px;
	border-top: 1px solid #1F1F1F;
	background: #0A0A0A;
	font-size: 10px;
	color: #E5E5E5;
	flex: none;
	min-width: 0;
}
.legend-items { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 10px; min-width: 0; }
.legend-hint { color: #E5E5E5; opacity: 0.6; overflow-wrap: anywhere; }
.legend-item { display: inline-flex; align-items: center; gap: 5px; }
.legend-line { display: inline-block; width: 16px; height: 0; border-top: 2px solid #E5E5E5; }
.legend-shared { border-top-color: #FF0000; border-top-style: dashed; }
.legend-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; border: 1.5px solid #FFFFFF; background: #0A0A0A; }
.graph-empty {
	position: absolute;
	inset: 0;
	display: none;
	align-items: center;
	justify-content: center;
	color: #E5E5E5;
	opacity: 0.55;
	font-size: 13px;
	pointer-events: none;
}
.graph-empty.visible { display: flex; }
.editor-panel { overflow-y: auto; padding-bottom: 18px; }
.editor-heading .save-status { font-size: 10px; font-weight: 500; letter-spacing: 0; color: #FF0000; }
.empty-state {
	flex: 1;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 8px;
	padding: 32px 24px;
	text-align: center;
}
.empty-title { color: #FFFFFF; font-size: 14px; font-weight: 600; }
.empty-hint { color: #E5E5E5; opacity: 0.6; font-size: 12px; max-width: 280px; }
.editor-form { display: flex; flex-direction: column; flex: 0 0 auto; gap: 8px; padding: 12px 12px 20px; min-width: 0; }
.field-row { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.field-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; min-width: 0; }
.field-label { font-size: 10px; font-weight: 700; letter-spacing: 0.05em; color: #E5E5E5; opacity: 0.7; }
.field-hint { font-size: 10px; color: #E5E5E5; opacity: 0.5; margin-top: 6px; }
.editor-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.links-section { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px 12px; padding-top: 12px; margin-top: 4px; border-top: 1px solid #1F1F1F; min-width: 0; }
.links-column { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.links-column.full { grid-column: 1 / -1; }
.links-title { font-size: 10px; font-weight: 700; letter-spacing: 0.05em; color: #E5E5E5; opacity: 0.65; overflow-wrap: anywhere; }
.link-pills { display: flex; flex-wrap: wrap; gap: 5px; }
.link-pill {
	max-width: 100%;
	padding: 2px 8px;
	border: 1px solid #2A2A2A;
	border-radius: 999px;
	background: #111111;
	color: #FFFFFF;
	font-family: inherit;
	font-size: 10px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	cursor: pointer;
}
.link-pill:hover { border-color: #FF0000; background: rgba(255, 0, 0, 0.16); }
.link-pill.missing { color: #E5E5E5; opacity: 0.5; border-style: dashed; cursor: default; }
.link-pill.missing:hover { border-color: #2A2A2A; background: #111111; }
.link-empty { font-size: 10px; color: #E5E5E5; opacity: 0.45; }
@media (max-width: 1080px) {
	.workspace { grid-template-columns: 236px minmax(220px, 1fr) 336px; }
	.brand-subtitle { display: none; }
}
@media (max-width: 860px) {
	.workspace { grid-template-columns: 200px minmax(180px, 1fr) 300px; }
	.topbar-meta { display: none; }
}
`;

const BRAIN_STUDIO_SCRIPT = String.raw`
(function () {
	'use strict';

	var vscode = typeof acquireVsCodeApi === 'function'
		? acquireVsCodeApi()
		: {
			postMessage: function (message) { void message; },
			getState: function () { return undefined; },
			setState: function () { }
		};

	var L = __BRAIN_STRINGS__;
	var BOOT = __BRAIN_BOOT__;
	var CATEGORY_LABELS = {
		architecture: L.catArchitecture,
		decision: L.catDecision,
		snippet: L.catSnippet,
		debug: L.catDebug,
		security: L.catSecurity,
		game: L.catGame,
		'3d': L.cat3d,
		motion: L.catMotion,
		note: L.catNote
	};
	var CATEGORY_ORDER = ['architecture', 'decision', 'snippet', 'debug', 'security', 'game', '3d', 'motion', 'note'];

	function $(id) { return document.getElementById(id); }
	function el(tag, className, text) {
		var node = document.createElement(tag);
		if (className) { node.className = className; }
		if (text !== undefined && text !== null) { node.textContent = text; }
		return node;
	}
	function clear(node) {
		if (!node) { return; }
		while (node.firstChild) { node.removeChild(node.firstChild); }
	}

	var state = {
		notes: [],
		graph: { nodes: [], edges: [], stats: { noteCount: 0, linkCount: 0, tagCount: 0, orphanCount: 0 } },
		tags: [],
		workspaceName: BOOT.workspaceName || 'Workspace',
		vaultPath: BOOT.vaultPath || '.o-code/second-brain',
		ephemeral: !!BOOT.ephemeral,
		locale: BOOT.locale || 'en'
	};
	var selectedId = null;
	var editingNew = false;
	var dirty = false;
	var pendingSelectId = null;
	var activeTags = {};
	var searchQuery = '';
	var searchHits = null;
	var searchRequestSeq = 0;
	var searchTimer = null;
	var pendingDeleteTimer = null;
	var deleteArmed = false;
	var indexing = false;
	var toastTimer = null;

	function noteById(id) {
		for (var i = 0; i < state.notes.length; i++) {
			if (state.notes[i].id === id) { return state.notes[i]; }
		}
		return null;
	}
	function noteBySlugOrId(key) {
		for (var i = 0; i < state.notes.length; i++) {
			var note = state.notes[i];
			if (note.id === key || note.slug === key) { return note; }
		}
		return null;
	}
	function parseTagsInput(value) {
		var parts = String(value || '').split(/[,\n]/);
		var tags = [];
		for (var i = 0; i < parts.length; i++) {
			var tag = parts[i].trim().replace(/^#+/, '').replace(/\s+/g, '-');
			if (tag && tags.indexOf(tag) < 0) { tags.push(tag); }
		}
		return tags;
	}
	function plainPreview(body, maxLen) {
		var text = String(body || '')
			.replace(/\u0060\u0060\u0060[\s\S]*?\u0060\u0060\u0060/g, ' ')
			.replace(/~~~[\s\S]*?~~~/g, ' ')
			.replace(/\u0060([^\u0060\n]*)\u0060/g, '$1')
			.replace(/^\s{0,3}#{1,6}\s+/gm, '')
			.replace(/\[\[([^\[\]|]+)(?:\|([^\[\]]+))?\]\]/g, function (m, target, alias) { return alias || target || ''; })
			.replace(/[*_>]/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
		if (text.length > maxLen) { return text.slice(0, maxLen - 3) + '...'; }
		return text;
	}
	function formatShortDate(iso) {
		if (!iso) { return ''; }
		var date = new Date(iso);
		if (isNaN(date.getTime())) { return ''; }
		try {
			return date.toLocaleDateString(state.locale === 'tr' ? 'tr-TR' : 'en-US', { month: 'short', day: 'numeric' });
		} catch (error) {
			void error;
			return String(iso).slice(0, 10);
		}
	}
	function showToast(message, kind) {
		var toast = $('toast');
		if (!toast || !message) { return; }
		toast.textContent = message;
		toast.className = 'toast visible' + (kind === 'error' ? ' toast-error' : kind === 'success' ? ' toast-success' : '');
		if (toastTimer) { clearTimeout(toastTimer); }
		toastTimer = setTimeout(function () { toast.className = 'toast'; }, 3200);
	}

	// -----------------------------------------------------------------------
	// Force-directed knowledge graph (canvas)
	// -----------------------------------------------------------------------

	var canvas = $('graph-canvas');
	var ctx = canvas ? canvas.getContext('2d') : null;
	var simNodes = [];
	var simEdges = [];
	var view = { scale: 1, ox: 0, oy: 0 };
	var worldBounds = { x: 220, y: 200 };
	var canvasWidth = 0;
	var canvasHeight = 0;
	var dpr = 1;
	var hoverNodeId = null;
	var dragNode = null;
	var dragMoved = false;
	var dragOffset = { x: 0, y: 0 };
	var panState = null;
	var physicsPaused = false;

	function syncGraph() {
		var previous = {};
		for (var i = 0; i < simNodes.length; i++) { previous[simNodes[i].id] = simNodes[i]; }
		var graph = state.graph || { nodes: [], edges: [] };
		var graphNodes = graph.nodes || [];
		var count = graphNodes.length;
		var nextNodes = [];
		var nextById = {};
		for (var j = 0; j < count; j++) {
			var gn = graphNodes[j];
			var old = previous[gn.id];
			var angle = (j / Math.max(1, count)) * Math.PI * 2;
			var spread = 58 + 30 * Math.sqrt(count);
			var rx = Math.min(worldBounds.x * 0.92, spread);
			var ry = Math.min(worldBounds.y * 0.92, spread);
			var jitter = 0.82 + 0.18 * ((j % 3) / 2);
			var node = {
				id: gn.id,
				title: gn.title,
				category: gn.category,
				degree: gn.degree || 0,
				tags: gn.tags || [],
				x: old ? old.x : Math.cos(angle) * rx * jitter,
				y: old ? old.y : Math.sin(angle) * ry * jitter,
				vx: old ? old.vx : 0,
				vy: old ? old.vy : 0,
				radius: 8 + Math.min(13, (gn.degree || 0) * 2.4)
			};
			nextNodes.push(node);
			nextById[node.id] = node;
		}
		var nextEdges = [];
		var graphEdges = graph.edges || [];
		for (var k = 0; k < graphEdges.length; k++) {
			var ge = graphEdges[k];
			var source = nextById[ge.source];
			var target = nextById[ge.target];
			if (source && target) {
				nextEdges.push({ source: source, target: target, kind: ge.kind });
			}
		}
		simNodes = nextNodes;
		simEdges = nextEdges;
	}

	function stepPhysics() {
		var n = simNodes.length;
		if (n === 0) { return; }
		var repulsion = 5200;
		var springLength = 128;
		var springStrength = 0.022;
		var centerGravity = 0.0045;
		var damping = 0.86;
		for (var i = 0; i < n; i++) {
			var a = simNodes[i];
			for (var j = i + 1; j < n; j++) {
				var b = simNodes[j];
				var dx = b.x - a.x;
				var dy = b.y - a.y;
				var distSq = dx * dx + dy * dy + 0.01;
				var dist = Math.sqrt(distSq);
				var force = repulsion / distSq;
				var fx = (dx / dist) * force;
				var fy = (dy / dist) * force;
				a.vx -= fx;
				a.vy -= fy;
				b.vx += fx;
				b.vy += fy;
			}
		}
		for (var e = 0; e < simEdges.length; e++) {
			var edge = simEdges[e];
			var s = edge.source;
			var t = edge.target;
			var ex = t.x - s.x;
			var ey = t.y - s.y;
			var edist = Math.sqrt(ex * ex + ey * ey) + 0.01;
			var displacement = edist - springLength;
			var strength = edge.kind === 'shared-tag' ? springStrength * 0.45 : springStrength;
			var sfx = (ex / edist) * displacement * strength;
			var sfy = (ey / edist) * displacement * strength;
			s.vx += sfx;
			s.vy += sfy;
			t.vx -= sfx;
			t.vy -= sfy;
		}
		for (var m = 0; m < n; m++) {
			var node = simNodes[m];
			if (node === dragNode) { continue; }
			node.vx -= node.x * centerGravity;
			node.vy -= node.y * centerGravity;
			node.vx *= damping;
			node.vy *= damping;
			var speed = Math.sqrt(node.vx * node.vx + node.vy * node.vy);
			if (speed > 18) {
				node.vx = (node.vx / speed) * 18;
				node.vy = (node.vy / speed) * 18;
			}
			node.x += node.vx;
			node.y += node.vy;
			if (node.x > worldBounds.x) { node.x = worldBounds.x; node.vx = 0; }
			else if (node.x < -worldBounds.x) { node.x = -worldBounds.x; node.vx = 0; }
			if (node.y > worldBounds.y) { node.y = worldBounds.y; node.vy = 0; }
			else if (node.y < -worldBounds.y) { node.y = -worldBounds.y; node.vy = 0; }
		}
	}

	function wrapLabel(text, maxChars) {
		var words = String(text || '').trim().split(/\s+/);
		var lines = [];
		var current = '';
		for (var i = 0; i < words.length; i++) {
			var word = words[i];
			if (!word) { continue; }
			while (word.length > maxChars) {
				if (current) { lines.push(current); current = ''; }
				lines.push(word.slice(0, maxChars));
				word = word.slice(maxChars);
			}
			if (!word) { continue; }
			var candidate = current ? current + ' ' + word : word;
			if (candidate.length <= maxChars || !current) {
				current = candidate;
			} else {
				lines.push(current);
				current = word;
			}
		}
		if (current) { lines.push(current); }
		if (lines.length > 3) {
			lines = lines.slice(0, 3);
			lines[2] = lines[2].slice(0, Math.max(1, maxChars - 1)) + '\u2026';
		}
		return lines.length > 0 ? lines : [String(text || '')];
	}

	function isConnectedToSelected(node) {
		if (!selectedId) { return false; }
		if (node.id === selectedId) { return true; }
		for (var i = 0; i < simEdges.length; i++) {
			var edge = simEdges[i];
			if ((edge.source.id === selectedId && edge.target.id === node.id) || (edge.target.id === selectedId && edge.source.id === node.id)) {
				return true;
			}
		}
		return false;
	}

	function draw() {
		if (!ctx) { return; }
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.fillStyle = '#000000';
		ctx.fillRect(0, 0, canvasWidth, canvasHeight);
		var gridStep = 44 * view.scale;
		if (gridStep >= 14) {
			ctx.fillStyle = '#111111';
			var offsetX = ((canvasWidth / 2 + view.ox) % gridStep + gridStep) % gridStep;
			var offsetY = ((canvasHeight / 2 + view.oy) % gridStep + gridStep) % gridStep;
			for (var gx = offsetX; gx < canvasWidth; gx += gridStep) {
				for (var gy = offsetY; gy < canvasHeight; gy += gridStep) {
					ctx.fillRect(gx, gy, 1, 1);
				}
			}
		}
		ctx.save();
		ctx.translate(canvasWidth / 2 + view.ox, canvasHeight / 2 + view.oy);
		ctx.scale(view.scale, view.scale);
		for (var i = 0; i < simEdges.length; i++) {
			var edge = simEdges[i];
			var connected = !!selectedId && (edge.source.id === selectedId || edge.target.id === selectedId);
			var hoverRelated = !!hoverNodeId && (edge.source.id === hoverNodeId || edge.target.id === hoverNodeId);
			ctx.beginPath();
			ctx.moveTo(edge.source.x, edge.source.y);
			ctx.lineTo(edge.target.x, edge.target.y);
			if (connected) {
				ctx.strokeStyle = '#FF0000';
				ctx.lineWidth = 2.4;
				ctx.setLineDash([]);
				ctx.shadowColor = '#FF0000';
				ctx.shadowBlur = 10;
			} else if (edge.kind === 'shared-tag') {
				ctx.strokeStyle = hoverRelated ? 'rgba(255, 0, 0, 0.72)' : 'rgba(255, 0, 0, 0.32)';
				ctx.lineWidth = 1;
				ctx.setLineDash([5, 5]);
				ctx.shadowBlur = 0;
			} else {
				ctx.strokeStyle = hoverRelated ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 255, 255, 0.2)';
				ctx.lineWidth = 1.1;
				ctx.setLineDash([]);
				ctx.shadowBlur = 0;
			}
			ctx.stroke();
		}
		ctx.setLineDash([]);
		ctx.shadowBlur = 0;
		for (var n = 0; n < simNodes.length; n++) {
			var node = simNodes[n];
			var isSelected = node.id === selectedId;
			var isHover = node.id === hoverNodeId;
			var dim = !!selectedId && !isConnectedToSelected(node);
			ctx.globalAlpha = dim ? 0.32 : 1;
			ctx.beginPath();
			ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
			if (isSelected) {
				ctx.fillStyle = '#FF0000';
				ctx.shadowColor = '#FF0000';
				ctx.shadowBlur = 24;
				ctx.fill();
				ctx.shadowBlur = 0;
			} else if (node.degree === 0) {
				ctx.fillStyle = '#0A0A0A';
				ctx.strokeStyle = isHover ? '#FF0000' : '#FFFFFF';
				ctx.lineWidth = 1.6;
				ctx.fill();
				ctx.stroke();
			} else {
				ctx.fillStyle = isHover ? '#FF0000' : '#FFFFFF';
				ctx.fill();
				if (isHover) {
					ctx.strokeStyle = '#FF0000';
					ctx.lineWidth = 2;
					ctx.stroke();
				}
			}
			ctx.font = (isSelected ? '600 ' : '') + '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'top';
			ctx.fillStyle = isSelected ? '#FFFFFF' : '#E5E5E5';
			var labelLines = wrapLabel(node.title || node.id, 22);
			var labelTop = node.y + node.radius + 6;
			ctx.lineWidth = 3;
			ctx.strokeStyle = '#000000';
			ctx.lineJoin = 'round';
			for (var l = 0; l < labelLines.length; l++) {
				var lineY = labelTop + l * 13;
				ctx.strokeText(labelLines[l], node.x, lineY);
				ctx.fillText(labelLines[l], node.x, lineY);
			}
			ctx.globalAlpha = 1;
		}
		ctx.restore();
	}

	function resizeCanvas() {
		if (!canvas) { return; }
		var rect = canvas.getBoundingClientRect();
		dpr = window.devicePixelRatio || 1;
		canvasWidth = Math.max(1, Math.floor(rect.width));
		canvasHeight = Math.max(1, Math.floor(rect.height));
		canvas.width = Math.max(1, Math.floor(canvasWidth * dpr));
		canvas.height = Math.max(1, Math.floor(canvasHeight * dpr));
		worldBounds.x = Math.max(80, canvasWidth / 2 - 86);
		worldBounds.y = Math.max(60, canvasHeight / 2 - 52);
	}

	function screenToWorld(clientX, clientY) {
		var rect = canvas.getBoundingClientRect();
		return {
			x: (clientX - rect.left - canvasWidth / 2 - view.ox) / view.scale,
			y: (clientY - rect.top - canvasHeight / 2 - view.oy) / view.scale
		};
	}

	function hitTest(clientX, clientY) {
		var point = screenToWorld(clientX, clientY);
		for (var i = simNodes.length - 1; i >= 0; i--) {
			var node = simNodes[i];
			var dx = point.x - node.x;
			var dy = point.y - node.y;
			var hitRadius = node.radius + 7 / view.scale;
			if (dx * dx + dy * dy <= hitRadius * hitRadius) { return node; }
		}
		return null;
	}

	function zoomBy(factor) {
		var nextScale = Math.min(2.8, Math.max(0.28, view.scale * factor));
		var ratio = nextScale / view.scale;
		view.scale = nextScale;
		view.ox *= ratio;
		view.oy *= ratio;
	}

	function bindCanvasEvents() {
		if (!canvas) { return; }
		canvas.addEventListener('pointerdown', function (event) {
			if (event.button !== 0) { return; }
			canvas.focus();
			var node = hitTest(event.clientX, event.clientY);
			if (node) {
				dragNode = node;
				dragMoved = false;
				var point = screenToWorld(event.clientX, event.clientY);
				dragOffset.x = node.x - point.x;
				dragOffset.y = node.y - point.y;
			} else {
				panState = { startX: event.clientX, startY: event.clientY, ox: view.ox, oy: view.oy, moved: false };
			}
			try { canvas.setPointerCapture(event.pointerId); } catch (error) { void error; }
		});
		canvas.addEventListener('pointermove', function (event) {
			if (dragNode) {
				var point = screenToWorld(event.clientX, event.clientY);
				var nx = Math.max(-worldBounds.x, Math.min(worldBounds.x, point.x + dragOffset.x));
				var ny = Math.max(-worldBounds.y, Math.min(worldBounds.y, point.y + dragOffset.y));
				if (Math.abs(nx - dragNode.x) > 0.01 || Math.abs(ny - dragNode.y) > 0.01) { dragMoved = true; }
				dragNode.x = nx;
				dragNode.y = ny;
				dragNode.vx = 0;
				dragNode.vy = 0;
				canvas.style.cursor = 'grabbing';
				return;
			}
			if (panState) {
				var dx = event.clientX - panState.startX;
				var dy = event.clientY - panState.startY;
				if (Math.abs(dx) > 2 || Math.abs(dy) > 2) { panState.moved = true; }
				view.ox = panState.ox + dx;
				view.oy = panState.oy + dy;
				canvas.style.cursor = 'grabbing';
				return;
			}
			var hovered = hitTest(event.clientX, event.clientY);
			hoverNodeId = hovered ? hovered.id : null;
			canvas.style.cursor = hovered ? 'pointer' : 'grab';
		});
		function finishPointer() {
			if (dragNode) {
				var clicked = dragNode;
				var moved = dragMoved;
				dragNode = null;
				dragMoved = false;
				canvas.style.cursor = 'pointer';
				if (!moved) { selectNote(clicked.id); }
				return;
			}
			if (panState) {
				panState = null;
				canvas.style.cursor = 'grab';
			}
		}
		canvas.addEventListener('pointerup', finishPointer);
		canvas.addEventListener('pointercancel', function () {
			dragNode = null;
			panState = null;
			dragMoved = false;
		});
		canvas.addEventListener('pointerleave', function () {
			if (!dragNode && !panState) { hoverNodeId = null; }
		});
		canvas.addEventListener('dblclick', function (event) {
			var node = hitTest(event.clientX, event.clientY);
			if (node) { vscode.postMessage({ type: 'openNoteFile', noteId: node.id }); }
		});
		canvas.addEventListener('wheel', function (event) {
			event.preventDefault();
			var rect = canvas.getBoundingClientRect();
			var mx = event.clientX - rect.left;
			var my = event.clientY - rect.top;
			var zoomFactor = Math.exp(-event.deltaY * 0.0012);
			var nextScale = Math.min(2.8, Math.max(0.28, view.scale * zoomFactor));
			var worldX = (mx - canvasWidth / 2 - view.ox) / view.scale;
			var worldY = (my - canvasHeight / 2 - view.oy) / view.scale;
			view.scale = nextScale;
			view.ox = mx - canvasWidth / 2 - worldX * nextScale;
			view.oy = my - canvasHeight / 2 - worldY * nextScale;
		}, { passive: false });
	}

	var frameCount = 0;
	function tick() {
		frameCount++;
		if (frameCount % 20 === 0 && canvas) {
			var rect = canvas.getBoundingClientRect();
			if (Math.abs(rect.width - canvasWidth) > 1 || Math.abs(rect.height - canvasHeight) > 1) { resizeCanvas(); }
		}
		if (!physicsPaused) { stepPhysics(); }
		draw();
		requestAnimationFrame(tick);
	}

	// -----------------------------------------------------------------------
	// Studio rendering
	// -----------------------------------------------------------------------

	function currentEditorNote() {
		if (editingNew || !selectedId) { return null; }
		return noteById(selectedId);
	}

	function renderWorkspaceMeta() {
		var pill = $('workspace-pill');
		if (pill) {
			pill.textContent = state.ephemeral ? L.ephemeralBadge : state.workspaceName;
			pill.title = state.vaultPath;
		}
		var openBtn = $('btn-open-editor');
		if (openBtn) { openBtn.disabled = !selectedId || editingNew; }
		var indexBtn = $('btn-index');
		if (indexBtn) {
			indexBtn.disabled = indexing;
			indexBtn.textContent = indexing ? L.indexing : L.indexWorkspace;
		}
	}

	function renderStats() {
		var stats = (state.graph && state.graph.stats) || {};
		var notes = typeof stats.noteCount === 'number' ? stats.noteCount : state.notes.length;
		var links = typeof stats.linkCount === 'number' ? stats.linkCount : 0;
		var tags = typeof stats.tagCount === 'number' ? stats.tagCount : 0;
		var orphans = typeof stats.orphanCount === 'number' ? stats.orphanCount : 0;
		if ($('stat-notes')) { $('stat-notes').textContent = String(notes); }
		if ($('stat-links')) { $('stat-links').textContent = String(links); }
		if ($('stat-tags')) { $('stat-tags').textContent = String(tags); }
		if ($('stat-orphans')) {
			$('stat-orphans').textContent = String(orphans);
			$('stat-orphans').classList.toggle('crimson', orphans > 0);
		}
		var empty = $('graph-empty');
		if (empty) { empty.classList.toggle('visible', state.notes.length === 0); }
	}

	function renderTagChips() {
		var container = $('tag-chips');
		if (!container) { return; }
		clear(container);
		var tags = state.tags || [];
		if (tags.length === 0) { return; }
		var limit = Math.min(tags.length, 16);
		for (var i = 0; i < limit; i++) {
			var tag = tags[i];
			var chip = el('button', 'tag-chip' + (activeTags[tag] ? ' active' : ''), '#' + tag);
			chip.type = 'button';
			chip.setAttribute('aria-pressed', activeTags[tag] ? 'true' : 'false');
			(function (value, button) {
				button.addEventListener('click', function () {
					if (activeTags[value]) { delete activeTags[value]; } else { activeTags[value] = true; }
					renderTagChips();
					renderNoteList();
				});
			})(tag, chip);
			container.appendChild(chip);
		}
	}

	function getVisibleNoteItems() {
		var items = [];
		var i;
		if (searchHits !== null) {
			for (i = 0; i < searchHits.length; i++) {
				var hit = searchHits[i];
				var hitNote = noteById(hit.noteId);
				if (hitNote) { items.push({ note: hitNote, hit: hit }); }
			}
		} else {
			var sorted = state.notes.slice().sort(function (a, b) {
				var x = String(a.updatedAt || '');
				var y = String(b.updatedAt || '');
				if (x === y) { return String(a.title || '').localeCompare(String(b.title || '')); }
				return x < y ? 1 : -1;
			});
			for (i = 0; i < sorted.length; i++) { items.push({ note: sorted[i], hit: null }); }
		}
		var active = Object.keys(activeTags);
		if (active.length > 0) {
			items = items.filter(function (item) {
				var noteTags = item.note.tags || [];
				for (var t = 0; t < active.length; t++) {
					if (noteTags.indexOf(active[t]) < 0) { return false; }
				}
				return true;
			});
		}
		return items;
	}

	function createNoteItem(note, hit) {
		var selected = !editingNew && selectedId === note.id;
		var btn = el('button', 'note-item' + (selected ? ' selected' : ''));
		btn.type = 'button';
		btn.setAttribute('data-note-id', note.id);
		var top = el('span', 'note-item-top');
		top.appendChild(el('span', 'note-item-title', note.title || note.slug));
		top.appendChild(el('span', 'cat-badge', CATEGORY_LABELS[note.category] || note.category));
		btn.appendChild(top);
		var preview = hit ? String(hit.snippet || '').replace(/\*\*/g, '') : plainPreview(note.body, 130);
		if (preview) { btn.appendChild(el('span', 'note-item-snippet', preview)); }
		var meta = el('span', 'note-item-meta');
		var bits = [];
		if (hit) { bits.push(L.scoreLabel + ' ' + Number(hit.score || 0).toFixed(2)); }
		var dateText = formatShortDate(note.updatedAt);
		if (dateText) { bits.push(dateText); }
		var noteTags = note.tags || [];
		if (noteTags.length > 0) { bits.push('#' + noteTags.slice(0, 3).join(' #')); }
		meta.textContent = bits.join(' · ');
		btn.appendChild(meta);
		btn.addEventListener('click', function () { onNoteItemClick(note.id); });
		return btn;
	}

	function renderNoteList() {
		var list = $('note-list');
		if (!list) { return; }
		clear(list);
		var items = getVisibleNoteItems();
		var searching = !!(searchQuery && searchHits !== null);
		if ($('notes-heading')) { $('notes-heading').textContent = searching ? L.searchResults : L.notesHeading; }
		if ($('notes-count')) { $('notes-count').textContent = String(items.length); }
		if (items.length === 0) {
			list.appendChild(el('div', 'empty-list', searching ? L.noSearchResults : L.noNotes));
			return;
		}
		for (var i = 0; i < items.length; i++) {
			list.appendChild(createNoteItem(items[i].note, items[i].hit));
		}
	}

	function makeLinkPill(label, note) {
		var pill = el('button', 'link-pill' + (note ? '' : ' missing'), label);
		pill.type = 'button';
		if (note) {
			pill.setAttribute('data-note-id', note.id);
		} else {
			pill.disabled = true;
		}
		return pill;
	}

	function renderBacklinks(note) {
		var outgoing = $('outgoing-links');
		var incoming = $('incoming-links');
		var related = $('related-links');
		clear(outgoing);
		clear(incoming);
		clear(related);
		if (!note) {
			outgoing.appendChild(el('span', 'link-empty', L.noLinks));
			incoming.appendChild(el('span', 'link-empty', L.noBacklinks));
			related.appendChild(el('span', 'link-empty', L.noRelated));
			return;
		}
		var i;
		var outLinks = note.wikilinks || [];
		if (outLinks.length === 0) {
			outgoing.appendChild(el('span', 'link-empty', L.noLinks));
		} else {
			for (i = 0; i < outLinks.length; i++) {
				var linkSlug = outLinks[i];
				outgoing.appendChild(makeLinkPill('[[' + linkSlug + ']]', noteBySlugOrId(linkSlug)));
			}
		}
		var inLinks = note.backlinks || [];
		if (inLinks.length === 0) {
			incoming.appendChild(el('span', 'link-empty', L.noBacklinks));
		} else {
			for (i = 0; i < inLinks.length; i++) {
				var sourceNote = noteById(inLinks[i]) || noteBySlugOrId(inLinks[i]);
				incoming.appendChild(makeLinkPill(sourceNote ? sourceNote.title : inLinks[i], sourceNote));
			}
		}
		var relatedItems = [];
		var myTags = note.tags || [];
		for (i = 0; i < state.notes.length; i++) {
			var other = state.notes[i];
			if (other.id === note.id) { continue; }
			var shared = [];
			var otherTags = other.tags || [];
			for (var t = 0; t < otherTags.length; t++) {
				if (myTags.indexOf(otherTags[t]) >= 0) { shared.push(otherTags[t]); }
			}
			if (shared.length > 0) { relatedItems.push({ note: other, shared: shared }); }
		}
		relatedItems.sort(function (a, b) {
			if (b.shared.length !== a.shared.length) { return b.shared.length - a.shared.length; }
			return String(a.note.title || '').localeCompare(String(b.note.title || ''));
		});
		if (relatedItems.length === 0) {
			related.appendChild(el('span', 'link-empty', L.noRelated));
		} else {
			for (i = 0; i < Math.min(8, relatedItems.length); i++) {
				var rel = relatedItems[i];
				var relPill = makeLinkPill(rel.note.title || rel.note.slug, rel.note);
				relPill.title = (rel.note.title || rel.note.slug) + ' - #' + rel.shared.join(', #');
				related.appendChild(relPill);
			}
		}
	}

	function updateSaveStatus() {
		var status = $('save-status');
		if (!status) { return; }
		if (dirty) {
			status.textContent = L.unsaved;
		} else if (!editingNew && selectedId) {
			status.textContent = L.saved;
		} else {
			status.textContent = '';
		}
	}

	function renderAll() {
		renderWorkspaceMeta();
		renderStats();
		renderTagChips();
		renderNoteList();
		renderBacklinks(currentEditorNote());
		updateSaveStatus();
	}

	// -----------------------------------------------------------------------
	// Editor actions
	// -----------------------------------------------------------------------

	function populateCategorySelect() {
		var select = $('note-category');
		if (!select) { return; }
		clear(select);
		for (var i = 0; i < CATEGORY_ORDER.length; i++) {
			var option = document.createElement('option');
			option.value = CATEGORY_ORDER[i];
			option.textContent = CATEGORY_LABELS[CATEGORY_ORDER[i]] || CATEGORY_ORDER[i];
			select.appendChild(option);
		}
		select.value = 'note';
	}

	function resetDeleteArmed() {
		deleteArmed = false;
		if (pendingDeleteTimer) {
			clearTimeout(pendingDeleteTimer);
			pendingDeleteTimer = null;
		}
		var btn = $('btn-delete');
		if (btn) {
			btn.classList.remove('armed');
			btn.textContent = L.deleteNote;
		}
	}

	function loadEditorFields(note) {
		var emptyEl = $('editor-empty');
		var formEl = $('editor-form');
		if (!emptyEl || !formEl) { return; }
		if (!note && !editingNew) {
			emptyEl.classList.remove('hidden');
			formEl.classList.add('hidden');
			return;
		}
		emptyEl.classList.add('hidden');
		formEl.classList.remove('hidden');
		$('note-title').value = note ? (note.title || '') : '';
		$('note-category').value = note && CATEGORY_LABELS[note.category] ? note.category : 'note';
		$('note-slug').value = note ? (note.slug || note.id) : L.autoSlug;
		$('note-tags').value = note ? (note.tags || []).map(function (tag) { return '#' + tag; }).join(', ') : '';
		$('note-body').value = note ? (note.body || '') : '# ';
		$('btn-open-md').disabled = !note;
		$('btn-delete').disabled = !note;
		resetDeleteArmed();
		updateSaveStatus();
		renderBacklinks(note);
	}

	function selectNoteLocal(id) {
		var note = noteById(id);
		if (!note) { return; }
		selectedId = id;
		editingNew = false;
		dirty = false;
		resetDeleteArmed();
		loadEditorFields(note);
		renderAll();
	}

	function selectNote(id) {
		var note = noteById(id);
		if (!note) { return; }
		if (!editingNew && selectedId === id && !dirty) { return; }
		if (dirty) {
			pendingSelectId = id;
			saveCurrent();
			return;
		}
		selectNoteLocal(id);
	}

	function onNoteItemClick(id) {
		selectNote(id);
	}

	function startNewLocal() {
		selectedId = null;
		editingNew = true;
		dirty = false;
		resetDeleteArmed();
		loadEditorFields(null);
		renderAll();
		var titleInput = $('note-title');
		if (titleInput) { titleInput.focus(); }
	}

	function newNote() {
		if (dirty) {
			pendingSelectId = '__new__';
			saveCurrent();
			return;
		}
		if (editingNew) {
			loadEditorFields(null);
			renderAll();
			var titleInput = $('note-title');
			if (titleInput) { titleInput.focus(); }
			return;
		}
		startNewLocal();
	}

	function saveCurrent() {
		var formEl = $('editor-form');
		if (!formEl || formEl.classList.contains('hidden')) { return; }
		var title = $('note-title').value.trim();
		var category = $('note-category').value;
		var tags = parseTagsInput($('note-tags').value);
		var body = $('note-body').value;
		if (!title) {
			dirty = false;
			pendingSelectId = null;
			updateSaveStatus();
			showToast(L.titleRequired, 'error');
			$('note-title').focus();
			return;
		}
		var draft = { title: title, category: category, tags: tags, body: body };
		if (selectedId && !editingNew) { draft.id = selectedId; }
		dirty = false;
		updateSaveStatus();
		vscode.postMessage({ type: 'saveNote', note: draft });
	}

	function handleDeleteClick() {
		if (!selectedId || editingNew) { return; }
		var btn = $('btn-delete');
		if (!deleteArmed) {
			deleteArmed = true;
			btn.classList.add('armed');
			btn.textContent = L.confirmDelete;
			if (pendingDeleteTimer) { clearTimeout(pendingDeleteTimer); }
			pendingDeleteTimer = setTimeout(function () {
				deleteArmed = false;
				pendingDeleteTimer = null;
				if (btn) {
					btn.classList.remove('armed');
					btn.textContent = L.deleteNote;
				}
			}, 3500);
			return;
		}
		resetDeleteArmed();
		dirty = false;
		updateSaveStatus();
		vscode.postMessage({ type: 'deleteNote', noteId: selectedId });
	}

	function applyState(msg) {
		if (!msg) { return; }
		state.notes = Array.isArray(msg.notes) ? msg.notes : [];
		state.graph = msg.graph || state.graph;
		state.tags = Array.isArray(msg.tags) ? msg.tags : [];
		if (typeof msg.workspaceName === 'string') { state.workspaceName = msg.workspaceName; }
		if (typeof msg.vaultPath === 'string') { state.vaultPath = msg.vaultPath; }
		state.ephemeral = !!msg.ephemeral;
		if (typeof msg.locale === 'string') { state.locale = msg.locale; }
		indexing = false;
		syncGraph();
		if (msg.selectedNoteId && noteById(msg.selectedNoteId) && !pendingSelectId) {
			selectedId = msg.selectedNoteId;
			editingNew = false;
			dirty = false;
			resetDeleteArmed();
			loadEditorFields(noteById(selectedId));
		} else if (selectedId && !noteById(selectedId)) {
			selectedId = null;
			editingNew = false;
			dirty = false;
			resetDeleteArmed();
			loadEditorFields(null);
		} else if (!editingNew && !dirty && selectedId) {
			loadEditorFields(noteById(selectedId));
		}
		if (pendingSelectId) {
			var target = pendingSelectId;
			pendingSelectId = null;
			if (target === '__new__') {
				startNewLocal();
				return;
			}
			if (noteById(target)) {
				selectNoteLocal(target);
				return;
			}
		}
		renderAll();
		resizeCanvas();
	}

	window.addEventListener('message', function (event) {
		var msg = event.data;
		if (!msg || typeof msg !== 'object') { return; }
		if (msg.type === 'brainState') {
			applyState(msg);
		} else if (msg.type === 'searchResults') {
			if (msg.requestId !== searchRequestSeq) { return; }
			searchHits = Array.isArray(msg.hits) ? msg.hits : [];
			renderNoteList();
		} else if (msg.type === 'toast') {
			showToast(msg.message, msg.kind || 'info');
		} else if (msg.type === 'selectNote' && msg.noteId) {
			selectNote(msg.noteId);
		} else if (msg.type === 'newNote') {
			newNote();
		}
	});

	function bindEvents() {
		$('btn-new').addEventListener('click', newNote);
		$('btn-index').addEventListener('click', function () {
			if (indexing) { return; }
			indexing = true;
			renderWorkspaceMeta();
			vscode.postMessage({ type: 'indexWorkspace' });
		});
		$('btn-context').addEventListener('click', function () {
			var note = currentEditorNote();
			var query = $('search-input').value.trim() || (note ? note.title : '');
			vscode.postMessage({ type: 'copyContextPack', query: query });
		});
		$('btn-open-editor').addEventListener('click', function () {
			if (selectedId && !editingNew) { vscode.postMessage({ type: 'openNoteFile', noteId: selectedId }); }
		});
		$('btn-save').addEventListener('click', saveCurrent);
		$('btn-open-md').addEventListener('click', function () {
			if (selectedId && !editingNew) { vscode.postMessage({ type: 'openNoteFile', noteId: selectedId }); }
		});
		$('btn-delete').addEventListener('click', handleDeleteClick);

		var inputIds = ['note-title', 'note-category', 'note-tags', 'note-body'];
		for (var i = 0; i < inputIds.length; i++) {
			(function (input) {
				if (!input) { return; }
				var markDirty = function () { dirty = true; updateSaveStatus(); };
				input.addEventListener('input', markDirty);
				input.addEventListener('change', markDirty);
			})($(inputIds[i]));
		}

		var searchInput = $('search-input');
		var clearButton = $('btn-clear-search');
		searchInput.addEventListener('input', function () {
			searchQuery = searchInput.value.trim();
			clearButton.classList.toggle('hidden', !searchQuery);
			if (searchTimer) { clearTimeout(searchTimer); }
			if (!searchQuery) {
				searchRequestSeq++;
				searchHits = null;
				renderNoteList();
				return;
			}
			searchTimer = setTimeout(function () {
				searchRequestSeq++;
				vscode.postMessage({ type: 'search', requestId: searchRequestSeq, query: searchQuery, limit: 40 });
			}, 80);
		});
		clearButton.addEventListener('click', function () {
			searchInput.value = '';
			clearButton.classList.add('hidden');
			searchQuery = '';
			searchRequestSeq++;
			searchHits = null;
			renderNoteList();
			searchInput.focus();
		});

		$('btn-zoom-in').addEventListener('click', function () { zoomBy(1.2); });
		$('btn-zoom-out').addEventListener('click', function () { zoomBy(1 / 1.2); });
		$('btn-reset-view').addEventListener('click', function () {
			view.scale = 1;
			view.ox = 0;
			view.oy = 0;
		});
		var physicsBtn = $('btn-physics');
		physicsBtn.addEventListener('click', function () {
			physicsPaused = !physicsPaused;
			physicsBtn.textContent = physicsPaused ? L.resumePhysics : L.pausePhysics;
			physicsBtn.title = physicsPaused ? L.resumePhysics : L.pausePhysics;
			physicsBtn.classList.toggle('active', physicsPaused);
		});

		document.addEventListener('keydown', function (event) {
			if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 's') {
				var formEl = $('editor-form');
				if (formEl && !formEl.classList.contains('hidden')) {
					event.preventDefault();
					saveCurrent();
				}
			}
		});

		var linkContainers = ['outgoing-links', 'incoming-links', 'related-links'];
		for (var j = 0; j < linkContainers.length; j++) {
			(function (container) {
				if (!container) { return; }
				container.addEventListener('click', function (event) {
					var target = event.target;
					while (target && target !== container) {
						if (target.getAttribute) {
							var id = target.getAttribute('data-note-id');
							if (id) { selectNote(id); return; }
						}
						target = target.parentNode;
					}
				});
			})($(linkContainers[j]));
		}
	}

	populateCategorySelect();
	bindEvents();
	bindCanvasEvents();
	resizeCanvas();
	requestAnimationFrame(tick);
	renderAll();
	vscode.postMessage({ type: 'ready' });
})();
`;

const BRAIN_SIDEBAR_CSS = String.raw`
html, body { height: 100%; overflow: hidden; }
.sb { display: flex; flex-direction: column; height: 100%; min-height: 0; background: #000000; }
.sb-header {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 10px 10px 8px;
	border-bottom: 1px solid #1F1F1F;
	background: #0A0A0A;
	flex: none;
}
.sb-title { font-size: 13px; font-weight: 700; color: #FFFFFF; line-height: 1.3; }
.sb-badges { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.sb-sub { font-size: 10px; color: #E5E5E5; opacity: 0.55; }
.sb-search-row { padding: 8px 10px 4px; flex: none; }
.sb-actions { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 5px; padding: 6px 10px 8px; flex: none; }
.sb-actions .btn { padding: 6px 8px; font-size: 11px; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.sb-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; padding: 0 10px 8px; flex: none; }
.sb-stats .stat {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 1px;
	padding: 5px 2px;
	border: 1px solid #1F1F1F;
	border-radius: 4px;
	background: #000000;
	font-size: 10px;
	color: #E5E5E5;
	min-width: 0;
	overflow-wrap: anywhere;
}
.sb-stats .stat strong { color: #FFFFFF; font-size: 13px; line-height: 1.1; }
.sb-stats .stat strong.crimson { color: #FF0000; }
.sb-heading {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 7px 10px;
	border-top: 1px solid #1F1F1F;
	border-bottom: 1px solid #1F1F1F;
	background: #111111;
	color: #FFFFFF;
	font-size: 10px;
	font-weight: 700;
	letter-spacing: 0.06em;
	flex: none;
}
.sb-list-wrap { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sb-list-wrap .note-list { padding: 8px 10px; }
.sb-empty { padding: 20px 14px; text-align: center; font-size: 11px; color: #E5E5E5; opacity: 0.58; }
.sb-footer {
	display: flex;
	align-items: center;
	gap: 6px;
	padding: 7px 10px;
	border-top: 1px solid #1F1F1F;
	background: #0A0A0A;
	font-size: 10px;
	color: #E5E5E5;
	opacity: 0.55;
	flex: none;
}
`;

const BRAIN_SIDEBAR_SCRIPT = String.raw`
(function () {
	'use strict';

	var vscode = typeof acquireVsCodeApi === 'function'
		? acquireVsCodeApi()
		: {
			postMessage: function (message) { void message; },
			getState: function () { return undefined; },
			setState: function () { }
		};

	var L = __BRAIN_STRINGS__;
	var BOOT = __BRAIN_BOOT__;
	var CATEGORY_LABELS = {
		architecture: L.catArchitecture,
		decision: L.catDecision,
		snippet: L.catSnippet,
		debug: L.catDebug,
		security: L.catSecurity,
		game: L.catGame,
		'3d': L.cat3d,
		motion: L.catMotion,
		note: L.catNote
	};

	function $(id) { return document.getElementById(id); }
	function el(tag, className, text) {
		var node = document.createElement(tag);
		if (className) { node.className = className; }
		if (text !== undefined && text !== null) { node.textContent = text; }
		return node;
	}
	function clear(node) {
		if (!node) { return; }
		while (node.firstChild) { node.removeChild(node.firstChild); }
	}

	var state = {
		notes: [],
		tags: [],
		stats: { noteCount: 0, linkCount: 0, tagCount: 0, orphanCount: 0 },
		workspaceName: BOOT.workspaceName || 'Workspace',
		vaultPath: BOOT.vaultPath || '.o-code/second-brain',
		ephemeral: !!BOOT.ephemeral,
		locale: BOOT.locale || 'en'
	};
	var activeTags = {};
	var searchQuery = '';
	var searchHits = null;
	var searchRequestSeq = 0;
	var searchTimer = null;
	var indexing = false;
	var toastTimer = null;

	function noteById(id) {
		for (var i = 0; i < state.notes.length; i++) {
			if (state.notes[i].id === id) { return state.notes[i]; }
		}
		return null;
	}
	function plainPreview(body, maxLen) {
		var text = String(body || '')
			.replace(/\u0060\u0060\u0060[\s\S]*?\u0060\u0060\u0060/g, ' ')
			.replace(/~~~[\s\S]*?~~~/g, ' ')
			.replace(/\u0060([^\u0060\n]*)\u0060/g, '$1')
			.replace(/^\s{0,3}#{1,6}\s+/gm, '')
			.replace(/\[\[([^\[\]|]+)(?:\|([^\[\]]+))?\]\]/g, function (m, target, alias) { return alias || target || ''; })
			.replace(/[*_>]/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
		if (text.length > maxLen) { return text.slice(0, maxLen - 3) + '...'; }
		return text;
	}
	function formatShortDate(iso) {
		if (!iso) { return ''; }
		var date = new Date(iso);
		if (isNaN(date.getTime())) { return ''; }
		try {
			return date.toLocaleDateString(state.locale === 'tr' ? 'tr-TR' : 'en-US', { month: 'short', day: 'numeric' });
		} catch (error) {
			void error;
			return String(iso).slice(0, 10);
		}
	}
	function showToast(message, kind) {
		var toast = $('toast');
		if (!toast || !message) { return; }
		toast.textContent = message;
		toast.className = 'toast visible' + (kind === 'error' ? ' toast-error' : kind === 'success' ? ' toast-success' : '');
		if (toastTimer) { clearTimeout(toastTimer); }
		toastTimer = setTimeout(function () { toast.className = 'toast'; }, 3200);
	}

	function renderBadges() {
		var pill = $('sb-workspace');
		if (pill) {
			pill.textContent = state.ephemeral ? L.ephemeralBadge : state.workspaceName;
			pill.title = state.vaultPath;
		}
		var indexBtn = $('sb-index');
		if (indexBtn) {
			indexBtn.disabled = indexing;
			indexBtn.textContent = indexing ? L.indexing : L.indexWorkspace;
		}
	}

	function renderStats() {
		var container = $('sb-stats');
		if (!container) { return; }
		clear(container);
		var stats = state.stats || {};
		var defs = [
			{ value: typeof stats.noteCount === 'number' ? stats.noteCount : state.notes.length, label: L.statsNotes, crimson: false },
			{ value: typeof stats.linkCount === 'number' ? stats.linkCount : 0, label: L.statsLinks, crimson: false },
			{ value: typeof stats.tagCount === 'number' ? stats.tagCount : 0, label: L.statsTags, crimson: false },
			{ value: typeof stats.orphanCount === 'number' ? stats.orphanCount : 0, label: L.statsOrphans, crimson: true }
		];
		for (var i = 0; i < defs.length; i++) {
			var def = defs[i];
			var node = el('span', 'stat');
			var strong = el('strong', def.crimson && def.value > 0 ? 'crimson' : '', String(def.value));
			node.appendChild(strong);
			node.appendChild(document.createTextNode(def.label));
			container.appendChild(node);
		}
	}

	function renderTags() {
		var container = $('sb-tags');
		if (!container) { return; }
		clear(container);
		var tags = state.tags || [];
		var limit = Math.min(tags.length, 10);
		for (var i = 0; i < limit; i++) {
			var tag = tags[i];
			var chip = el('button', 'tag-chip' + (activeTags[tag] ? ' active' : ''), '#' + tag);
			chip.type = 'button';
			chip.setAttribute('aria-pressed', activeTags[tag] ? 'true' : 'false');
			(function (value, button) {
				button.addEventListener('click', function () {
					if (activeTags[value]) { delete activeTags[value]; } else { activeTags[value] = true; }
					renderTags();
					renderList();
				});
			})(tag, chip);
			container.appendChild(chip);
		}
	}

	function getVisibleNotes() {
		var items = [];
		var i;
		if (searchHits !== null) {
			for (i = 0; i < searchHits.length; i++) {
				var hit = searchHits[i];
				var hitNote = noteById(hit.noteId);
				if (hitNote) { items.push({ note: hitNote, hit: hit }); }
			}
		} else {
			var sorted = state.notes.slice().sort(function (a, b) {
				var x = String(a.updatedAt || '');
				var y = String(b.updatedAt || '');
				if (x === y) { return String(a.title || '').localeCompare(String(b.title || '')); }
				return x < y ? 1 : -1;
			});
			for (i = 0; i < sorted.length; i++) { items.push({ note: sorted[i], hit: null }); }
		}
		var active = Object.keys(activeTags);
		if (active.length > 0) {
			items = items.filter(function (item) {
				var noteTags = item.note.tags || [];
				for (var t = 0; t < active.length; t++) {
					if (noteTags.indexOf(active[t]) < 0) { return false; }
				}
				return true;
			});
		}
		return items;
	}

	function createSidebarNoteItem(note, hit) {
		var btn = el('button', 'note-item');
		btn.type = 'button';
		var top = el('span', 'note-item-top');
		top.appendChild(el('span', 'note-item-title', note.title || note.slug));
		top.appendChild(el('span', 'cat-badge', CATEGORY_LABELS[note.category] || note.category));
		btn.appendChild(top);
		var preview = hit ? String(hit.snippet || '').replace(/\*\*/g, '') : plainPreview(note.body, 110);
		if (preview) { btn.appendChild(el('span', 'note-item-snippet', preview)); }
		var bits = [];
		if (hit) { bits.push(L.scoreLabel + ' ' + Number(hit.score || 0).toFixed(2)); }
		var dateText = formatShortDate(note.updatedAt);
		if (dateText) { bits.push(dateText); }
		var noteTags = note.tags || [];
		if (noteTags.length > 0) { bits.push('#' + noteTags.slice(0, 3).join(' #')); }
		btn.appendChild(el('span', 'note-item-meta', bits.join(' · ')));
		btn.addEventListener('click', function () {
			vscode.postMessage({ type: 'openStudio', noteId: note.id });
		});
		return btn;
	}

	function renderList() {
		var list = $('sb-list');
		if (!list) { return; }
		clear(list);
		var items = getVisibleNotes();
		var searching = !!(searchQuery && searchHits !== null);
		if ($('sb-list-title')) { $('sb-list-title').textContent = searching ? L.searchResults : L.recentNotes; }
		if ($('sb-count')) { $('sb-count').textContent = String(items.length); }
		if (items.length === 0) {
			var emptyText = state.notes.length === 0 && !searchQuery ? L.emptyVaultHint : (searching ? L.noSearchResults : L.noNotes);
			list.appendChild(el('div', 'sb-empty', emptyText));
			return;
		}
		var limit = searching ? 20 : 16;
		for (var i = 0; i < Math.min(limit, items.length); i++) {
			list.appendChild(createSidebarNoteItem(items[i].note, items[i].hit));
		}
	}

	function renderAll() {
		renderBadges();
		renderStats();
		renderTags();
		renderList();
	}

	function applyState(msg) {
		if (!msg) { return; }
		state.notes = Array.isArray(msg.notes) ? msg.notes : [];
		state.tags = Array.isArray(msg.tags) ? msg.tags : [];
		state.stats = (msg.graph && msg.graph.stats) || state.stats;
		if (typeof msg.workspaceName === 'string') { state.workspaceName = msg.workspaceName; }
		if (typeof msg.vaultPath === 'string') { state.vaultPath = msg.vaultPath; }
		state.ephemeral = !!msg.ephemeral;
		if (typeof msg.locale === 'string') { state.locale = msg.locale; }
		indexing = false;
		renderAll();
	}

	window.addEventListener('message', function (event) {
		var msg = event.data;
		if (!msg || typeof msg !== 'object') { return; }
		if (msg.type === 'brainState') {
			applyState(msg);
		} else if (msg.type === 'searchResults') {
			if (msg.requestId !== searchRequestSeq) { return; }
			searchHits = Array.isArray(msg.hits) ? msg.hits : [];
			renderList();
		} else if (msg.type === 'toast') {
			showToast(msg.message, msg.kind || 'info');
		}
	});

	function bindEvents() {
		$('sb-new').addEventListener('click', function () {
			vscode.postMessage({ type: 'newNote' });
		});
		$('sb-index').addEventListener('click', function () {
			if (indexing) { return; }
			indexing = true;
			renderBadges();
			vscode.postMessage({ type: 'indexWorkspace' });
		});
		$('sb-studio').addEventListener('click', function () {
			vscode.postMessage({ type: 'openStudio' });
		});
		$('sb-context').addEventListener('click', function () {
			vscode.postMessage({ type: 'copyContextPack', query: searchQuery });
		});

		var searchInput = $('sb-search');
		searchInput.addEventListener('input', function () {
			searchQuery = searchInput.value.trim();
			if (searchTimer) { clearTimeout(searchTimer); }
			if (!searchQuery) {
				searchRequestSeq++;
				searchHits = null;
				renderList();
				return;
			}
			searchTimer = setTimeout(function () {
				searchRequestSeq++;
				vscode.postMessage({ type: 'search', requestId: searchRequestSeq, query: searchQuery, limit: 25 });
			}, 80);
		});
	}

	bindEvents();
	renderAll();
	vscode.postMessage({ type: 'ready' });
})();
`;

function buildCspNonce(options: IBrainUiOptions): string {
	return options.nonce ?? createBrainCspNonce();
}

function buildBootPayload(locale: BrainStudioLocale, options: IBrainUiOptions): { workspaceName: string; vaultPath: string; locale: BrainStudioLocale; ephemeral: boolean } {
	return {
		workspaceName: options.workspaceName?.trim() || (locale === 'tr' ? 'Çalışma Alanı' : 'Workspace'),
		vaultPath: options.vaultPath?.trim() || '.o-code/second-brain',
		locale,
		ephemeral: options.ephemeral === true,
	};
}

function injectScriptData(scriptTemplate: string, strings: Record<BrainStringKey, string>, boot: unknown): string {
	return scriptTemplate
		.replace('__BRAIN_STRINGS__', () => safeJsonForScript(strings))
		.replace('__BRAIN_BOOT__', () => safeJsonForScript(boot));
}

/**
 * Builds the self-contained HTML for the full Second Brain & Knowledge Graph
 * Studio webview editor tab: force-directed canvas graph, BM25 search, tag
 * filters, split note editor, and backlinks inspector.
 */
export function buildBrainStudioHtml(options: IBrainUiOptions = {}): string {
	const locale = options.locale ?? 'en';
	const s = getBrainStrings(locale);
	const nonce = buildCspNonce(options);
	const boot = buildBootPayload(locale, options);
	const script = injectScriptData(BRAIN_STUDIO_SCRIPT, s, boot);
	const attr = (value: string): string => escapeHtml(value).replace(/&#39;/g, '\'');

	return `<!DOCTYPE html>
<html lang="${locale}">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<meta http-equiv="Content-Security-Policy" content="${buildCsp(nonce)}">
	<title>${escapeHtml(s.studioTitle)}</title>
	<style nonce="${nonce}">${BRAIN_SHARED_CSS}${BRAIN_STUDIO_CSS}</style>
</head>
<body>
	<div id="app" class="studio">
		<header class="topbar">
			<div class="brand">
				<div class="brand-text">
					<h1 class="brand-title">${escapeHtml(s.studioTitle)}</h1>
					<span class="brand-subtitle">${escapeHtml(s.studioSubtitle)}</span>
				</div>
			</div>
			<div class="topbar-meta">
				<span id="workspace-pill" class="pill">${escapeHtml(boot.workspaceName)}</span>
				<span class="pill pill-crimson">${escapeHtml(s.zdrBadge)}</span>
			</div>
			<div class="topbar-actions">
				<button id="btn-new" class="btn btn-primary" type="button">${escapeHtml(s.newNote)}</button>
				<button id="btn-index" class="btn" type="button">${escapeHtml(s.indexWorkspace)}</button>
				<button id="btn-context" class="btn" type="button">${escapeHtml(s.copyContextPack)}</button>
				<button id="btn-open-editor" class="btn" type="button" disabled>${escapeHtml(s.openInEditor)}</button>
			</div>
		</header>
		<main class="workspace">
			<aside class="panel notes-panel">
				<div class="search-row">
					<input id="search-input" class="input search-input" type="search" placeholder="${attr(s.searchPlaceholder)}" aria-label="${attr(s.searchPlaceholder)}" autocomplete="off" spellcheck="false">
					<button id="btn-clear-search" class="btn btn-icon hidden" type="button" title="${attr(s.clearSearch)}" aria-label="${attr(s.clearSearch)}">&times;</button>
				</div>
				<div id="tag-chips" class="tag-chips" role="group" aria-label="${attr(s.allTags)}"></div>
				<div class="stats-row">
					<span class="stat"><strong id="stat-notes">0</strong>${escapeHtml(s.statsNotes)}</span>
					<span class="stat"><strong id="stat-links">0</strong>${escapeHtml(s.statsLinks)}</span>
					<span class="stat"><strong id="stat-tags">0</strong>${escapeHtml(s.statsTags)}</span>
					<span class="stat"><strong id="stat-orphans">0</strong>${escapeHtml(s.statsOrphans)}</span>
				</div>
				<div class="panel-heading">
					<span id="notes-heading">${escapeHtml(s.notesHeading)}</span>
					<span id="notes-count" class="muted">0</span>
				</div>
				<div id="note-list" class="note-list"></div>
			</aside>
			<section class="panel graph-panel">
				<div class="panel-heading graph-heading">
					<span class="graph-title">${escapeHtml(s.graphHeading)}</span>
					<div class="graph-controls" role="group" aria-label="${attr(s.graphHeading)}">
						<button id="btn-zoom-in" class="btn btn-icon" type="button" title="${attr(s.zoomIn)}" aria-label="${attr(s.zoomIn)}">+</button>
						<button id="btn-zoom-out" class="btn btn-icon" type="button" title="${attr(s.zoomOut)}" aria-label="${attr(s.zoomOut)}">&minus;</button>
						<button id="btn-reset-view" class="btn btn-icon" type="button" title="${attr(s.resetView)}" aria-label="${attr(s.resetView)}">&#8634;</button>
						<button id="btn-physics" class="btn" type="button" title="${attr(s.pausePhysics)}">${escapeHtml(s.pausePhysics)}</button>
					</div>
				</div>
				<div id="canvas-wrap" class="canvas-wrap">
					<canvas id="graph-canvas" tabindex="0" aria-label="${attr(s.graphHeading)}"></canvas>
					<div id="graph-empty" class="graph-empty visible">${escapeHtml(s.noNotes)}</div>
				</div>
				<div class="graph-legend">
					<div class="legend-items">
						<span class="legend-item"><i class="legend-line" aria-hidden="true"></i>${escapeHtml(s.legendWikilink)}</span>
						<span class="legend-item"><i class="legend-line legend-shared" aria-hidden="true"></i>${escapeHtml(s.legendSharedTag)}</span>
						<span class="legend-item"><i class="legend-dot" aria-hidden="true"></i>${escapeHtml(s.legendOrphan)}</span>
					</div>
					<span class="legend-hint">${escapeHtml(s.selectNodeHint)}</span>
				</div>
			</section>
			<section class="panel editor-panel">
				<div class="panel-heading editor-heading">
					<span id="editor-heading-text">${escapeHtml(s.editorHeading)}</span>
					<span id="save-status" class="save-status"></span>
				</div>
				<div id="editor-empty" class="empty-state">
					<div class="empty-title">${escapeHtml(s.emptySelection)}</div>
					<div class="empty-hint">${escapeHtml(s.emptySelectionHint)}</div>
				</div>
				<div id="editor-form" class="editor-form hidden">
					<div class="field-row">
						<label class="field-label" for="note-title">${escapeHtml(s.titleLabel)}</label>
						<input id="note-title" class="input" type="text" placeholder="${attr(s.titlePlaceholder)}" autocomplete="off">
					</div>
					<div class="field-grid">
						<div class="field-row">
							<label class="field-label" for="note-category">${escapeHtml(s.category)}</label>
							<select id="note-category" class="input select"></select>
						</div>
						<div class="field-row">
							<label class="field-label" for="note-slug">${escapeHtml(s.slugLabel)}</label>
							<input id="note-slug" class="input mono" type="text" readonly>
						</div>
					</div>
					<div class="field-row">
						<label class="field-label" for="note-tags">${escapeHtml(s.tagsLabel)}</label>
						<input id="note-tags" class="input" type="text" placeholder="${attr(s.tagsPlaceholder)}" autocomplete="off">
					</div>
					<div class="field-row">
						<label class="field-label" for="note-body">${escapeHtml(s.bodyLabel)}</label>
						<textarea id="note-body" class="input textarea" placeholder="${attr(s.bodyPlaceholder)}" spellcheck="false"></textarea>
						<div class="field-hint">${escapeHtml(s.wikilinksHint)}</div>
					</div>
					<div class="editor-actions">
						<button id="btn-save" class="btn btn-primary" type="button">${escapeHtml(s.saveNote)}</button>
						<button id="btn-open-md" class="btn" type="button">${escapeHtml(s.openNoteFile)}</button>
						<button id="btn-delete" class="btn btn-danger" type="button">${escapeHtml(s.deleteNote)}</button>
					</div>
					<div class="links-section">
						<div class="links-column">
							<div class="links-title">${escapeHtml(s.outgoingLinks)}</div>
							<div id="outgoing-links" class="link-pills"></div>
						</div>
						<div class="links-column">
							<div class="links-title">${escapeHtml(s.incomingBacklinks)}</div>
							<div id="incoming-links" class="link-pills"></div>
						</div>
						<div class="links-column full">
							<div class="links-title">${escapeHtml(s.sharedTagNotes)}</div>
							<div id="related-links" class="link-pills"></div>
						</div>
					</div>
				</div>
			</section>
		</main>
		<div id="toast" class="toast" role="status" aria-live="polite"></div>
	</div>
	<script nonce="${nonce}">${script}</script>
</body>
</html>`;
}

/**
 * Builds the compact HTML for the Activity Bar Second Brain sidebar view:
 * quick BM25 search, stats, tag chips, recent notes, and 1-click actions.
 */
export function buildBrainSidebarHtml(options: IBrainUiOptions = {}): string {
	const locale = options.locale ?? 'en';
	const s = getBrainStrings(locale);
	const nonce = buildCspNonce(options);
	const boot = buildBootPayload(locale, options);
	const script = injectScriptData(BRAIN_SIDEBAR_SCRIPT, s, boot);
	const attr = (value: string): string => escapeHtml(value).replace(/&#39;/g, '\'');

	return `<!DOCTYPE html>
<html lang="${locale}">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<meta http-equiv="Content-Security-Policy" content="${buildCsp(nonce)}">
	<title>${escapeHtml(s.studioTitle)}</title>
	<style nonce="${nonce}">${BRAIN_SHARED_CSS}${BRAIN_SIDEBAR_CSS}</style>
</head>
<body>
	<div id="app" class="sb">
		<div class="sb-header">
			<div class="sb-title">${escapeHtml(s.studioTitle)}</div>
			<div class="sb-sub">${escapeHtml(s.studioSubtitle)}</div>
			<div class="sb-badges">
				<span id="sb-workspace" class="pill">${escapeHtml(boot.workspaceName)}</span>
				<span class="pill pill-crimson">${escapeHtml(s.zdrBadge)}</span>
			</div>
		</div>
		<div class="sb-search-row">
			<input id="sb-search" class="input" type="search" placeholder="${attr(s.searchPlaceholder)}" aria-label="${attr(s.searchPlaceholder)}" autocomplete="off" spellcheck="false">
		</div>
		<div class="sb-actions">
			<button id="sb-new" class="btn btn-primary" type="button">${escapeHtml(s.newNote)}</button>
			<button id="sb-index" class="btn" type="button">${escapeHtml(s.indexWorkspace)}</button>
			<button id="sb-studio" class="btn" type="button">${escapeHtml(s.openStudio)}</button>
			<button id="sb-context" class="btn" type="button">${escapeHtml(s.copyContextPack)}</button>
		</div>
		<div id="sb-stats" class="sb-stats"></div>
		<div id="sb-tags" class="tag-chips" role="group" aria-label="${attr(s.allTags)}"></div>
		<div class="sb-heading">
			<span id="sb-list-title">${escapeHtml(s.recentNotes)}</span>
			<span id="sb-count" class="muted">0</span>
		</div>
		<div class="sb-list-wrap">
			<div id="sb-list" class="note-list"></div>
		</div>
		<div class="sb-footer">
			<span>${escapeHtml(s.zdrFooter)}</span>
		</div>
	</div>
	<div id="toast" class="toast" role="status" aria-live="polite"></div>
	<script nonce="${nonce}">${script}</script>
</body>
</html>`;
}


