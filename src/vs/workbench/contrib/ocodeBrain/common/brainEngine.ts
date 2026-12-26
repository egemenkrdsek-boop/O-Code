/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code Second Brain ("Ikinci Beyin") knowledge engine.
 *
 * Pure, zero-Node, zero-DOM TypeScript implementing:
 *  - Markdown + YAML frontmatter parsing and serialization
 *  - Bidirectional `[[Wikilink]]` / `#tag` extraction and backlink resolution
 *  - Knowledge graph construction (wikilink + shared-tag edges)
 *  - Local BM25 search with title/tag boosts and Turkish-aware tokenization
 *  - Grounded Markdown context pack generation
 *  - Workspace file auto-indexing and starter seed notes
 *
 * Strict Zero Data Retention: everything computed here stays in memory or in
 * the local workspace vault at `.o-code/second-brain/`.
 */

import {
	BRAIN_CONTEXT_PACK_HEADER,
	isBrainNoteCategory,
	type BrainNoteCategory,
	type IBrainContextPack,
	type IBrainGraph,
	type IBrainGraphEdge,
	type IBrainGraphNode,
	type IBrainNote,
	type IBrainNoteDraft,
	type IBrainSearchHit,
} from '../../../../platform/ocode/common/ocodeBrainTypes.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const BM25_K1 = 1.5;
const BM25_B = 0.75;
const BM25_TITLE_BOOST = 3;
const BM25_TAG_BOOST = 2;
const DEFAULT_SEARCH_LIMIT = 10;
const DEFAULT_CONTEXT_PACK_TOP_K = 5;
const MAX_SHARED_TAG_GROUP_SIZE = 10;
const MAX_INDEXED_FIELD_LENGTH = 6000;
const MAX_EXPORTS_PER_NOTE = 60;
const MAX_TODOS_PER_NOTE = 12;
const MAX_DEPENDENCY_LINES = 40;
const MAX_CONTEXT_EXCERPT_LENGTH = 900;

const DIACRITIC_MARKS_RE = /[\u0300-\u036f]/g;
const CAMEL_BOUNDARY_RE = /([a-z0-9])([A-Z])/g;
const ACRONYM_BOUNDARY_RE = /([A-Z]+)([A-Z][a-z])/g;
const TOKEN_RE = /[\p{L}\p{N}]+/gu;
const HASHTAG_RE = /#(?<tag>[\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;
const HASHTAG_BLOCKED_PREFIX_RE = /[\p{L}\p{N}_/\\&#.:=%~-]/u;
const WIKILINK_RE = /\[\[(?<inner>[^\[\]\n]{1,200})\]\]/g;
const YAML_PLAIN_SAFE_RE = /^[A-Za-z0-9_][A-Za-z0-9 _./+()-]*$/;
const YAML_RESERVED_WORDS: ReadonlySet<string> = new Set(['true', 'false', 'null', 'yes', 'no', 'on', 'off', '~']);

const BRAIN_INDEX_SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set([
	'node_modules', '.git', '.hg', '.svn', '.build', '.next', '.cache', '.turbo', '.o-code',
	'dist', 'coverage', 'vendor', 'target', '__pycache__', '.venv', 'venv', 'build-out',
]);

const BRAIN_INDEXABLE_EXTENSIONS: ReadonlySet<string> = new Set([
	'.md', '.markdown', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.py', '.gd',
]);

const CODE_LANGUAGE_LABELS: Readonly<Record<string, string>> = {
	typescript: 'TypeScript',
	python: 'Python',
	gdscript: 'GDScript',
};

const SYMBOL_KIND_LABELS: Readonly<Record<string, string>> = {
	class: 'Classes',
	function: 'Functions',
	interface: 'Interfaces',
	type: 'Types',
	enum: 'Enums',
	const: 'Constants',
	signal: 'Signals',
	var: 'Vars',
};

const ENGLISH_STOP_WORDS: ReadonlySet<string> = new Set([
	'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'from', 'has', 'have', 'in',
	'into', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'their', 'this', 'to', 'was',
	'were', 'will', 'with',
]);

const TURKISH_STOP_WORDS: ReadonlySet<string> = new Set([
	've', 'veya', 'ile', 'icin', 'bir', 'bu', 'su', 'da', 'de', 'mi', 'mu', 'gibi', 'kadar',
	'ama', 'fakat', 'ancak', 'cunku', 'ise', 'olan', 'olarak', 'daha', 'en', 'cok', 'her',
	'ne', 'nasil', 'neden', 'hangi', 'sonra', 'once', 'gore', 'karsi', 'uzere', 'ait', 'dair',
]);

const CATEGORY_INFERENCE_RULES: readonly { readonly category: BrainNoteCategory; readonly keywords: readonly string[] }[] = [
	{ category: 'security', keywords: ['security', 'zdr', 'privacy', 'guvenlik', 'gizlilik', 'secret', 'auth', 'credential'] },
	{ category: 'decision', keywords: ['decision', 'adr', 'karar', 'tradeoff', 'rfc'] },
	{ category: 'debug', keywords: ['debug', 'bug', 'fix', 'error', 'hata', 'crash', 'troubleshoot'] },
	{ category: 'game', keywords: ['game', 'godot', 'gdscript', 'unity', 'oyun'] },
	{ category: '3d', keywords: ['3d', 'blender', 'mesh', 'shader', 'modeling', 'render'] },
	{ category: 'motion', keywords: ['motion', 'animation', 'ffmpeg', 'keyframe', 'hareket', 'animasyon'] },
	{ category: 'architecture', keywords: ['architecture', 'arch', 'mimari', 'design', 'layer', 'module'] },
	{ category: 'snippet', keywords: ['snippet', 'code', 'function', 'helper', 'parca'] },
];

// ---------------------------------------------------------------------------
// Public option and input types
// ---------------------------------------------------------------------------

export interface IBrainGraphOptions {
	readonly includeSharedTagEdges?: boolean;
	readonly maxSharedTagGroupSize?: number;
}

export interface IBrainEngineOptions {
	readonly now?: () => string;
}

export interface ICreateBrainNoteInput {
	readonly title: string;
	readonly body?: string;
	readonly category?: BrainNoteCategory;
	readonly tags?: readonly string[];
	readonly slug?: string;
	readonly filePath?: string;
	readonly createdAt?: string;
	readonly updatedAt?: string;
}

export interface IUpdateBrainNotePatch {
	readonly title?: string;
	readonly category?: BrainNoteCategory;
	readonly tags?: readonly string[];
	readonly body?: string;
	readonly filePath?: string;
}

export interface IBrainTagCount {
	readonly tag: string;
	readonly count: number;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface IBrainToken {
	readonly display: string;
	readonly folded: string;
}

interface IRawPackageJson {
	readonly name?: unknown;
	readonly version?: unknown;
	readonly description?: unknown;
	readonly license?: unknown;
	readonly main?: unknown;
	readonly scripts?: unknown;
	readonly dependencies?: unknown;
	readonly devDependencies?: unknown;
	readonly workspaces?: unknown;
}

interface IFrontmatterParseResult {
	readonly data: Record<string, string | string[]>;
	readonly body: string;
}

interface IMarkdownSection {
	readonly heading: string;
	readonly level: number;
	readonly content: string;
}

interface ICodeSymbol {
	readonly kind: string;
	readonly name: string;
	readonly detail?: string;
}

function compareStrings(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function dedupeStrings(values: readonly string[]): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const value of values) {
		if (!value || seen.has(value)) {
			continue;
		}
		seen.add(value);
		result.push(value);
	}
	return result;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
	if (a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) {
			return false;
		}
	}
	return true;
}

/**
 * Folds text for search indexing: maps Turkish dotted/dotless I variants to
 * ASCII `i`, strips combining diacritics, and lowercases. For Latin and
 * Turkish text the folded string keeps the UTF-16 length of the input, which
 * lets snippet builders reuse match offsets against the original text.
 */
function foldBrainText(text: string): string {
	return text
		.replace(/\u0130/g, 'i')
		.replace(/\u0049/g, 'i')
		.normalize('NFD')
		.replace(DIACRITIC_MARKS_RE, '')
		.replace(/\u0131/g, 'i')
		.toLowerCase();
}

function slugifyFold(input: string): string {
	const folded = input
		.replace(/\u0130/g, 'i')
		.replace(/\u0049/g, 'i')
		.replace(/\u0131/g, 'i')
		.normalize('NFD')
		.replace(DIACRITIC_MARKS_RE, '')
		.toLowerCase();
	const slug = folded
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.replace(/-{2,}/g, '-')
		.slice(0, 80)
		.replace(/-+$/g, '');
	return slug || 'note';
}

/** Converts a free-form title or path into a stable lowercase kebab-case slug. */
export function slugifyBrainTitle(input: string): string {
	return slugifyFold(input);
}

