/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code Analysis Modes - zero-dependency, 100% on-device static and log analyzers.
 *
 * Implements four analysis engines:
 *  - Debug Analysis: stack trace/error log correlation plus runtime crash hazards.
 *  - Technical Debt Analysis: cyclomatic complexity, nesting, annotations, lint bypasses, duplication.
 *  - Security Analysis: SAST sinks, hardcoded secrets, weak crypto, TLS bypasses, ZDR telemetry leaks.
 *  - Architecture Analysis: circular imports, high import fan-out, blocking sync calls in async functions.
 *
 * This module is pure TypeScript with no Node or DOM imports so it can run in the
 * browser workbench and be verified directly with a standalone test runner. Nothing
 * ever leaves the user's machine (Strict Zero Data Retention).
 */

import {
	getAnalysisModeTitle,
	type AnalysisSeverity,
	type IAnalysisFileInput,
	type IAnalysisFinding,
	type IAnalysisReport,
	type IAnalysisSummary,
	type OCodeAnalysisMode,
} from '../../../../platform/ocode/common/ocodeAnalysisTypes.js';

const MAX_FINDINGS_PER_REPORT = 500;

const SEVERITY_ORDER: Readonly<Record<AnalysisSeverity, number>> = {
	critical: 0,
	high: 1,
	medium: 2,
	low: 3,
	info: 4,
};

const SEVERITY_PENALTY: Readonly<Record<AnalysisSeverity, number>> = {
	critical: 25,
	high: 12,
	medium: 5,
	low: 1.5,
	info: 0,
};

// Tags are assembled from separated fragments so this file never contains a
// contiguous debt tag that would match itself during workspace analysis.
const ANNOTATION_TAGS = {
	todo: ['TO', 'DO'].join(''),
	fixme: ['FIX', 'ME'].join(''),
	hack: ['HA', 'CK'].join(''),
	review: ['XX', 'X'].join(''),
	workaround: ['WORK', 'AROUND'].join(''),
};

const ANNOTATION_WEIGHTS: Readonly<Record<string, number>> = {
	[ANNOTATION_TAGS.todo]: 20,
	[ANNOTATION_TAGS.fixme]: 45,
	[ANNOTATION_TAGS.hack]: 60,
	[ANNOTATION_TAGS.review]: 15,
	[ANNOTATION_TAGS.workaround]: 30,
};

// Patterns that would otherwise match their own source text are assembled once
// at module load time from separated fragments, keeping this file clean when
// O Code analyzes itself.
const DEBT_ANNOTATION_REGEX = buildDebtAnnotationRegex();
const SUPPRESSION_PATTERNS: readonly ISuppressionPattern[] = buildSuppressionPatterns();
const GITHUB_TOKEN_PATTERNS: readonly RegExp[] = buildGithubTokenPatterns();
const PREMIUM_API_KEY_PATTERNS: readonly RegExp[] = buildPremiumApiKeyPatterns();
const TELEMETRY_ENDPOINT_PATTERNS: readonly RegExp[] = buildTelemetryEndpointPatterns();
const TELEMETRY_SDK_PATTERNS: readonly RegExp[] = buildTelemetrySdkPatterns();
const SQL_QUERY_PATTERN = /\b(?:SELECT\b[\s\S]*?\bFROM\b|INSERT\s+INTO\b|UPDATE\b[\s\S]*?\bSET\b|DELETE\s+FROM\b)/i;
const PRIVATE_KEY_PATTERN = /-----BEGIN\s+(?:[A-Z ]+)?PRIVATE KEY-----/g;
const AWS_ACCESS_KEY_PATTERN = /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g;

interface ISuppressionPattern {
	readonly regex: RegExp;
	readonly label: string;
}

// ----------------------------------------------------------------------------
// Shared source-analysis helpers
// ----------------------------------------------------------------------------

class LineIndex {
	readonly content: string;
	readonly lineStarts: readonly number[];
	readonly lines: readonly string[];

	constructor(content: string) {
		this.content = content;
		const starts: number[] = [0];
		const lines: string[] = [];
		let lineStart = 0;
		for (let i = 0; i < content.length; i++) {
			if (content.charCodeAt(i) === 10) {
				lines.push(stripCarriageReturn(content.slice(lineStart, i)));
				lineStart = i + 1;
				starts.push(lineStart);
			}
		}
		lines.push(stripCarriageReturn(content.slice(lineStart)));
		this.lineStarts = starts;
		this.lines = lines;
	}

	get lineCount(): number {
		return this.lines.length;
	}

	positionAt(offset: number): { line: number; column: number } {
		const clamped = Math.max(0, Math.min(offset, this.content.length));
		let low = 0;
		let high = this.lineStarts.length - 1;
		while (low < high) {
			const mid = (low + high + 1) >> 1;
			if (this.lineStarts[mid] <= clamped) {
				low = mid;
			} else {
				high = mid - 1;
			}
		}
		return { line: low + 1, column: clamped - this.lineStarts[low] + 1 };
	}

	snippetAtLine(line: number, maxLength = 220): string {
		const raw = this.lines[line - 1] ?? '';
		const trimmed = raw.trim();
		return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength - 3)}...` : trimmed;
	}

	clampPosition(line: number, column: number): { line: number; column: number } {
		const safeLine = Math.max(1, Math.min(this.lineCount, Number.isFinite(line) && line >= 1 ? Math.floor(line) : 1));
		const lineLength = (this.lines[safeLine - 1] ?? '').length;
		const safeColumn = Math.max(1, Math.min(lineLength + 1, Number.isFinite(column) && column >= 1 ? Math.floor(column) : 1));
		return { line: safeLine, column: safeColumn };
	}
}

function stripCarriageReturn(line: string): string {
	return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function countLines(content: string): number {
	if (content.length === 0) {
		return 0;
	}
	return content.split(/\r\n|\r|\n/).length;
}

function compareStrings(a: string, b: string): number {
	if (a < b) {
		return -1;
	}
	if (a > b) {
		return 1;
	}
	return 0;
}

function compareFindings(a: IAnalysisFinding, b: IAnalysisFinding): number {
	return (SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
		|| compareStrings(a.filePath, b.filePath)
		|| (a.line - b.line)
		|| (a.column - b.column)
		|| compareStrings(a.ruleId, b.ruleId)
		|| compareStrings(a.id, b.id);
}

function normalizeRelativePath(path: string): string {
	let normalized = path.replace(/\\/g, '/').trim();
	while (normalized.startsWith('./')) {
		normalized = normalized.slice(2);
	}
	while (normalized.startsWith('/')) {
		normalized = normalized.slice(1);
	}
	return normalized;
}

function dirnameOf(path: string): string {
	const normalized = normalizeRelativePath(path);
	const index = normalized.lastIndexOf('/');
	return index === -1 ? '' : normalized.slice(0, index);
}

function basenameOf(path: string): string {
	const normalized = normalizeRelativePath(path);
	const index = normalized.lastIndexOf('/');
	return index === -1 ? normalized : normalized.slice(index + 1);
}

/**
 * Masks comments and/or string literals with whitespace while preserving exact
 * character offsets and line breaks, so regex results map to real positions.
 */
function maskSource(content: string, maskStrings: boolean, maskComments: boolean): string {
	if (!maskStrings && !maskComments) {
		return content;
	}
	const out: string[] = new Array(content.length);
	type State = 'code' | 'line-comment' | 'block-comment' | 'single' | 'double' | 'template';
	let state: State = 'code';
	let escaped = false;

	for (let i = 0; i < content.length; i++) {
		const ch = content[i];
		const next = i + 1 < content.length ? content[i + 1] : '';
		switch (state) {
			case 'code': {
				if (maskComments && ch === '/' && next === '/') {
					state = 'line-comment';
					out[i] = ' ';
				} else if (maskComments && ch === '/' && next === '*') {
					state = 'block-comment';
					out[i] = ' ';
				} else if (ch === '\'') {
					state = 'single';
					out[i] = maskStrings ? ' ' : ch;
				} else if (ch === '"') {
					state = 'double';
					out[i] = maskStrings ? ' ' : ch;
				} else if (ch === '`') {
					state = 'template';
					out[i] = maskStrings ? ' ' : ch;
				} else {
					out[i] = ch;
				}
				break;
			}
			case 'line-comment': {
				if (ch === '\n' || ch === '\r') {
					state = 'code';
					out[i] = ch;
				} else {
					out[i] = maskComments ? ' ' : ch;
				}
				break;
			}
			case 'block-comment': {
				if (ch === '*' && next === '/') {
					out[i] = ' ';
					out[i + 1] = ' ';
					i++;
					state = 'code';
				} else if (ch === '\n' || ch === '\r') {
					out[i] = ch;
				} else {
					out[i] = maskComments ? ' ' : ch;
				}
				break;
			}
			case 'single':
			case 'double':
			case 'template': {
				const quote = state === 'single' ? '\'' : state === 'double' ? '"' : '`';
				if (escaped) {
					escaped = false;
					out[i] = maskStrings && ch !== '\n' && ch !== '\r' ? ' ' : ch;
				} else if (ch === '\\') {
					escaped = true;
					out[i] = maskStrings ? ' ' : ch;
				} else if (ch === quote) {
					state = 'code';
					out[i] = maskStrings ? ' ' : ch;
				} else if ((ch === '\n' || ch === '\r') && state !== 'template') {
					// Unterminated single/double quoted string: recover on newline.
					state = 'code';
					out[i] = ch;
				} else {
					out[i] = maskStrings && ch !== '\n' && ch !== '\r' ? ' ' : ch;
				}
				break;
			}
		}
	}

	return out.join('');
}

function findMatchingBrace(masked: string, openIndex: number): number {
	if (openIndex < 0 || openIndex >= masked.length || masked[openIndex] !== '{') {
		return -1;
	}
	let depth = 0;
	for (let i = openIndex; i < masked.length; i++) {
		const ch = masked[i];
		if (ch === '{') {
			depth++;
		} else if (ch === '}') {
			depth--;
			if (depth === 0) {
				return i;
			}
		}
	}
	return -1;
}

function collectRegexMatches(text: string, regex: RegExp): RegExpExecArray[] {
	const effective = regex.global ? regex : new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
	const matches: RegExpExecArray[] = [];
	effective.lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = effective.exec(text)) !== null) {
		matches.push(match);
		if (match[0].length === 0) {
			effective.lastIndex++;
		}
	}
	return matches;
}

interface IFindingOptions {
	readonly endOffset?: number;
	readonly snippet?: string;
	readonly cwe?: string;
	readonly owasp?: string;
	readonly line?: number;
	readonly column?: number;
}

function createFindingAtOffset(
	ruleId: string,
	title: string,
	message: string,
	severity: AnalysisSeverity,
	file: IAnalysisFileInput,
	index: LineIndex,
	offset: number,
	remediation: string,
	options?: IFindingOptions,
): Omit<IAnalysisFinding, 'id' | 'mode'> {
	const position = index.positionAt(offset);
	const line = options?.line ?? position.line;
	const column = options?.column ?? position.column;
	const endPosition = options?.endOffset !== undefined ? index.positionAt(options.endOffset) : undefined;
	return {
		ruleId,
		title,
		message,
		severity,
		filePath: file.relativePath,
		line,
		column,
		...(endPosition ? {
			endLine: Math.max(line, endPosition.line),
			endColumn: endPosition.line === line ? Math.max(column + 1, endPosition.column) : endPosition.column,
		} : {}),
		snippet: options?.snippet ?? index.snippetAtLine(line),
		remediation,
		...(options?.cwe ? { cwe: options.cwe } : {}),
		...(options?.owasp ? { owasp: options.owasp } : {}),
	};
}

class AnalysisCollector {
	private readonly findings: IAnalysisFinding[] = [];
	private sequence = 0;

	constructor(
		readonly mode: OCodeAnalysisMode,
		readonly files: readonly IAnalysisFileInput[],
	) { }

