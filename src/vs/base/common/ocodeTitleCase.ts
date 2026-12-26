/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Pure, zero-dependency Title Case and O Code brand normalization helper.
 *
 * IMPORTANT: This module is imported from `src/vs/nls.ts`, which is bundled in
 * browser, worker, Node.js, Electron and build environments. Do not add Node-only
 * or DOM-only APIs or imports here.
 */

const CACHE_LIMIT = 50_000;

function memoize<T>(fn: (text: string) => T): (text: string) => T {
	const cache = new Map<string, T>();
	return (text: string): T => {
		const cached = cache.get(text);
		if (cached !== undefined) {
			return cached;
		}
		const result = fn(text);
		if (cache.size >= CACHE_LIMIT) {
			cache.clear();
		}
		cache.set(text, result);
		return result;
	};
}

// ---------------------------------------------------------------------------
// Brand normalization
// ---------------------------------------------------------------------------

const VISUAL_STUDIO_CODE_RE = /\bVisual\s+Studio\s+Code(?:\s*(?:[-\u2013\u2014]\s*(?:Insiders?|Exploration|Desktop|OSS)|(?:\s+(?:Insiders?|Desktop))))?\b/gi;
const VS_CODE_RE = /\bVS\s+Code(?:\s*(?:[-\u2013\u2014]\s*(?:Insiders?|Exploration|Desktop|OSS)|(?:\s+(?:Insiders?|Desktop))))?\b/gi;
const VSCODE_RE = /\bVSCode\b/g; // case-sensitive: do not touch lowercase `vscode` identifiers/URLs/schemes/IDs
const CODE_OSS_RE = /\bCode(?:\s+[-\u2013\u2014]\s+OSS|\s+OSS)(?:\s+Dev)?\b/gi;

function isProtectedBrandMatch(text: string, start: number, length: number): boolean {
	const before = text.slice(0, start);
	const after = text.slice(start + length);

	// Inside a URL or URI scheme (check the immediately preceding non-whitespace
	// token so an earlier URL in the same sentence does not protect a later brand mention).
	const lastSpace = Math.max(before.lastIndexOf(' '), before.lastIndexOf('\t'), before.lastIndexOf('\n'));
	const urlToken = before.slice(lastSpace + 1);
	if (urlToken.includes('://') || /^(?:mailto|command|vscode|file|data):\S+/i.test(urlToken)) {
		return true;
	}

	// Inside a file path (drive letter, UNC, relative/home, or Unix absolute path)
	const lastDelim = Math.max(
		before.lastIndexOf('\n'),
		before.lastIndexOf('"'),
		before.lastIndexOf('\''),
		before.lastIndexOf('`'),
		before.lastIndexOf('('),
		before.lastIndexOf('['),
		before.lastIndexOf('<'),
	);
	const clause = before.slice(lastDelim + 1);
	if (/(?:^|\s)(?:[A-Za-z]:[\\/]|\.{1,2}[\\/]|~[\\/]|\\\\)/.test(clause)) {
		return true;
	}
	if (/(?:^|\s)\/(?:[A-Za-z0-9._~@-]+\/)+[A-Za-z0-9._~@-]*\s*$/.test(clause)) {
		return true;
	}
	if (/[\\/]$/.test(before) || /^[\\/]/.test(after)) {
		return true;
	}

	// File extension immediately after the brand name (e.g. "Visual Studio Code.app")
	if (/^\.[A-Za-z0-9]/.test(after)) {
		return true;
	}
	if (/^:\/\//.test(after)) {
		return true;
	}

	// Identifier / extension-id context
	const prev = start > 0 ? text[start - 1] : '';
	const next = start + length < text.length ? text[start + length] : '';
	if (/[A-Za-z0-9_$./\\@:-]/.test(prev) || /[A-Za-z0-9_$/\\]/.test(next)) {
		return true;
	}

	return false;
}

function replaceProtectedBrand(text: string, re: RegExp, replacement: string): string {
	re.lastIndex = 0;
	let result = '';
	let lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = re.exec(text)) !== null) {
		const start = match.index;
		const value = match[0];
		if (value.length === 0) {
			re.lastIndex++;
			continue;
		}
		if (isProtectedBrandMatch(text, start, value.length)) {
			continue;
		}
		result += text.slice(lastIndex, start) + replacement;
		lastIndex = start + value.length;
	}
	return lastIndex === 0 ? text : result + text.slice(lastIndex);
}

function normalizeOCodeBrandImpl(text: string): string {
	if (!text) {
		return text;
	}
	// Fast path: most strings have no brand candidate at all.
	if (!/visual|vs\s+code|vscode|code\s*[-\u2013\u2014]?\s*oss/i.test(text)) {
		return text;
	}

	let result = replaceProtectedBrand(text, VISUAL_STUDIO_CODE_RE, 'O Code');
	result = replaceProtectedBrand(result, VS_CODE_RE, 'O Code');
	result = replaceProtectedBrand(result, VSCODE_RE, 'O Code');
	result = replaceProtectedBrand(result, CODE_OSS_RE, 'O Code');
	return result;
}

/**
 * Normalizes VS Code brand strings in UI text to "O Code" without corrupting
 * URLs, URI schemes, file paths, extension IDs, CSS variables or identifiers.
 */
export const normalizeOCodeBrand = memoize(normalizeOCodeBrandImpl);

// ---------------------------------------------------------------------------
// Sentence detection
// ---------------------------------------------------------------------------