/** Normalizes a note slug or wikilink target into its canonical slug form. */
export function normalizeBrainSlug(input: string): string {
	if (typeof input !== 'string') {
		return '';
	}
	const trimmed = input.trim().replace(/^\[\[|\]\]$/g, '').replace(/\.md$/i, '');
	if (!trimmed) {
		return '';
	}
	const folded = trimmed
		.replace(/\u0130/g, 'i')
		.replace(/\u0049/g, 'i')
		.replace(/\u0131/g, 'i')
		.normalize('NFD')
		.replace(DIACRITIC_MARKS_RE, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.replace(/-{2,}/g, '-')
		.slice(0, 80)
		.replace(/-+$/g, '');
	return folded;
}

/** Normalizes a hashtag or frontmatter tag value while preserving Turkish letters. */
export function normalizeBrainTag(raw: string): string {
	if (typeof raw !== 'string') {
		return '';
	}
	const trimmed = raw.trim().replace(/^#+/, '').replace(/\s+/g, '-');
	return trimmed
		.replace(/[^\p{L}\p{N}_/-]/gu, '')
		.replace(/^[/-]+/, '')
		.replace(/[/.-]+$/, '')
		.replace(/\u0130/g, 'i')
		.toLowerCase();
}

function humanizeBrainSlug(slug: string): string {
	const words = slug
		.replace(/\.[A-Za-z0-9]+$/, '')
		.split(/[-_/\s]+/)
		.map(word => word.trim())
		.filter(Boolean);
	if (words.length === 0) {
		return 'Untitled Note';
	}
	return words.map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

// ---------------------------------------------------------------------------
// Tokenization (English + Turkish)
// ---------------------------------------------------------------------------

function tokenizeWithDisplay(text: string, dropStopWords: boolean): IBrainToken[] {
	if (!text) {
		return [];
	}
	const splitText = text
		.replace(ACRONYM_BOUNDARY_RE, '$1 $2')
		.replace(CAMEL_BOUNDARY_RE, '$1 $2');
	const tokens: IBrainToken[] = [];
	for (const match of splitText.matchAll(TOKEN_RE)) {
		const value = match[0];
		const folded = foldBrainText(value);
		if (!folded) {
			continue;
		}
		if (dropStopWords && (ENGLISH_STOP_WORDS.has(folded) || TURKISH_STOP_WORDS.has(folded))) {
			continue;
		}
		const display = value.replace(/\u0130/g, 'i').replace(/\u0049/g, 'i').toLowerCase();
		tokens.push({ display, folded });
	}
	return tokens;
}

/** Splits English and Turkish text into folded lowercase search tokens. */
export function tokenizeBrainText(text: string): string[] {
	return tokenizeWithDisplay(text, false).map(token => token.folded);
}

// ---------------------------------------------------------------------------
// Markdown + YAML frontmatter
// ---------------------------------------------------------------------------

function parseYamlScalar(raw: string): string {
	const value = raw.trim();
	if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
		return value
			.slice(1, -1)
			.replace(/\\n/g, '\n')
			.replace(/\\r/g, '\r')
			.replace(/\\t/g, '\t')
			.replace(/\\"/g, '"')
			.replace(/\\\\/g, '\\');
	}
	if (value.length >= 2 && value.startsWith('\'') && value.endsWith('\'')) {
		return value.slice(1, -1).replace(/''/g, '\'');
	}
	return value;
}

function splitYamlList(input: string): string[] {
	const parts: string[] = [];
	let current = '';
	let quote: string | undefined;
	for (let i = 0; i < input.length; i++) {
		const ch = input[i];
		if (quote) {
			current += ch;
			if (ch === quote) {
				if (quote === '\'' && input[i + 1] === '\'') {
					current += input[i + 1];
					i++;
				} else if (quote === '"' && input[i - 1] === '\\') {
					// Escaped quote stays inside the string.
				} else {
					quote = undefined;
				}
			}
			continue;
		}
		if (ch === '"' || ch === '\'') {
			quote = ch;
			current += ch;
			continue;
		}
		if (ch === ',') {
			parts.push(current.trim());
			current = '';
			continue;
		}
		current += ch;
	}
	if (current.trim()) {
		parts.push(current.trim());
	}
	return parts.filter(part => part.length > 0);
}

function parseYamlInlineArray(raw: string): string[] {
	const inner = raw.trim().slice(1, -1);
	if (!inner.trim()) {
		return [];
	}
	return splitYamlList(inner).map(parseYamlScalar).map(item => item.trim()).filter(Boolean);
}

function parseFrontmatter(raw: string): IFrontmatterParseResult {
	const normalized = (raw ?? '').replace(/^\uFEFF/, '');
	const match = /^---[ \t]*\r?\n(?:(?<frontmatter>[\s\S]*?)\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)(?<body>[\s\S]*)$/.exec(normalized);
	if (!match || !match.groups) {
		return { data: {}, body: normalized };
	}
	const frontmatterText = match.groups.frontmatter ?? '';
	const bodyText = match.groups.body ?? '';
	const data: Record<string, string | string[]> = {};
	const lines = frontmatterText.split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (!line.trim() || /^\s*#/.test(line)) {
			continue;
		}
		const keyMatch = /^(?<key>[A-Za-z0-9_-]+)\s*:\s*(?<value>.*)$/.exec(line);
		if (!keyMatch?.groups) {
			continue;
		}
		const key = keyMatch.groups.key;
		const valueRaw = keyMatch.groups.value.trim();
		if (valueRaw === '') {
			const items: string[] = [];
			let j = i + 1;
			while (j < lines.length) {
				const itemLine = lines[j];
				const itemMatch = /^\s*-\s+(.+)$/.exec(itemLine);
				if (itemMatch) {
					items.push(parseYamlScalar(itemMatch[1]));
					j++;
					continue;
				}
				if (!itemLine.trim()) {
					j++;
					continue;
				}
				break;
			}
			data[key] = items.length > 0 ? items : '';
			i = j - 1;
			continue;
		}
		if (valueRaw.startsWith('[') && valueRaw.endsWith(']')) {
			data[key] = parseYamlInlineArray(valueRaw);
		} else {
			data[key] = parseYamlScalar(valueRaw);
		}
	}
	return { data, body: bodyText };
}

function readFrontmatterString(data: Record<string, string | string[]>, key: string): string {
	const value = data[key];
	if (Array.isArray(value)) {
		return (value[0] ?? '').trim();
	}
	return typeof value === 'string' ? value.trim() : '';
}

function readFrontmatterList(data: Record<string, string | string[]>, key: string): string[] {
	const value = data[key];
	if (Array.isArray(value)) {
		return value.map(item => item.trim()).filter(Boolean);
	}
	if (typeof value === 'string' && value.trim()) {
		return value.split(',').map(item => item.trim()).filter(Boolean);
	}
	return [];
}

function yamlScalar(value: string): string {
	const normalized = (value ?? '').replace(/\r?\n/g, ' ').trim();
	if (normalized.length === 0) {
		return '\'\'';
	}
	if (!YAML_PLAIN_SAFE_RE.test(normalized) || YAML_RESERVED_WORDS.has(normalized.toLowerCase())) {
		return `'${normalized.replace(/'/g, '\'\'')}'`;
	}
	return normalized;
}

function extractFirstHeading(markdown: string): string {
	const match = /^\s{0,3}#\s+(?<heading>.+?)\s*#*\s*$/m.exec(markdown);
	return match?.groups ? match.groups.heading.trim() : '';
}

function stripMarkdownCode(markdown: string): string {
	return markdown
		.replace(/```[\s\S]*?(?:```|$)/g, ' ')
		.replace(/~~~[\s\S]*?(?:~~~|$)/g, ' ')
		.replace(/`[^`\n]*`/g, ' ');
}

function stripMarkdownHeadingsAndLinkTargets(text: string): string {
	return text
		.split(/\r?\n/)
		.filter(line => !/^\s{0,3}#{1,6}(?:\s|$)/.test(line))
		.join('\n')
		.replace(/\]\([^)\s]+\)/g, ']');
}

/**
 * Extracts `#hashtag` tags from Markdown while ignoring headings, fenced and
 * inline code, URL fragments, HTML entities, and wikilink anchors.
 */
export function extractHashtags(markdown: string): string[] {
	const source = stripMarkdownHeadingsAndLinkTargets(stripMarkdownCode(markdown ?? ''));
	const tags: string[] = [];
	const seen = new Set<string>();
	for (const match of source.matchAll(HASHTAG_RE)) {
		const rawTag = match.groups?.tag;
		if (!rawTag) {
			continue;
		}
		const index = match.index ?? 0;
		const prev = index > 0 ? source[index - 1] : '';
		if (prev && HASHTAG_BLOCKED_PREFIX_RE.test(prev)) {
			continue;
		}
		if (!/\p{L}/u.test(rawTag)) {
			continue;
		}
		const tag = normalizeBrainTag(rawTag);
		if (tag && !seen.has(tag)) {
			seen.add(tag);
			tags.push(tag);
		}
	}
	return tags;
}

/**
 * Extracts `[[Wikilink]]` and `[[slug|Alias]]` targets as canonical slugs,
 * ignoring code blocks and inline code.
 */
export function extractWikilinks(markdown: string): string[] {
	const source = stripMarkdownCode(markdown ?? '');
	const links: string[] = [];
	const seen = new Set<string>();
	for (const match of source.matchAll(WIKILINK_RE)) {
		const inner = match.groups?.inner;
		if (!inner) {
			continue;
		}
		const targetPart = inner.split('|')[0] ?? '';
		const targetWithoutAnchor = targetPart.split('#')[0] ?? '';
		const slug = normalizeBrainSlug(targetWithoutAnchor);
		if (slug && !seen.has(slug)) {
			seen.add(slug);
			links.push(slug);
		}
	}
	return links;
}

function inferBrainCategory(title: string, tags: readonly string[], body: string): BrainNoteCategory {
	const haystack = foldBrainText(`${title} ${tags.join(' ')} ${body.slice(0, 600)}`);
	for (const rule of CATEGORY_INFERENCE_RULES) {
		for (const keyword of rule.keywords) {
			if (haystack.includes(keyword)) {
				return rule.category;
			}
		}
	}
	return 'note';
}

function resolveBrainCategory(rawCategory: string, title: string, tags: readonly string[], body: string): BrainNoteCategory {
	const normalized = rawCategory.trim().toLowerCase();
	if (isBrainNoteCategory(normalized)) {
		return normalized;
	}
	return inferBrainCategory(title, tags, body);
}

/**
 * Parses a Markdown note with optional YAML frontmatter into an {@link IBrainNote}.
 *
 * Supports scalar values, inline arrays (`tags: [a, b]`), and block arrays.
 * Extracts `[[Wikilinks]]` and `#hashtags` from the body. Backlinks are
 * computed by the engine when notes are loaded as a vault.
 */
export function parseBrainMarkdown(raw: string, slug: string, filePath?: string): IBrainNote {
	const { data, body } = parseFrontmatter(raw ?? '');
	const cleanBody = body.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\s+$/, '');
	const fallbackTitle = extractFirstHeading(cleanBody) || humanizeBrainSlug(normalizeBrainSlug(slug) || 'note');
	const title = (readFrontmatterString(data, 'title') || fallbackTitle || 'Untitled Note').trim();
	const frontmatterTags = readFrontmatterList(data, 'tags').map(normalizeBrainTag).filter(Boolean);
	const hashtags = extractHashtags(cleanBody);
	const tags = dedupeStrings([...frontmatterTags, ...hashtags]);
	const category = resolveBrainCategory(readFrontmatterString(data, 'category'), title, tags, cleanBody);
	const wikilinks = extractWikilinks(cleanBody);
	const normalizedSlug = normalizeBrainSlug(slug) || normalizeBrainSlug(title) || 'note';
	const fallbackTimestamp = new Date().toISOString();
	const createdAt = readFrontmatterString(data, 'createdAt')
		|| readFrontmatterString(data, 'created')
		|| readFrontmatterString(data, 'date')
		|| fallbackTimestamp;
	const updatedAt = readFrontmatterString(data, 'updatedAt')
		|| readFrontmatterString(data, 'updated')
		|| createdAt;
	const note: IBrainNote = {
		id: normalizedSlug,
		slug: normalizedSlug,
		title,
		category,
		tags,
		wikilinks,
		backlinks: [],
		body: cleanBody,
		createdAt,
		updatedAt,
	};
	const sourceField = readFrontmatterString(data, 'source');
	if (filePath || sourceField) {
		note.filePath = filePath ?? sourceField;
	}
	return note;
}

/** Serializes a note into Markdown with YAML frontmatter for local vault storage. */
export function serializeBrainMarkdown(note: IBrainNote): string {
	const tags = dedupeStrings(note.tags.map(normalizeBrainTag).filter(Boolean));
	const lines: string[] = [
		'---',
		`title: ${yamlScalar(note.title)}`,
		`category: ${yamlScalar(note.category)}`,
		`tags: [${tags.map(tag => yamlScalar(tag)).join(', ')}]`,
		`createdAt: ${yamlScalar(note.createdAt)}`,
		`updatedAt: ${yamlScalar(note.updatedAt)}`,
	];
	if (note.filePath) {
		lines.push(`source: ${yamlScalar(note.filePath)}`);
	}
	lines.push('---', '');
	const body = (note.body ?? '').replace(/\s+$/, '');
	return `${lines.join('\n')}\n${body}\n`;
}

// ---------------------------------------------------------------------------
// Backlinks & knowledge graph
// ---------------------------------------------------------------------------

/**
 * Resolves incoming backlinks for every note. Returns a map of target note id
 * to sorted source note ids. Self-links and unresolved targets are ignored.
 */
export function computeBacklinks(notes: readonly IBrainNote[]): Map<string, string[]> {
	const bySlug = new Map<string, IBrainNote>();
	for (const note of notes) {
		bySlug.set(note.slug, note);
		bySlug.set(note.id, note);
	}
	const incoming = new Map<string, Set<string>>();
	for (const note of notes) {
		incoming.set(note.id, new Set());
	}
	for (const source of notes) {
		for (const targetSlug of source.wikilinks) {
			const target = bySlug.get(targetSlug);
			if (!target || target.id === source.id) {
				continue;
			}
			incoming.get(target.id)?.add(source.id);
		}
	}
	const result = new Map<string, string[]>();
	for (const [id, sources] of incoming) {
		result.set(id, [...sources].sort(compareStrings));
	}
	return result;
}

/**
 * Builds a knowledge graph with degree-scaled nodes, explicit `wikilink` edges,
 * and optional `shared-tag` semantic edges between notes sharing tags.
 */
export function buildBrainGraph(notes: readonly IBrainNote[], options: IBrainGraphOptions = {}): IBrainGraph {
	const includeSharedTagEdges = options.includeSharedTagEdges !== false;
	const maxGroupSize = options.maxSharedTagGroupSize ?? MAX_SHARED_TAG_GROUP_SIZE;
	const sortedNotes = [...notes].sort((a, b) => compareStrings(a.id, b.id));

	const nodeById = new Map<string, IBrainGraphNode>();
	const bySlug = new Map<string, IBrainNote>();
	const allTags = new Set<string>();
	for (const note of sortedNotes) {
		nodeById.set(note.id, {
			id: note.id,
			title: note.title,
			category: note.category,
			degree: 0,
			tags: [...note.tags],
		});
		bySlug.set(note.slug, note);
		bySlug.set(note.id, note);
		for (const tag of note.tags) {
			allTags.add(tag);
		}
	}

	const edges: IBrainGraphEdge[] = [];
	const seenEdges = new Set<string>();
	const unorderedPairKey = (a: string, b: string): string => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
	const addEdge = (source: string, target: string, kind: IBrainGraphEdge['kind']): void => {
		if (source === target || !nodeById.has(source) || !nodeById.has(target)) {
			return;
		}
		const key = `${unorderedPairKey(source, target)}\u0000${kind}`;
		if (seenEdges.has(key)) {
			return;
		}
		seenEdges.add(key);
		edges.push({ source, target, kind });
		const sourceNode = nodeById.get(source);
		const targetNode = nodeById.get(target);
		if (sourceNode) {
			sourceNode.degree += 1;
		}
		if (targetNode) {
			targetNode.degree += 1;
		}
	};

	const wikilinkPairs = new Set<string>();
	for (const source of sortedNotes) {
		for (const targetSlug of source.wikilinks) {
			const target = bySlug.get(targetSlug);
			if (!target || target.id === source.id) {
				continue;
			}
			addEdge(source.id, target.id, 'wikilink');
			wikilinkPairs.add(unorderedPairKey(source.id, target.id));
		}
	}

	if (includeSharedTagEdges) {
		const notesByTag = new Map<string, IBrainNote[]>();
		for (const note of sortedNotes) {
			for (const tag of dedupeStrings(note.tags)) {
				const tagged = notesByTag.get(tag) ?? [];
				tagged.push(note);
				notesByTag.set(tag, tagged);
			}
		}
		const orderedTags = [...notesByTag.keys()].sort(compareStrings);
		for (const tag of orderedTags) {
			const tagged = notesByTag.get(tag) ?? [];
			if (tagged.length < 2 || tagged.length > maxGroupSize) {
				continue;
			}
			for (let i = 0; i < tagged.length; i++) {
				for (let j = i + 1; j < tagged.length; j++) {
					const a = tagged[i].id;
					const b = tagged[j].id;
					if (wikilinkPairs.has(unorderedPairKey(a, b))) {
						continue;
					}
					addEdge(a, b, 'shared-tag');
				}
			}
		}
	}

	const nodes = sortedNotes.map(note => nodeById.get(note.id)).filter((node): node is IBrainGraphNode => !!node);
	const orphanCount = nodes.filter(node => node.degree === 0).length;
	return {
		nodes,
		edges,
		stats: {
			noteCount: nodes.length,
			linkCount: edges.length,
			tagCount: allTags.size,
			orphanCount,
		},
	};
}

// ---------------------------------------------------------------------------
// BM25 search
// ---------------------------------------------------------------------------

function markdownToPlainSnippet(body: string): string {
	return (body ?? '')
		.replace(/```[\s\S]*?(?:```|$)/g, ' ')
		.replace(/~~~[\s\S]*?(?:~~~|$)/g, ' ')
		.replace(/`([^`\n]*)`/g, '$1')
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/^\s{0,3}#{1,6}\s+/gm, '')
		.replace(/^\s{0,3}>\s?/gm, '')
		.replace(/^\s*[-*+]\s+/gm, '')
		.replace(/\[\[([^\[\]|]+)(?:\|([^\[\]]+))?\]\]/g, (_match, target: string, alias: string | undefined) => (alias || target || '').trim())
		.replace(/\s+/g, ' ')
		.trim();
}

function findFirstTermIndex(foldedSource: string, foldedTerms: readonly string[]): number {
	let best = -1;
	for (const term of foldedTerms) {
		if (!term) {
			continue;
		}
		const index = foldedSource.indexOf(term);
		if (index >= 0 && (best < 0 || index < best)) {
			best = index;
		}
	}
	return best;
}

function buildSearchSnippet(note: IBrainNote, matchedFoldedTerms: readonly string[]): string {
	const plainBody = markdownToPlainSnippet(note.body);
	const candidates = plainBody ? [plainBody, markdownToPlainSnippet(note.title)] : [markdownToPlainSnippet(note.title)];
	const terms = dedupeStrings(matchedFoldedTerms).sort((a, b) => b.length - a.length);
	if (terms.length === 0) {
		return plainBody.slice(0, 180);
	}
	for (const source of candidates) {
		if (!source) {
			continue;
		}
		const foldedSource = foldBrainText(source);
		const firstIndex = findFirstTermIndex(foldedSource, terms);
		if (firstIndex < 0) {
			continue;
		}
		const start = Math.max(0, firstIndex - 64);
		const end = Math.min(source.length, firstIndex + 156);
		const ranges: { start: number; end: number }[] = [];
		for (const term of terms) {
			if (!term) {
				continue;
			}
			let from = 0;
			while (from < foldedSource.length) {
				const index = foldedSource.indexOf(term, from);
				if (index < 0) {
					break;
				}
				const rangeEnd = Math.min(source.length, index + term.length);
				if (rangeEnd > start && index < end) {
					ranges.push({ start: Math.max(index, start), end: Math.min(rangeEnd, end) });
				}
				from = index + Math.max(1, term.length);
			}
		}
		ranges.sort((a, b) => a.start - b.start || b.end - a.end);
		const merged: { start: number; end: number }[] = [];
		for (const range of ranges) {
			const last = merged[merged.length - 1];
			if (last && range.start <= last.end) {
				last.end = Math.max(last.end, range.end);
			} else {
				merged.push({ start: range.start, end: range.end });
			}
		}
		let excerpt = '';
		let cursor = start;
		for (const range of merged) {
			if (range.start > cursor) {
				excerpt += source.slice(cursor, range.start);
			}
			excerpt += `**${source.slice(range.start, range.end)}**`;
			cursor = range.end;
		}
		excerpt += source.slice(cursor, end);
		excerpt = excerpt.replace(/\s+/g, ' ').trim();
		if (start > 0) {
			excerpt = `...${excerpt}`;
		}
		if (end < source.length) {
			excerpt = `${excerpt}...`;
		}
		return excerpt;
	}
	const fallback = plainBody.replace(/\s+/g, ' ').trim();
	return fallback.length > 200 ? `${fallback.slice(0, 197)}...` : fallback;
}

/**
 * Runs a local BM25 search across notes with a 3x title boost and 2x tag boost.
 * Tokenization handles English and Turkish text (including dotted/dotless I
 * variants and diacritics). Returns scored hits sorted by relevance.
 */
export function searchBrainNotes(notes: readonly IBrainNote[], query: string, limit: number = DEFAULT_SEARCH_LIMIT): IBrainSearchHit[] {
	const queryTokens = tokenizeWithDisplay(query ?? '', true);
	if (queryTokens.length === 0 || notes.length === 0) {
		return [];
	}
	const termDisplays = new Map<string, string>();
	for (const token of queryTokens) {
		if (!termDisplays.has(token.folded)) {
			termDisplays.set(token.folded, token.display);
		}
	}
	const queryTerms = [...termDisplays.keys()];

	const indexed: { note: IBrainNote; weightedTf: Map<string, number>; docLength: number }[] = [];
	const docFrequency = new Map<string, number>();
	for (const note of notes) {
		const weightedTf = new Map<string, number>();
		let docLength = 0;
		const addField = (text: string, weight: number): void => {
			for (const token of tokenizeWithDisplay(text, true)) {
				weightedTf.set(token.folded, (weightedTf.get(token.folded) ?? 0) + weight);
				docLength += weight;
			}
		};
		addField(note.title, BM25_TITLE_BOOST);
		addField(note.tags.join(' '), BM25_TAG_BOOST);
		addField(note.body, 1);
		for (const term of weightedTf.keys()) {
			docFrequency.set(term, (docFrequency.get(term) ?? 0) + 1);
		}
		indexed.push({ note, weightedTf, docLength });
	}

	const totalDocs = indexed.length;
	const totalLength = indexed.reduce((sum, item) => sum + item.docLength, 0);
	const avgDocLength = totalLength > 0 ? totalLength / totalDocs : 1;
	const noteById = new Map<string, IBrainNote>();
	for (const note of notes) {
		noteById.set(note.id, note);
	}

	const results: IBrainSearchHit[] = [];
	for (const item of indexed) {
		let score = 0;
		const matchedTerms: string[] = [];
		const matchedFolded: string[] = [];
		for (const term of queryTerms) {
			const tf = item.weightedTf.get(term);
			if (!tf) {
				continue;
			}
			const df = docFrequency.get(term) ?? 0;
			const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
			const denominator = tf + BM25_K1 * (1 - BM25_B + BM25_B * (item.docLength / avgDocLength));
			score += idf * ((tf * (BM25_K1 + 1)) / denominator);
			matchedTerms.push(termDisplays.get(term) ?? term);
			matchedFolded.push(term);
		}
		if (score <= 0) {
			continue;
		}
		results.push({
			noteId: item.note.id,
			title: item.note.title,
			category: item.note.category,
			score: Math.round(score * 10000) / 10000,
			snippet: buildSearchSnippet(item.note, matchedFolded),
			matchedTerms,
		});
	}

	results.sort((a, b) => {
		const byScore = b.score - a.score;
		if (byScore !== 0) {
			return byScore;
		}
		const noteA = noteById.get(a.noteId);
		const noteB = noteById.get(b.noteId);
		const byUpdated = compareStrings(noteB?.updatedAt ?? '', noteA?.updatedAt ?? '');
		return byUpdated !== 0 ? byUpdated : compareStrings(a.title, b.title);
	});
	return results.slice(0, Math.max(0, limit));
}

// ---------------------------------------------------------------------------
// Context pack generation
// ---------------------------------------------------------------------------

function buildContextExcerpt(body: string, maxChars: number = MAX_CONTEXT_EXCERPT_LENGTH): string {
	const normalized = (body ?? '').replace(/\n{3,}/g, '\n\n').trim();
	if (normalized.length <= maxChars) {
		return normalized;
	}
	const cut = normalized.slice(0, maxChars).replace(/\s+\S*$/, '');
	return `${cut}\n...`;
}

/** Collects unique tags across notes ordered by frequency (descending), then alphabetically. */
export function collectBrainTags(notes: readonly IBrainNote[]): IBrainTagCount[] {
	const counts = new Map<string, number>();
	for (const note of notes) {
		for (const tag of note.tags) {
			counts.set(tag, (counts.get(tag) ?? 0) + 1);
		}
	}
	return [...counts.entries()]
		.map(([tag, count]) => ({ tag, count }))
		.sort((a, b) => b.count - a.count || compareStrings(a.tag, b.tag));
}

/**
 * Builds a grounded Markdown context pack for injection into O Code's
 * Orchestrator-Subagent-Swarm and Analysis modes. Everything is generated
 * locally with Strict Zero Data Retention.
 */
export function buildBrainContextPack(
	notes: readonly IBrainNote[],
	query: string,
	topK: number = DEFAULT_CONTEXT_PACK_TOP_K,
	generatedAt: string = new Date().toISOString()
): IBrainContextPack {
	const trimmedQuery = (query ?? '').trim();
	const hits = trimmedQuery ? searchBrainNotes(notes, trimmedQuery, Math.max(1, topK)) : [];
	const sortedNotes = [...notes].sort((a, b) => compareStrings(b.updatedAt, a.updatedAt) || compareStrings(a.title, b.title));
	const noteById = new Map<string, IBrainNote>();
	for (const note of notes) {
		noteById.set(note.id, note);
	}

	const lines: string[] = [
		BRAIN_CONTEXT_PACK_HEADER,
		'',
		`- **Query:** ${trimmedQuery || '(Vault Overview)'}`,
		`- **Generated At:** ${generatedAt}`,
		`- **Notes Scanned:** ${notes.length}`,
		`- **Matches:** ${hits.length}`,
		'- **Retention:** Strict Zero Data Retention - Local-Only Vault (`.o-code/second-brain/`)',
		'',
	];

	if (hits.length > 0) {
		lines.push('## Grounded Matches', '');
		hits.forEach((hit, index) => {
			const note = noteById.get(hit.noteId);
			lines.push(`### ${index + 1}. ${hit.title}`, '');
			lines.push(`- **Note:** \`${hit.noteId}.md\` | **Category:** ${hit.category} | **Score:** ${hit.score.toFixed(3)}`);
			if (note && note.tags.length > 0) {
				lines.push(`- **Tags:** ${note.tags.map(tag => `\`#${tag}\``).join(' ')}`);
			}
			if (hit.matchedTerms.length > 0) {
				lines.push(`- **Matched Terms:** ${hit.matchedTerms.join(', ')}`);
			}
			if (note && note.wikilinks.length > 0) {
				lines.push(`- **Outgoing Links:** ${note.wikilinks.map(link => `[[${link}]]`).join(', ')}`);
			}
			if (note && note.backlinks.length > 0) {
				lines.push(`- **Backlinks:** ${note.backlinks.map(link => `[[${link}]]`).join(', ')}`);
			}
			lines.push('');
			if (note) {
				const excerpt = buildContextExcerpt(note.body);
				if (excerpt) {
					lines.push(excerpt, '');
				}
			} else if (hit.snippet) {
				lines.push(`> ${hit.snippet}`, '');
			}
		});
	} else if (trimmedQuery) {
		lines.push('## Grounded Matches', '');
		lines.push(`No notes matched the query "${trimmedQuery}". Use the vault index below to pick a note title or slug.`, '');
	} else if (sortedNotes.length > 0) {
		lines.push('## Vault Overview', '');
		for (const note of sortedNotes.slice(0, Math.max(1, topK))) {
			lines.push(`### ${note.title}`, '');
			const meta = [`- **Note:** \`${note.slug}.md\` | **Category:** ${note.category}`];
			if (note.tags.length > 0) {
				meta.push(`| **Tags:** ${note.tags.map(tag => `#${tag}`).join(' ')}`);
			}
			lines.push(meta.join(' '));
			if (note.wikilinks.length > 0) {
				lines.push(`- **Outgoing Links:** ${note.wikilinks.map(link => `[[${link}]]`).join(', ')}`);
			}
			if (note.backlinks.length > 0) {
				lines.push(`- **Backlinks:** ${note.backlinks.map(link => `[[${link}]]`).join(', ')}`);
			}
			lines.push('');
			const excerpt = buildContextExcerpt(note.body);
			if (excerpt) {
				lines.push(excerpt, '');
			}
		}
	}

	lines.push('## Vault Index', '');
	if (sortedNotes.length === 0) {
		lines.push('_The Second Brain vault is empty._');
	} else {
		for (const note of sortedNotes) {
			const tagSummary = note.tags.length > 0 ? ` - ${note.tags.map(tag => `#${tag}`).join(' ')}` : '';
			lines.push(`- **${note.title}** (\`${note.slug}\`, ${note.category})${tagSummary}`);
		}
	}
	lines.push('');

	return {
		query: trimmedQuery,
		generatedAt,
		totalNotesScanned: notes.length,
		hits,
		markdown: lines.join('\n'),
	};
}