	add(finding: Omit<IAnalysisFinding, 'id' | 'mode'>): void {
		if (this.findings.length >= MAX_FINDINGS_PER_REPORT) {
			return;
		}
		this.findings.push({
			...finding,
			id: `${this.mode}-${finding.ruleId}-${String(this.sequence++).padStart(4, '0')}`,
			mode: this.mode,
		});
	}

	build(metrics: Record<string, number | string>): IAnalysisReport {
		const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
		const filesWithFindings = new Set<string>();
		for (const finding of this.findings) {
			counts[finding.severity]++;
			filesWithFindings.add(finding.filePath);
		}
		const resolvedSummary: IAnalysisSummary = {
			critical: counts.critical,
			high: counts.high,
			medium: counts.medium,
			low: counts.low,
			info: counts.info,
		};

		let linesScanned = 0;
		for (const file of this.files) {
			linesScanned += countLines(file.content);
		}

		let penalty = 0;
		for (const severity of Object.keys(SEVERITY_PENALTY) as AnalysisSeverity[]) {
			penalty += counts[severity] * SEVERITY_PENALTY[severity];
		}
		const score = Math.max(0, Math.min(100, Math.round(100 - penalty)));
		const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F';
		const sortedFindings = [...this.findings].sort(compareFindings);

		return {
			mode: this.mode,
			generatedAt: new Date().toISOString(),
			filesScanned: this.files.length,
			linesScanned,
			score,
			grade,
			summary: resolvedSummary,
			findings: sortedFindings,
			metrics: {
				totalFindings: sortedFindings.length,
				filesWithFindings: filesWithFindings.size,
				...metrics,
			},
		};
	}
}

// ----------------------------------------------------------------------------
// Debug Analysis: stack trace correlation + runtime crash hazards
// ----------------------------------------------------------------------------

interface IParsedFrame {
	readonly functionName?: string;
	readonly file: string;
	readonly line: number;
	readonly column: number;
	readonly raw: string;
}

interface IParsedErrorLog {
	readonly errorType: string;
	readonly headline: string;
	readonly frames: readonly IParsedFrame[];
	readonly isFatal: boolean;
	readonly isPythonTraceback: boolean;
}

interface IHeadlineCandidate {
	readonly type: string;
	readonly message: string;
}

function parseStackTrace(log: string): { parsed?: IParsedErrorLog; lines: string[] } {
	const normalized = log.replace(/\r\n?/g, '\n');
	const lines = normalized.split('\n');
	const headlines: IHeadlineCandidate[] = [];
	const frames: IParsedFrame[] = [];
	const seenFrames = new Set<string>();
	const isPythonTraceback = normalized.includes('Traceback (most recent call last)');

	const addFrame = (file: string, line: number, column: number, raw: string, functionName?: string): void => {
		const cleanFile = file.trim();
		if (!cleanFile || !Number.isFinite(line) || line < 1) {
			return;
		}
		const key = `${cleanFile}|${line}|${column}|${functionName ?? ''}`;
		if (seenFrames.has(key)) {
			return;
		}
		seenFrames.add(key);
		frames.push({
			...(functionName ? { functionName: functionName.trim() } : {}),
			file: cleanFile,
			line,
			column: Number.isFinite(column) && column > 0 ? column : 1,
			raw,
		});
	};

	for (const rawLine of lines) {
		const trimmed = rawLine.trim();
		if (!trimmed) {
			continue;
		}

		// Error headlines from TypeScript, Rust, Go, GDScript and runtime exceptions.
		const fatalHeadline = /^(?:FATAL(?:\s+ERROR)?|FATAL EXCEPTION|UNCAUGHT(?:\s+[A-Za-z]*Error)?|Segmentation fault|Panic)\b:?\s*(.*)$/i.exec(trimmed);
		if (fatalHeadline) {
			headlines.push({ type: 'Fatal Error', message: fatalHeadline[1].trim() });
		}
		let match = /\berror\s+TS(\d+)\s*:\s*(.+)$/.exec(trimmed);
		if (match) {
			headlines.push({ type: `TypeScript TS${match[1]}`, message: match[2].trim() });
		} else {
			match = /\berror\[(E\d+)\]:\s*(.+)$/.exec(trimmed);
			if (match) {
				headlines.push({ type: `Rust ${match[1]}`, message: match[2].trim() });
			} else if (/^error:\s*(.+)$/.test(trimmed)) {
				headlines.push({ type: 'Compiler Error', message: trimmed.replace(/^error:\s*/, '').trim() });
			} else {
				match = /\bpanic:\s*(.+)$/.exec(trimmed);
				if (match) {
					headlines.push({ type: 'Go Panic', message: match[1].trim() });
				} else {
					match = /\bSCRIPT ERROR:\s*(.+)$/.exec(trimmed);
					if (match) {
						headlines.push({ type: 'GDScript Script Error', message: match[1].trim() });
					} else {
						match = /^([A-Za-z_$][\w$.]*(?:Error|Exception|Panic|Failure))(?:[:\s]+(.*))?$/.exec(trimmed);
						if (match) {
							const rawType = match[1];
							const shortType = rawType.includes('.') ? rawType.slice(rawType.lastIndexOf('.') + 1) : rawType;
							headlines.push({ type: shortType, message: (match[2] ?? '').trim() });
						}
					}
				}
			}
		}

		// Stack frames, tried from most specific to most generic.
		let lineFrames = 0;

		const v8 = /^\s*at\s+(?:async\s+)?(?:new\s+)?(?:([^\s()]+)\s+\()?([^\s()]+?):(\d+)(?::(\d+))?\)?\s*$/.exec(rawLine);
		if (v8) {
			addFrame(v8[2], parseInt(v8[3], 10), v8[4] ? parseInt(v8[4], 10) : 1, rawLine, v8[1]);
			lineFrames++;
		}

		const pythonFile = /\bFile\s+"([^"]+)",\s+line\s+(\d+)(?:,\s+in\s+([^\s]+))?/.exec(rawLine);
		if (pythonFile) {
			addFrame(pythonFile[1], parseInt(pythonFile[2], 10), 1, rawLine, pythonFile[3]);
			lineFrames++;
		}

		if (rawLine.includes('res://')) {
			const gdscript = /(res:\/\/[^\s):]+):(\d+)(?::(\d+))?/.exec(rawLine);
			if (gdscript) {
				addFrame(gdscript[1], parseInt(gdscript[2], 10), gdscript[3] ? parseInt(gdscript[3], 10) : 1, rawLine);
				lineFrames++;
			}
		}

		const rust = /-->\s+([^\s:]+):(\d+):(\d+)/.exec(rawLine);
		if (rust) {
			addFrame(rust[1], parseInt(rust[2], 10), parseInt(rust[3], 10), rawLine);
			lineFrames++;
		}

		const goFrame = /^\s+([^\s:]+\.go):(\d+)(?:\s+\+0x[0-9a-f]+)?\s*$/.exec(rawLine);
		if (goFrame) {
			addFrame(goFrame[1], parseInt(goFrame[2], 10), 1, rawLine);
			lineFrames++;
		}

		const compilerParens = /([^\s():]+\.\w+)\((\d+),(\d+)\)\s*:/.exec(rawLine);
		if (compilerParens) {
			addFrame(compilerParens[1], parseInt(compilerParens[2], 10), parseInt(compilerParens[3], 10), rawLine);
			lineFrames++;
		}

		const compilerDashes = /([^\s():]+\.\w+):(\d+):(\d+)\s+-\s+error\s+TS\d+/.exec(rawLine);
		if (compilerDashes) {
			addFrame(compilerDashes[1], parseInt(compilerDashes[2], 10), parseInt(compilerDashes[3], 10), rawLine);
			lineFrames++;
		}

		if (lineFrames === 0) {
			const parenFrame = /\(([^()\s]+?\.(?:java|cs|kt|kts|ts|tsx|js|jsx|mjs|cjs|py|gd|go|rs|rb|php|cpp|cc|c|h|hpp)):(\d+)(?::(\d+))?\)/.exec(rawLine);
			if (parenFrame) {
				addFrame(parenFrame[1], parseInt(parenFrame[2], 10), parenFrame[3] ? parseInt(parenFrame[3], 10) : 1, rawLine);
				lineFrames++;
			}
		}

		if (lineFrames === 0 && trimmed.startsWith('at ')) {
			const atParen = /\(([^()\s]+?\.\w+):(\d+)(?::(\d+))?\)/.exec(rawLine);
			if (atParen) {
				addFrame(atParen[1], parseInt(atParen[2], 10), atParen[3] ? parseInt(atParen[3], 10) : 1, rawLine);
				lineFrames++;
			}
		}
	}

	if (headlines.length === 0 && frames.length === 0) {
		return { lines };
	}

	const root = headlines[0];
	const errorType = root ? root.type : 'Stack Trace';
	const headline = root
		? (root.message ? `${root.type}: ${root.message}` : root.type)
		: `Stack Trace (${frames.length} frame(s))`;
	const isFatal = /\b(?:fatal|panic|uncaught|segmentation fault|stack overflow|out of memory)\b/i.test(headline)
		|| /\b(?:fatal|panic|uncaught)\b/i.test(normalized);

	return {
		parsed: {
			errorType,
			headline,
			frames,
			isFatal,
			isPythonTraceback,
		},
		lines,
	};
}