const SENTENCE_STARTERS = [
	'Controls ',
	'Specifies ',
	'Enables ',
	'Disables ',
	'Determines ',
	'Configures ',
	'Defines ',
	'Whether ',
	'When ',
	'If ',
	'You ',
	'This ',
	'Allows ',
	'Requires ',
	'Automatically ',
	'Please ',
	'Unable to ',
	'Failed to ',
	'Could not ',
	'Cannot ',
	'Are you ',
	'Do you ',
	'Would you ',
	'Make sure ',
	'Click to ',
	'Select to ',
	'Press ',
	'Note:',
	// Safe setting-description verbs (unlikely to start short command labels)
	'Sets ',
	'Provides ',
	'Indicates ',
	'Represents ',
	'Used to ',
	'By default',
	'There ',
];

function countWordsForSentence(text: string): number {
	const withoutTechnical = text
		.replace(/`[^`]*`/g, ' ')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s)\]]+/gi, ' ')
		.replace(/(?:command|mailto):[^\s)\]]+/gi, ' ')
		.replace(/\{\d+(?::[^}]+)?\}/g, ' ')
		.replace(/%[0-9]*\$?[sd]/g, ' ')
		.replace(/\$\([A-Za-z0-9_-]+\)/g, ' ');
	return withoutTechnical.match(/[\p{L}\p{N}]+(?:['\u2019][\p{L}\p{N}]+)?/gu)?.length ?? 0;
}

function isSentenceImpl(text: string): boolean {
	if (!text) {
		return false;
	}

	const trimmed = text.trim();
	if (!trimmed) {
		return false;
	}

	// Multi-line prose
	if (trimmed.includes('\n') || trimmed.includes('\r')) {
		return true;
	}

	// Internal sentence breaks (`. `, `? `, `! ` followed by a letter), ignoring
	// common abbreviations such as `e.g.` / `i.e.` / `vs.` / `etc.`.
	const breakRe = /[.!?]\s+\p{L}/gu;
	let breakMatch: RegExpExecArray | null;
	while ((breakMatch = breakRe.exec(trimmed)) !== null) {
		const before = trimmed.slice(Math.max(0, breakMatch.index - 4), breakMatch.index + 1);
		if (!/(?:\be\.g|\bi\.e|\bvs|etc)\.$/i.test(before)) {
			return true;
		}
	}

	// Ends with sentence punctuation, EXCEPT ellipsis (`...` or `…`), which is a
	// valid UI command suffix (e.g. "Save as...", "Open file...").
	const endsWithSentencePunct = /[.?!]$/.test(trimmed);
	if (endsWithSentencePunct && !trimmed.endsWith('...') && !trimmed.endsWith('…')) {
		return true;
	}

	// Progress/status sentences starting with a gerund and ending with ellipsis
	// (e.g. "Waiting for Microsoft sign-in to complete...", "Scanning folder for Git repositories...")
	if ((trimmed.endsWith('...') || trimmed.endsWith('…')) && /^[A-Za-z]+ing\s/.test(trimmed)) {
		return true;
	}

	const wordCount = countWordsForSentence(trimmed);

	// Long clauses are prose/sentences
	if (wordCount >= 9) {
		return true;
	}

	// 6+ words with clause punctuation (`, ` or `; `)
	if (wordCount >= 6 && (/, /.test(trimmed) || /; /.test(trimmed))) {
		return true;
	}

	// Prose / imperative sentence starters
	for (const starter of SENTENCE_STARTERS) {
		if (trimmed.startsWith(starter)) {
			return true;
		}
	}
	if (/^note:/i.test(trimmed)) {
		return true;
	}

	return false;
}

/**
 * Returns `true` for sentences, multi-line prose and description-like strings
 * that must not be title-cased.
 */
export const isSentence = memoize(isSentenceImpl);

// ---------------------------------------------------------------------------
// Non-prose technical strings
// ---------------------------------------------------------------------------

const SHORTCUT_MODIFIERS = '(?:Ctrl|Control|Cmd|Command|CmdOrCtrl|Mod|Alt|Option|Shift|Win|Meta|Super)';
const SHORTCUT_KEY = '(?:[A-Za-z0-9]+|[^\\sA-Za-z0-9])';
const SHORTCUT_COMBO = `(?:${SHORTCUT_MODIFIERS}\\+)+${SHORTCUT_KEY}`;
const PURE_SHORTCUT_RE = new RegExp(`^(?:${SHORTCUT_COMBO})(?:\\s+(?:${SHORTCUT_COMBO}))*$`);

function isPureShortcut(text: string): boolean {
	return PURE_SHORTCUT_RE.test(text);
}

function isCodeOrJsonSnippet(text: string): boolean {
	// JSON object/array with quoted keys or quoted/nested/primitive values
	if (/^\s*\{[\s\S]*"[^"\n]*"\s*:[\s\S]*\}\s*$/.test(text) || /^\s*\[[\s\S]*(?:"[^"\n]*"|'(?:[^'\\]|\\.)*'|\[|\d|true|false|null)[\s\S]*\]\s*$/.test(text)) {
		return true;
	}
	// Code operators / statements
	if (text.includes('=>') || /\b(?:const|let|var|return|import|export|class|interface|enum|async|await|function)\s+[A-Za-z_$]/.test(text)) {
		return true;
	}
	// HTML/XML tag snippet
	if (/^<\/?[A-Za-z][^>]*>$/.test(text)) {
		return true;
	}
	// Regex literal
	if (/^\/(?:\\.|[^/\n])+\/[gimsuvy]*$/.test(text)) {
		return true;
	}
	// Simple function call expression
	if (/^[A-Za-z_$][\w$]*\([^)]*\)(?:\.[A-Za-z_$][\w$]*)?$/.test(text)) {
		return true;
	}
	// key=value snippet
	if (/^[A-Za-z_][\w.-]*=[^\s]+$/.test(text)) {
		return true;
	}
	return false;
}

function isNonProseTechnicalStringImpl(text: string): boolean {
	const t = text.trim();
	if (t.length === 0) {
		return true;
	}

	// No letters or digits at all (empty/whitespace, punctuation, symbols)
	if (!/[\p{L}\p{N}]/u.test(t)) {
		return true;
	}

	// Pure numbers / versions (1.152.0, v2.0, 2026, 1,000, 1.0.0-beta.1)
	if (/^(?:\d+|(?:[vV]?\d+(?:\.\d+)+)(?:[-+][A-Za-z0-9._-]+)?|\d{1,3}(?:,\d{3})+|v\d+(?:[-+][A-Za-z0-9._-]+)?)$/.test(t)) {
		return true;
	}

	// Hex colors
	if (/^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(t)) {
		return true;
	}

	// URLs / URI schemes
	if (/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(t) || /^mailto:[^\s]+$/i.test(t)) {
		return true;
	}

	// Email addresses and @handles
	if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) || /^@[A-Za-z0-9_$-][A-Za-z0-9_$.-]*$/.test(t)) {
		return true;
	}

	// File paths
	if (/^(?:\/|\.{1,2}[\\/]|~[\\/]|\\\\|[A-Za-z]:[\\/])/.test(t)) {
		return true;
	}
	if (/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\.[A-Za-z0-9]+$/.test(t)) {
		return true;
	}

	// Globs (**/*.ts, *.json, src/**/*.d.ts)
	if (t.includes('*') && !/\s/.test(t) && (t.includes('/') || t.includes('.'))) {
		return true;
	}

	// Pure keyboard shortcuts (Ctrl+Shift+P, Cmd+K, Ctrl+K Ctrl+S, Ctrl+,)
	if (isPureShortcut(t)) {
		return true;
	}

	// Dot/snake/camel/Pascal identifiers (editor.fontSize, workbench.colorTheme,
	// my_setting_name, VSCODE_AUTHORITY, iPhone, macOS, GitHub, Node.js)
	if (/^\.[A-Za-z][A-Za-z0-9_-]*$/.test(t)) {
		return true; // dotfiles / extensions (.gitignore, .ipynb, .env)
	}
	if (/^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)+$/.test(t)) {
		return true;
	}
	if (/^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(t)) {
		return true;
	}
	if (/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(t)) {
		return true;
	}
	if (/^[a-z]+(?:[A-Z][a-zA-Z0-9]*)+$/.test(t)) {
		return true;
	}
	if (/^[A-Z][a-z]+(?:[A-Z][a-zA-Z0-9]*)+$/.test(t)) {
		return true;
	}

	// Pure placeholders / codicons
	if (/^(?:\{\d+(?::[^}]+)?\}|%[0-9]*\$?[sd]|\$\([A-Za-z0-9_-]+\)|\s)+$/.test(t)) {
		return true;
	}
	if (/^(?:\$\([A-Za-z0-9_-]+\)\s*)+$/.test(t)) {
		return true;
	}

	// JSON / code / regex snippets
	if (isCodeOrJsonSnippet(t)) {
		return true;
	}

	return false;
}

/**
 * Returns `true` for technical, non-prose strings that must not be title-cased
 * (numbers, versions, hex colors, URLs, paths, globs, keyboard shortcuts,
 * identifiers, placeholders, codicons and code snippets).
 */
export const isNonProseTechnicalString = memoize(isNonProseTechnicalStringImpl);

// ---------------------------------------------------------------------------
// Title Case
// ---------------------------------------------------------------------------

/**
 * Canonical casing for acronyms, tech terms and brand names.
 * Keyed by lowercased word (without leading `&`/`&&` mnemonic prefix).
 */
const CANONICAL_TERMS: ReadonlyMap<string, string> = new Map<string, string>([
	// Brand & products
	['o code', 'O Code'],
	['github', 'GitHub'],
	['gitlab', 'GitLab'],
	['openvsx', 'OpenVSX'],
	['supabase', 'Supabase'],
	['electron', 'Electron'],
	['chromium', 'Chromium'],
	['appimage', 'AppImage'],
	['git', 'Git'],
	['javascript', 'JavaScript'],
	['typescript', 'TypeScript'],
	['macos', 'macOS'],
	['ios', 'iOS'],
	['node.js', 'Node.js'],
	['node', 'Node'],
	['vite', 'Vite'],
	['powershell', 'PowerShell'],
	['intellisense', 'IntelliSense'],
	// CLI tools with canonical lowercase names
	['npm', 'npm'],
	['pnpm', 'pnpm'],
	['yarn', 'yarn'],
	['npx', 'npx'],
	['esbuild', 'esbuild'],
	['x64', 'x64'],
	['arm64', 'arm64'],
	['x86', 'x86'],
	['ia32', 'ia32'],
	['v8', 'V8'],
	// Data formats & tech acronyms
	['json', 'JSON'],
	['jsonc', 'JSONC'],
	['yaml', 'YAML'],
	['toml', 'TOML'],
	['html', 'HTML'],
	['css', 'CSS'],
	['scss', 'SCSS'],
	['svg', 'SVG'],
	['png', 'PNG'],
	['jpg', 'JPG'],
	['jpeg', 'JPEG'],
	['gif', 'GIF'],
	['bmp', 'BMP'],
	['ico', 'ICO'],
	['api', 'API'],
	['apis', 'APIs'],
	['cli', 'CLI'],
	['ui', 'UI'],
	['ux', 'UX'],
	['url', 'URL'],
	['urls', 'URLs'],
	['uri', 'URI'],
	['uris', 'URIs'],
	['http', 'HTTP'],
	['https', 'HTTPS'],
	['ssh', 'SSH'],
	['wsl', 'WSL'],
	['wsl2', 'WSL2'],
	['mcp', 'MCP'],
	['ai', 'AI'],
	['llm', 'LLM'],
	['zdr', 'ZDR'],
	['utf', 'UTF'],
	['utf-8', 'UTF-8'],
	['utf-16', 'UTF-16'],
	['utf-32', 'UTF-32'],
	['utf8', 'UTF-8'],
	['utf16', 'UTF-16'],
	['utf32', 'UTF-32'],
	['crlf', 'CRLF'],
	['lf', 'LF'],
	['ascii', 'ASCII'],
	['rgb', 'RGB'],
	['hex', 'HEX'],
	['cpu', 'CPU'],
	['gpu', 'GPU'],
	['ram', 'RAM'],
	['dom', 'DOM'],
	['ipc', 'IPC'],
	['lsp', 'LSP'],
	['dap', 'DAP'],
	['sdk', 'SDK'],
	['ide', 'IDE'],
	['os', 'OS'],
	['id', 'ID'],
	['ids', 'IDs'],
	['uuid', 'UUID'],
	['jwt', 'JWT'],
	['tls', 'TLS'],
	['ssl', 'SSL'],
	['dns', 'DNS'],
	['ip', 'IP'],
	['vpn', 'VPN'],
	['pr', 'PR'],
	['prs', 'PRs'],
	['ci', 'CI'],
	['cd', 'CD'],
	['db', 'DB'],
	['sql', 'SQL'],
	['nosql', 'NoSQL'],
	['orm', 'ORM'],
	['xml', 'XML'],
	['pdf', 'PDF'],
	['csv', 'CSV'],
	['vsix', 'VSIX'],
	['md', 'MD'],
	['ts', 'TS'],
	['js', 'JS'],
	['py', 'PY'],
	['wasm', 'WASM'],
	['sso', 'SSO'],
	['saml', 'SAML'],
	['mfa', 'MFA'],
	['cors', 'CORS'],
	['xss', 'XSS'],
	['csrf', 'CSRF'],
	['ok', 'OK'],
	['todo', 'TODO'],
	['oauth', 'OAuth'],
	['php', 'PHP'],
	['hlsl', 'HLSL'],
	['ghe', 'GHE'],
	['msal', 'MSAL'],
	['bem', 'BEM'],
	['readme', 'README'],
	['jsonl', 'JSONL'],
	['byok', 'BYOK'],
	['ttl', 'TTL'],
	['nes', 'NES'],
	['scm', 'SCM'],
	['head', 'HEAD'],
	['iso', 'ISO'],
	['ipynb', 'IPYNB'],
	['jsconfig', 'jsconfig'],
	['tsconfig', 'tsconfig'],
]);

/**
 * Conjunctions (bağlaçlar), prepositions (ilgeçler) and articles that stay
 * lowercase unless they are the first word, the last word, or immediately
 * follow `:`, `—`, `–`, `/`, `(` or `[`.
 */
const LOWERCASE_WORDS: ReadonlySet<string> = new Set<string>([
	// English articles (standard Title Case convention)
	'a', 'an', 'the',
	// English conjunctions
	'and', 'but', 'for', 'nor', 'or', 'so', 'yet', 'as', 'if', 'vs', 'v',
	// English prepositions
	'about', 'above', 'across', 'after', 'against', 'along', 'amid', 'among', 'around',
	'at', 'before', 'behind', 'below', 'beneath', 'beside', 'between', 'beyond', 'by',
	'down', 'during', 'except', 'for', 'from', 'in', 'inside', 'into', 'like', 'near',
	'of', 'off', 'on', 'onto', 'out', 'outside', 'over', 'past', 'per', 'regarding',
	'since', 'through', 'throughout', 'till', 'to', 'toward', 'towards', 'under',
	'underneath', 'until', 'up', 'upon', 'via', 'with', 'within', 'without',
	// Turkish conjunctions
	've', 'veya', 'ya', 'yahut', 'veyahut', 'ile', 'de', 'da', 'ki', 'ama', 'fakat',
	'lakin', 'ancak', 'oysa', 'halbuki', 'çünkü', 'zira', 'hem', 'ne',
	// Turkish postpositions / prepositions
	'için', 'gibi', 'kadar', 'göre', 'karşı', 'üzere', 'beri', 'doğru', 'önce', 'sonra',
	'rağmen', 'karşın', 'dolayı', 'ötürü', 'ait', 'dair', 'dek', 'değin', 'başka', 'gayri',
]);

const TURKISH_HINT_RE = /[\u00e7\u011f\u0131\u0130\u00f6\u015f\u00fc\u00c7\u011e\u00d6\u015e\u00dc]/;
const TURKISH_ONLY_WORD_RE = /(?:^|\s)(?:i\u00e7in|ile|ve|veya|yahut|veyahut|gibi|kadar|g\u00f6re|kar\u015f\u0131|\u00fczere|ra\u011fmen|kar\u015f\u0131n|dolay\u0131|\u00f6t\u00fcr\u00fc|dair|de\u011fin|gayri|fakat|lakin|ancak|oysa|halbuki|\u00e7\u00fcnk\u00fc|zira|hem)(?=\s|$|[,.!?;:])/i;

function isTurkishContext(text: string): boolean {
	return TURKISH_HINT_RE.test(text) || TURKISH_ONLY_WORD_RE.test(text);
}

function lowerChar(ch: string, turkish: boolean): string {
	if (!turkish) {
		return ch.toLowerCase();
	}
	return ch.toLocaleLowerCase('tr-TR');
}

function upperChar(ch: string, turkish: boolean): string {
	if (!turkish) {
		return ch.toUpperCase();
	}
	return ch.toLocaleUpperCase('tr-TR');
}

function isLetterChar(ch: string): boolean {
	return /\p{L}/u.test(ch);
}

function isDigitChar(ch: string): boolean {
	return /\p{N}/u.test(ch);
}

/**
 * Applies capitalization to `word` while preserving mnemonic `&` / `&&` markers
 * and never capitalizing after apostrophes (so "don't" -> "Don't", not "Don'T").
 */
function applyWordCase(word: string, capitalizeFirst: boolean, turkish: boolean): string {
	const chars = Array.from(word);
	let result = '';
	let seenFirstLetter = false;
	for (const ch of chars) {
		if (ch === '&') {
			result += ch;
			continue;
		}
		if (!seenFirstLetter && isLetterChar(ch)) {
			seenFirstLetter = true;
			result += capitalizeFirst ? upperChar(ch, turkish) : lowerChar(ch, turkish);
		} else {
			result += lowerChar(ch, turkish);
		}
	}
	return result;
}

function applyAllLower(word: string, turkish: boolean): string {
	let result = '';
	for (const ch of Array.from(word)) {
		result += ch === '&' ? ch : lowerChar(ch, turkish);
	}
	return result;
}

function isMixedCaseIntentional(word: string): boolean {
	// Strip mnemonic markers and non-letter characters for the check.
	const letters = Array.from(word).filter(ch => ch !== '&' && isLetterChar(ch));
	if (letters.length === 0) {
		return false;
	}
	const hasUpper = letters.some(ch => ch !== ch.toLowerCase());
	const hasLower = letters.some(ch => ch === ch.toLowerCase() && ch !== ch.toUpperCase());
	if (!hasUpper || !hasLower) {
		return false;
	}
	// Single initial capital followed only by lowercase (e.g. "Open", "File") is
	// ordinary title case, not intentional mixed casing.
	let firstUpperIndex = -1;
	for (let i = 0; i < letters.length; i++) {
		const ch = letters[i];
		const isUpper = ch !== ch.toLowerCase();
		if (isUpper) {
			if (firstUpperIndex === -1) {
				firstUpperIndex = i;
			} else if (i > 0) {
				return true; // uppercase after the initial capital (GitHub, IDs, JavaScript)
			}
		}
	}
	// Lowercase initial followed by uppercase (iPhone, eBPF, macOS)
	if (firstUpperIndex > 0) {
		return true;
	}
	return false;
}

function stripPossessive(word: string): { base: string; suffix: string } | undefined {
	const match = /^(.+?)(['\u2019][sS])$/.exec(word);
	if (match) {
		return { base: match[1], suffix: match[2] };
	}
	return undefined;
}

function caseSingleWord(raw: string, isFirstWord: boolean, isLastWord: boolean, forceCapAfterPunct: boolean, turkish: boolean, preserveAllCaps: boolean): string {
	// Separate leading mnemonic prefix (& / &&)
	let prefix = '';
	let rest = raw;
	if (rest.startsWith('&&') && rest.length > 2) {
		prefix = '&&';
		rest = rest.slice(2);
	} else if (rest.startsWith('&') && rest.length > 1) {
		prefix = '&';
		rest = rest.slice(1);
	}

	if (!rest) {
		return raw;
	}

	// Check possessive suffix + canonical term (GitHub's, JSON's, API's)
	const possessive = stripPossessive(rest);
	const lookupPart = possessive ? possessive.base : rest;
	const lookupLower = lookupPart.toLowerCase();

	const canonical = CANONICAL_TERMS.get(lookupLower);
	if (canonical) {
		if (possessive) {
			const suffix = possessive.suffix;
			return prefix + canonical + (suffix.toLowerCase() === suffix ? suffix : suffix.toLowerCase());
		}
		return prefix + canonical;
	}

	// Hyphenated compounds: check canonical whole first, then case every segment
	// (Side-By-Side, Read-Only, Auto-Save, UTF-8, 64-Bit)
	if (lookupPart.includes('-')) {
		const segments = lookupPart.split('-');
		const casedSegments = segments.map(seg => {
			if (!seg) {
				return seg;
			}
			const segCanonical = CANONICAL_TERMS.get(seg.toLowerCase());
			if (segCanonical) {
				return segCanonical;
			}
			if (isMixedCaseIntentional(seg)) {
				return seg;
			}
			if (isDigitChar(Array.from(seg)[0])) {
				return seg;
			}
			return applyWordCase(seg, true, turkish);
		});
		return prefix + casedSegments.join('-') + (possessive ? possessive.suffix.toLowerCase() : '');
	}

	// Words starting with a digit keep their original casing (1st, 3rd, 50px)
	// unless matched by a canonical term.
	if (isDigitChar(Array.from(rest)[0])) {
		const canonicalDirect = CANONICAL_TERMS.get(rest.toLowerCase());
		if (canonicalDirect) {
			return prefix + canonicalDirect;
		}
		return raw;
	}

	// Preserve intentional internal camelCase / acronym plurals (iPhone, eBPF,
	// OAuth, IDs, URLs, APIs, macOS, JavaScript, GitHub, PowerShell, OpenVSX)
	if (isMixedCaseIntentional(rest)) {
		return raw;
	}

	// Pure uppercase acronyms in the canonical map were handled above; unknown
	// all-caps regular words (e.g. "OPEN") fall through to title casing.

	// Contractions (don't, isn't, can't, you're, o'clock): capitalize the first
	// letter and lowercase the rest, never capitalizing after an apostrophe.
	if (/['\u2019]/.test(rest)) {
		return prefix + applyWordCase(rest, true, turkish);
	}

	const lower = turkish ? rest.toLocaleLowerCase('tr-TR') : rest.toLowerCase();
	const isPrepOrConj = LOWERCASE_WORDS.has(lower);
	if (isPrepOrConj) {
		if (isFirstWord || isLastWord || forceCapAfterPunct) {
			return prefix + applyWordCase(rest, true, turkish);
		}
		return prefix + applyAllLower(rest, turkish);
	}

	// Normal word: preserve intentional ALL_CAPS acronyms/initialisms (US, LESS,
	// PHP, HLSL, README, IE7) while title-casing regular words. Do not preserve
	// ALL_CAPS when the entire input is uppercase (shouted titles like "OPEN FILE").
	const letters = Array.from(rest).filter(ch => isLetterChar(ch));
	if (preserveAllCaps && letters.length > 0 && letters.every(ch => ch !== ch.toLowerCase())) {
		return prefix + rest;
	}

	// Normal word: capitalize first letter, lowercase the rest
	return prefix + applyWordCase(rest, true, turkish);
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

type TokenType = 'word' | 'placeholder' | 'codicon' | 'markup' | 'tech' | 'punct' | 'space';

interface IToken {
	readonly type: TokenType;
	readonly raw: string;
}

const RE_CODE_FENCE = /```[\s\S]*?```/y;
const RE_CODE_SPAN = /`[^`\n]*`/y;
const RE_HTML_TAG = /<\/?[A-Za-z][^>]*>/y;
const RE_RUST_ATTRIBUTE = /#!?\[[^\]\n]*\]/y;
const RE_PLACEHOLDER = /\{(?:\d+(?::[^}]+)?|[A-Za-z_][A-Za-z0-9_:.-]*)\}/y;
const RE_TEMPLATE_INTERP = /\$\{[^}]+\}/y;
const RE_PRINTF = /%(?:\d+\$)?[sd]|%%/y;
const RE_CODICON = /\$\([A-Za-z0-9_-]+\)/y;
const RE_URL_SCHEME = /[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s)\]"'<>]*/y;
const RE_KNOWN_SCHEME = /(?:mailto|command|vscode(?:-[a-z-]+)?|untitled|output|git|data):[^\s)\]"'<>]+/y;
const RE_WIN_PATH = /[A-Za-z]:[\\/][^\s)\]"'<>]*/y;
const RE_UNC_PATH = /\\\\[^\s)\]"'<>]+/y;
const RE_REL_PATH = /(?:\.{1,2}[\\/]|~[\\/])[^\s)\]"'<>]*/y;
const RE_UNIX_PATH = /\/(?:[A-Za-z0-9._~@-]+\/)*[A-Za-z0-9._~@-]+/y;
const RE_FILE_PATH_EXT = /[A-Za-z0-9_.~@-]+(?:\/[A-Za-z0-9_.~@-]+)+\.[A-Za-z0-9]+/y;
const RE_MULTI_PATH = /[a-z0-9_.@-]+(?:\/[a-z0-9_.@-]+){2,}/y;
const RE_FLAG = /--[A-Za-z0-9][A-Za-z0-9-]*/y;
const RE_SHORTCUT = /(?:(?:Ctrl|Control|Cmd|Command|CmdOrCtrl|Mod|Alt|Option|Shift|Win|Meta|Super)\+)+(?:[A-Za-z0-9]+|[^\sA-Za-z0-9])/y;
const RE_DOT_IDENT = /[A-Za-z0-9_$@-]+(?:\.[A-Za-z0-9_$@-]+)+/y;
const RE_DOT_FILE = /\.[A-Za-z][A-Za-z0-9_.-]*/y;
const RE_UNDERSCORE_IDENT = /[A-Za-z_$][A-Za-z0-9_$]*(?:_[A-Za-z0-9_$]+)+/y;
const RE_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/y;
const RE_AT_HANDLE = /@[A-Za-z0-9_$-][A-Za-z0-9_$.-]*/y;
const RE_HTML_ENTITY = /&(?:[A-Za-z][A-Za-z0-9]+|#\d+|#x[0-9a-fA-F]+);/y;
const RE_WORD = /(?:&&?(?=[\p{L}\p{N}]))?[\p{L}\p{N}\p{M}]+(?:(?:['\u2019]|&&|-)[\p{L}\p{N}\p{M}]+)*/uy;

function matchSticky(re: RegExp, text: string, index: number): string | undefined {
	re.lastIndex = index;
	const match = re.exec(text);
	return match ? match[0] : undefined;
}

function isPathBoundary(text: string, index: number): boolean {
	if (index === 0) {
		return true;
	}
	const prev = text[index - 1];
	return /[\s(\[{"'`=,;:]/.test(prev);
}

function findGlobCandidateEnd(text: string, start: number): number {
	let i = start;
	while (i < text.length) {
		const ch = text[i];
		if (/[\s)\]"'<>},;]/.test(ch)) {
			break;
		}
		i++;
	}
	return i;
}

function tokenize(text: string): IToken[] {
	const tokens: IToken[] = [];
	let i = 0;

	while (i < text.length) {
		const ch = text[i];

		// Whitespace
		if (/\s/.test(ch)) {
			let j = i + 1;
			while (j < text.length && /\s/.test(text[j])) {
				j++;
			}
			tokens.push({ type: 'space', raw: text.slice(i, j) });
			i = j;
			continue;
		}

		// Code fences / spans
		if (ch === '`') {
			const fence = matchSticky(RE_CODE_FENCE, text, i);
			if (fence) {
				tokens.push({ type: 'tech', raw: fence });
				i += fence.length;
				continue;
			}
			const span = matchSticky(RE_CODE_SPAN, text, i);
			if (span) {
				tokens.push({ type: 'tech', raw: span });
				i += span.length;
				continue;
			}
		}

		// HTML / XML tags
		if (ch === '<') {
			const tag = matchSticky(RE_HTML_TAG, text, i);
			if (tag) {
				tokens.push({ type: 'markup', raw: tag });
				i += tag.length;
				continue;
			}
		}

		// Rust attributes (e.g. #![forbid(unsafe_code)], #[derive(Debug)])
		if (ch === '#') {
			const rustAttribute = matchSticky(RE_RUST_ATTRIBUTE, text, i);
			if (rustAttribute) {
				tokens.push({ type: 'tech', raw: rustAttribute });
				i += rustAttribute.length;
				continue;
			}
		}

		// Placeholders, codicons, template interpolations
		if (ch === '{') {
			const placeholder = matchSticky(RE_PLACEHOLDER, text, i);
			if (placeholder) {
				tokens.push({ type: 'placeholder', raw: placeholder });
				i += placeholder.length;
				continue;
			}
		}
		if (ch === '%') {
			const printf = matchSticky(RE_PRINTF, text, i);
			if (printf) {
				tokens.push({ type: 'placeholder', raw: printf });
				i += printf.length;
				continue;
			}
		}
		if (ch === '$') {
			const codicon = matchSticky(RE_CODICON, text, i);
			if (codicon) {
				tokens.push({ type: 'codicon', raw: codicon });
				i += codicon.length;
				continue;
			}
			const interp = matchSticky(RE_TEMPLATE_INTERP, text, i);
			if (interp) {
				tokens.push({ type: 'placeholder', raw: interp });
				i += interp.length;
				continue;
			}
		}

		const atBoundary = isPathBoundary(text, i);

		// URLs / URI schemes
		if (atBoundary && /[A-Za-z]/.test(ch)) {
			const url = matchSticky(RE_URL_SCHEME, text, i);
			if (url) {
				tokens.push({ type: 'tech', raw: url });
				i += url.length;
				continue;
			}
			const knownScheme = matchSticky(RE_KNOWN_SCHEME, text, i);
			if (knownScheme) {
				tokens.push({ type: 'tech', raw: knownScheme });
				i += knownScheme.length;
				continue;
			}
		}

		// Paths
		if (atBoundary) {
			const winPath = matchSticky(RE_WIN_PATH, text, i);
			if (winPath) {
				tokens.push({ type: 'tech', raw: winPath });
				i += winPath.length;
				continue;
			}
			const uncPath = matchSticky(RE_UNC_PATH, text, i);
			if (uncPath) {
				tokens.push({ type: 'tech', raw: uncPath });
				i += uncPath.length;
				continue;
			}
			const relPath = matchSticky(RE_REL_PATH, text, i);
			if (relPath) {
				tokens.push({ type: 'tech', raw: relPath });
				i += relPath.length;
				continue;
			}
		}
		if (ch === '/' && atBoundary) {
			const unixPath = matchSticky(RE_UNIX_PATH, text, i);
			if (unixPath) {
				tokens.push({ type: 'tech', raw: unixPath });
				i += unixPath.length;
				continue;
			}
		}
		if (ch === '.' && atBoundary) {
			const dotFile = matchSticky(RE_DOT_FILE, text, i);
			if (dotFile) {
				tokens.push({ type: 'tech', raw: dotFile });
				i += dotFile.length;
				continue;
			}
		}
		if (ch === '@' && atBoundary) {
			const handle = matchSticky(RE_AT_HANDLE, text, i);
			if (handle) {
				tokens.push({ type: 'tech', raw: handle });
				i += handle.length;
				continue;
			}
		}
		if (ch === '&') {
			const entity = matchSticky(RE_HTML_ENTITY, text, i);
			if (entity) {
				tokens.push({ type: 'tech', raw: entity });
				i += entity.length;
				continue;
			}
		}
		if (atBoundary && /[A-Za-z0-9._%+-]/.test(ch)) {
			const email = matchSticky(RE_EMAIL, text, i);
			if (email) {
				tokens.push({ type: 'tech', raw: email });
				i += email.length;
				continue;
			}
		}
		if (atBoundary && /[A-Za-z_$]/.test(ch)) {
			const underscoreIdent = matchSticky(RE_UNDERSCORE_IDENT, text, i);
			if (underscoreIdent) {
				tokens.push({ type: 'tech', raw: underscoreIdent });
				i += underscoreIdent.length;
				continue;
			}
		}
		if (atBoundary && /[A-Za-z0-9_.~@-]/.test(ch)) {
			const filePath = matchSticky(RE_FILE_PATH_EXT, text, i);
			if (filePath) {
				tokens.push({ type: 'tech', raw: filePath });
				i += filePath.length;
				continue;
			}
			const multiPath = matchSticky(RE_MULTI_PATH, text, i);
			if (multiPath) {
				tokens.push({ type: 'tech', raw: multiPath });
				i += multiPath.length;
				continue;
			}
			// Globs containing `*` (e.g. **/*.ts, *.json, src/**/*.ts)
			const globEnd = findGlobCandidateEnd(text, i);
			if (globEnd > i) {
				const candidate = text.slice(i, globEnd);
				if (candidate.includes('*') && (candidate.includes('/') || candidate.includes('.'))) {
					tokens.push({ type: 'tech', raw: candidate });
					i = globEnd;
					continue;
				}
			}
		}

		// CLI flags (--vscode-*, --disable-telemetry)
		if (atBoundary && ch === '-') {
			const flag = matchSticky(RE_FLAG, text, i);
			if (flag) {
				tokens.push({ type: 'tech', raw: flag });
				i += flag.length;
				continue;
			}
		}

		// Keyboard shortcut tokens inside labels (Ctrl+Shift+P, Cmd+K, Ctrl+,)
		if (atBoundary) {
			const shortcut = matchSticky(RE_SHORTCUT, text, i);
			if (shortcut) {
				tokens.push({ type: 'tech', raw: shortcut });
				i += shortcut.length;
				continue;
			}
		}

		// Dot/snake/camel identifiers, filenames, versions (package.json, Node.js,
		// editor.fontSize, 1.152.0, v2.0)
		if (atBoundary && /[A-Za-z0-9_$@-]/.test(ch)) {
			const dotIdent = matchSticky(RE_DOT_IDENT, text, i);
			if (dotIdent) {
				tokens.push({ type: 'tech', raw: dotIdent });
				i += dotIdent.length;
				continue;
			}
		}

		// Words (letters/digits with optional & mnemonic prefix, contractions,
		// hyphens and internal && markers)
		const word = matchSticky(RE_WORD, text, i);
		if (word) {
			tokens.push({ type: 'word', raw: word });
			i += word.length;
			continue;
		}

		// Punctuation / symbols (consume full Unicode code point)
		const cp = text.codePointAt(i)!;
		const symbol = String.fromCodePoint(cp);
		tokens.push({ type: 'punct', raw: symbol });
		i += symbol.length;
	}

	return tokens;
}

const FORCE_CAP_PUNCT = new Set([':', '\u2014', '\u2013', '/', '(', '[']);
const OPENING_QUOTES = new Set(['"', '\'', '`', '\u201c', '\u2018']);
const UNIT_SUFFIX_RE = /^(?:ms|s|m|h|d|px|em|rem|vh|vw|kb|mb|gb|tb|hz|khz|mhz|fps)$/;

function isContentSlot(token: IToken): boolean {
	return token.type === 'word' || token.type === 'placeholder' || token.type === 'tech';
}

function hasForceCapPunctBefore(tokens: readonly IToken[], index: number): boolean {
	for (let i = index - 1; i >= 0; i--) {
		const token = tokens[i];
		if (token.type === 'space' || token.type === 'codicon') {
			continue;
		}
		if (token.type === 'punct' && OPENING_QUOTES.has(token.raw)) {
			continue; // look through opening quotes
		}
		if (token.type === 'punct' && FORCE_CAP_PUNCT.has(token.raw)) {
			return true;
		}
		if (token.type === 'word' && /[:\u2014\u2013/(\[]$/.test(token.raw)) {
			return true;
		}
		if (token.type === 'markup') {
			continue;
		}
		return false;
	}
	return false;
}

function toOCodeTitleCaseImpl(text: string): string {
	const branded = normalizeOCodeBrand(text);
	if (!text) {
		return branded;
	}

	// Leading/trailing whitespace indicates a concatenated sentence fragment.
	// Preserve it verbatim (brand-normalized only).
	if (text !== text.trim()) {
		return branded;
	}

	if (isNonProseTechnicalString(branded) || isSentence(branded)) {
		return branded;
	}

	const tokens = tokenize(branded);

	// Find first/last content slots to determine first/last word boundaries.
	let firstContentIndex = -1;
	let lastContentIndex = -1;
	for (let i = 0; i < tokens.length; i++) {
		if (isContentSlot(tokens[i])) {
			if (firstContentIndex === -1) {
				firstContentIndex = i;
			}
			lastContentIndex = i;
		}
	}

	const turkish = isTurkishContext(branded);
	const isAllUpperText = /\p{Lu}/u.test(branded) && !/\p{Ll}/u.test(branded);
	// Preserve ALL_CAPS for acronym/indicator tokens in mixed strings and for
	// standalone single-word uppercase indicators (e.g. "OVR", "LESS"), while
	// still title-casing multi-word shouted strings (e.g. "OPEN FILE").
	const preserveAllCaps = !isAllUpperText || !/\s/.test(branded);
	const out: string[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.type !== 'word') {
			out.push(token.raw);
			continue;
		}
		// Preserve compact unit suffixes attached to placeholders (e.g. "{0}ms", "{0}s")
		// and space-separated measurement units after placeholders (e.g. "{0} ms").
		if (i > 0 && UNIT_SUFFIX_RE.test(token.raw) && token.raw === token.raw.toLowerCase()) {
			const previous = tokens[i - 1];
			if (previous.type === 'placeholder' || (previous.type === 'space' && i > 1 && tokens[i - 2].type === 'placeholder')) {
				out.push(token.raw);
				continue;
			}
		}
		const isFirstWord = i === firstContentIndex;
		const isLastWord = i === lastContentIndex;
		const forceCapAfterPunct = hasForceCapPunctBefore(tokens, i);
		out.push(caseSingleWord(token.raw, isFirstWord, isLastWord, forceCapAfterPunct, turkish, preserveAllCaps));
	}
	return out.join('');
}

/**
 * Applies O Code brand normalization and Title Case to UI text.
 * Sentences, prose, technical strings, conjunctions and prepositions are
 * handled according to the O Code Title Case rules.
 */
export const toOCodeTitleCase = memoize(toOCodeTitleCaseImpl);