// ---------------------------------------------------------------------------
// Workspace auto-indexer
// ---------------------------------------------------------------------------

/** Returns true when a workspace-relative path should be skipped during indexing. */
export function shouldSkipBrainIndexPath(relativePath: string): boolean {
	const normalized = (relativePath ?? '').replace(/\\/g, '/');
	const segments = normalized.split('/').filter(segment => segment.length > 0);
	for (let i = 0; i < segments.length; i++) {
		const segment = segments[i];
		const lower = segment.toLowerCase();
		if (BRAIN_INDEX_SKIPPED_DIRECTORIES.has(lower)) {
			return true;
		}
		const isLast = i === segments.length - 1;
		if ((!isLast || lower === 'out') && (lower === 'out' || lower.startsWith('out-') || lower.startsWith('out_'))) {
			return true;
		}
		if (segment.startsWith('.')) {
			return true;
		}
	}
	return false;
}

/** Returns true when a workspace-relative file can be auto-indexed into a note. */
export function isBrainIndexableWorkspaceFile(relativePath: string): boolean {
	const normalized = (relativePath ?? '').replace(/\\/g, '/');
	if (!normalized || shouldSkipBrainIndexPath(normalized)) {
		return false;
	}
	const base = (normalized.toLowerCase().split('/').pop() ?? '').trim();
	if (base === 'package.json') {
		return true;
	}
	const dot = base.lastIndexOf('.');
	if (dot < 0) {
		return false;
	}
	return BRAIN_INDEXABLE_EXTENSIONS.has(base.slice(dot));
}