function correlateFrameFile(frameFile: string, files: readonly IAnalysisFileInput[]): IAnalysisFileInput | undefined {
	let normalized = frameFile.replace(/\\/g, '/').trim();
	normalized = normalized.replace(/^file:\/\/+/, '').replace(/^res:\/\//, '');
	while (normalized.startsWith('./')) {
		normalized = normalized.slice(2);
	}
	const lowerNormalized = normalized.toLowerCase();

	for (const file of files) {
		const relative = normalizeRelativePath(file.relativePath);
		const lowerRelative = relative.toLowerCase();
		if (lowerNormalized === lowerRelative || lowerNormalized.endsWith(`/${lowerRelative}`) || lowerRelative.endsWith(`/${lowerNormalized}`)) {
			return file;
		}
	}

	const base = basenameOf(normalized).toLowerCase();
	const byBase = files.filter(file => basenameOf(file.relativePath).toLowerCase() === base);
	return byBase.length === 1 ? byBase[0] : undefined;
}

function runDebugHazards(
	collector: AnalysisCollector,
	file: IAnalysisFileInput,
): number {
	const index = new LineIndex(file.content);
	const codeOnly = maskSource(file.content, true, true);
	const seenRuleLines = new Set<string>();
	let hazardCount = 0;

	const addHazard = (
		ruleId: string,
		title: string,
		message: string,
		severity: AnalysisSeverity,
		offset: number,
		remediation: string,
		endOffset?: number,
	): void => {
		const position = index.positionAt(offset);
		const key = `${ruleId}:${position.line}`;
		if (seenRuleLines.has(key)) {
			return;
		}
		seenRuleLines.add(key);
		collector.add(createFindingAtOffset(ruleId, title, message, severity, file, index, offset, remediation, endOffset !== undefined ? { endOffset } : undefined));
		hazardCount++;
	};

	// DBG-001: empty catch blocks and silently swallowed promise rejections.
	for (const match of collectRegexMatches(codeOnly, /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g)) {
		const position = index.positionAt(match.index);
		addHazard(
			'DBG-001',
			'Empty Catch Block',
			`Empty catch block at line ${position.line} silently swallows errors, hiding failures and corrupting control flow.`,
			'high',
			match.index,
			'Handle, log, or rethrow the error instead of swallowing it silently.',
			match.index + match[0].length,
		);
	}
	for (const match of collectRegexMatches(codeOnly, /\.catch\s*\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)?\s*=>\s*\{\s*\}\s*\)/g)) {
		const position = index.positionAt(match.index);
		addHazard(
			'DBG-001',
			'Empty Promise Rejection Handler',
			`Promise .catch() handler at line ${position.line} has an empty body and silently discards rejections.`,
			'high',
			match.index,
			'Handle, log, or rethrow the rejection inside the .catch() handler.',
			match.index + match[0].length,
		);
	}

	// DBG-002: unguarded JSON.parse() outside try/catch.
	const tryBlocks: { start: number; end: number }[] = [];
	for (const match of collectRegexMatches(codeOnly, /\btry\s*\{/g)) {
		const openBrace = codeOnly.indexOf('{', match.index);
		const closeBrace = findMatchingBrace(codeOnly, openBrace);
		if (openBrace !== -1 && closeBrace !== -1) {
			tryBlocks.push({ start: openBrace, end: closeBrace });
		}
	}
	for (const match of collectRegexMatches(codeOnly, /\bJSON\.parse\s*\(/g)) {
		const isGuarded = tryBlocks.some(block => match.index > block.start && match.index < block.end);
		if (!isGuarded) {
			const position = index.positionAt(match.index);
			addHazard(
				'DBG-002',
				'Unguarded JSON.parse()',
				`JSON.parse() at line ${position.line} is not wrapped in a try/catch block; malformed input throws an uncaught SyntaxError.`,
				'medium',
				match.index,
				'Wrap JSON.parse() in try/catch and validate the parsed value before use.',
				match.index + match[0].length,
			);
		}
	}

	// DBG-003: leftover debugger statements.
	const debuggerPattern = new RegExp('(?<![.\\w$])' + ['debug', 'ger'].join('') + '\\b\\s*;?', 'g');
	for (const match of collectRegexMatches(codeOnly, debuggerPattern)) {
		const position = index.positionAt(match.index);
		addHazard(
			'DBG-003',
			'Leftover debugger Statement',
			`A debugger statement remains at line ${position.line} and pauses execution whenever developer tools are attached.`,
			'medium',
			match.index,
			'Remove the debugger statement before committing production code.',
			match.index + match[0].length,
		);
	}

	// DBG-004: uncleared intervals.
	const setIntervalMatches = collectRegexMatches(codeOnly, /\bsetInterval\s*\(/g);
	const hasClearInterval = /\bclearInterval\s*\(/.test(codeOnly);
	if (setIntervalMatches.length > 0 && !hasClearInterval) {
		const first = setIntervalMatches[0];
		const position = index.positionAt(first.index);
		addHazard(
			'DBG-004',
			'Uncleared Interval Timer',
			`setInterval() is started ${setIntervalMatches.length > 1 ? `${setIntervalMatches.length} times ` : ''}at line ${position.line} without any clearInterval() in this file; the timer keeps firing after disposal and leaks resources.`,
			'medium',
			first.index,
			'Store the interval handle and call clearInterval() on dispose or when the work completes.',
			first.index + first[0].length,
		);
	}

	// DBG-005: potentially infinite loops.
	const loopPatterns = [/\bwhile\s*\(\s*(?:true|1)\s*\)/g, /\bfor\s*\(\s*;\s*;\s*\)/g];
	for (const pattern of loopPatterns) {
		for (const match of collectRegexMatches(codeOnly, pattern)) {
			let cursor = match.index + match[0].length;
			while (cursor < codeOnly.length && /\s/.test(codeOnly[cursor])) {
				cursor++;
			}
			let body = '';
			let endOffset = match.index + match[0].length;
			if (codeOnly[cursor] === '{') {
				const close = findMatchingBrace(codeOnly, cursor);
				body = close === -1 ? codeOnly.slice(cursor) : codeOnly.slice(cursor, close + 1);
				endOffset = close === -1 ? codeOnly.length : close + 1;
			} else {
				const semicolon = codeOnly.indexOf(';', cursor);
				const lineEnd = codeOnly.indexOf('\n', cursor);
				const stopCandidates = [semicolon, lineEnd].filter(value => value !== -1);
				const stop = stopCandidates.length > 0 ? Math.min(...stopCandidates) : codeOnly.length;
				body = codeOnly.slice(cursor, stop + 1);
				endOffset = stop + 1;
			}
			if (!/\b(?:break|return|throw|yield)\b/.test(body)) {
				const position = index.positionAt(match.index);
				addHazard(
					'DBG-005',
					'Potential Infinite Loop',
					`Loop at line ${position.line} has no break, return, throw, or yield in its body and may never terminate.`,
					'high',
					match.index,
					'Ensure the loop condition can become false or add an explicit termination check.',
					endOffset,
				);
			}
		}
	}

	// DBG-006: async Promise executor anti-pattern.
	for (const match of collectRegexMatches(codeOnly, /\bnew\s+Promise\s*\(\s*async\b/g)) {
		const position = index.positionAt(match.index);
		addHazard(
			'DBG-006',
			'Async Promise Executor Anti-Pattern',
			`new Promise(async ...) at line ${position.line} swallows rejections thrown by the async executor, causing unhandled rejections or hung promises.`,
			'medium',
			match.index,
			'Remove async from the Promise executor or wrap async work in an async function that returns a Promise.',
			match.index + match[0].length,
		);
	}

	// DBG-007: direct NaN comparisons.
	for (const match of collectRegexMatches(codeOnly, /(?:===|!==|==|!=)\s*NaN\b|\bNaN\s*(?:===|!==|==|!=)/g)) {
		const position = index.positionAt(match.index);
		addHazard(
			'DBG-007',
			'Invalid NaN Comparison',
			`Direct comparison with NaN at line ${position.line} is always false (or true for !==) because NaN is never equal to itself.`,
			'medium',
			match.index,
			'Replace the comparison with Number.isNaN(value) or Object.is(value, NaN).',
			match.index + match[0].length,
		);
	}

	return hazardCount;
}

/**
 * Runs Debug Analysis over workspace files and an optional pasted error log /
 * stack trace. Correlates parsed crash frames with matching workspace files.
 */
export function runDebugAnalysis(files: readonly IAnalysisFileInput[], errorLogInput?: string): IAnalysisReport {
	const collector = new AnalysisCollector('debug', files);
	let rootError = '';
	let stackFrames = 0;
	let correlatedFrames = 0;

	const log = typeof errorLogInput === 'string' ? errorLogInput.trim() : '';
	if (log.length > 0) {
		const { parsed, lines } = parseStackTrace(log);
		if (parsed) {
			rootError = parsed.headline;
			stackFrames = parsed.frames.length;
			const orderedFrames = parsed.isPythonTraceback ? [...parsed.frames].reverse() : parsed.frames;

			let correlatedFrame: IParsedFrame | undefined;
			let correlatedFile: IAnalysisFileInput | undefined;
			for (const frame of orderedFrames) {
				const match = correlateFrameFile(frame.file, files);
				if (match) {
					correlatedFrame = frame;
					correlatedFile = match;
					break;
				}
			}
			correlatedFrames = orderedFrames.filter(frame => correlateFrameFile(frame.file, files) !== undefined).length;
			const severity: AnalysisSeverity = parsed.isFatal ? 'critical' : 'high';

			if (correlatedFrame && correlatedFile) {
				const index = new LineIndex(correlatedFile.content);
				const position = index.clampPosition(correlatedFrame.line, correlatedFrame.column);
				const frameDescription = correlatedFrame.functionName
					? `${correlatedFile.relativePath}:${position.line}:${position.column} in ${correlatedFrame.functionName}()`
					: `${correlatedFile.relativePath}:${position.line}:${position.column}`;
				collector.add({
					ruleId: 'DBG-000',
					title: `Correlated Crash Frame: ${parsed.errorType}`,
					message: `Root error "${parsed.headline}" correlates with ${frameDescription}. Parsed ${stackFrames} stack frame(s); ${correlatedFrames} matched workspace files.`,
					severity,
					filePath: correlatedFile.relativePath,
					line: position.line,
					column: position.column,
					snippet: index.snippetAtLine(position.line),
					remediation: `Inspect ${correlatedFile.relativePath}:${position.line}:${position.column} with the provided stack trace, reproduce the failure, and add a regression test guarding this path.`,
				});
			} else {
				const top = orderedFrames[0];
				const rawPath = top ? top.file.replace(/^file:\/\/+/, '').replace(/^res:\/\//, '') : 'error.log';
				const topDescription = top
					? `${top.functionName ? `${top.functionName} (${rawPath}:${top.line}:${top.column})` : `${rawPath}:${top.line}:${top.column}`}`
					: 'no stack frames';
				collector.add({
					ruleId: 'DBG-000',
					title: `Uncorrelated Crash: ${parsed.errorType}`,
					message: `Parsed root error "${parsed.headline}" with ${stackFrames} stack frame(s), but no frame matched a file in the scanned workspace. Top frame: ${topDescription}.`,
					severity,
					filePath: rawPath.length > 0 ? rawPath : 'error.log',
					line: top ? Math.max(1, top.line) : 1,
					column: top ? Math.max(1, top.column) : 1,
					snippet: top ? top.raw.trim().slice(0, 220) : (lines[0] ?? '').trim().slice(0, 220),
					remediation: 'Include the directory containing the referenced stack frame in the workspace or open the file directly from the log.',
				});
			}
		} else {
			const firstLine = lines.find(line => line.trim().length > 0)?.trim().slice(0, 220) ?? log.slice(0, 220);
			rootError = firstLine;
			collector.add({
				ruleId: 'DBG-000',
				title: 'Unrecognized Error Log',
				message: 'The pasted error log did not contain recognizable stack frames or compiler diagnostics.',
				severity: 'info',
				filePath: 'error.log',
				line: 1,
				column: 1,
				snippet: firstLine,
				remediation: 'Paste a Node.js, Python, GDScript, Go, Rust, Java, or TypeScript stack trace for automatic frame correlation.',
			});
		}
	}

	let crashHazards = 0;
	for (const file of files) {
		crashHazards += runDebugHazards(collector, file);
	}

	return collector.build({
		rootError: rootError || 'none',
		stackFrames,
		correlatedFrames,
		crashHazards,
	});
}

// ----------------------------------------------------------------------------
// Technical Debt Analysis
// ----------------------------------------------------------------------------

const COMPLEXITY_THRESHOLD = 18;
const OVERSIZED_FILE_LINES = 500;
const DEEP_NESTING_THRESHOLD = 5;
const DUPLICATE_WINDOW_LINES = 6;
const DUPLICATE_MIN_CONTENT = 60;
const DUPLICATE_MIN_NON_TRIVIAL = 4;
const DUPLICATE_MAX_LINES_PER_FILE = 2000;
const DUPLICATE_MAX_STORED_WINDOWS = 60000;

interface IFunctionComplexity {
	readonly name: string;
	readonly offset: number;
	readonly endOffset: number;
	readonly complexity: number;
}

function buildDebtAnnotationRegex(): RegExp {
	return new RegExp(`\\b(${Object.values(ANNOTATION_TAGS).join('|')})\\b`, 'g');
}

function computeIndentWidth(whitespace: string): number {
	let width = 0;
	for (const ch of whitespace) {
		if (ch === '\t') {
			width += 4;
		} else if (ch === ' ') {
			width += 1;
		}
	}
	return width;
}

function computeCyclomaticComplexity(bodyMasked: string, indentationStyle: boolean): number {
	let complexity = 1;
	const keywordPattern = indentationStyle
		? /\b(?:if|elif|for|while|case|catch|except|and|or)\b/g
		: /\b(?:if|elif|for|while|case|catch|except)\b/g;
	const keywordMatches = bodyMasked.match(keywordPattern);
	if (keywordMatches) {
		complexity += keywordMatches.length;
	}
	const logicalMatches = bodyMasked.match(/&&|\|\|/g);
	if (logicalMatches) {
		complexity += logicalMatches.length;
	}
	for (let i = 0; i < bodyMasked.length; i++) {
		if (bodyMasked[i] !== '?') {
			continue;
		}
		const prev = i > 0 ? bodyMasked[i - 1] : '';
		const next = i + 1 < bodyMasked.length ? bodyMasked[i + 1] : '';
		if (prev !== '?' && prev !== '.' && next !== '?' && next !== '.' && next !== ':') {
			complexity++;
		}
	}
	return complexity;
}

const RESERVED_METHOD_NAMES = new Set([
	'if', 'for', 'while', 'switch', 'catch', 'function', 'else', 'do', 'try', 'with',
	'return', 'new', 'throw', 'typeof', 'instanceof', 'delete', 'void', 'await', 'yield',
	'class', 'import', 'export', 'const', 'let', 'var', 'case', 'default', 'break', 'continue',
	'finally', 'super', 'this', 'constructor',
]);

function extractFunctionComplexities(content: string, index: LineIndex, codeOnly: string): IFunctionComplexity[] {
	const candidates: IFunctionComplexity[] = [];

	const functionPattern = /\b(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::\s*[^{;\n]+)?\{/g;
	for (const match of collectRegexMatches(codeOnly, functionPattern)) {
		const braceOffset = match.index + match[0].lastIndexOf('{');
		const close = findMatchingBrace(codeOnly, braceOffset);
		const endOffset = close === -1 ? codeOnly.length : close + 1;
		const body = codeOnly.slice(braceOffset, endOffset);
		candidates.push({ name: match[1], offset: match.index, endOffset, complexity: computeCyclomaticComplexity(body, false) });
	}

	const arrowAssignPattern = /\b(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=>\s*\{/g;
	for (const match of collectRegexMatches(codeOnly, arrowAssignPattern)) {
		const braceOffset = match.index + match[0].lastIndexOf('{');
		const close = findMatchingBrace(codeOnly, braceOffset);
		const endOffset = close === -1 ? codeOnly.length : close + 1;
		const body = codeOnly.slice(braceOffset, endOffset);
		candidates.push({ name: match[1], offset: match.index, endOffset, complexity: computeCyclomaticComplexity(body, false) });
	}

	const methodPattern = /^[ \t]*(?:(?:public|private|protected|static|async|override|readonly|export|default|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::\s*[^{;\n]+)?\s*\{/gm;
	for (const match of collectRegexMatches(codeOnly, methodPattern)) {
		const name = match[1];
		if (RESERVED_METHOD_NAMES.has(name)) {
			continue;
		}
		const braceOffset = match.index + match[0].lastIndexOf('{');
		const close = findMatchingBrace(codeOnly, braceOffset);
		const endOffset = close === -1 ? codeOnly.length : close + 1;
		const body = codeOnly.slice(braceOffset, endOffset);
		candidates.push({ name, offset: match.index, endOffset, complexity: computeCyclomaticComplexity(body, false) });
	}

	// Python and GDScript indentation-based definitions.
	const defRegex = /^([ \t]*)(?:static\s+)?(?:async\s+)?(?:def|func)\s+([A-Za-z_$][\w$]*)\s*\(/;
	for (let i = 0; i < index.lines.length; i++) {
		const match = defRegex.exec(index.lines[i]);
		if (!match) {
			continue;
		}
		const baseIndent = computeIndentWidth(match[1]);
		let endLine = i;
		let scan = i + 1;
		while (scan < index.lines.length) {
			const line = index.lines[scan];
			const trimmed = line.trim();
			if (trimmed.length === 0 || trimmed.startsWith('#')) {
				scan++;
				continue;
			}
			const indent = computeIndentWidth(line.slice(0, line.length - line.trimStart().length));
			if (indent <= baseIndent) {
				break;
			}
			endLine = scan;
			scan++;
		}
		const startOffset = index.lineStarts[i] ?? 0;
		const endOffset = endLine + 1 < index.lineStarts.length ? index.lineStarts[endLine + 1] : content.length;
		const bodyMasked = maskSource(content.slice(startOffset, endOffset), true, true);
		candidates.push({
			name: match[2],
			offset: startOffset,
			endOffset,
			complexity: computeCyclomaticComplexity(bodyMasked, true),
		});
	}

	candidates.sort((a, b) => (a.offset - b.offset) || (b.endOffset - a.endOffset));
	const deduped: IFunctionComplexity[] = [];
	for (const candidate of candidates) {
		if (deduped.length > 0 && deduped[deduped.length - 1].offset === candidate.offset) {
			continue;
		}
		deduped.push(candidate);
	}
	return deduped;
}

function findDeepNesting(index: LineIndex, codeOnly: string): { depth: number; offset: number; line: number } {
	let depth = 0;
	let maxBraceDepth = 0;
	let firstBraceViolationOffset = 0;
	for (let i = 0; i < codeOnly.length; i++) {
		const ch = codeOnly[i];
		if (ch === '{') {
			depth++;
			if (depth > maxBraceDepth) {
				maxBraceDepth = depth;
			}
			if (depth > DEEP_NESTING_THRESHOLD && firstBraceViolationOffset === 0) {
				firstBraceViolationOffset = i + 1;
			}
		} else if (ch === '}' && depth > 0) {
			depth--;
		}
	}

	let maxIndentDepth = 0;
	let firstIndentViolationOffset = 0;
	for (let i = 0; i < index.lines.length; i++) {
		const line = index.lines[i];
		const trimmed = line.trim();
		if (
			trimmed.length === 0
			|| trimmed.startsWith('//')
			|| trimmed.startsWith('*')
			|| trimmed.startsWith('/*')
			|| trimmed.startsWith('#')
			|| trimmed.startsWith('}')
			|| trimmed.startsWith(')')
			|| trimmed.startsWith(']')
		) {
			continue;
		}
		const whitespaceLength = line.length - line.trimStart().length;
		const indentDepth = Math.floor(computeIndentWidth(line.slice(0, whitespaceLength)) / 4);
		if (indentDepth > maxIndentDepth) {
			maxIndentDepth = indentDepth;
		}
		if (indentDepth > DEEP_NESTING_THRESHOLD && firstIndentViolationOffset === 0) {
			firstIndentViolationOffset = (index.lineStarts[i] ?? 0) + whitespaceLength + 1;
		}
	}

	if (maxBraceDepth >= maxIndentDepth && maxBraceDepth > DEEP_NESTING_THRESHOLD) {
		const offset = Math.max(0, firstBraceViolationOffset - 1);
		return { depth: maxBraceDepth, offset, line: index.positionAt(offset).line };
	}
	if (maxIndentDepth > DEEP_NESTING_THRESHOLD) {
		const offset = Math.max(0, firstIndentViolationOffset - 1);
		return { depth: maxIndentDepth, offset, line: index.positionAt(offset).line };
	}
	return { depth: Math.max(maxBraceDepth, maxIndentDepth), offset: 0, line: 1 };
}

function buildSuppressionPatterns(): readonly ISuppressionPattern[] {
	return [
		{ regex: /@ts-(?:ignore|nocheck)\b/g, label: 'TypeScript suppression comment' },
		{ regex: new RegExp('\\b' + ['eslint', 'disable'].join('-') + '(?:-next-line|-line)?\\b', 'g'), label: 'ESLint suppression comment' },
	];
}

/**
 * Runs Technical Debt Analysis: cyclomatic complexity, oversized files, deep
 * nesting, debt annotations, type-safety bypasses, and duplicate code blocks.
 */
export function runTechnicalDebtAnalysis(files: readonly IAnalysisFileInput[]): IAnalysisReport {
	const collector = new AnalysisCollector('tech-debt', files);

	const allComplexities: number[] = [];
	let maxComplexity = 0;
	let filesOver500Loc = 0;
	let maxNestingDepth = 0;
	let todoCount = 0;
	let duplicateBlocks = 0;
	let suppressionDirectives = 0;
	let anyUsages = 0;
	let estimatedDebtMinutes = 0;

	const duplicateWindows = new Map<string, { filePath: string; line: number }>();

	for (const file of files) {
		const index = new LineIndex(file.content);
		const codeOnly = maskSource(file.content, true, true);
		const fileKey = normalizeRelativePath(file.relativePath);
		const lineCount = countLines(file.content);

		// DEBT-001: cyclomatic complexity per function.
		const functions = extractFunctionComplexities(file.content, index, codeOnly);
		for (const fn of functions) {
			allComplexities.push(fn.complexity);
			if (fn.complexity > maxComplexity) {
				maxComplexity = fn.complexity;
			}
			if (fn.complexity > COMPLEXITY_THRESHOLD) {
				const severity: AnalysisSeverity = fn.complexity > 30 ? 'high' : 'medium';
				collector.add(createFindingAtOffset(
					'DEBT-001',
					'High Cyclomatic Complexity',
					`Function "${fn.name}" has a cyclomatic complexity of ${fn.complexity} (threshold: ${COMPLEXITY_THRESHOLD}).`,
					severity,
					file,
					index,
					fn.offset,
					'Split the function into smaller helpers, use guard clauses, or replace branching with lookup tables.',
					{ endOffset: fn.endOffset },
				));
				estimatedDebtMinutes += Math.min(180, 30 + (fn.complexity - COMPLEXITY_THRESHOLD) * 5);
			}
		}

		// DEBT-002: oversized source file.
		if (lineCount > OVERSIZED_FILE_LINES) {
			filesOver500Loc++;
			const severity: AnalysisSeverity = lineCount > 1000 ? 'medium' : 'low';
			const line = Math.min(OVERSIZED_FILE_LINES + 1, index.lineCount);
			collector.add(createFindingAtOffset(
				'DEBT-002',
				'Oversized Source File',
				`File has ${lineCount} lines, exceeding the ${OVERSIZED_FILE_LINES}-line maintainability threshold.`,
				severity,
				file,
				index,
				index.lineStarts[line - 1] ?? 0,
				'Split this file into smaller, cohesive modules with clear responsibilities.',
			));
			estimatedDebtMinutes += 45;
		}

		// DEBT-003: deep nesting.
		const nesting = findDeepNesting(index, codeOnly);
		if (nesting.depth > maxNestingDepth) {
			maxNestingDepth = nesting.depth;
		}
		if (nesting.depth > DEEP_NESTING_THRESHOLD) {
			collector.add(createFindingAtOffset(
				'DEBT-003',
				'Deeply Nested Block',
				`Nesting depth reaches ${nesting.depth} levels at line ${nesting.line} (threshold: ${DEEP_NESTING_THRESHOLD}), making control flow hard to follow and test.`,
				nesting.depth > 9 ? 'high' : 'medium',
				file,
				index,
				nesting.offset,
				'Flatten with guard clauses, early returns, or extracted helper functions.',
			));
			estimatedDebtMinutes += 20;
		}

		// DEBT-004: debt annotations.
		for (let lineIdx = 0; lineIdx < index.lines.length; lineIdx++) {
			const line = index.lines[lineIdx];
			const matches = collectRegexMatches(line, DEBT_ANNOTATION_REGEX);
			if (matches.length === 0) {
				continue;
			}
			let lineWeight = 0;
			for (const match of matches) {
				const tag = match[1];
				todoCount++;
				lineWeight += ANNOTATION_WEIGHTS[tag] ?? 20;
				const severity: AnalysisSeverity = tag === ANNOTATION_TAGS.fixme || tag === ANNOTATION_TAGS.hack ? 'medium' : 'low';
				const after = line.slice(match.index + match[0].length).replace(/^[\s:-]+/, '').trim().slice(0, 120);
				const offset = (index.lineStarts[lineIdx] ?? 0) + match.index;
				collector.add(createFindingAtOffset(
					'DEBT-004',
					`${tag} Technical Debt Annotation`,
					`Found ${tag} annotation${after ? `: "${after}"` : ''}.`,
					severity,
					file,
					index,
					offset,
					'Resolve the annotation or link it to a tracked task so it is not forgotten.',
					{ endOffset: offset + match[0].length },
				));
			}
			estimatedDebtMinutes += lineWeight;
		}

		// DEBT-005: type-safety and lint suppressions, excessive any usage.
		for (let lineIdx = 0; lineIdx < index.lines.length; lineIdx++) {
			const line = index.lines[lineIdx];
			for (const pattern of SUPPRESSION_PATTERNS) {
				for (const match of collectRegexMatches(line, pattern.regex)) {
					suppressionDirectives++;
					const offset = (index.lineStarts[lineIdx] ?? 0) + match.index;
					collector.add(createFindingAtOffset(
						'DEBT-005',
						'Lint or Type Suppression Directive',
						`Suppression directive (${match[0]}) hides potential type or lint errors at line ${lineIdx + 1}.`,
						'medium',
						file,
						index,
						offset,
						'Fix the underlying type or lint issue instead of suppressing it; keep suppressions narrow and documented if unavoidable.',
						{ endOffset: offset + match[0].length },
					));
					estimatedDebtMinutes += 15;
				}
			}
		}
		const anyMatches = collectRegexMatches(codeOnly, /:\s*any\b|\bas\s+any\b|<\s*any\s*>/g);
		anyUsages += anyMatches.length;
		if (anyMatches.length >= 5) {
			const first = anyMatches[0];
			collector.add(createFindingAtOffset(
				'DEBT-005',
				'Excessive TypeScript any Usage',
				`File uses "any" ${anyMatches.length} times; excessive any weakens type safety and hides runtime bugs.`,
				anyMatches.length >= 10 ? 'medium' : 'low',
				file,
				index,
				first.index,
				'Replace any with precise interfaces, generics, or unknown with runtime narrowing.',
				{ endOffset: first.index + first[0].length },
			));
			estimatedDebtMinutes += 10;
		}

		// DEBT-006: sliding 6-line normalized duplicate block detection.
		const maxWindowStart = Math.min(index.lines.length - DUPLICATE_WINDOW_LINES, DUPLICATE_MAX_LINES_PER_FILE - DUPLICATE_WINDOW_LINES);
		let windowStart = 0;
		while (windowStart <= maxWindowStart) {
			const normalizedLines: string[] = [];
			let nonTrivialLines = 0;
			let totalLength = 0;
			for (let offset = 0; offset < DUPLICATE_WINDOW_LINES; offset++) {
				const normalized = index.lines[windowStart + offset].trim().replace(/\s+/g, ' ');
				normalizedLines.push(normalized);
				totalLength += normalized.length;
				const compact = normalized.replace(/[{}()[\];,]/g, '').trim();
				if (compact.length >= 3) {
					nonTrivialLines++;
				}
			}
			if (nonTrivialLines < DUPLICATE_MIN_NON_TRIVIAL || totalLength < DUPLICATE_MIN_CONTENT) {
				windowStart++;
				continue;
			}
			if (normalizedLines.some(line => /copyright|licensed under|spdx-license-identifier|all rights reserved/i.test(line))) {
				windowStart++;
				continue;
			}
			const key = normalizedLines.join('\n');
			const previous = duplicateWindows.get(key);
			const currentLine = windowStart + 1;
			if (previous) {
				const overlaps = previous.filePath === fileKey && currentLine < previous.line + DUPLICATE_WINDOW_LINES;
				if (!overlaps) {
					const endLineIndex = windowStart + DUPLICATE_WINDOW_LINES;
					const endOffset = endLineIndex < index.lineStarts.length ? index.lineStarts[endLineIndex] - 1 : file.content.length;
					const snippet = normalizedLines.slice(0, 2).join(' | ').slice(0, 220);
					collector.add(createFindingAtOffset(
						'DEBT-006',
						'Duplicate Code Block',
						`A ${DUPLICATE_WINDOW_LINES}-line normalized block starting at line ${currentLine} duplicates ${previous.filePath}:${previous.line}.`,
						'low',
						file,
						index,
						index.lineStarts[windowStart] ?? 0,
						'Extract the duplicated block into a shared helper or function and reuse it in both places.',
						{ endOffset, snippet },
					));
					duplicateBlocks++;
					estimatedDebtMinutes += 25;
					windowStart += DUPLICATE_WINDOW_LINES;
					continue;
				}
			} else if (duplicateWindows.size < DUPLICATE_MAX_STORED_WINDOWS) {
				duplicateWindows.set(key, { filePath: fileKey, line: currentLine });
			}
			windowStart++;
		}
	}

	let complexitySum = 0;
	for (const value of allComplexities) {
		complexitySum += value;
	}
	const averageComplexity = allComplexities.length > 0 ? Math.round((complexitySum / allComplexities.length) * 10) / 10 : 0;

	return collector.build({
		averageComplexity,
		maxComplexity,
		functionCount: allComplexities.length,
		filesOver500Loc,
		maxNestingDepth,
		todoCount,
		duplicateBlocks,
		estimatedDebtMinutes: Math.round(estimatedDebtMinutes),
		lintBypasses: suppressionDirectives + anyUsages,
		suppressionDirectives,
		anyUsages,
	});
}

// ----------------------------------------------------------------------------
// Security Analysis: SAST sinks, secrets, weak crypto, TLS, ZDR telemetry leaks
// ----------------------------------------------------------------------------

const CREDENTIAL_ASSIGNMENT_PATTERN = /\b(password|passwd|pwd|secret|api[_-]?key|apikey|auth[_-]?token|access[_-]?token|client[_-]?secret|private[_-]?key)\s*[:=]\s*(['"`])([^'"`\n]{6,})\2/gi;

function buildGithubTokenPatterns(): readonly RegExp[] {
	return [
		new RegExp('\\b' + ['gh', 'p_'].join('') + '[A-Za-z0-9]{36,}\\b', 'g'),
		new RegExp('\\b' + ['gh', 'o_'].join('') + '[A-Za-z0-9]{36,}\\b', 'g'),
		new RegExp('\\b' + ['gh', 'u_'].join('') + '[A-Za-z0-9]{36,}\\b', 'g'),
		new RegExp('\\b' + ['gh', 's_'].join('') + '[A-Za-z0-9]{36,}\\b', 'g'),
		new RegExp('\\b' + ['gh', 'r_'].join('') + '[A-Za-z0-9]{36,}\\b', 'g'),
		new RegExp('\\b' + ['github', '_pat_'].join('') + '[A-Za-z0-9_]{22,}\\b', 'g'),
	];
}

function buildPremiumApiKeyPatterns(): readonly RegExp[] {
	return [
		new RegExp('\\b' + ['s', 'k-'].join('') + '[A-Za-z0-9_-]{16,}\\b', 'g'),
		new RegExp('\\b' + ['vc', 'k_'].join('') + '[A-Za-z0-9_-]{16,}\\b', 'g'),
		new RegExp('\\b' + ['s', 'k_live_'].join('') + '[A-Za-z0-9]{16,}\\b', 'g'),
	];
}

function buildTelemetryEndpointPatterns(): readonly RegExp[] {
	return [
		/google-analytics\.com/i,
		/googletagmanager\.com/i,
		/analytics\.google\.com/i,
		/mixpanel\.com/i,
		/segment\.(?:io|com)/i,
		/amplitude\.com/i,
		/hotjar\.com/i,
		/posthog\.com/i,
		/sentry\.io/i,
		/clarity\.msn\.com/i,
		/mobile\.events\.data\.microsoft\.com/i,
		/copilot-telemetry\.githubusercontent\.com/i,
		/dc\.services\.visualstudio\.com/i,
		/applicationinsights\.azure\.com/i,
	];
}

function buildTelemetrySdkPatterns(): readonly RegExp[] {
	return [
		/\bgtag\s*\(/g,
		/\banalytics\.track\s*\(/g,
		/\bmixpanel\.track\s*\(/g,
		/\bposthog\.capture\s*\(/g,
		/@sentry\/(?:browser|node|electron)\b/g,
	];
}

function isPlaceholderSecret(value: string): boolean {
	const lower = value.trim().toLowerCase();
	if (lower.length < 6) {
		return true;
	}
	if (/^(?:<[^>]*>|\[[^\]]*\]|\{[^}]*\}|\*+|x+|\.+|env\[.*|os\.environ.*|process\.env.*|import\.meta\.env.*|deno\.env\..*)/.test(lower)) {
		return true;
	}
	if (lower.includes('${') || lower.includes('{{')) {
		return true;
	}
	if (/(?:example|placeholder|changeme|change_me|your[_-]|dummy|sample|fake|redacted|replace[_-]?me|localhost|127\.0\.0\.1|not[_-]?a[_-]?secret)/.test(lower)) {
		return true;
	}
	return ['null', 'undefined', 'true', 'false', 'none', 'nil', 'test', 'secret', 'password', 'token', 'apikey', 'api_key'].includes(lower);
}

function maskSecret(value: string): string {
	if (value.length <= 6) {
		return '***';
	}
	return `${value.slice(0, 3)}***${value.slice(-2)}`;
}

function redactLine(line: string, secret: string): string {
	return line.split(secret).join('[REDACTED]');
}

function findMatchingParen(masked: string, openIndex: number): number {
	if (openIndex < 0 || openIndex >= masked.length || masked[openIndex] !== '(') {
		return -1;
	}
	let depth = 0;
	for (let i = openIndex; i < masked.length; i++) {
		const ch = masked[i];
		if (ch === '(') {
			depth++;
		} else if (ch === ')') {
			depth--;
			if (depth === 0) {
				return i;
			}
		}
	}
	return -1;
}

interface ISqlDetection {
	readonly offset: number;
	readonly kind: 'template' | 'concatenation';
}

function findSqlInjectionSites(noComments: string, index: LineIndex): ISqlDetection[] {
	const sites: ISqlDetection[] = [];

	// Template literals with interpolation and SQL keywords (including multi-line templates).
	let cursor = 0;
	while (cursor < noComments.length) {
		if (noComments[cursor] !== '`') {
			cursor++;
			continue;
		}
		let end = cursor + 1;
		let escaped = false;
		let closed = false;
		while (end < noComments.length) {
			const ch = noComments[end];
			if (escaped) {
				escaped = false;
				end++;
				continue;
			}
			if (ch === '\\') {
				escaped = true;
				end++;
				continue;
			}
			if (ch === '`') {
				closed = true;
				break;
			}
			end++;
		}
		if (!closed) {
			break;
		}
		const content = noComments.slice(cursor + 1, end);
		if (content.includes('${') && SQL_QUERY_PATTERN.test(content)) {
			sites.push({ offset: cursor, kind: 'template' });
		}
		cursor = end + 1;
	}

	// String concatenation on a single line: quote + plus adjacent.
	for (let lineIdx = 0; lineIdx < index.lines.length; lineIdx++) {
		const line = noComments.slice(index.lineStarts[lineIdx] ?? 0, lineIdx + 1 < index.lineStarts.length ? index.lineStarts[lineIdx + 1] : noComments.length);
		if (!SQL_QUERY_PATTERN.test(line)) {
			continue;
		}
		if (!/['"`]\s*\+|\+\s*['"`]/.test(line)) {
			continue;
		}
		const sqlMatch = /\b(?:SELECT|INSERT|UPDATE|DELETE)\b/i.exec(line);
		const offset = (index.lineStarts[lineIdx] ?? 0) + (sqlMatch ? sqlMatch.index : 0);
		sites.push({ offset, kind: 'concatenation' });
	}

	return sites;
}

/**
 * Runs Security Analysis: secrets, injection sinks, XSS, weak crypto, TLS
 * validation bypasses, and Zero Data Retention telemetry leak violations.
 */
export function runSecurityAnalysis(files: readonly IAnalysisFileInput[]): IAnalysisReport {
	const collector = new AnalysisCollector('security', files);

	let secretsDetected = 0;
	let codeInjectionSinks = 0;
	let xssSinks = 0;
	let commandInjectionSinks = 0;
	let sqlInjectionSinks = 0;
	let tlsBypasses = 0;
	let weakCrypto = 0;
	let telemetryViolations = 0;
	const secretFiles = new Set<string>();
	const cweCategories = new Set<string>();

	for (const file of files) {
		const index = new LineIndex(file.content);
		const codeOnly = maskSource(file.content, true, true);
		const noComments = maskSource(file.content, false, true);
		const seenRuleLines = new Set<string>();

		const addSecurityFinding = (
			ruleId: string,
			title: string,
			message: string,
			severity: AnalysisSeverity,
			offset: number,
			remediation: string,
			cwe: string,
			owasp: string,
			extra?: { endOffset?: number; snippet?: string },
		): void => {
			const position = index.positionAt(offset);
			const key = `${ruleId}:${position.line}`;
			if (seenRuleLines.has(key)) {
				return;
			}
			seenRuleLines.add(key);
			cweCategories.add(cwe);
			collector.add(createFindingAtOffset(ruleId, title, message, severity, file, index, offset, remediation, {
				...(extra?.endOffset !== undefined ? { endOffset: extra.endOffset } : {}),
				...(extra?.snippet !== undefined ? { snippet: extra.snippet } : {}),
				cwe,
				owasp,
			}));
		};

		// SEC-001: hardcoded secrets and private keys (scan raw lines, one per line).
		for (let lineIdx = 0; lineIdx < index.lines.length; lineIdx++) {
			const rawLine = index.lines[lineIdx];
			const lineOffset = index.lineStarts[lineIdx] ?? 0;

			const privateKey = collectRegexMatches(rawLine, PRIVATE_KEY_PATTERN)[0];
			if (privateKey) {
				secretsDetected++;
				secretFiles.add(file.relativePath);
				addSecurityFinding(
					'SEC-001',
					'Private Key Material Committed',
					`A private key block (${privateKey[0]}) is embedded in source; anyone with repository access can impersonate or decrypt with it.`,
					'critical',
					lineOffset + privateKey.index,
					'Revoke and rotate this key immediately, purge it from git history, and load keys from a secret manager at runtime.',
					'CWE-798',
					'A07:2021 - Identification and Authentication Failures',
					{ endOffset: lineOffset + privateKey.index + privateKey[0].length, snippet: rawLine.trim().slice(0, 220) },
				);
				continue;
			}

			const awsKey = collectRegexMatches(rawLine, AWS_ACCESS_KEY_PATTERN)[0];
			if (awsKey) {
				secretsDetected++;
				secretFiles.add(file.relativePath);
				addSecurityFinding(
					'SEC-001',
					'Hardcoded AWS Access Key',
					`Hardcoded AWS access key identifier (${maskSecret(awsKey[0])}) detected in source.`,
					'critical',
					lineOffset + awsKey.index,
					'Rotate the AWS key, remove it from source control, and use short-lived credentials or a secret manager.',
					'CWE-798',
					'A07:2021 - Identification and Authentication Failures',
					{ endOffset: lineOffset + awsKey.index + awsKey[0].length, snippet: redactLine(rawLine, awsKey[0]).trim().slice(0, 220) },
				);
				continue;
			}

			let tokenMatch: RegExpExecArray | undefined;
			for (const pattern of [...GITHUB_TOKEN_PATTERNS, ...PREMIUM_API_KEY_PATTERNS]) {
				const found = collectRegexMatches(rawLine, pattern)[0];
				if (found) {
					tokenMatch = found;
					break;
				}
			}
			if (tokenMatch) {
				secretsDetected++;
				secretFiles.add(file.relativePath);
				addSecurityFinding(
					'SEC-001',
					'Hardcoded API Token',
					`Hardcoded API token (${maskSecret(tokenMatch[0])}) detected in source.`,
					'critical',
					lineOffset + tokenMatch.index,
					'Revoke and rotate the token, remove it from source control, and read it from an environment variable or secret manager.',
					'CWE-798',
					'A07:2021 - Identification and Authentication Failures',
					{ endOffset: lineOffset + tokenMatch.index + tokenMatch[0].length, snippet: redactLine(rawLine, tokenMatch[0]).trim().slice(0, 220) },
				);
				continue;
			}

			const credential = collectRegexMatches(rawLine, CREDENTIAL_ASSIGNMENT_PATTERN)[0];
			if (credential) {
				const identifier = credential[1];
				const value = credential[3];
				if (!isPlaceholderSecret(value)) {
					secretsDetected++;
					secretFiles.add(file.relativePath);
					addSecurityFinding(
						'SEC-001',
						'Hardcoded Credential',
						`Hardcoded value assigned to "${identifier}" (${maskSecret(value)}) was found in source; secrets committed to source control can be extracted by anyone with repository access.`,
						'high',
						lineOffset + credential.index,
						'Move the credential to an environment variable or secret manager, rotate it, and purge it from git history.',
						'CWE-798',
						'A07:2021 - Identification and Authentication Failures',
						{ endOffset: lineOffset + credential.index + credential[0].length, snippet: redactLine(rawLine, value).trim().slice(0, 220) },
					);
				}
			}
		}

		// SEC-002: dynamic code execution.
		for (const match of collectRegexMatches(codeOnly, /(?<![.\w$])(?:eval|new\s+Function)\s*\(/g)) {
			const position = index.positionAt(match.index);
			codeInjectionSinks++;
			addSecurityFinding(
				'SEC-002',
				'Dynamic Code Injection (eval)',
				`Dynamic code execution via eval()/new Function() at line ${position.line} executes attacker-controlled strings as code.`,
				'high',
				match.index,
				'Replace dynamic code execution with safe parsing, JSON, or an explicit dispatch table.',
				'CWE-95',
				'A03:2021 - Injection',
				{ endOffset: match.index + match[0].length },
			);
		}

		// SEC-003: DOM XSS sinks.
		for (const match of collectRegexMatches(noComments, /\.(?:innerHTML|outerHTML)\s*(?:\+?=)/g)) {
			const rest = noComments.slice(match.index + match[0].length).trimStart();
			if (/^(?:''|""|``)\s*;?/.test(rest)) {
				continue;
			}
			const position = index.positionAt(match.index);
			xssSinks++;
			addSecurityFinding(
				'SEC-003',
				'DOM XSS Sink',
				`Unsafe DOM sink innerHTML/outerHTML assignment at line ${position.line} can inject untrusted HTML into the page, enabling Cross-Site Scripting (XSS).`,
				'high',
				match.index,
				'Use textContent or safe DOM APIs; if HTML is required, sanitize it with a trusted sanitizer such as DOMPurify.',
				'CWE-79',
				'A03:2021 - Injection',
				{ endOffset: match.index + match[0].length },
			);
		}
		for (const match of collectRegexMatches(codeOnly, /\bdocument\.write(?:ln)?\s*\(/g)) {
			const position = index.positionAt(match.index);
			xssSinks++;
			addSecurityFinding(
				'SEC-003',
				'DOM XSS Sink',
				`document.write() at line ${position.line} writes raw markup into the document and enables Cross-Site Scripting (XSS).`,
				'high',
				match.index,
				'Build DOM nodes explicitly with createElement/textContent instead of document.write().',
				'CWE-79',
				'A03:2021 - Injection',
				{ endOffset: match.index + match[0].length },
			);
		}
		for (const match of collectRegexMatches(codeOnly, /\bdangerouslySet(?:InnerHTML)\b/g)) {
			const position = index.positionAt(match.index);
			xssSinks++;
			addSecurityFinding(
				'SEC-003',
				'DOM XSS Sink',
				`dangerouslySetInnerHTML at line ${position.line} injects raw HTML into the DOM and requires strict sanitization to prevent Cross-Site Scripting (XSS).`,
				'high',
				match.index,
				'Sanitize HTML with a trusted library before using dangerouslySetInnerHTML, or render text nodes instead.',
				'CWE-79',
				'A03:2021 - Injection',
				{ endOffset: match.index + match[0].length },
			);
		}
		for (const match of collectRegexMatches(noComments, /\.insertAdjacentHTML\s*\(/g)) {
			const position = index.positionAt(match.index);
			xssSinks++;
			addSecurityFinding(
				'SEC-003',
				'DOM XSS Sink',
				`insertAdjacentHTML() at line ${position.line} parses untrusted strings as HTML and can enable Cross-Site Scripting (XSS).`,
				'high',
				match.index,
				'Use insertAdjacentText() or element.textContent for untrusted content, or sanitize HTML first.',
				'CWE-79',
				'A03:2021 - Injection',
				{ endOffset: match.index + match[0].length },
			);
		}

		// SEC-004: OS command injection.
		for (const match of collectRegexMatches(noComments, /\b(?:([A-Za-z_$][\w$]*)\.)?(exec|execSync|execFileSync|spawnSync)\s*\(/g)) {
			const objectName = match[1] ?? '';
			if (objectName && !['child_process', 'cp', 'shell', 'childProcess'].includes(objectName)) {
				// Skip unrelated method calls such as RegExp.prototype.exec().
				continue;
			}
			const openParen = match.index + match[0].length - 1;
			const closeParen = findMatchingParen(noComments, openParen);
			const endLimit = closeParen === -1 ? Math.min(noComments.length, openParen + 400) : closeParen + 1;
			const argsText = noComments.slice(openParen + 1, endLimit);
			const interpolated = /\$\{[^}]*\}/.test(argsText);
			const concatenated = /['"`]\s*\+|\+\s*['"`A-Za-z_$]/.test(argsText);
			if (!interpolated && !concatenated) {
				continue;
			}
			const position = index.positionAt(match.index);
			commandInjectionSinks++;
			addSecurityFinding(
				'SEC-004',
				'OS Command Injection',
				`Shell command via ${match[2]}() at line ${position.line} is built with ${interpolated ? 'template interpolation' : 'string concatenation'}, allowing command injection when arguments are attacker-controlled.`,
				'critical',
				match.index,
				'Use execFile() or spawn() with an argument array and never build shell command strings from untrusted input.',
				'CWE-78',
				'A03:2021 - Injection',
				{ endOffset: match.index + match[0].length },
			);
		}

		// SEC-005: SQL injection.
		for (const site of findSqlInjectionSites(noComments, index)) {
			const position = index.positionAt(site.offset);
			sqlInjectionSinks++;
			addSecurityFinding(
				'SEC-005',
				'SQL Injection',
				`SQL query at line ${position.line} is assembled with dynamic ${site.kind === 'template' ? 'template interpolation' : 'string concatenation'}, enabling SQL injection when user input is included.`,
				'critical',
				site.offset,
				'Use parameterized queries / prepared statement placeholders for every user-supplied value.',
				'CWE-89',
				'A03:2021 - Injection',
			);
		}

		// SEC-006: TLS certificate validation disabled.
		for (const match of collectRegexMatches(noComments, /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0['"]?|strictSSL\s*:\s*false/g)) {
			const position = index.positionAt(match.index);
			tlsBypasses++;
			addSecurityFinding(
				'SEC-006',
				'TLS Certificate Validation Disabled',
				`TLS certificate verification is disabled (${match[0].replace(/\s+/g, ' ')}) at line ${position.line}; this permits man-in-the-middle attacks.`,
				'high',
				match.index,
				'Keep certificate verification enabled and configure a trusted CA bundle for private certificates.',
				'CWE-295',
				'A02:2021 - Cryptographic Failures',
				{ endOffset: match.index + match[0].length },
			);
		}

		// SEC-007: weak cryptography.
		for (const match of collectRegexMatches(noComments, /create(?:Hash|Hmac)\s*\(\s*['"`](md5|sha1|md4|ripemd160)['"`]/gi)) {
			const position = index.positionAt(match.index);
			const algorithm = (match[1] ?? 'weak').toLowerCase();
			weakCrypto++;
			addSecurityFinding(
				'SEC-007',
				'Weak Cryptographic Hash',
				`Weak hash algorithm "${algorithm}" is passed to createHash()/createHmac() at line ${position.line}; ${algorithm} is collision-prone and unsuitable for security.`,
				'medium',
				match.index,
				'Use SHA-256 or stronger for integrity checks; use bcrypt, scrypt, or Argon2 for password hashing.',
				'CWE-327',
				'A02:2021 - Cryptographic Failures',
				{ endOffset: match.index + match[0].length },
			);
		}

		// SEC-008: Zero Data Retention / telemetry leak violations.
		for (const pattern of TELEMETRY_ENDPOINT_PATTERNS) {
			for (const match of collectRegexMatches(noComments, pattern)) {
				const position = index.positionAt(match.index);
				telemetryViolations++;
				addSecurityFinding(
					'SEC-008',
					'Zero Data Retention Telemetry Violation',
					`Hardcoded telemetry/analytics endpoint "${match[0]}" detected at line ${position.line}. This violates O Code's Strict Zero Data Retention policy.`,
					'critical',
					match.index,
					'Remove the analytics/telemetry endpoint and SDK; keep diagnostics on-device only.',
					'CWE-359',
					'A04:2021 - Insecure Design',
					{ endOffset: match.index + match[0].length },
				);
			}
		}
		for (const pattern of TELEMETRY_SDK_PATTERNS) {
			for (const match of collectRegexMatches(noComments, pattern)) {
				const position = index.positionAt(match.index);
				telemetryViolations++;
				addSecurityFinding(
					'SEC-008',
					'Zero Data Retention Telemetry Violation',
					`Telemetry/analytics SDK call "${match[0].trim()}" detected at line ${position.line}. This violates O Code's Strict Zero Data Retention policy.`,
					'critical',
					match.index,
					'Remove the analytics/telemetry SDK; keep diagnostics on-device only.',
					'CWE-359',
					'A04:2021 - Insecure Design',
					{ endOffset: match.index + match[0].length },
				);
			}
		}
	}

	return collector.build({
		secretsDetected,
		filesWithSecrets: secretFiles.size,
		codeInjectionSinks,
		xssSinks,
		commandInjectionSinks,
		sqlInjectionSinks,
		tlsBypasses,
		weakCrypto,
		telemetryViolations,
		zdrCompliant: telemetryViolations === 0 ? 'yes' : 'no',
		cweCategories: cweCategories.size,
	});
}

// ----------------------------------------------------------------------------
// Architecture Analysis: circular imports, fan-out, sync calls inside async
// ----------------------------------------------------------------------------

const IMPORT_FAN_OUT_THRESHOLD = 25;

interface IImportReference {
	readonly specifier: string;
	readonly offset: number;
	readonly line: number;
	readonly column: number;
}

interface IAsyncRange {
	readonly name: string;
	readonly start: number;
	readonly end: number;
}

function resolveRelativePath(fromDir: string, specifier: string): string {
	const parts = fromDir ? fromDir.split('/') : [];
	for (const part of specifier.split('/')) {
		if (!part || part === '.') {
			continue;
		}
		if (part === '..') {
			if (parts.length > 0) {
				parts.pop();
			}
		} else {
			parts.push(part);
		}
	}
	return parts.join('/');
}

function extractImportReferences(file: IAnalysisFileInput, index: LineIndex, noComments: string): IImportReference[] {
	const refs: IImportReference[] = [];
	const addRef = (specifier: string, offset: number): void => {
		const position = index.positionAt(offset);
		refs.push({ specifier, offset, line: position.line, column: position.column });
	};

	const staticImportPattern = /^[ \t]*import\s+(?:type\s+)?(?:[^;'"]{0,1000}?\bfrom\s+)?['"]([^'"]+)['"]/gm;
	for (const match of collectRegexMatches(noComments, staticImportPattern)) {
		addRef(match[1], match.index);
	}

	const exportFromPattern = /^[ \t]*export\s+(?:type\s+)?(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/gm;
	for (const match of collectRegexMatches(noComments, exportFromPattern)) {
		addRef(match[1], match.index);
	}

	const dynamicImportPattern = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
	for (const match of collectRegexMatches(noComments, dynamicImportPattern)) {
		addRef(match[1], match.index);
	}

	const requirePattern = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
	for (const match of collectRegexMatches(noComments, requirePattern)) {
		addRef(match[1], match.index);
	}

	const gdscriptPattern = /\b(?:preload|load)\s*\(\s*["'](res:\/\/[^"']+)["']\s*\)/g;
	for (const match of collectRegexMatches(noComments, gdscriptPattern)) {
		addRef(match[1], match.index);
	}

	if (basenameOf(file.relativePath).toLowerCase().endsWith('.py')) {
		const pythonFromPattern = /^([ \t]*)from\s+(\.+)([A-Za-z_][\w.]*)?\s+import\s+(.+)$/;
		const pythonImportPattern = /^([ \t]*)import\s+([A-Za-z_][\w.]*(?:\s+as\s+[A-Za-z_][\w.]*)?(?:\s*,\s*[A-Za-z_][\w.]*(?:\s+as\s+[A-Za-z_][\w.]*)?)*)/;
		for (let lineIdx = 0; lineIdx < index.lines.length; lineIdx++) {
			const line = index.lines[lineIdx];
			const lineOffset = index.lineStarts[lineIdx] ?? 0;
			const fromMatch = pythonFromPattern.exec(line);
			if (fromMatch) {
				const level = fromMatch[2].length;
				const moduleName = fromMatch[3] ?? '';
				const imported = fromMatch[4].replace(/[()]/g, '');
				const prefix = '../'.repeat(Math.max(0, level - 1));
				const makeRelative = (subPath: string): string => prefix ? `${prefix}${subPath}` : `./${subPath}`;
				const atOffset = lineOffset + line.indexOf('from');
				if (moduleName) {
					addRef(makeRelative(moduleName.replace(/\./g, '/')), atOffset);
				} else {
					for (const rawName of imported.split(',')) {
						const name = rawName.trim().split(/\s+as\s+/)[0].trim();
						if (name && name !== '*') {
							addRef(makeRelative(name), atOffset);
						}
					}
				}
				continue;
			}
			const importMatch = pythonImportPattern.exec(line);
			if (importMatch) {
				const atOffset = lineOffset + line.indexOf('import');
				for (const rawName of importMatch[2].split(',')) {
					const name = rawName.trim().split(/\s+as\s+/)[0].trim();
					if (name) {
						addRef(`python:${name}`, atOffset);
					}
				}
			}
		}
	}

	refs.sort((a, b) => (a.offset - b.offset) || compareStrings(a.specifier, b.specifier));
	return refs;
}

function resolveImportTarget(
	fileKey: string,
	rawSpecifier: string,
	byKey: ReadonlyMap<string, string>,
	byLowerKey: ReadonlyMap<string, string>,
): string | undefined {
	const specifier = rawSpecifier.trim();
	if (!specifier || specifier.startsWith('python:')) {
		return undefined;
	}

	const lookup = (candidates: readonly string[]): string | undefined => {
		for (const candidate of candidates) {
			const normalized = normalizeRelativePath(candidate);
			if (!normalized) {
				continue;
			}
			const found = byKey.get(normalized) ?? byLowerKey.get(normalized.toLowerCase());
			if (found) {
				return found;
			}
		}
		return undefined;
	};

	let base: string;
	if (specifier.startsWith('res://')) {
		const stripped = normalizeRelativePath(specifier.slice('res://'.length).split(/[?#]/)[0]);
		const direct = lookup([stripped, `${stripped}.gd`, `${stripped}.tscn`]);
		if (direct) {
			return direct;
		}
		base = resolveRelativePath(dirnameOf(fileKey), stripped);
	} else if (specifier.startsWith('.')) {
		const clean = specifier.split(/[?#]/)[0];
		base = resolveRelativePath(dirnameOf(fileKey), clean);
	} else {
		return undefined;
	}

	const candidates: string[] = [base];
	if (/\.(?:js|jsx|mjs|cjs)$/.test(base)) {
		candidates.push(
			base.replace(/\.jsx?$/, '.tsx'),
			base.replace(/\.jsx?$/, '.ts'),
			base.replace(/\.mjs$/, '.mts'),
			base.replace(/\.cjs$/, '.cts'),
		);
	}
	for (const extension of ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json', '.py', '.gd']) {
		candidates.push(`${base}${extension}`);
	}
	for (const indexFile of ['index.ts', 'index.tsx', 'index.js', 'index.jsx', 'index.mjs', 'index.cjs', '__init__.py']) {
		candidates.push(`${base}/${indexFile}`);
	}
	return lookup(candidates);
}

function findAsyncFunctionRanges(file: IAnalysisFileInput, index: LineIndex, codeOnly: string): IAsyncRange[] {
	const ranges: IAsyncRange[] = [];
	const addBraceRange = (name: string, match: RegExpExecArray): void => {
		const braceOffset = match.index + match[0].lastIndexOf('{');
		if (braceOffset < match.index) {
			return;
		}
		const close = findMatchingBrace(codeOnly, braceOffset);
		ranges.push({ name: name || '<anonymous>', start: match.index, end: close === -1 ? codeOnly.length : close + 1 });
	};

	const asyncFunctionPattern = /\basync\s+function\s*\*?\s*([A-Za-z_$][\w$]*)?\s*\([^)]*\)\s*(?::[^{;\n]+)?\{/g;
	for (const match of collectRegexMatches(codeOnly, asyncFunctionPattern)) {
		addBraceRange(match[1] || '<anonymous>', match);
	}

	const asyncArrowAssignPattern = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=\s*async\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=>\s*\{/g;
	for (const match of collectRegexMatches(codeOnly, asyncArrowAssignPattern)) {
		addBraceRange(match[1], match);
	}

	const asyncMethodPattern = /^[ \t]*(?:(?:public|private|protected|static|override|readonly)\s+)*async\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::[^{;\n]+)?\s*\{/gm;
	for (const match of collectRegexMatches(codeOnly, asyncMethodPattern)) {
		addBraceRange(match[1], match);
	}

	const asyncArrowPattern = /\basync\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=>\s*\{/g;
	for (const match of collectRegexMatches(codeOnly, asyncArrowPattern)) {
		addBraceRange('<anonymous>', match);
	}

	if (basenameOf(file.relativePath).toLowerCase().endsWith('.py')) {
		const pyDefPattern = /^([ \t]*)async\s+def\s+([A-Za-z_$][\w$]*)\s*\(/;
		for (let lineIdx = 0; lineIdx < index.lines.length; lineIdx++) {
			const match = pyDefPattern.exec(index.lines[lineIdx]);
			if (!match) {
				continue;
			}
			const baseIndent = computeIndentWidth(match[1]);
			let endLine = lineIdx;
			let scan = lineIdx + 1;
			while (scan < index.lines.length) {
				const line = index.lines[scan];
				const trimmed = line.trim();
				if (trimmed.length === 0 || trimmed.startsWith('#')) {
					scan++;
					continue;
				}
				const indent = computeIndentWidth(line.slice(0, line.length - line.trimStart().length));
				if (indent <= baseIndent) {
					break;
				}
				endLine = scan;
				scan++;
			}
			const start = index.lineStarts[lineIdx] ?? 0;
			const end = endLine + 1 < index.lineStarts.length ? index.lineStarts[endLine + 1] : file.content.length;
			ranges.push({ name: match[2], start, end });
		}
	}

	return ranges;
}

/**
 * Runs Architecture Analysis: circular imports, high import fan-out, and
 * synchronous blocking calls inside async functions.
 */
export function runArchitectureAnalysis(files: readonly IAnalysisFileInput[]): IAnalysisReport {
	const collector = new AnalysisCollector('architecture', files);

	const byKey = new Map<string, string>();
	const byLowerKey = new Map<string, string>();
	const fileByKey = new Map<string, IAnalysisFileInput>();
	for (const file of files) {
		const key = normalizeRelativePath(file.relativePath);
		if (!key || fileByKey.has(key)) {
			continue;
		}
		fileByKey.set(key, file);
		byKey.set(key, key);
		byLowerKey.set(key.toLowerCase(), key);
	}

	const indexByKey = new Map<string, LineIndex>();
	const adjacency = new Map<string, string[]>();
	const edgeRefs = new Map<string, Map<string, IImportReference>>();
	let importEdges = 0;
	let highFanOutFiles = 0;
	let maxFanOut = 0;

	for (const [key, file] of fileByKey) {
		const index = new LineIndex(file.content);
		const noComments = maskSource(file.content, false, true);
		indexByKey.set(key, index);
		const refs = extractImportReferences(file, index, noComments);

		const uniqueSpecifiers = new Set<string>();
		for (const ref of refs) {
			uniqueSpecifiers.add(ref.specifier);
		}
		const fanOut = uniqueSpecifiers.size;
		if (fanOut > maxFanOut) {
			maxFanOut = fanOut;
		}
		if (fanOut > IMPORT_FAN_OUT_THRESHOLD) {
			highFanOutFiles++;
			const triggerRef = refs[IMPORT_FAN_OUT_THRESHOLD] ?? refs[0];
			collector.add(createFindingAtOffset(
				'ARCH-002',
				'High Import Fan-Out',
				`File imports ${fanOut} distinct modules (threshold: ${IMPORT_FAN_OUT_THRESHOLD}), creating high fan-out and tight coupling.`,
				fanOut > IMPORT_FAN_OUT_THRESHOLD * 2 ? 'high' : 'medium',
				file,
				index,
				triggerRef ? triggerRef.offset : 0,
				'Group dependencies behind a facade or split responsibilities into smaller modules.',
			));
		}

		const targets = new Set<string>();
		const refMap = new Map<string, IImportReference>();
		for (const ref of refs) {
			const target = resolveImportTarget(key, ref.specifier, byKey, byLowerKey);
			if (target && !targets.has(target)) {
				targets.add(target);
				refMap.set(target, ref);
				importEdges++;
			}
		}
		adjacency.set(key, [...targets].sort(compareStrings));
		edgeRefs.set(key, refMap);
	}

	// ARCH-001: circular import cycles via DFS over the local relative import graph.
	const sortedNodes = [...fileByKey.keys()].sort(compareStrings);
	const cycles: string[][] = [];
	const seenCycles = new Set<string>();
	const pathStack: string[] = [];
	const inPath = new Map<string, number>();
	let steps = 0;
	const MAX_STEPS = 200000;
	const MAX_CYCLES = 50;

	const visit = (node: string): void => {
		if (steps++ > MAX_STEPS || cycles.length >= MAX_CYCLES) {
			return;
		}
		inPath.set(node, pathStack.length);
		pathStack.push(node);
		for (const next of adjacency.get(node) ?? []) {
			if (steps++ > MAX_STEPS || cycles.length >= MAX_CYCLES) {
				break;
			}
			const existingIndex = inPath.get(next);
			if (existingIndex !== undefined) {
				const cycle = pathStack.slice(existingIndex);
				let minIndex = 0;
				for (let i = 1; i < cycle.length; i++) {
					if (compareStrings(cycle[i], cycle[minIndex]) < 0) {
						minIndex = i;
					}
				}
				const rotated = cycle.slice(minIndex).concat(cycle.slice(0, minIndex));
				const canonicalKey = rotated.join(' -> ');
				if (!seenCycles.has(canonicalKey)) {
					seenCycles.add(canonicalKey);
					cycles.push(rotated);
				}
			} else {
				visit(next);
			}
		}
		pathStack.pop();
		inPath.delete(node);
	};

	for (const node of sortedNodes) {
		if (cycles.length >= MAX_CYCLES) {
			break;
		}
		visit(node);
	}

	cycles.sort((a, b) => (a.length - b.length) || compareStrings(a.join(' -> '), b.join(' -> ')));
	for (const cycle of cycles) {
		const anchor = cycle[0];
		const anchorFile = fileByKey.get(anchor);
		const anchorIndex = indexByKey.get(anchor);
		if (!anchorFile || !anchorIndex) {
			continue;
		}
		const next = cycle.length > 1 ? cycle[1] : cycle[0];
		const ref = edgeRefs.get(anchor)?.get(next);
		const isSelfImport = cycle.length === 1;
		const message = isSelfImport
			? `Self-import cycle detected: ${anchor} imports itself.`
			: `Circular import cycle detected across ${cycle.length} files: ${cycle.join(' -> ')} -> ${cycle[0]}.`;
		collector.add(createFindingAtOffset(
			'ARCH-001',
			'Circular Import Cycle',
			message,
			cycle.length >= 4 ? 'high' : 'medium',
			anchorFile,
			anchorIndex,
			ref ? ref.offset : 0,
			'Break the cycle by moving shared symbols into a lower-level module or applying dependency inversion.',
		));
	}

	// ARCH-003: synchronous blocking calls inside async functions.
	let blockingCallsInAsync = 0;
	const syncCallPattern = /\b(?:readFileSync|writeFileSync|appendFileSync|execSync|spawnSync|execFileSync|readdirSync|statSync|lstatSync|unlinkSync|mkdirSync|rmSync|existsSync|copyFileSync|renameSync|openSync|realpathSync)\s*\(/g;
	for (const [key, file] of fileByKey) {
		const index = indexByKey.get(key);
		if (!index) {
			continue;
		}
		const codeOnly = maskSource(file.content, true, true);
		const ranges = findAsyncFunctionRanges(file, index, codeOnly);
		if (ranges.length === 0) {
			continue;
		}
		const seenCallOffsets = new Set<number>();
		for (const range of ranges) {
			const rangeText = codeOnly.slice(range.start, range.end);
			for (const match of collectRegexMatches(rangeText, syncCallPattern)) {
				const globalOffset = range.start + match.index;
				if (seenCallOffsets.has(globalOffset)) {
					continue;
				}
				seenCallOffsets.add(globalOffset);
				const callName = match[0].replace(/\s*\($/, '');
				const position = index.positionAt(globalOffset);
				const isProcessExec = /^(?:execSync|spawnSync|execFileSync)$/.test(callName);
				blockingCallsInAsync++;
				collector.add(createFindingAtOffset(
					'ARCH-003',
					'Blocking Sync Call in Async Function',
					`Synchronous ${callName}() is called inside async function "${range.name}" at line ${position.line}; it blocks the event loop and defeats async concurrency.`,
					isProcessExec ? 'high' : 'medium',
					file,
					index,
					globalOffset,
					'Use the promise-based async API (for example fs.promises or async execFile) or move blocking work to a worker thread.',
					{ endOffset: globalOffset + match[0].length },
				));
			}
		}
	}

	return collector.build({
		circularImportCycles: cycles.length,
		importEdges,
		highFanOutFiles,
		maxFanOut,
		blockingCallsInAsync,
	});
}

// ----------------------------------------------------------------------------
// Mode dispatcher and Markdown / Swarm export
// ----------------------------------------------------------------------------

/**
 * Dispatches to the analyzer for the requested analysis mode.
 */
export function runAnalysisByMode(mode: OCodeAnalysisMode, files: readonly IAnalysisFileInput[], errorLogInput?: string): IAnalysisReport {
	switch (mode) {
		case 'debug':
			return runDebugAnalysis(files, errorLogInput);
		case 'tech-debt':
			return runTechnicalDebtAnalysis(files);
		case 'security':
			return runSecurityAnalysis(files);
		case 'architecture':
			return runArchitectureAnalysis(files);
	}
}

function escapeMarkdownTableCell(value: string | number): string {
	return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function escapeInlineCode(value: string): string {
	return value.replace(/`/g, '\'').replace(/\r?\n/g, ' ');
}

/**
 * Formats an analysis report as a clean Markdown document suitable for the
 * Second Brain vault, clipboard export, or a Swarm fix brief.
 */
export function formatReportAsMarkdown(report: IAnalysisReport): string {
	const lines: string[] = [];
	const modeTitle = getAnalysisModeTitle(report.mode, false);

	lines.push(`# O Code ${modeTitle} Report`);
	lines.push('');
	lines.push(`> Generated ${report.generatedAt} | 100% local on-device analysis | Strict Zero Data Retention (no data uploaded)`);
	lines.push('');
	lines.push(`- **Score:** ${report.score}/100`);
	lines.push(`- **Grade:** ${report.grade}`);
	lines.push(`- **Files Scanned:** ${report.filesScanned}`);
	lines.push(`- **Lines Scanned:** ${report.linesScanned}`);
	lines.push('');
	lines.push('## Severity Breakdown');
	lines.push('');
	lines.push('| Severity | Count |');
	lines.push('| --- | --- |');
	lines.push(`| Critical | ${report.summary.critical} |`);
	lines.push(`| High | ${report.summary.high} |`);
	lines.push(`| Medium | ${report.summary.medium} |`);
	lines.push(`| Low | ${report.summary.low} |`);
	lines.push(`| Info | ${report.summary.info} |`);
	lines.push('');

	const metricEntries = Object.entries(report.metrics);
	if (metricEntries.length > 0) {
		lines.push('## Metrics');
		lines.push('');
		lines.push('| Metric | Value |');
		lines.push('| --- | --- |');
		for (const [key, value] of metricEntries) {
			lines.push(`| ${escapeMarkdownTableCell(key)} | ${escapeMarkdownTableCell(value)} |`);
		}
		lines.push('');
	}

	lines.push('## Findings');
	lines.push('');
	if (report.findings.length === 0) {
		lines.push('_No findings detected. No issues were reported for this analysis mode._');
		lines.push('');
	} else {
		for (let i = 0; i < report.findings.length; i++) {
			const finding = report.findings[i];
			lines.push(`### ${i + 1}. [${finding.severity.toUpperCase()}] ${finding.ruleId} - ${finding.title}`);
			lines.push('');
			lines.push(`- **Location:** \`${escapeInlineCode(finding.filePath)}:${finding.line}:${finding.column}\``);
			if (finding.cwe) {
				lines.push(`- **CWE:** ${finding.cwe}`);
			}
			if (finding.owasp) {
				lines.push(`- **OWASP:** ${finding.owasp}`);
			}
			lines.push(`- **Message:** ${finding.message}`);
			lines.push(`- **Remediation:** ${finding.remediation}`);
			if (finding.snippet) {
				lines.push('');
				lines.push('```');
				lines.push(finding.snippet);
				lines.push('```');
			}
			lines.push('');
		}
	}

	lines.push('---');
	lines.push('');
	lines.push('Generated locally by O Code Analysis Modes. Zero source code or findings left this device.');
	lines.push('');
	return lines.join('\n');
}

/**
 * Builds a concise task brief for the Orchestrator-Subagent-Swarm "Fix with
 * Swarm" action, prioritized by severity.
 */
export function buildSwarmFixBrief(report: IAnalysisReport): string {
	const modeTitle = getAnalysisModeTitle(report.mode, false);
	const lines: string[] = [];
	lines.push(`# O Code Swarm Fix Brief - ${modeTitle}`);
	lines.push('');
	lines.push(`Analysis score: ${report.score}/100 (Grade ${report.grade}). Files scanned: ${report.filesScanned}. ` +
		`Findings: ${report.summary.critical} critical, ${report.summary.high} high, ${report.summary.medium} medium, ${report.summary.low} low.`);
	lines.push('');
	lines.push('All analysis ran locally on-device under Strict Zero Data Retention. Apply fixes only to the locations listed below and add regression checks where appropriate.');
	lines.push('');
	if (report.findings.length === 0) {
		lines.push('No findings to fix. Optionally add defensive tests around recently modified modules.');
		lines.push('');
		return lines.join('\n');
	}
	lines.push('## Fix Tasks');
	lines.push('');
	const limit = Math.min(report.findings.length, 25);
	for (let i = 0; i < limit; i++) {
		const finding = report.findings[i];
		lines.push(`${i + 1}. **[${finding.severity.toUpperCase()}] ${finding.ruleId}** at \`${escapeInlineCode(finding.filePath)}:${finding.line}:${finding.column}\` - ${finding.title}`);
		lines.push(`   - Issue: ${finding.message}`);
		lines.push(`   - Fix: ${finding.remediation}`);
	}
	if (report.findings.length > limit) {
		lines.push('');
		lines.push(`(${report.findings.length - limit} additional lower-priority finding(s) were omitted from this brief.)`);
	}
	lines.push('');
	return lines.join('\n');
}