function readRecordOfStrings(value: unknown): [string, string][] {
	if (!isPlainRecord(value)) {
		return [];
	}
	const entries: [string, string][] = [];
	for (const [key, raw] of Object.entries(value)) {
		if (typeof raw === 'string') {
			entries.push([key, raw.trim()]);
		}
	}
	entries.sort(([a], [b]) => compareStrings(a, b));
	return entries;
}

function readStringArray(value: unknown): string[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map(item => item.trim());
}

function extractTodoMarkers(content: string): { kind: string; text: string }[] {
	const markers: { kind: string; text: string }[] = [];
	const seen = new Set<string>();
	const regex = /\b(?<kind>TODO|FIXME|HACK|XXX)\b[ \t]*[:\-]?[ \t]*(?<text>[^\r\n]*)/g;
	for (const match of content.matchAll(regex)) {
		const kind = match.groups?.kind ?? 'TODO';
		const text = (match.groups?.text ?? '').replace(/\*\/\s*$/, '').replace(/\s+/g, ' ').trim().slice(0, 160);
		const key = `${kind}:${text}`;
		if (!seen.has(key)) {
			seen.add(key);
			markers.push({ kind, text });
		}
		if (markers.length >= MAX_TODOS_PER_NOTE) {
			break;
		}
	}
	return markers;
}

function splitMarkdownSections(markdown: string): IMarkdownSection[] {
	const sections: IMarkdownSection[] = [];
	let currentHeading = '';
	let currentLevel = 0;
	let buffer: string[] = [];
	let inFence = false;
	const flush = (): void => {
		const content = buffer.join('\n').trim();
		if (currentHeading || content) {
			sections.push({ heading: currentHeading, level: currentLevel, content });
		}
	};
	for (const line of markdown.split('\n')) {
		if (/^\s{0,3}(?:```|~~~)/.test(line)) {
			inFence = !inFence;
			buffer.push(line);
			continue;
		}
		if (!inFence) {
			const headingMatch = /^(?<hashes>#{1,6})\s+(?<heading>.+?)\s*#*\s*$/.exec(line);
			if (headingMatch?.groups) {
				flush();
				currentHeading = headingMatch.groups.heading.trim();
				currentLevel = headingMatch.groups.hashes.length;
				buffer = [];
				continue;
			}
		}
		buffer.push(line);
	}
	flush();
	return sections;
}

function extractBulletLines(markdown: string, limit: number): string[] {
	const bullets: string[] = [];
	for (const line of markdown.split('\n')) {
		const match = /^\s{0,3}[-*+]\s+(?<item>.+)$/.exec(line);
		const item = match?.groups?.item.replace(/\[[ xX]\]\s*/, '').trim();
		if (item && !item.startsWith('![') && !item.startsWith('[![')) {
			bullets.push(item.slice(0, 180));
			if (bullets.length >= limit) {
				break;
			}
		}
	}
	return bullets;
}

function extractFirstParagraph(markdown: string): string {
	const sections = splitMarkdownSections(markdown);
	for (const section of sections) {
		const cleaned = section.content
			.replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '')
			.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
			.replace(/<[^>]+>/g, '')
			.trim();
		if (!cleaned || cleaned.startsWith('-') || cleaned.startsWith('|') || cleaned.startsWith('```')) {
			continue;
		}
		const paragraph = cleaned.split(/\n{2,}/)[0]?.replace(/\s+/g, ' ').trim() ?? '';
		if (paragraph) {
			return paragraph.slice(0, 420);
		}
	}
	return '';
}

function buildIndexedNote(options: {
	slug: string;
	title: string;
	category: BrainNoteCategory;
	tags: readonly string[];
	body: string;
	filePath: string;
	timestamp: string;
}): IBrainNote {
	const body = options.body.replace(/\s+$/, '').slice(0, MAX_INDEXED_FIELD_LENGTH);
	const tags = dedupeStrings([...options.tags.map(normalizeBrainTag), ...extractHashtags(body)].filter(Boolean));
	const slug = normalizeBrainSlug(options.slug) || slugifyBrainTitle(options.title);
	return {
		id: slug,
		slug,
		title: options.title.trim() || humanizeBrainSlug(slug),
		category: options.category,
		tags,
		wikilinks: extractWikilinks(body),
		backlinks: [],
		filePath: options.filePath,
		body,
		createdAt: options.timestamp,
		updatedAt: options.timestamp,
	};
}

function indexPackageManifest(relativePath: string, content: string, timestamp: string): IBrainNote | undefined {
	let parsed: unknown;
	try {
		parsed = JSON.parse(content);
	} catch {
		return undefined;
	}
	if (!isPlainRecord(parsed)) {
		return undefined;
	}
	const pkg: IRawPackageJson = {
		name: parsed.name,
		version: parsed.version,
		description: parsed.description,
		license: parsed.license,
		main: parsed.main,
		scripts: parsed.scripts,
		dependencies: parsed.dependencies,
		devDependencies: parsed.devDependencies,
		workspaces: parsed.workspaces,
	};
	const fallbackName = humanizeBrainSlug(relativePath.split('/').slice(0, -1).join(' ') || 'workspace');
	const name = typeof pkg.name === 'string' && pkg.name.trim() ? pkg.name.trim() : fallbackName;
	const version = typeof pkg.version === 'string' ? pkg.version.trim() : '';
	const description = typeof pkg.description === 'string' ? pkg.description.trim() : '';
	const license = typeof pkg.license === 'string' ? pkg.license.trim() : '';
	const entry = typeof pkg.main === 'string' ? pkg.main.trim() : '';
	const scripts = readRecordOfStrings(pkg.scripts);
	const dependencies = readRecordOfStrings(pkg.dependencies);
	const devDependencies = readRecordOfStrings(pkg.devDependencies);
	const workspaces = readStringArray(pkg.workspaces);

	const title = `${name} Package Manifest`;
	const lines: string[] = [`# ${title}`, '', `Source: \`${relativePath}\``, ''];
	if (description) {
		lines.push(description, '');
	}
	const meta: string[] = [];
	if (version) {
		meta.push(`Version: \`${version}\``);
	}
	if (license) {
		meta.push(`License: \`${license}\``);
	}
	if (entry) {
		meta.push(`Entry: \`${entry}\``);
	}
	if (meta.length > 0) {
		lines.push(meta.join(' | '), '');
	}
	const pushEntries = (heading: string, entries: readonly [string, string][]): void => {
		if (entries.length === 0) {
			return;
		}
		lines.push(`## ${heading}`, '');
		for (const [key, value] of entries.slice(0, MAX_DEPENDENCY_LINES)) {
			lines.push(`- \`${key}\`: \`${value.slice(0, 120)}\``);
		}
		if (entries.length > MAX_DEPENDENCY_LINES) {
			lines.push(`- ... and ${entries.length - MAX_DEPENDENCY_LINES} more`);
		}
		lines.push('');
	};
	pushEntries('Scripts', scripts);
	pushEntries('Dependencies', dependencies);
	pushEntries('Dev Dependencies', devDependencies);
	if (workspaces.length > 0) {
		lines.push('## Workspaces', '', ...workspaces.slice(0, 20).map(workspace => `- \`${workspace}\``), '');
	}
	if (scripts.length === 0 && dependencies.length === 0 && devDependencies.length === 0) {
		lines.push('- No scripts or dependencies declared.');
	}

	const tags = ['package', 'manifest', 'dependencies'];
	if (dependencies.length > 0) {
		tags.push('runtime');
	}
	if (devDependencies.length > 0) {
		tags.push('dev');
	}
	const slug = slugifyBrainTitle(`${relativePath.replace(/\.[^/.]+$/, '')} manifest`);
	return buildIndexedNote({
		slug,
		title,
		category: 'architecture',
		tags,
		body: lines.join('\n'),
		filePath: relativePath,
		timestamp,
	});
}

function indexReadme(relativePath: string, content: string, timestamp: string): IBrainNote {
	const sections = splitMarkdownSections(content);
	const h1 = sections.find(section => section.level === 1)?.heading;
	const dirPrefix = relativePath.split('/').slice(0, -1).join(' ');
	const fallbackTitle = dirPrefix ? `${humanizeBrainSlug(dirPrefix)} README Overview` : 'README Overview';
	const title = h1 || fallbackTitle;
	const summary = extractFirstParagraph(content);
	const headings = sections
		.filter(section => section.level >= 1 && section.level <= 3 && section.heading)
		.map(section => section.heading)
		.slice(0, 18);
	const bullets = extractBulletLines(content, 8);

	const lines: string[] = [`# ${title}`, '', `Source: \`${relativePath}\``, ''];
	if (summary) {
		lines.push('## Summary', '', summary, '');
	}
	if (headings.length > 0) {
		lines.push('## Headings', '', ...headings.map(heading => `- ${heading}`), '');
	}
	if (bullets.length > 0) {
		lines.push('## Highlights', '', ...bullets.map(bullet => `- ${bullet}`), '');
	}

	return buildIndexedNote({
		slug: slugifyBrainTitle(`${relativePath.replace(/\.[^/.]+$/, '')} overview`),
		title,
		category: 'architecture',
		tags: ['readme', 'documentation', 'overview'],
		body: lines.join('\n'),
		filePath: relativePath,
		timestamp,
	});
}

function indexMarkdownDocument(relativePath: string, content: string, timestamp: string): IBrainNote | undefined {
	const sections = splitMarkdownSections(content);
	const h1 = sections.find(section => section.level === 1)?.heading;
	const base = (relativePath.split('/').pop() ?? relativePath).replace(/\.[^/.]+$/, '');
	const title = h1 || humanizeBrainSlug(base);
	const isAdr = /adr|decision/i.test(relativePath)
		|| /^#\s+.*\b(?:adr|architecture decision|decision record)\b/im.test(content)
		|| /^(?:status|decision)\s*:/im.test(content);

	const lines: string[] = [`# ${title}`, '', `Source: \`${relativePath}\``, ''];
	const tags: string[] = ['docs', 'markdown'];
	let category: BrainNoteCategory = 'note';

	if (isAdr) {
		category = 'decision';
		tags.push('decision', 'adr');
		const wanted: { readonly label: string; readonly keywords: readonly string[] }[] = [
			{ label: 'Status', keywords: ['status', 'durum'] },
			{ label: 'Context', keywords: ['context', 'baglam'] },
			{ label: 'Decision', keywords: ['decision', 'karar'] },
			{ label: 'Consequences', keywords: ['consequences', 'sonuc', 'sonuclar'] },
		];
		let matchedAny = false;
		for (const entry of wanted) {
			const found = sections.find(section => entry.keywords.some(keyword => foldBrainText(section.heading).includes(keyword)));
			if (found && found.content) {
				matchedAny = true;
				lines.push(`## ${entry.label}`, '', buildContextExcerpt(found.content, 400), '');
			}
		}
		if (!matchedAny) {
			const summary = extractFirstParagraph(content);
			if (summary) {
				lines.push('## Summary', '', summary, '');
			}
		}
	} else {
		if (/arch|design|spec/i.test(relativePath)) {
			category = 'architecture';
			tags.push('architecture');
		}
		const summary = extractFirstParagraph(content);
		if (summary) {
			lines.push('## Summary', '', summary, '');
		}
		const headings = sections
			.filter(section => section.level >= 1 && section.level <= 3 && section.heading)
			.map(section => section.heading)
			.slice(0, 16);
		if (headings.length > 0) {
			lines.push('## Sections', '', ...headings.map(heading => `- ${heading}`), '');
		}
	}

	const normalizedBody = lines.join('\n').trim();
	if (!h1 && !extractFirstParagraph(content) && sections.length === 0) {
		return undefined;
	}
	return buildIndexedNote({
		slug: slugifyBrainTitle(relativePath.replace(/\.[^/.]+$/, '')),
		title,
		category,
		tags,
		body: normalizedBody,
		filePath: relativePath,
		timestamp,
	});
}

function extractTypeScriptSymbols(content: string): ICodeSymbol[] {
	const symbols: ICodeSymbol[] = [];
	const patterns: readonly { readonly kind: string; readonly re: RegExp }[] = [
		{ kind: 'class', re: /^export\s+(?:default\s+)?(?:abstract\s+)?class\s+(?<name>[A-Za-z_$][\w$]*)/gm },
		{ kind: 'interface', re: /^export\s+(?:default\s+)?interface\s+(?<name>[A-Za-z_$][\w$]*)/gm },
		{ kind: 'type', re: /^export\s+(?:default\s+)?type\s+(?<name>[A-Za-z_$][\w$]*)/gm },
		{ kind: 'enum', re: /^export\s+(?:declare\s+)?(?:const\s+)?enum\s+(?<name>[A-Za-z_$][\w$]*)/gm },
		{ kind: 'function', re: /^export\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*(?<name>[A-Za-z_$][\w$]*)/gm },
		{ kind: 'const', re: /^export\s+(?:declare\s+)?(?:const|let|var)\s+(?<name>[A-Za-z_$][\w$]*)/gm },
	];
	for (const pattern of patterns) {
		for (const match of content.matchAll(pattern.re)) {
			const name = match.groups?.name;
			if (name) {
				symbols.push({ kind: pattern.kind, name });
			}
		}
	}
	return symbols;
}

function extractPythonSymbols(content: string): ICodeSymbol[] {
	const symbols: ICodeSymbol[] = [];
	for (const match of content.matchAll(/^class\s+(?<name>[A-Za-z_]\w*)(?:\((?<bases>[^)]*)\))?/gm)) {
		const name = match.groups?.name;
		if (name && !name.startsWith('_')) {
			const bases = match.groups?.bases?.trim();
			symbols.push({ kind: 'class', name, detail: bases || undefined });
		}
	}
	for (const match of content.matchAll(/^(?:async\s+)?def\s+(?<name>[A-Za-z_]\w*)\s*\(/gm)) {
		const name = match.groups?.name;
		if (name && !name.startsWith('_')) {
			symbols.push({ kind: 'function', name });
		}
	}
	return symbols;
}

function extractGdScriptSymbols(content: string): { symbols: ICodeSymbol[]; extendsBase: string } {
	const symbols: ICodeSymbol[] = [];
	let extendsBase = '';
	const extendsMatch = /^extends\s+(?<base>[\w./"]+)/m.exec(content);
	if (extendsMatch?.groups?.base) {
		extendsBase = extendsMatch.groups.base.replace(/"/g, '');
	}
	const className = /^class_name\s+(?<name>\w+)/m.exec(content)?.groups?.name;
	if (className) {
		symbols.push({ kind: 'class', name: className });
	}
	for (const match of content.matchAll(/^signal\s+(?<name>\w+)/gm)) {
		if (match.groups?.name) {
			symbols.push({ kind: 'signal', name: match.groups.name });
		}
	}
	for (const match of content.matchAll(/^(?:@export[^\n]*?\s+|@onready\s+)?var\s+(?<name>\w+)/gm)) {
		if (match.groups?.name) {
			symbols.push({ kind: 'var', name: match.groups.name });
		}
	}
	for (const match of content.matchAll(/^(?:static\s+)?func\s+(?<name>\w+)\s*\((?<args>[^)]*)\)/gm)) {
		const name = match.groups?.name;
		if (name) {
			const args = (match.groups?.args ?? '').trim();
			symbols.push({ kind: 'function', name, detail: args.slice(0, 100) || undefined });
		}
	}
	return { symbols, extendsBase };
}

function extractPythonDocstring(content: string): string {
	const match = /^(?:"""|''')(?<doc>[\s\S]*?)(?:"""|''')/.exec(content.trimStart());
	if (!match?.groups?.doc) {
		return '';
	}
	return match.groups.doc.split(/\r?\n/).map(line => line.trim()).find(line => line.length > 0)?.slice(0, 220) ?? '';
}

function indexCodeModule(
	relativePath: string,
	content: string,
	language: 'typescript' | 'python' | 'gdscript',
	timestamp: string
): IBrainNote | undefined {
	let symbols: ICodeSymbol[] = [];
	let extendsBase = '';
	let docstring = '';
	if (language === 'typescript') {
		symbols = extractTypeScriptSymbols(content);
	} else if (language === 'python') {
		symbols = extractPythonSymbols(content);
		docstring = extractPythonDocstring(content);
	} else {
		const gd = extractGdScriptSymbols(content);
		symbols = gd.symbols;
		extendsBase = gd.extendsBase;
	}
	const todos = extractTodoMarkers(content);
	if (symbols.length === 0 && todos.length === 0 && !docstring) {
		return undefined;
	}

	const baseName = relativePath.split('/').pop() ?? relativePath;
	const languageLabel = CODE_LANGUAGE_LABELS[language] ?? language;
	const title = `${baseName} Module Map`;
	const lines: string[] = [`# ${title}`, '', `Source: \`${relativePath}\` | Language: ${languageLabel}`];
	if (extendsBase) {
		lines.push(`Extends: \`${extendsBase}\``);
	}
	lines.push('');
	if (docstring) {
		lines.push('## Summary', '', docstring, '');
	}
	if (symbols.length > 0) {
		const grouped = new Map<string, string[]>();
		for (const symbol of symbols.slice(0, MAX_EXPORTS_PER_NOTE)) {
			const detail = symbol.detail ? ` (${symbol.detail})` : '';
			const list = grouped.get(symbol.kind) ?? [];
			list.push(`- \`${symbol.name}\`${detail}`);
			grouped.set(symbol.kind, list);
		}
		lines.push(`## ${language === 'gdscript' ? 'Symbols' : 'Exports'}`, '');
		for (const [kind, entries] of [...grouped.entries()].sort(([a], [b]) => compareStrings(a, b))) {
			lines.push(`### ${SYMBOL_KIND_LABELS[kind] ?? `${kind.charAt(0).toUpperCase()}${kind.slice(1)}s`}`, '', ...entries, '');
		}
		if (symbols.length > MAX_EXPORTS_PER_NOTE) {
			lines.push(`- ... and ${symbols.length - MAX_EXPORTS_PER_NOTE} more symbols`, '');
		}
	}
	if (todos.length > 0) {
		lines.push('## TODO / FIXME', '', ...todos.map(todo => `- ${todo.kind}: ${todo.text || '(no details)'}`), '');
	}

	const isGame = language === 'gdscript';
	const tags = ['code', language, 'exports'];
	if (isGame) {
		tags.push('godot');
	}
	if (todos.length > 0) {
		tags.push('todo');
	}
	let category: BrainNoteCategory = 'architecture';
	if (isGame) {
		category = 'game';
	} else if (symbols.length === 0) {
		category = 'debug';
	}
	const slug = slugifyBrainTitle(`${relativePath.replace(/\.[^/.]+$/, '')} module-map`);
	return buildIndexedNote({
		slug,
		title,
		category,
		tags,
		body: lines.join('\n'),
		filePath: relativePath,
		timestamp,
	});
}

function buildTodoOnlyNote(relativePath: string, content: string, timestamp: string): IBrainNote | undefined {
	const todos = extractTodoMarkers(content);
	if (todos.length === 0) {
		return undefined;
	}
	const baseName = relativePath.split('/').pop() ?? relativePath;
	const title = `${baseName} Todo Markers`;
	const lines: string[] = [
		`# ${title}`,
		'',
		`Source: \`${relativePath}\``,
		'',
		'## TODO / FIXME',
		'',
		...todos.map(todo => `- ${todo.kind}: ${todo.text || '(no details)'}`),
	];
	return buildIndexedNote({
		slug: slugifyBrainTitle(`${relativePath.replace(/\.[^/.]+$/, '')} todo`),
		title,
		category: 'debug',
		tags: ['todo', 'debug', 'code'],
		body: lines.join('\n'),
		filePath: relativePath,
		timestamp,
	});
}

/**
 * Extracts structured Second Brain knowledge from a workspace file:
 *  - `package.json`: dependencies, dev dependencies, and scripts
 *  - README files: title, summary, headings, and highlights
 *  - Markdown docs and ADRs: structured decision sections or summaries
 *  - TypeScript/JavaScript, Python, and GDScript: exported symbols and TODOs
 *  - Any other text file: TODO/FIXME/HACK markers when present
 *
 * Returns `undefined` when the file yields no useful knowledge.
 */
export function indexWorkspaceFile(relativePath: string, content: string, timestamp: string = new Date().toISOString()): IBrainNote | undefined {
	const normalizedPath = (relativePath ?? '').replace(/\\/g, '/').replace(/^\.?\//, '');
	if (!normalizedPath || shouldSkipBrainIndexPath(normalizedPath)) {
		return undefined;
	}
	const text = (content ?? '').replace(/\r\n/g, '\n');
	if (!text.trim()) {
		return undefined;
	}
	const lower = normalizedPath.toLowerCase();
	const base = lower.split('/').pop() ?? lower;
	const dot = base.lastIndexOf('.');
	const ext = dot >= 0 ? base.slice(dot) : '';

	if (base === 'package.json') {
		return indexPackageManifest(normalizedPath, text, timestamp) ?? buildTodoOnlyNote(normalizedPath, text, timestamp);
	}
	if (base === 'readme' || base.startsWith('readme.')) {
		return indexReadme(normalizedPath, text, timestamp);
	}
	if (ext === '.md' || ext === '.markdown') {
		return indexMarkdownDocument(normalizedPath, text, timestamp) ?? buildTodoOnlyNote(normalizedPath, text, timestamp);
	}
	if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'].includes(ext)) {
		return indexCodeModule(normalizedPath, text, 'typescript', timestamp) ?? buildTodoOnlyNote(normalizedPath, text, timestamp);
	}
	if (ext === '.py') {
		return indexCodeModule(normalizedPath, text, 'python', timestamp) ?? buildTodoOnlyNote(normalizedPath, text, timestamp);
	}
	if (ext === '.gd') {
		return indexCodeModule(normalizedPath, text, 'gdscript', timestamp) ?? buildTodoOnlyNote(normalizedPath, text, timestamp);
	}
	return buildTodoOnlyNote(normalizedPath, text, timestamp);
}

// ---------------------------------------------------------------------------
// Starter seed notes
// ---------------------------------------------------------------------------

function buildSeedNote(
	slug: string,
	title: string,
	category: BrainNoteCategory,
	tags: readonly string[],
	body: string,
	timestamp: string
): IBrainNote {
	return {
		id: slug,
		slug,
		title,
		category,
		tags: dedupeStrings([...tags.map(normalizeBrainTag), ...extractHashtags(body)].filter(Boolean)),
		wikilinks: extractWikilinks(body),
		backlinks: [],
		body,
		createdAt: timestamp,
		updatedAt: timestamp,
	};
}

/**
 * Creates three cross-linked starter notes so a fresh workspace vault opens
 * with a living knowledge graph.
 */
export function createStarterBrainNotes(timestamp: string = new Date().toISOString()): IBrainNote[] {
	return [
		buildSeedNote(
			'project-architecture',
			'Project Architecture',
			'architecture',
			['architecture', 'o-code', 'zdr'],
			[
				'# Project Architecture',
				'',
				'O Code is a local-first, Zero Data Retention desktop workspace built on a layered architecture.',
				'',
				'## Layers',
				'',
				'- `base`: Cross-platform utilities and pure helpers.',
				'- `platform`: Injectable services for files, configuration, and the O Code backend.',
				'- `editor`: Text editing core and language services.',
				'- `workbench`: Feature contributions such as the [[zero-data-retention]] policy and the [[decision-log]].',
				'',
				'## Second Brain Flow',
				'',
				'Notes stored under `.o-code/second-brain/` are parsed into a local knowledge graph and searched with BM25 ranking. Related: [[zero-data-retention]], [[decision-log]].',
			].join('\n'),
			timestamp
		),
		buildSeedNote(
			'zero-data-retention',
			'Zero Data Retention Rules',
			'security',
			['security', 'zdr', 'privacy'],
			[
				'# Zero Data Retention Rules',
				'',
				'O Code is strictly local-first. Note content in `.o-code/second-brain/` never leaves this device.',
				'',
				'## Rules',
				'',
				'- Telemetry, crash reporting, and usage analytics stay disabled.',
				'- The Second Brain vault lives at `.o-code/second-brain/` inside the workspace.',
				'- Context packs built for Swarm and Analysis modes are generated on-device and never cached remotely.',
				'- See [[project-architecture]] for system boundaries and [[decision-log]] for recorded trade-offs.',
			].join('\n'),
			timestamp
		),
		buildSeedNote(
			'decision-log',
			'Decision Log',
			'decision',
			['decision', 'architecture', 'adr'],
			[
				'# Decision Log',
				'',
				'Record durable engineering decisions here with context, decision, and consequences.',
				'',
				'## ADR-001: Local-First Second Brain Vault',
				'',
				'- **Status:** Accepted',
				'- **Context:** Teams need project knowledge available to agents without sending data off-device.',
				'- **Decision:** Store Markdown notes with YAML frontmatter in `.o-code/second-brain/` and build the graph locally. Related: [[project-architecture]], [[zero-data-retention]].',
				'- **Consequences:** Full offline ownership of knowledge and strict Zero Data Retention.',
			].join('\n'),
			timestamp
		),
	];
}

// ---------------------------------------------------------------------------
// Stateful engine
// ---------------------------------------------------------------------------

/**
 * Stateful local vault engine. Notes are kept in memory, normalized on load,
 * and backlinks are recomputed automatically after every mutation.
 */
export class OCodeSecondBrainEngine {

	private readonly noteMap = new Map<string, IBrainNote>();
	private readonly now: () => string;

	constructor(notes: readonly IBrainNote[] = [], options: IBrainEngineOptions = {}) {
		this.now = options.now ?? (() => new Date().toISOString());
		this.setNotes(notes);
	}

	get size(): number {
		return this.noteMap.size;
	}

	get notes(): IBrainNote[] {
		return [...this.noteMap.values()].sort((a, b) => {
			const byUpdated = compareStrings(b.updatedAt, a.updatedAt);
			return byUpdated !== 0 ? byUpdated : compareStrings(a.title, b.title);
		});
	}

	getNote(idOrSlug: string): IBrainNote | undefined {
		if (typeof idOrSlug !== 'string' || !idOrSlug.trim()) {
			return undefined;
		}
		const normalized = normalizeBrainSlug(idOrSlug);
		return this.noteMap.get(idOrSlug) ?? (normalized ? this.noteMap.get(normalized) : undefined);
	}

	/** Replaces the entire vault, normalizing fields and recomputing backlinks. */
	setNotes(notes: readonly IBrainNote[]): void {
		const normalized = notes.map(note => this.normalizeNote(note));
		const ordered: IBrainNote[] = [];
		const seen = new Set<string>();
		for (const note of normalized) {
			if (seen.has(note.id)) {
				continue;
			}
			seen.add(note.id);
			ordered.push(note);
		}
		const backlinks = computeBacklinks(ordered);
		this.noteMap.clear();
		for (const note of ordered) {
			this.noteMap.set(note.id, { ...note, backlinks: backlinks.get(note.id) ?? [] });
		}
	}

	/** Inserts or replaces a single note, then recomputes all backlinks. */
	upsertNote(note: IBrainNote): IBrainNote {
		const normalized = this.normalizeNote(note);
		this.noteMap.set(normalized.id, normalized);
		this.recomputeBacklinks();
		return this.noteMap.get(normalized.id) ?? normalized;
	}

	/** Parses raw Markdown and adds or updates it in the engine. */
	parseAndAddMarkdown(raw: string, slug: string, filePath?: string): IBrainNote {
		return this.upsertNote(parseBrainMarkdown(raw, slug, filePath));
	}

	/** Creates a new note with a unique slug, inferred category when omitted, and extracted links. */
	createNote(input: ICreateBrainNoteInput): IBrainNote {
		const title = (input.title ?? '').trim() || 'Untitled Note';
		const body = input.body ?? `# ${title}\n`;
		const category = input.category && isBrainNoteCategory(input.category)
			? input.category
			: inferBrainCategory(title, input.tags ?? [], body);
		const baseSlug = normalizeBrainSlug(input.slug ?? '') || slugifyBrainTitle(title);
		const slug = this.generateUniqueSlug(baseSlug);
		const timestamp = this.now();
		const createdAt = input.createdAt ?? timestamp;
		const updatedAt = input.updatedAt ?? timestamp;
		const note: IBrainNote = {
			id: slug,
			slug,
			title,
			category,
			tags: dedupeStrings([...(input.tags ?? []).map(normalizeBrainTag), ...extractHashtags(body)].filter(Boolean)),
			wikilinks: extractWikilinks(body),
			backlinks: [],
			body,
			createdAt,
			updatedAt,
		};
		if (input.filePath) {
			note.filePath = input.filePath;
		}
		return this.upsertNote(note);
	}

	/** Updates an existing note, re-extracting wikilinks and hashtags when the body changes. */
	updateNote(id: string, patch: IUpdateBrainNotePatch): IBrainNote | undefined {
		const existing = this.getNote(id);
		if (!existing) {
			return undefined;
		}
		const body = patch.body !== undefined ? patch.body : existing.body;
		const title = patch.title !== undefined ? (patch.title.trim() || existing.title) : existing.title;
		const category = patch.category !== undefined && isBrainNoteCategory(patch.category)
			? patch.category
			: existing.category;
		const wikilinks = patch.body !== undefined ? extractWikilinks(body) : existing.wikilinks;
		let tags: string[];
		if (patch.tags !== undefined) {
			tags = dedupeStrings([...patch.tags.map(normalizeBrainTag), ...extractHashtags(body)].filter(Boolean));
		} else if (patch.body !== undefined) {
			const oldBodyTags = new Set(extractHashtags(existing.body));
			const newBodyTags = new Set(extractHashtags(body));
			const preserved = existing.tags.filter(tag => !oldBodyTags.has(tag) || newBodyTags.has(tag));
			tags = dedupeStrings([...preserved, ...newBodyTags].filter(Boolean));
		} else {
			tags = [...existing.tags];
		}
		const updated: IBrainNote = {
			...existing,
			title,
			category,
			tags,
			wikilinks,
			body,
			updatedAt: this.now(),
		};
		if (patch.filePath !== undefined) {
			updated.filePath = patch.filePath;
		}
		return this.upsertNote(updated);
	}

	/** Removes a note and updates the backlinks of remaining notes. */
	removeNote(id: string): boolean {
		const note = this.getNote(id);
		if (!note) {
			return false;
		}
		this.noteMap.delete(note.id);
		this.recomputeBacklinks();
		return true;
	}

	buildKnowledgeGraph(options?: IBrainGraphOptions): IBrainGraph {
		return buildBrainGraph(this.notes, options);
	}

	search(query: string, limit: number = DEFAULT_SEARCH_LIMIT): IBrainSearchHit[] {
		return searchBrainNotes(this.notes, query, limit);
	}

	buildContextPack(query: string, topK: number = DEFAULT_CONTEXT_PACK_TOP_K): IBrainContextPack {
		return buildBrainContextPack(this.notes, query, topK, this.now());
	}

	getTags(): IBrainTagCount[] {
		return collectBrainTags(this.notes);
	}

	/** Replaces an existing note using the same id/slug, or creates a new one with a unique slug. */
	saveDraft(draft: IBrainNoteDraft): IBrainNote {
		if (draft.id) {
			const updated = this.updateNote(draft.id, {
				title: draft.title,
				category: draft.category,
				tags: draft.tags,
				body: draft.body,
			});
			if (updated) {
				return updated;
			}
		}
		return this.createNote({
			title: draft.title,
			category: draft.category,
			tags: draft.tags,
			body: draft.body,
		});
	}

	private generateUniqueSlug(base: string): string {
		const candidate = base || 'note';
		if (!this.noteMap.has(candidate)) {
			return candidate;
		}
		let counter = 2;
		while (this.noteMap.has(`${candidate}-${counter}`)) {
			counter++;
		}
		return `${candidate}-${counter}`;
	}

	private normalizeNote(note: IBrainNote): IBrainNote {
		const slug = normalizeBrainSlug(note.slug || note.id) || normalizeBrainSlug(note.title) || 'note';
		const body = (note.body ?? '').replace(/\r\n/g, '\n');
		const declaredWikilinks = Array.isArray(note.wikilinks) ? note.wikilinks : [];
		const wikilinks = dedupeStrings([...declaredWikilinks.map(normalizeBrainSlug), ...extractWikilinks(body)].filter(Boolean));
		const declaredTags = Array.isArray(note.tags) ? note.tags : [];
		const tags = dedupeStrings([...declaredTags.map(normalizeBrainTag), ...extractHashtags(body)].filter(Boolean));
		const category = isBrainNoteCategory(note.category) ? note.category : inferBrainCategory(note.title ?? '', tags, body);
		const normalized: IBrainNote = {
			id: slug,
			slug,
			title: (note.title || humanizeBrainSlug(slug)).trim(),
			category,
			tags,
			wikilinks,
			backlinks: Array.isArray(note.backlinks) ? [...note.backlinks] : [],
			body,
			createdAt: note.createdAt || this.now(),
			updatedAt: note.updatedAt || note.createdAt || this.now(),
		};
		if (note.filePath) {
			normalized.filePath = note.filePath;
		}
		return normalized;
	}

	private recomputeBacklinks(): void {
		const current = [...this.noteMap.values()];
		const backlinks = computeBacklinks(current);
		for (const note of current) {
			const next = backlinks.get(note.id) ?? [];
			if (!arraysEqual(note.backlinks, next)) {
				this.noteMap.set(note.id, { ...note, backlinks: next });
			}
		}
	}
}
