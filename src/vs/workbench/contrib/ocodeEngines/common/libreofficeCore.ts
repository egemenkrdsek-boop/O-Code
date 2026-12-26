/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code - LibreOffice Document Core (pure TypeScript, zero external dependencies).
 *
 * Pure, local-first office document core implementing:
 *  - OASIS OpenDocument 1.2 Flat XML generators (`.fodt` Writer, `.fods` Calc, `.fodp` Impress)
 *  - RFC 4180 CSV and Markdown exports
 *  - A live Calc formula engine (`SUM`, `AVG` / `AVERAGE`, `MIN`, `MAX`, `COUNT`, `ROUND`,
 *    `ABS`, `IF`, cell references, ranges, arithmetic precedence, cycle detection and errors)
 *  - Flagship O Code Writer, Calc and Impress presets
 *  - A deterministic bilingual (English + Turkish) prompt-to-office generator
 *
 * 100% local with Zero Data Retention. Zero Node-only imports.
 */

import {
	ILibreOfficeDocument,
	ILibreOfficeOfficeBundle,
	ILibreOfficePresentation,
	ILibreOfficeSheetCell,
	ILibreOfficeSlide,
	ILibreOfficeSpreadsheet,
	LibreOfficeAppMode,
} from '../../../../platform/ocode/common/ocodeEnginesTypes.js';

export const OCODE_OFFICE_PALETTE = {
	black: '#000000',
	panel: '#0A0A0A',
	panelRaised: '#111111',
	border: '#1F1F1F',
	borderStrong: '#2A2A2A',
	white: '#FFFFFF',
	offWhite: '#E5E5E5',
	muted: '#A3A3A3',
	crimson: '#FF0000',
} as const;

//#region XML escaping & ODF helpers

/** Escapes XML text and attribute values, stripping characters that are illegal in XML 1.0. */
export function escapeOfficeXml(value: string): string {
	return String(value ?? '')
		.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

const ODF_NAMESPACES = [
	'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"',
	'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"',
	'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"',
	'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"',
	'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"',
	'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"',
	'xmlns:xlink="http://www.w3.org/1999/xlink"',
	'xmlns:dc="http://purl.org/dc/elements/1.1/"',
	'xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"',
	'xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0"',
	'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"',
	'xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0"',
].join(' ');

function odfDocumentOpen(mimetype: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>\n<office:document ${ODF_NAMESPACES} office:version="1.2" office:mimetype="${mimetype}">`;
}

function odfMeta(title: string, creator: string): string {
	return `<office:meta><dc:title>${escapeOfficeXml(title)}</dc:title><dc:creator>${escapeOfficeXml(creator)}</dc:creator><meta:initial-creator>${escapeOfficeXml(creator)}</meta:initial-creator><meta:generator>O Code LibreOffice Document Core</meta:generator></office:meta>`;
}

/** Column letters (`A`, `B`, ... `AA`) for a zero-based column index. */
export function columnIndexToLetters(index: number): string {
	let remaining = Math.max(0, Math.floor(index));
	let letters = '';
	while (true) {
		letters = String.fromCharCode(65 + (remaining % 26)) + letters;
		remaining = Math.floor(remaining / 26) - 1;
		if (remaining < 0) {
			break;
		}
	}
	return letters;
}

/** Converts column letters (`A`, `B`, ... `AA`) to a zero-based column index. */
export function columnLettersToIndex(letters: string): number {
	let index = 0;
	const upper = letters.toUpperCase();
	for (let i = 0; i < upper.length; i++) {
		index = index * 26 + (upper.charCodeAt(i) - 64);
	}
	return index - 1;
}

/** Parses an A1-style reference into 1-based row and column coordinates. */
export function parseCellReference(ref: string): { readonly col: number; readonly row: number; readonly letters: string } | undefined {
	const match = /^([A-Za-z]{1,3})([1-9][0-9]{0,5})$/.exec(ref.trim());
	if (!match) {
		return undefined;
	}
	return {
		col: columnLettersToIndex(match[1]),
		row: parseInt(match[2], 10),
		letters: match[1].toUpperCase(),
	};
}

function normalizeRef(ref: string): string {
	const parsed = parseCellReference(ref);
	return parsed ? `${parsed.letters}${parsed.row}` : ref.trim().toUpperCase();
}

//#endregion

//#region Calc formula tokenizer & OpenFormula converter

type FormulaTokenKind = 'number' | 'string' | 'identifier' | 'op' | 'lparen' | 'rparen' | 'comma' | 'colon';

interface IFormulaToken {
	readonly kind: FormulaTokenKind;
	readonly text: string;
}

function tokenizeFormula(input: string): IFormulaToken[] | undefined {
	const tokens: IFormulaToken[] = [];
	let index = 0;
	const source = input;
	while (index < source.length) {
		const ch = source[index];
		if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
			index++;
			continue;
		}
		if (ch === '"') {
			let text = '';
			index++;
			let closed = false;
			while (index < source.length) {
				const current = source[index];
				if (current === '"') {
					if (source[index + 1] === '"') {
						text += '"';
						index += 2;
						continue;
					}
					index++;
					closed = true;
					break;
				}
				text += current;
				index++;
			}
			if (!closed) {
				return undefined;
			}
			tokens.push({ kind: 'string', text });
			continue;
		}
		if ((ch >= '0' && ch <= '9') || (ch === '.' && source[index + 1] >= '0' && source[index + 1] <= '9')) {
			let end = index;
			while (end < source.length && ((source[end] >= '0' && source[end] <= '9') || source[end] === '.')) {
				end++;
			}
			tokens.push({ kind: 'number', text: source.slice(index, end) });
			index = end;
			continue;
		}
		if (/[A-Za-z_$]/.test(ch)) {
			let end = index + 1;
			while (end < source.length && /[A-Za-z0-9_$.]/.test(source[end])) {
				end++;
			}
			tokens.push({ kind: 'identifier', text: source.slice(index, end) });
			index = end;
			continue;
		}
		const two = source.slice(index, index + 2);
		if (two === '>=' || two === '<=' || two === '!=' || two === '<>') {
			tokens.push({ kind: 'op', text: two });
			index += 2;
			continue;
		}
		if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '=' || ch === '<' || ch === '>' || ch === '&') {
			tokens.push({ kind: 'op', text: ch });
			index++;
			continue;
		}
		if (ch === '(') {
			tokens.push({ kind: 'lparen', text: ch });
			index++;
			continue;
		}
		if (ch === ')') {
			tokens.push({ kind: 'rparen', text: ch });
			index++;
			continue;
		}
		if (ch === ',') {
			tokens.push({ kind: 'comma', text: ch });
			index++;
			continue;
		}
		if (ch === ':') {
			tokens.push({ kind: 'colon', text: ch });
			index++;
			continue;
		}
		return undefined;
	}
	return tokens;
}

/**
 * Converts an A1-style user formula (`=SUM(B2:B5)`) into ODF 1.2 OpenFormula
 * (`of:=SUM([.B2:.B5])`) suitable for `table:formula` attributes.
 */
export function toOpenFormula(rawFormula: string): string | undefined {
	const trimmed = rawFormula.trim();
	if (!trimmed.startsWith('=')) {
		return undefined;
	}
	const tokens = tokenizeFormula(trimmed.slice(1));
	if (!tokens || tokens.length === 0) {
		return undefined;
	}
	const parts: string[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.kind === 'string') {
			parts.push(`"${token.text.replace(/"/g, '""')}"`);
			continue;
		}
		if (token.kind === 'comma') {
			parts.push(';');
			continue;
		}
		if (token.kind === 'op') {
			parts.push(token.text === '!=' ? '<>' : token.text);
			continue;
		}
		if (token.kind === 'identifier') {
			const isCall = tokens[i + 1]?.kind === 'lparen';
			if (isCall) {
				parts.push(token.text.toUpperCase());
				continue;
			}
			const ref = parseCellReference(token.text);
			if (ref) {
				const next = tokens[i + 1];
				const afterNext = tokens[i + 2];
				if (next?.kind === 'colon' && afterNext?.kind === 'identifier' && parseCellReference(afterNext.text)) {
					const endRef = parseCellReference(afterNext.text)!;
					parts.push(`[.${ref.letters}${ref.row}:.${endRef.letters}${endRef.row}]`);
					i += 2;
					continue;
				}
				parts.push(`[.${ref.letters}${ref.row}]`);
				continue;
			}
			parts.push(token.text.toUpperCase());
			continue;
		}
		parts.push(token.text);
	}
	return `of:=${parts.join('')}`;
}

//#endregion

//#region Spreadsheet formula engine

export interface IEvaluatedSpreadsheetCell {
	readonly value: string | number;
	readonly display: string;
	readonly error?: string;
}

export interface IEvaluatedSpreadsheet {
	readonly evaluated: Record<string, IEvaluatedSpreadsheetCell>;
	readonly formulaCount: number;
	readonly errorCount: number;
}

type InternalValue =
	| { readonly kind: 'number'; readonly num: number }
	| { readonly kind: 'string'; readonly text: string }
	| { readonly kind: 'boolean'; readonly bool: boolean }
	| { readonly kind: 'error'; readonly code: string };

function numberValue(num: number): InternalValue {
	if (!Number.isFinite(num)) {
		return { kind: 'error', code: '#ERROR!' };
	}
	return { kind: 'number', num };
}

function stringValue(text: string): InternalValue {
	return { kind: 'string', text };
}

function booleanValue(bool: boolean): InternalValue {
	return { kind: 'boolean', bool };
}

function errorValue(code: string): InternalValue {
	return { kind: 'error', code };
}

function toNumber(value: InternalValue): number | string {
	switch (value.kind) {
		case 'number':
			return value.num;
		case 'boolean':
			return value.bool ? 1 : 0;
		case 'string': {
			const trimmed = value.text.trim();
			if (trimmed === '') {
				return 0;
			}
			const parsed = Number(trimmed.replace(/,/g, ''));
			return Number.isFinite(parsed) ? parsed : '#ERROR!';
		}
		case 'error':
			return value.code;
	}
}

function isTruthy(value: InternalValue): boolean | string {
	switch (value.kind) {
		case 'error':
			return value.code;
		case 'boolean':
			return value.bool;
		case 'number':
			return value.num !== 0;
		case 'string':
			return value.text.length > 0;
	}
}

function compareValues(left: InternalValue, operator: string, right: InternalValue): InternalValue {
	if (left.kind === 'error') {
		return left;
	}
	if (right.kind === 'error') {
		return right;
	}
	if (operator === '=' || operator === '!=' || operator === '<>') {
		let equal: boolean;
		if (left.kind === 'number' && right.kind === 'number') {
			equal = left.num === right.num;
		} else if (left.kind === 'string' && right.kind === 'string') {
			equal = left.text.toLowerCase() === right.text.toLowerCase();
		} else if (left.kind === 'boolean' && right.kind === 'boolean') {
			equal = left.bool === right.bool;
		} else {
			const leftNum = toNumber(left);
			const rightNum = toNumber(right);
			equal = typeof leftNum === 'number' && typeof rightNum === 'number' ? leftNum === rightNum : false;
		}
		return booleanValue(operator === '=' ? equal : !equal);
	}
	const leftNum = toNumber(left);
	const rightNum = toNumber(right);
	if (typeof leftNum === 'string') {
		return errorValue(leftNum);
	}
	if (typeof rightNum === 'string') {
		return errorValue(rightNum);
	}
	switch (operator) {
		case '>': return booleanValue(leftNum > rightNum);
		case '<': return booleanValue(leftNum < rightNum);
		case '>=': return booleanValue(leftNum >= rightNum);
		case '<=': return booleanValue(leftNum <= rightNum);
		default: return errorValue('#ERROR!');
	}
}

function formatGroupedInteger(digits: string): string {
	return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Formats a finite number with grouping and trimmed decimals. */
export function formatSpreadsheetNumber(value: number, maxDecimals = 2): string {
	if (!Number.isFinite(value)) {
		return '#ERROR!';
	}
	const negative = value < 0;
	const abs = Math.abs(value);
	const factor = Math.pow(10, maxDecimals);
	const rounded = Math.round(abs * factor + 1e-9) / factor;
	const fixed = rounded.toFixed(maxDecimals);
	const dotIndex = fixed.indexOf('.');
	const integerPart = dotIndex >= 0 ? fixed.slice(0, dotIndex) : fixed;
	const fractionPart = dotIndex >= 0 ? fixed.slice(dotIndex + 1).replace(/0+$/, '') : '';
	const grouped = formatGroupedInteger(integerPart);
	const body = fractionPart.length > 0 ? `${grouped}.${fractionPart}` : grouped;
	return negative && rounded !== 0 ? `-${body}` : body;
}

/** Formats a numeric value according to the cell's requested format. */
export function formatSpreadsheetValue(value: InternalValue, format: ILibreOfficeSheetCell['format']): { readonly value: string | number; readonly display: string; readonly error?: string } {
	if (value.kind === 'error') {
		return { value: value.code, display: value.code, error: value.code };
	}
	if (value.kind === 'boolean') {
		return { value: value.bool ? 1 : 0, display: value.bool ? 'TRUE' : 'FALSE' };
	}
	if (value.kind === 'string') {
		return { value: value.text, display: value.text };
	}
	const num = value.num;
	if (format === 'currency') {
		const fixed = Math.abs(num).toFixed(2);
		const parts = fixed.split('.');
		const grouped = `${formatGroupedInteger(parts[0])}.${parts[1]}`;
		const display = `${num < 0 ? '-' : ''}$${grouped}`;
		return { value: num, display };
	}
	if (format === 'percent') {
		return { value: num, display: `${formatSpreadsheetNumber(num, 2)}%` };
	}
	if (format === 'text') {
		const fixed = Number.isInteger(num) ? String(num) : String(Math.round(num * 1e6) / 1e6);
		return { value: num, display: fixed };
	}
	return { value: num, display: formatSpreadsheetNumber(num, 2) };
}

interface IRangeRef {
	readonly startCol: number;
	readonly startRow: number;
	readonly endCol: number;
	readonly endRow: number;
}

type FormulaNode =
	| { readonly kind: 'number'; readonly num: number }
	| { readonly kind: 'string'; readonly text: string }
	| { readonly kind: 'boolean'; readonly bool: boolean }
	| { readonly kind: 'ref'; readonly ref: string }
	| { readonly kind: 'range'; readonly range: IRangeRef }
	| { readonly kind: 'unary'; readonly op: '-' | '+'; readonly operand: FormulaNode }
	| { readonly kind: 'binary'; readonly op: string; readonly left: FormulaNode; readonly right: FormulaNode }
	| { readonly kind: 'call'; readonly name: string; readonly args: readonly (FormulaNode | { readonly kind: 'range'; readonly range: IRangeRef })[] }
	| { readonly kind: 'error'; readonly code: string };

class FormulaParser {
	private index = 0;

	constructor(private readonly tokens: readonly IFormulaToken[]) { }

	parse(): FormulaNode | undefined {
		if (this.tokens.length === 0) {
			return undefined;
		}
		const node = this.parseComparison();
		if (!node || this.index !== this.tokens.length) {
			return undefined;
		}
		return node;
	}

	private peek(): IFormulaToken | undefined {
		return this.tokens[this.index];
	}

	private consume(): IFormulaToken {
		return this.tokens[this.index++];
	}

	private parseComparison(): FormulaNode | undefined {
		const left = this.parseAdditive();
		if (!left) {
			return undefined;
		}
		const next = this.peek();
		if (next && next.kind === 'op' && ['=', '!=', '<>', '<', '>', '<=', '>='].includes(next.text)) {
			const operator = this.consume().text;
			const right = this.parseAdditive();
			if (!right) {
				return undefined;
			}
			return { kind: 'binary', op: operator, left, right };
		}
		return left;
	}

	private parseAdditive(): FormulaNode | undefined {
		let left = this.parseMultiplicative();
		if (!left) {
			return undefined;
		}
		while (true) {
			const next = this.peek();
			if (next && next.kind === 'op' && (next.text === '+' || next.text === '-')) {
				const operator = this.consume().text;
				const right = this.parseMultiplicative();
				if (!right) {
					return undefined;
				}
				left = { kind: 'binary', op: operator, left, right };
				continue;
			}
			break;
		}
		return left;
	}

	private parseMultiplicative(): FormulaNode | undefined {
		let left = this.parseUnary();
		if (!left) {
			return undefined;
		}
		while (true) {
			const next = this.peek();
			if (next && next.kind === 'op' && (next.text === '*' || next.text === '/')) {
				const operator = this.consume().text;
				const right = this.parseUnary();
				if (!right) {
					return undefined;
				}
				left = { kind: 'binary', op: operator, left, right };
				continue;
			}
			break;
		}
		return left;
	}

	private parseUnary(): FormulaNode | undefined {
		const next = this.peek();
		if (next && next.kind === 'op' && (next.text === '-' || next.text === '+')) {
			const operator = this.consume().text as '-' | '+';
			const operand = this.parseUnary();
			if (!operand) {
				return undefined;
			}
			return { kind: 'unary', op: operator, operand };
		}
		return this.parsePrimary();
	}

	private parsePrimary(): FormulaNode | undefined {
		const token = this.peek();
		if (!token) {
			return undefined;
		}
		if (token.kind === 'number') {
			this.consume();
			const parsed = Number(token.text);
			if (!Number.isFinite(parsed)) {
				return { kind: 'error', code: '#ERROR!' };
			}
			return { kind: 'number', num: parsed };
		}
		if (token.kind === 'string') {
			this.consume();
			return { kind: 'string', text: token.text };
		}
		if (token.kind === 'lparen') {
			this.consume();
			const inner = this.parseComparison();
			if (!inner || this.peek()?.kind !== 'rparen') {
				return undefined;
			}
			this.consume();
			return inner;
		}
		if (token.kind === 'identifier') {
			this.consume();
			const upper = token.text.toUpperCase();
			if (this.peek()?.kind === 'lparen') {
				this.consume();
				const args: FormulaNode[] = [];
				if (this.peek()?.kind !== 'rparen') {
					while (true) {
						const arg = this.parseComparison();
						if (!arg) {
							return undefined;
						}
						args.push(arg);
						if (this.peek()?.kind === 'comma') {
							this.consume();
							continue;
						}
						break;
					}
				}
				if (this.peek()?.kind !== 'rparen') {
					return undefined;
				}
				this.consume();
				return { kind: 'call', name: upper, args };
			}
			if (this.peek()?.kind === 'colon') {
				this.consume();
				const endToken = this.peek();
				if (!endToken || endToken.kind !== 'identifier') {
					return undefined;
				}
				this.consume();
				const startRef = parseCellReference(token.text);
				const endRef = parseCellReference(endToken.text);
				if (!startRef || !endRef) {
					return undefined;
				}
				return {
					kind: 'range',
					range: {
						startCol: Math.min(startRef.col, endRef.col),
						startRow: Math.min(startRef.row, endRef.row),
						endCol: Math.max(startRef.col, endRef.col),
						endRow: Math.max(startRef.row, endRef.row),
					},
				};
			}
			if (upper === 'TRUE') {
				return { kind: 'boolean', bool: true };
			}
			if (upper === 'FALSE') {
				return { kind: 'boolean', bool: false };
			}
			if (parseCellReference(token.text)) {
				return { kind: 'ref', ref: normalizeRef(token.text) };
			}
			return { kind: 'error', code: '#ERROR!' };
		}
		return undefined;
	}
}

interface IFormulaEngineContext {
	readonly sheet: ILibreOfficeSpreadsheet;
	readonly resolved: Map<string, InternalValue>;
	readonly evaluating: Set<string>;
}

function rawCellLookup(sheet: ILibreOfficeSpreadsheet, ref: string): { readonly raw: string; readonly explicit?: ILibreOfficeSheetCell } {
	const parsed = parseCellReference(ref);
	if (!parsed) {
		return { raw: '' };
	}
	const normalized = `${parsed.letters}${parsed.row}`;
	const explicit = sheet.cells[normalized] ?? sheet.cells[ref];
	if (parsed.row === 1 && parsed.col >= 0 && parsed.col < sheet.columns.length) {
		return { raw: explicit ? explicit.raw : sheet.columns[parsed.col], explicit };
	}
	return { raw: explicit ? explicit.raw : '', explicit };
}

function resolveCellValue(context: IFormulaEngineContext, ref: string): InternalValue {
	const normalized = normalizeRef(ref);
	const cached = context.resolved.get(normalized);
	if (cached) {
		return cached;
	}
	if (context.evaluating.has(normalized)) {
		return errorValue('#CYCLE!');
	}
	const { raw, explicit } = rawCellLookup(context.sheet, normalized);
	if (!explicit && raw === '') {
		const empty = numberValue(0);
		context.resolved.set(normalized, empty);
		return empty;
	}
	if (explicit?.error) {
		const err = errorValue(explicit.error);
		context.resolved.set(normalized, err);
		return err;
	}
	const trimmed = raw.trim();
	if (trimmed.startsWith('=')) {
		context.evaluating.add(normalized);
		let value: InternalValue;
		try {
			value = evaluateFormulaExpression(context, trimmed);
		} finally {
			context.evaluating.delete(normalized);
		}
		context.resolved.set(normalized, value);
		return value;
	}
	let value: InternalValue;
	if (explicit?.format === 'text') {
		value = stringValue(raw);
	} else if (trimmed !== '' && /^-?[0-9][0-9,]*(?:\.[0-9]+)?$/.test(trimmed)) {
		const parsedNum = Number(trimmed.replace(/,/g, ''));
		value = Number.isFinite(parsedNum) ? numberValue(parsedNum) : stringValue(raw);
	} else if (explicit && explicit.value !== undefined) {
		value = typeof explicit.value === 'number' ? numberValue(explicit.value) : stringValue(String(explicit.value));
	} else {
		value = stringValue(raw);
	}
	context.resolved.set(normalized, value);
	return value;
}

function evaluateFormulaExpression(context: IFormulaEngineContext, formula: string): InternalValue {
	const tokens = tokenizeFormula(formula.slice(1));
	if (!tokens || tokens.length === 0) {
		return errorValue('#ERROR!');
	}
	const parser = new FormulaParser(tokens);
	const node = parser.parse();
	if (!node) {
		return errorValue('#ERROR!');
	}
	return evaluateNode(context, node);
}

function collectNumericValues(context: IFormulaEngineContext, args: readonly FormulaNode[], includeScalarsAsNumber: boolean): { readonly numbers: number[]; readonly error?: string } {
	const numbers: number[] = [];
	for (const arg of args) {
		if (arg.kind === 'range') {
			const range = arg.range;
			for (let row = range.startRow; row <= range.endRow; row++) {
				for (let col = range.startCol; col <= range.endCol; col++) {
					const ref = `${columnIndexToLetters(col)}${row}`;
					const value = resolveCellValue(context, ref);
					if (value.kind === 'error') {
						if (value.code === '#CYCLE!' || value.code === '#DIV/0!') {
							return { numbers, error: value.code };
						}
						continue;
					}
					if (value.kind === 'number') {
						numbers.push(value.num);
					}
				}
			}
			continue;
		}
		const value = evaluateNode(context, arg);
		if (value.kind === 'error') {
			return { numbers, error: value.code };
		}
		if (value.kind === 'number') {
			numbers.push(value.num);
		} else if (includeScalarsAsNumber && value.kind === 'string') {
			const coerced = toNumber(value);
			if (typeof coerced === 'number') {
				numbers.push(coerced);
			}
		}
	}
	return { numbers };
}

function roundHalfAwayFromZero(value: number, digits: number): number {
	const factor = Math.pow(10, digits);
	return value < 0
		? -Math.round(Math.abs(value) * factor) / factor
		: Math.round(value * factor) / factor;
}

function evaluateNode(context: IFormulaEngineContext, node: FormulaNode): InternalValue {
	switch (node.kind) {
		case 'number':
			return numberValue(node.num);
		case 'string':
			return stringValue(node.text);
		case 'boolean':
			return booleanValue(node.bool);
		case 'error':
			return errorValue(node.code);
		case 'ref':
			return resolveCellValue(context, node.ref);
		case 'range':
			return errorValue('#ERROR!');
		case 'unary': {
			const operand = evaluateNode(context, node.operand);
			if (operand.kind === 'error') {
				return operand;
			}
			const num = toNumber(operand);
			if (typeof num === 'string') {
				return errorValue(num);
			}
			return numberValue(node.op === '-' ? -num : num);
		}
		case 'binary': {
			if (node.op === '=' || node.op === '!=' || node.op === '<>' || node.op === '<' || node.op === '>' || node.op === '<=' || node.op === '>=') {
				const left = evaluateNode(context, node.left);
				if (left.kind === 'error') {
					return left;
				}
				const right = evaluateNode(context, node.right);
				if (right.kind === 'error') {
					return right;
				}
				return compareValues(left, node.op, right);
			}
			if (node.op === '&') {
				const left = evaluateNode(context, node.left);
				const right = evaluateNode(context, node.right);
				if (left.kind === 'error') {
					return left;
				}
				if (right.kind === 'error') {
					return right;
				}
				const toText = (value: InternalValue): string => value.kind === 'string' ? value.text : value.kind === 'number' ? formatSpreadsheetNumber(value.num, 6) : value.kind === 'boolean' ? (value.bool ? 'TRUE' : 'FALSE') : '';
				return stringValue(`${toText(left)}${toText(right)}`);
			}
			const left = evaluateNode(context, node.left);
			if (left.kind === 'error') {
				return left;
			}
			const right = evaluateNode(context, node.right);
			if (right.kind === 'error') {
				return right;
			}
			const leftNum = toNumber(left);
			if (typeof leftNum === 'string') {
				return errorValue(leftNum);
			}
			const rightNum = toNumber(right);
			if (typeof rightNum === 'string') {
				return errorValue(rightNum);
			}
			switch (node.op) {
				case '+': return numberValue(leftNum + rightNum);
				case '-': return numberValue(leftNum - rightNum);
				case '*': return numberValue(leftNum * rightNum);
				case '/': return rightNum === 0 ? errorValue('#DIV/0!') : numberValue(leftNum / rightNum);
				default: return errorValue('#ERROR!');
			}
		}
		case 'call': {
			const name = node.name;
			if (name === 'IF') {
				if (node.args.length < 2 || node.args.length > 3) {
					return errorValue('#ERROR!');
				}
				const conditionNode = node.args[0];
				const condition = evaluateNode(context, conditionNode);
				if (condition.kind === 'error') {
					return condition;
				}
				const truthy = isTruthy(condition);
				if (typeof truthy === 'string') {
					return errorValue(truthy);
				}
				if (truthy) {
					return evaluateNode(context, node.args[1]);
				}
				return node.args.length === 3 ? evaluateNode(context, node.args[2]) : booleanValue(false);
			}
			if (name === 'ROUND') {
				if (node.args.length < 1 || node.args.length > 2) {
					return errorValue('#ERROR!');
				}
				const valueNode = evaluateNode(context, node.args[0]);
				if (valueNode.kind === 'error') {
					return valueNode;
				}
				const num = toNumber(valueNode);
				if (typeof num === 'string') {
					return errorValue(num);
				}
				let digits = 0;
				if (node.args.length === 2) {
					const digitsNode = evaluateNode(context, node.args[1]);
					if (digitsNode.kind === 'error') {
						return digitsNode;
					}
					const parsedDigits = toNumber(digitsNode);
					if (typeof parsedDigits === 'string') {
						return errorValue(parsedDigits);
					}
					digits = Math.max(-6, Math.min(6, Math.trunc(parsedDigits)));
				}
				return numberValue(roundHalfAwayFromZero(num, digits));
			}
			if (name === 'ABS') {
				if (node.args.length !== 1) {
					return errorValue('#ERROR!');
				}
				const valueNode = evaluateNode(context, node.args[0]);
				if (valueNode.kind === 'error') {
					return valueNode;
				}
				const num = toNumber(valueNode);
				if (typeof num === 'string') {
					return errorValue(num);
				}
				return numberValue(Math.abs(num));
			}
			if (name === 'SUM' || name === 'AVG' || name === 'AVERAGE' || name === 'MIN' || name === 'MAX' || name === 'COUNT') {
				const collected = collectNumericValues(context, node.args, name !== 'COUNT');
				if (collected.error) {
					return errorValue(collected.error);
				}
				const numbers = collected.numbers;
				if (name === 'COUNT') {
					let count = 0;
					for (const arg of node.args) {
						if (arg.kind === 'range') {
							const range = arg.range;
							for (let row = range.startRow; row <= range.endRow; row++) {
								for (let col = range.startCol; col <= range.endCol; col++) {
									const value = resolveCellValue(context, `${columnIndexToLetters(col)}${row}`);
									if (value.kind === 'number') {
										count++;
									}
								}
							}
						} else {
							const value = evaluateNode(context, arg);
							if (value.kind === 'number') {
								count++;
							} else if (value.kind === 'string' && Number.isFinite(Number(value.text.trim())) && value.text.trim() !== '') {
								count++;
							}
						}
					}
					return numberValue(count);
				}
				if (name === 'SUM') {
					return numberValue(numbers.reduce((total, num) => total + num, 0));
				}
				if (name === 'AVG' || name === 'AVERAGE') {
					if (numbers.length === 0) {
						return errorValue('#DIV/0!');
					}
					return numberValue(numbers.reduce((total, num) => total + num, 0) / numbers.length);
				}
				if (name === 'MIN') {
					return numberValue(numbers.length === 0 ? 0 : Math.min(...numbers));
				}
				return numberValue(numbers.length === 0 ? 0 : Math.max(...numbers));
			}
			return errorValue('#ERROR!');
		}
	}
}

/**
 * Evaluates every cell of a spreadsheet, resolving formulas live with cycle
 * detection, division-by-zero guards and clean display formatting.
 */
export function evaluateSpreadsheet(sheet: ILibreOfficeSpreadsheet): IEvaluatedSpreadsheet {
	const context: IFormulaEngineContext = {
		sheet,
		resolved: new Map<string, InternalValue>(),
		evaluating: new Set<string>(),
	};
	const evaluated: Record<string, IEvaluatedSpreadsheetCell> = {};
	const keys = Object.keys(sheet.cells).map(key => normalizeRef(key));
	const uniqueKeys = [...new Set(keys)].sort((a, b) => {
		const pa = parseCellReference(a);
		const pb = parseCellReference(b);
		if (!pa || !pb) {
			return a.localeCompare(b);
		}
		return pa.row - pb.row || pa.col - pb.col;
	});
	let formulaCount = 0;
	let errorCount = 0;
	for (const key of uniqueKeys) {
		const cell = sheet.cells[key] ?? sheet.cells[key.toLowerCase()];
		if (!cell) {
			continue;
		}
		const raw = typeof cell.raw === 'string' ? cell.raw : String(cell.raw ?? '');
		const isFormula = raw.trim().startsWith('=');
		if (isFormula) {
			formulaCount++;
		}
		let internal: InternalValue;
		if (cell.error) {
			internal = errorValue(cell.error);
		} else if (isFormula) {
			context.evaluating.add(key);
			try {
				internal = evaluateFormulaExpression(context, raw.trim());
			} finally {
				context.evaluating.delete(key);
			}
			context.resolved.set(key, internal);
		} else {
			internal = resolveCellValue(context, key);
		}
		const formatted = formatSpreadsheetValue(internal, cell.format);
		evaluated[key] = formatted;
		if (formatted.error) {
			errorCount++;
		}
	}
	return { evaluated, formulaCount, errorCount };
}

//#endregion

//#region Flat OpenDocument 1.2 XML serializers

const BULLET_LIST_STYLE_XML = `<text:list-style style:name="L1"><text:list-level-style-bullet text:level="1" text:bullet-char="\u2022"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" fo:text-indent="-0.45cm" fo:margin-left="0.55cm"/></style:list-level-properties></text:list-level-style-bullet></text:list-style>`;

function formatCm(value: number): string {
	return `${Math.round(value * 100) / 100}cm`;
}

/**
 * Serializes a Writer document into a valid OASIS OpenDocument 1.2 Flat XML
 * text document (`.fodt`) styled in the O Code pitch-black, white and crimson
 * palette. Opens directly in LibreOffice Writer.
 */
export function serializeFodt(doc: ILibreOfficeDocument): string {
	const metrics = doc.summaryMetrics ?? [];
	const metricColumns = Math.max(1, metrics.length);
	const metricColWidth = Math.max(2, Math.round((17 / metricColumns) * 100) / 100);

	const styles = `<office:styles>
		<style:default-style style:family="paragraph">
			<style:paragraph-properties fo:orphans="2" fo:widows="2" fo:margin-bottom="0.25cm" fo:line-height="135%"/>
			<style:text-properties style:font-name="Liberation Sans" fo:font-size="11pt" fo:color="${OCODE_OFFICE_PALETTE.offWhite}"/>
		</style:default-style>
		<style:style style:name="Title" style:family="paragraph">
			<style:paragraph-properties fo:margin-bottom="0.2cm"/>
			<style:text-properties fo:font-size="26pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.white}"/>
		</style:style>
		<style:style style:name="Subtitle" style:family="paragraph">
			<style:paragraph-properties fo:margin-bottom="0.35cm"/>
			<style:text-properties fo:font-size="13pt" fo:color="${OCODE_OFFICE_PALETTE.muted}"/>
		</style:style>
		<style:style style:name="Meta" style:family="paragraph">
			<style:paragraph-properties fo:margin-bottom="0.7cm"/>
			<style:text-properties fo:font-size="10pt" fo:color="${OCODE_OFFICE_PALETTE.muted}"/>
		</style:style>
		<style:style style:name="Heading_20_2" style:family="paragraph" style:default-outline-level="2">
			<style:paragraph-properties fo:margin-top="0.7cm" fo:margin-bottom="0.25cm"/>
			<style:text-properties fo:font-size="16pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.crimson}"/>
		</style:style>
		<style:style style:name="Text_20_body" style:family="paragraph">
			<style:paragraph-properties fo:margin-bottom="0.3cm"/>
			<style:text-properties fo:font-size="11pt" fo:color="${OCODE_OFFICE_PALETTE.offWhite}"/>
		</style:style>
		<style:style style:name="Bullet" style:family="paragraph">
			<style:paragraph-properties fo:margin-bottom="0.12cm"/>
			<style:text-properties fo:font-size="11pt" fo:color="${OCODE_OFFICE_PALETTE.offWhite}"/>
		</style:style>
		<style:style style:name="Callout" style:family="paragraph">
			<style:paragraph-properties fo:margin-top="0.3cm" fo:margin-bottom="0.5cm" fo:padding="0.25cm" fo:border-left="0.12cm solid ${OCODE_OFFICE_PALETTE.crimson}" fo:background-color="${OCODE_OFFICE_PALETTE.panelRaised}"/>
			<style:text-properties fo:font-size="11pt" fo:font-style="italic" fo:color="${OCODE_OFFICE_PALETTE.white}"/>
		</style:style>
		<style:style style:name="MetricLabel" style:family="paragraph">
			<style:text-properties fo:font-size="8.5pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.muted}"/>
		</style:style>
		<style:style style:name="MetricValue" style:family="paragraph">
			<style:text-properties fo:font-size="14pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.white}"/>
		</style:style>
		${BULLET_LIST_STYLE_XML}
	</office:styles>`;

	const automaticStyles = `<office:automatic-styles>
		<style:page-layout style:name="Mpm1">
			<style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" style:num-format="1" fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="2cm" fo:margin-right="2cm" fo:background-color="${OCODE_OFFICE_PALETTE.black}"/>
		</style:page-layout>
		<style:style style:name="Table1" style:family="table">
			<style:table-properties style:width="17cm" table:align="margins"/>
		</style:style>
		<style:style style:name="Table1.A" style:family="table-column">
			<style:table-column-properties style:column-width="${metricColWidth}cm"/>
		</style:style>
		<style:style style:name="Table1.CellLabel" style:family="table-cell">
			<style:table-cell-properties fo:background-color="${OCODE_OFFICE_PALETTE.panelRaised}" fo:border="0.5pt solid ${OCODE_OFFICE_PALETTE.borderStrong}" fo:padding="0.2cm" style:vertical-align="middle"/>
			<style:text-properties fo:font-size="8.5pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.muted}"/>
		</style:style>
		<style:style style:name="Table1.CellValue" style:family="table-cell">
			<style:table-cell-properties fo:background-color="${OCODE_OFFICE_PALETTE.panel}" fo:border="0.5pt solid ${OCODE_OFFICE_PALETTE.borderStrong}" fo:padding="0.2cm" style:vertical-align="middle"/>
			<style:text-properties fo:font-size="14pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.white}"/>
		</style:style>
	</office:automatic-styles>`;

	const masterStyles = `<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="Mpm1"/></office:master-styles>`;

	let body = '';
	body += `<text:h text:outline-level="1" text:style-name="Title">${escapeOfficeXml(doc.title)}</text:h>`;
	if (doc.subtitle) {
		body += `<text:p text:style-name="Subtitle">${escapeOfficeXml(doc.subtitle)}</text:p>`;
	}
	body += `<text:p text:style-name="Meta">${escapeOfficeXml(doc.author)} \u00b7 ${escapeOfficeXml(doc.date)}</text:p>`;

	if (metrics.length > 0) {
		const labelCells = metrics
			.map(metric => `<table:table-cell table:style-name="Table1.CellLabel" office:value-type="string"><text:p text:style-name="MetricLabel">${escapeOfficeXml(metric.label)}</text:p></table:table-cell>`)
			.join('');
		const valueCells = metrics
			.map(metric => `<table:table-cell table:style-name="Table1.CellValue" office:value-type="string"><text:p text:style-name="MetricValue">${escapeOfficeXml(metric.value)}</text:p></table:table-cell>`)
			.join('');
		body += `<table:table table:name="SummaryMetrics" table:style-name="Table1"><table:table-column table:style-name="Table1.A" table:number-columns-repeated="${metrics.length}"/><table:table-row>${labelCells}</table:table-row><table:table-row>${valueCells}</table:table-row></table:table>`;
		body += `<text:p text:style-name="Text_20_body"/>`;
	}

	for (const section of doc.sections) {
		body += `<text:h text:outline-level="2" text:style-name="Heading_20_2">${escapeOfficeXml(section.heading)}</text:h>`;
		for (const paragraph of section.paragraphs) {
			body += `<text:p text:style-name="Text_20_body">${escapeOfficeXml(paragraph)}</text:p>`;
		}
		const bullets = section.bullets ?? [];
		if (bullets.length > 0) {
			body += `<text:list text:style-name="L1">`;
			for (const bullet of bullets) {
				body += `<text:list-item><text:p text:style-name="Bullet">${escapeOfficeXml(bullet)}</text:p></text:list-item>`;
			}
			body += `</text:list>`;
		}
		if (section.callout) {
			body += `<text:p text:style-name="Callout">${escapeOfficeXml(section.callout)}</text:p>`;
		}
	}

	return `${odfDocumentOpen('application/vnd.oasis.opendocument.text')}\n${odfMeta(doc.title, doc.author)}\n${styles}\n${automaticStyles}\n${masterStyles}\n<office:body><office:text>${body}</office:text></office:body>\n</office:document>\n`;
}

/** Serializes a Writer document into a clean Markdown (`.md`) export. */
export function serializeWriterMarkdown(doc: ILibreOfficeDocument): string {
	const lines: string[] = [];
	lines.push(`# ${doc.title}`, '');
	if (doc.subtitle) {
		lines.push(`_${doc.subtitle}_`, '');
	}
	lines.push(`${doc.author} \u00b7 ${doc.date}`, '');
	const metrics = doc.summaryMetrics ?? [];
	if (metrics.length > 0) {
		lines.push('| Label | Value |', '| --- | --- |');
		for (const metric of metrics) {
			lines.push(`| ${metric.label.replace(/\|/g, '\\|')} | ${metric.value.replace(/\|/g, '\\|')} |`);
		}
		lines.push('');
	}
	for (const section of doc.sections) {
		lines.push(`## ${section.heading}`, '');
		for (const paragraph of section.paragraphs) {
			lines.push(paragraph, '');
		}
		const bullets = section.bullets ?? [];
		for (const bullet of bullets) {
			lines.push(`- ${bullet}`);
		}
		if (bullets.length > 0) {
			lines.push('');
		}
		if (section.callout) {
			lines.push(`> ${section.callout}`, '');
		}
	}
	return `${lines.join('\n').trimEnd()}\n`;
}

function sanitizeSheetName(name: string): string {
	const cleaned = String(name ?? '').replace(/[\[\]:*?/\\]/g, ' ').trim();
	if (!cleaned) {
		return 'Sheet1';
	}
	return cleaned.slice(0, 31);
}

function odfNumericLiteral(value: number): string {
	if (!Number.isFinite(value)) {
		return '0';
	}
	if (Number.isInteger(value)) {
		return String(value);
	}
	return String(Math.round(value * 1e10) / 1e10);
}

function odfCellStyleName(format: ILibreOfficeSheetCell['format'], bold: boolean): string {
	const formatKey = format === 'currency' ? 'currency' : format === 'percent' ? 'percent' : format === 'text' ? 'text' : 'number';
	return bold ? `ce_${formatKey}_b` : `ce_${formatKey}`;
}

/**
 * Serializes a spreadsheet into a valid OASIS OpenDocument 1.2 Flat XML
 * spreadsheet (`.fods`) preserving live OpenFormula (`table:formula="of:=..."`)
 * and evaluated cached values so LibreOffice Calc recalculates every formula.
 */
export function serializeFods(sheet: ILibreOfficeSpreadsheet): string {
	const evaluation = evaluateSpreadsheet(sheet);
	const columnCount = Math.max(1, sheet.columns.length);
	const rowCount = Math.max(1, sheet.rows);

	const cellStyleXml = (name: string, dataStyle: string | undefined, background: string, textColor: string, bold: boolean): string => {
		const dataStyleAttr = dataStyle ? ` style:data-style-name="${dataStyle}"` : '';
		return `<style:style style:name="${name}" style:family="table-cell"${dataStyleAttr}><style:table-cell-properties fo:background-color="${background}" fo:border="0.5pt solid ${OCODE_OFFICE_PALETTE.border}" fo:padding="0.12cm" style:vertical-align="middle"/><style:text-properties fo:font-size="10pt" fo:color="${textColor}"${bold ? ' fo:font-weight="bold"' : ''}/></style:style>`;
	};
	const styles: string[] = [
		`<style:style style:name="ta1" style:family="table"><style:table-properties table:display="true" style:writing-mode="lr-tb"/></style:style>`,
		`<style:style style:name="co1" style:family="table-column"><style:table-column-properties style:column-width="3.4cm"/></style:style>`,
		`<style:style style:name="ro1" style:family="table-row"><style:table-row-properties style:row-height="0.72cm" fo:use-optimal-row-height="true"/></style:style>`,
		`<number:number-style style:name="NNumber"><number:number number:decimal-places="2" number:min-integer-digits="1" number:grouping="true"/></number:number-style>`,
		`<number:currency-style style:name="NCurrency"><number:currency-symbol number:language="en" number:country="US">$</number:currency-symbol><number:number number:decimal-places="2" number:min-integer-digits="1" number:grouping="true"/></number:currency-style>`,
		`<number:percentage-style style:name="NPercent"><number:number number:decimal-places="1" number:min-integer-digits="1"/><number:text>%</number:text></number:percentage-style>`,
		cellStyleXml('ce_header', undefined, OCODE_OFFICE_PALETTE.panelRaised, OCODE_OFFICE_PALETTE.white, true),
		cellStyleXml('ce_text', undefined, OCODE_OFFICE_PALETTE.panel, OCODE_OFFICE_PALETTE.offWhite, false),
		cellStyleXml('ce_text_b', undefined, OCODE_OFFICE_PALETTE.panelRaised, OCODE_OFFICE_PALETTE.white, true),
		cellStyleXml('ce_number', 'NNumber', OCODE_OFFICE_PALETTE.panel, OCODE_OFFICE_PALETTE.offWhite, false),
		cellStyleXml('ce_number_b', 'NNumber', OCODE_OFFICE_PALETTE.panelRaised, OCODE_OFFICE_PALETTE.white, true),
		cellStyleXml('ce_currency', 'NCurrency', OCODE_OFFICE_PALETTE.panel, OCODE_OFFICE_PALETTE.offWhite, false),
		cellStyleXml('ce_currency_b', 'NCurrency', OCODE_OFFICE_PALETTE.panelRaised, OCODE_OFFICE_PALETTE.white, true),
		cellStyleXml('ce_percent', 'NPercent', OCODE_OFFICE_PALETTE.panel, OCODE_OFFICE_PALETTE.offWhite, false),
		cellStyleXml('ce_percent_b', 'NPercent', OCODE_OFFICE_PALETTE.panelRaised, OCODE_OFFICE_PALETTE.white, true),
	];

	let rowsXml = '';
	// Header row from columns.
	const headerCells: string[] = [];
	for (let col = 0; col < columnCount; col++) {
		const label = sheet.columns[col] ?? '';
		headerCells.push(`<table:table-cell table:style-name="ce_header" office:value-type="string"><text:p>${escapeOfficeXml(label)}</text:p></table:table-cell>`);
	}
	rowsXml += `<table:table-row table:style-name="ro1">${headerCells.join('')}</table:table-row>`;

	for (let row = 2; row <= rowCount; row++) {
		const rowCells: string[] = [];
		for (let col = 0; col < columnCount; col++) {
			const ref = `${columnIndexToLetters(col)}${row}`;
			const cell = sheet.cells[ref] ?? sheet.cells[ref.toLowerCase()];
			if (!cell) {
				rowCells.push(`<table:table-cell table:style-name="ce_number"/>`);
				continue;
			}
			const raw = typeof cell.raw === 'string' ? cell.raw : String(cell.raw ?? '');
			const trimmed = raw.trim();
			const styleName = odfCellStyleName(cell.format, !!cell.bold);
			const evalCell = evaluation.evaluated[ref];
			const isFormula = trimmed.startsWith('=');
			const openFormula = isFormula ? toOpenFormula(trimmed) : undefined;
			const formulaAttr = openFormula ? ` table:formula="${escapeOfficeXml(openFormula)}"` : '';

			if (cell.error) {
				rowCells.push(`<table:table-cell table:style-name="${styleName}" office:value-type="string"${formulaAttr}><text:p>${escapeOfficeXml(cell.error)}</text:p></table:table-cell>`);
				continue;
			}
			if (isFormula) {
				if (evalCell && evalCell.error) {
					rowCells.push(`<table:table-cell table:style-name="${styleName}" office:value-type="string"${formulaAttr}><text:p>${escapeOfficeXml(evalCell.display)}</text:p></table:table-cell>`);
				} else if (evalCell && typeof evalCell.value === 'number') {
					rowCells.push(`<table:table-cell table:style-name="${styleName}" office:value-type="float" office:value="${odfNumericLiteral(evalCell.value)}"${formulaAttr}><text:p>${escapeOfficeXml(evalCell.display)}</text:p></table:table-cell>`);
				} else {
					const display = evalCell ? evalCell.display : raw;
					rowCells.push(`<table:table-cell table:style-name="${styleName}" office:value-type="string"${formulaAttr}><text:p>${escapeOfficeXml(display)}</text:p></table:table-cell>`);
				}
				continue;
			}
			if (!trimmed) {
				rowCells.push(`<table:table-cell table:style-name="${styleName}"/>`);
				continue;
			}
			if (cell.format !== 'text' && evalCell && typeof evalCell.value === 'number') {
				rowCells.push(`<table:table-cell table:style-name="${styleName}" office:value-type="float" office:value="${odfNumericLiteral(evalCell.value)}"><text:p>${escapeOfficeXml(evalCell.display)}</text:p></table:table-cell>`);
			} else {
				const display = evalCell ? evalCell.display : (cell.value !== undefined ? String(cell.value) : raw);
				rowCells.push(`<table:table-cell table:style-name="${styleName}" office:value-type="string"><text:p>${escapeOfficeXml(display)}</text:p></table:table-cell>`);
			}
		}
		rowsXml += `<table:table-row table:style-name="ro1">${rowCells.join('')}</table:table-row>`;
	}

	const automaticStyles = `<office:automatic-styles>${styles.join('')}</office:automatic-styles>`;
	const tableXml = `<table:table table:name="${escapeOfficeXml(sanitizeSheetName(sheet.name))}" table:style-name="ta1"><table:table-column table:style-name="co1" table:number-columns-repeated="${columnCount}"/>${rowsXml}</table:table>`;

	return `${odfDocumentOpen('application/vnd.oasis.opendocument.spreadsheet')}\n${odfMeta(sheet.name, 'O Code LibreOffice Core')}\n${automaticStyles}\n<office:body><office:spreadsheet>${tableXml}</office:spreadsheet></office:body>\n</office:document>\n`;
}

function csvEscapeField(value: string): string {
	if (/[",\r\n]/.test(value)) {
		return `"${value.replace(/"/g, '""')}"`;
	}
	return value;
}

/** Serializes a spreadsheet into an RFC 4180 compliant `.csv` export of evaluated values. */
export function serializeCsv(sheet: ILibreOfficeSpreadsheet): string {
	const evaluation = evaluateSpreadsheet(sheet);
	const columnCount = Math.max(1, sheet.columns.length);
	const rowCount = Math.max(1, sheet.rows);
	const lines: string[] = [];
	const header = [];
	for (let col = 0; col < columnCount; col++) {
		header.push(csvEscapeField(sheet.columns[col] ?? ''));
	}
	lines.push(header.join(','));
	for (let row = 2; row <= rowCount; row++) {
		const fields: string[] = [];
		for (let col = 0; col < columnCount; col++) {
			const ref = `${columnIndexToLetters(col)}${row}`;
			const cell = sheet.cells[ref] ?? sheet.cells[ref.toLowerCase()];
			if (!cell) {
				fields.push('');
				continue;
			}
			const evalCell = evaluation.evaluated[ref];
			if (evalCell) {
				fields.push(csvEscapeField(evalCell.display));
			} else if (cell.value !== undefined) {
				fields.push(csvEscapeField(String(cell.value)));
			} else {
				fields.push(csvEscapeField(cell.raw ?? ''));
			}
		}
		lines.push(fields.join(','));
	}
	return `${lines.join('\r\n')}\r\n`;
}

//#endregion

//#region Flat OpenDocument 1.2 Impress serializer

function fodpParagraph(styleName: string, text: string): string {
	return `<text:p text:style-name="${styleName}">${escapeOfficeXml(text)}</text:p>`;
}

function fodpBulletList(bullets: readonly string[], styleName: string): string {
	if (bullets.length === 0) {
		return '';
	}
	return `<text:list text:style-name="L1">${bullets.map(bullet => `<text:list-item><text:p text:style-name="${styleName}">${escapeOfficeXml(bullet)}</text:p></text:list-item>`).join('')}</text:list>`;
}

function fodpTextFrame(x: number, y: number, width: number, height: number, innerXml: string): string {
	return `<draw:frame draw:style-name="grTextBox" draw:layer="layout" svg:x="${formatCm(x)}" svg:y="${formatCm(y)}" svg:width="${formatCm(width)}" svg:height="${formatCm(height)}"><draw:text-box>${innerXml}</draw:text-box></draw:frame>`;
}

function fodpRect(styleName: string, x: number, y: number, width: number, height: number): string {
	return `<draw:rect draw:style-name="${styleName}" draw:layer="layout" svg:x="${formatCm(x)}" svg:y="${formatCm(y)}" svg:width="${formatCm(width)}" svg:height="${formatCm(height)}"/>`;
}

function buildSlideContent(slide: ILibreOfficeSlide): string {
	const bullets = slide.bullets ?? [];
	const metrics = slide.metrics ?? [];
	let content = '';
	const accentBar = (x: number, y: number, width: number): string => fodpRect('grAccent', x, y, width, 0.22);

	switch (slide.layout) {
		case 'title': {
			content += accentBar(2, 3.3, 2.4);
			content += fodpTextFrame(2, 3.9, 24, 2.8, fodpParagraph('P_CoverTitle', slide.title));
			if (slide.subtitle) {
				content += fodpTextFrame(2, 6.9, 24, 1.4, fodpParagraph('P_Subtitle', slide.subtitle));
			}
			if (bullets.length > 0) {
				content += fodpTextFrame(2, 8.9, 24, 4.3, fodpBulletList(bullets, 'P_Bullet'));
			}
			break;
		}
		case 'metrics': {
			content += accentBar(2, 1.5, 1.8);
			content += fodpTextFrame(2, 1.9, 24, 1.7, fodpParagraph('P_SlideTitle', slide.title));
			if (slide.subtitle) {
				content += fodpTextFrame(2, 3.5, 24, 1.1, fodpParagraph('P_Subtitle', slide.subtitle));
			}
			const cards = (metrics.length > 0 ? metrics : bullets.slice(0, 4).map((bullet, index) => ({ label: `Metric ${index + 1}`, value: bullet }))).slice(0, 4);
			if (cards.length > 0) {
				const gap = 0.8;
				const cardWidth = (24 - gap * (cards.length - 1)) / cards.length;
				for (let i = 0; i < cards.length; i++) {
					const x = 2 + i * (cardWidth + gap);
					content += fodpRect('grCard', x, 5.3, cardWidth, 4.8);
					content += fodpRect('grAccent', x, 5.3, cardWidth, 0.14);
					content += fodpTextFrame(x + 0.45, 6.2, cardWidth - 0.9, 1.9, fodpParagraph('P_MetricValue', cards[i].value));
					content += fodpTextFrame(x + 0.45, 8.3, cardWidth - 0.9, 1.4, fodpParagraph('P_MetricLabel', cards[i].label));
				}
			}
			if (metrics.length > 0 && bullets.length > 0) {
				content += fodpTextFrame(2, 10.8, 24, 2.7, fodpBulletList(bullets, 'P_Bullet'));
			}
			break;
		}
		case 'two-column': {
			content += accentBar(2, 1.5, 1.8);
			content += fodpTextFrame(2, 1.9, 24, 1.7, fodpParagraph('P_SlideTitle', slide.title));
			if (slide.subtitle) {
				content += fodpTextFrame(2, 3.5, 24, 1.1, fodpParagraph('P_Subtitle', slide.subtitle));
			}
			const half = Math.ceil(bullets.length / 2);
			const left = bullets.slice(0, half);
			const right = bullets.slice(half);
			content += fodpTextFrame(2, 4.9, 11.6, 8.0, fodpBulletList(left, 'P_Bullet'));
			if (right.length > 0) {
				content += fodpRect('grMuted', 13.92, 5.0, 0.06, 7.6);
				content += fodpTextFrame(14.4, 4.9, 11.6, 8.0, fodpBulletList(right, 'P_Bullet'));
			}
			break;
		}
		case 'roadmap': {
			content += accentBar(2, 1.5, 1.8);
			content += fodpTextFrame(2, 1.9, 24, 1.7, fodpParagraph('P_SlideTitle', slide.title));
			if (slide.subtitle) {
				content += fodpTextFrame(2, 3.5, 24, 1.1, fodpParagraph('P_Subtitle', slide.subtitle));
			}
			const steps = bullets.slice(0, 8);
			if (steps.length > 0) {
				const columns = Math.min(4, steps.length);
				const rowCount = Math.ceil(steps.length / columns);
				const gap = 0.6;
				const cardWidth = (24 - gap * (columns - 1)) / columns;
				const cardHeight = rowCount === 1 ? 6.0 : 3.3;
				for (let i = 0; i < steps.length; i++) {
					const col = i % columns;
					const rowIndex = Math.floor(i / columns);
					const x = 2 + col * (cardWidth + gap);
					const y = 5.0 + rowIndex * (cardHeight + 0.4);
					content += fodpRect('grCard', x, y, cardWidth, cardHeight);
					content += fodpRect('grAccent', x, y, cardWidth, 0.14);
					content += fodpTextFrame(x + 0.4, y + 0.35, 1.4, 1.0, fodpParagraph('P_RoadmapStep', String(i + 1)));
					content += fodpTextFrame(x + 0.4, y + 1.45, cardWidth - 0.8, cardHeight - 1.75, fodpParagraph('P_RoadmapText', steps[i]));
				}
			}
			break;
		}
		case 'closing':
		default: {
			content += accentBar(13.0, 4.0, 2.0);
			content += fodpTextFrame(2, 4.6, 24, 2.6, fodpParagraph('P_CoverTitleCenter', slide.title));
			if (slide.subtitle) {
				content += fodpTextFrame(2, 7.4, 24, 1.3, fodpParagraph('P_SubtitleCenter', slide.subtitle));
			}
			if (bullets.length > 0) {
				content += fodpTextFrame(5, 9.2, 18, 3.2, fodpBulletList(bullets, 'P_Bullet'));
			}
			break;
		}
	}

	const footerText = slide.footer || '';
	if (footerText) {
		content += fodpTextFrame(2, 14.15, 24, 0.8, fodpParagraph('P_Footer', footerText));
	}
	return content;
}

/**
 * Serializes a presentation into a valid OASIS OpenDocument 1.2 Flat XML
 * presentation (`.fodp`) with 16:9 pages (28cm x 15.75cm), pitch-black slide
 * backgrounds, crisp white headings and signature crimson accent bars.
 */
export function serializeFodp(deck: ILibreOfficePresentation): string {
	const styles = `<office:styles>
		<style:default-style style:family="paragraph">
			<style:text-properties style:font-name="Liberation Sans" fo:font-size="14pt" fo:color="${OCODE_OFFICE_PALETTE.offWhite}"/>
		</style:default-style>
		<style:style style:name="P_CoverTitle" style:family="paragraph">
			<style:paragraph-properties fo:margin-bottom="0.15cm"/>
			<style:text-properties fo:font-size="34pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.white}"/>
		</style:style>
		<style:style style:name="P_CoverTitleCenter" style:family="paragraph">
			<style:paragraph-properties fo:margin-bottom="0.15cm" fo:text-align="center"/>
			<style:text-properties fo:font-size="34pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.white}"/>
		</style:style>
		<style:style style:name="P_SlideTitle" style:family="paragraph">
			<style:paragraph-properties fo:margin-bottom="0.1cm"/>
			<style:text-properties fo:font-size="24pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.white}"/>
		</style:style>
		<style:style style:name="P_Subtitle" style:family="paragraph">
			<style:text-properties fo:font-size="13pt" fo:color="${OCODE_OFFICE_PALETTE.muted}"/>
		</style:style>
		<style:style style:name="P_SubtitleCenter" style:family="paragraph">
			<style:paragraph-properties fo:text-align="center"/>
			<style:text-properties fo:font-size="13pt" fo:color="${OCODE_OFFICE_PALETTE.muted}"/>
		</style:style>
		<style:style style:name="P_Bullet" style:family="paragraph">
			<style:paragraph-properties fo:margin-bottom="0.18cm"/>
			<style:text-properties fo:font-size="14pt" fo:color="${OCODE_OFFICE_PALETTE.offWhite}"/>
		</style:style>
		<style:style style:name="P_MetricValue" style:family="paragraph">
			<style:text-properties fo:font-size="26pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.crimson}"/>
		</style:style>
		<style:style style:name="P_MetricLabel" style:family="paragraph">
			<style:text-properties fo:font-size="10pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.muted}"/>
		</style:style>
		<style:style style:name="P_RoadmapStep" style:family="paragraph">
			<style:text-properties fo:font-size="20pt" fo:font-weight="bold" fo:color="${OCODE_OFFICE_PALETTE.crimson}"/>
		</style:style>
		<style:style style:name="P_RoadmapText" style:family="paragraph">
			<style:text-properties fo:font-size="12pt" fo:color="${OCODE_OFFICE_PALETTE.offWhite}"/>
		</style:style>
		<style:style style:name="P_Footer" style:family="paragraph">
			<style:text-properties fo:font-size="9pt" fo:color="#777777"/>
		</style:style>
		${BULLET_LIST_STYLE_XML}
	</office:styles>`;

	const automaticStyles = `<office:automatic-styles>
		<style:page-layout style:name="PM1">
			<style:page-layout-properties fo:page-width="28cm" fo:page-height="15.75cm" style:print-orientation="landscape" fo:margin-top="0cm" fo:margin-bottom="0cm" fo:margin-left="0cm" fo:margin-right="0cm"/>
		</style:page-layout>
		<style:style style:name="dp1" style:family="drawing-page">
			<style:drawing-page-properties draw:fill="solid" draw:fill-color="${OCODE_OFFICE_PALETTE.black}" presentation:background-visible="true" presentation:background-objects-visible="true"/>
		</style:style>
		<style:style style:name="grTextBox" style:family="graphic">
			<style:graphic-properties draw:stroke="none" draw:fill="none" draw:auto-grow-height="false" draw:fit-to-size="false"/>
		</style:style>
		<style:style style:name="grAccent" style:family="graphic">
			<style:graphic-properties draw:stroke="none" draw:fill="solid" draw:fill-color="${OCODE_OFFICE_PALETTE.crimson}"/>
		</style:style>
		<style:style style:name="grCard" style:family="graphic">
			<style:graphic-properties draw:stroke="solid" svg:stroke-color="${OCODE_OFFICE_PALETTE.borderStrong}" svg:stroke-width="0.02cm" draw:fill="solid" draw:fill-color="${OCODE_OFFICE_PALETTE.panelRaised}"/>
		</style:style>
		<style:style style:name="grMuted" style:family="graphic">
			<style:graphic-properties draw:stroke="none" draw:fill="solid" draw:fill-color="${OCODE_OFFICE_PALETTE.borderStrong}"/>
		</style:style>
	</office:automatic-styles>`;

	const masterStyles = `<office:master-styles><style:master-page style:name="Default" style:page-layout-name="PM1" draw:style-name="dp1"/></office:master-styles>`;

	const pages = deck.slides.map((slide, index) => {
		const footerText = slide.footer || `${deck.title} \u00b7 ${index + 1} / ${deck.slides.length}`;
		const slideWithFooter: ILibreOfficeSlide = { ...slide, footer: footerText };
		return `<draw:page draw:name="Slide ${index + 1}" draw:style-name="dp1" draw:master-page-name="Default">${buildSlideContent(slideWithFooter)}</draw:page>`;
	}).join('');

	return `${odfDocumentOpen('application/vnd.oasis.opendocument.presentation')}\n${odfMeta(deck.title, deck.author)}\n${styles}\n${automaticStyles}\n${masterStyles}\n<office:body><office:presentation>${pages}</office:presentation></office:body>\n</office:document>\n`;
}

//#endregion

//#region LibreOffice presets & prompt generator

/** Default Writer document: the O Code 1.152.0 Production Launch Specification. */
export function getDefaultWriterDocument(isTr = false): ILibreOfficeDocument {
	if (isTr) {
		return {
			title: 'O Code 1.152.0 \u00dcretim Lansman\u0131 Belirtimi',
			subtitle: 'G\u00f6m\u00fcl\u00fc Yapay Zek\u00e2 Geli\u015ftirme Tezg\u00e2h\u0131 \u00b7 S\u0131f\u0131r Veri Saklama',
			author: 'O Code \u00dcr\u00fcn M\u00fchendisli\u011fi',
			date: '2026-12-26',
			summaryMetrics: [
				{ label: 'S\u00fcr\u00fcm', value: '1.152.0' },
				{ label: 'Veri Saklama', value: 'S\u0131f\u0131r' },
				{ label: 'Rust \u00c7ekirde\u011fi', value: 'Bellek G\u00fcvenli' },
				{ label: 'Platformlar', value: 'Windows ve Linux' },
			],
			sections: [
				{
					heading: 'Y\u00f6netici \u00d6zeti',
					paragraphs: [
						'O Code 1.152.0, \u00f6ntan\u0131ml\u0131 olarak kat\u0131 S\u0131f\u0131r Veri Saklama ile \u00e7al\u0131\u015fan h\u0131zl\u0131 ve gizli bir yapay zek\u00e2 destekli masa\u00fcst\u00fc \u00e7al\u0131\u015fma tezg\u00e2h\u0131 sunar.',
						'Her belge, hesap tablosu, sunum, 3B sahne ve devinim bile\u015fimi cihaz \u00fczerinde yerel olarak \u00fcretilir; telemetri ve harici CDN ba\u011f\u0131ml\u0131l\u0131\u011f\u0131 yoktur.',
					],
					callout: 'S\u0131f\u0131r Veri Saklama \u00f6ntan\u0131ml\u0131d\u0131r: istemler, kod ve ofis k\u00fct\u00fckleri yerel makineden asla ayr\u0131lmaz.',
				},
				{
					heading: 'Mimari ve S\u0131f\u0131r Veri Saklama',
					paragraphs: ['Masa\u00fcst\u00fc kabu\u011fu, markal\u0131 TypeScript \u00e7al\u0131\u015fma tezg\u00e2h\u0131n\u0131 JSON-RPC 2.0 \u00fczerinden sunulan bellek g\u00fcvenli Rust \u00c7ekirdek Motoru ile birle\u015ftirir.'],
					bullets: [
						'#![forbid(unsafe_code)] ve s\u0131f\u0131r harici paket i\u00e7eren Rust \u00c7ekirdek Motoru',
						'~/.o-code/engines/ alt\u0131nda g\u00f6m\u00fcl\u00fc Godot, Blender, FFmpeg ve LibreOffice \u00e7al\u0131\u015fma zamanlar\u0131',
						'Telemetri, \u00e7\u00f6kme y\u00fcklemesi ve istem saklama olmadan kat\u0131 S\u0131f\u0131r Veri Saklama',
						'Tek t\u0131kla ge\u00e7i\u015f yap\u0131labilen \u00e7evrimd\u0131\u015f\u0131 \u00d6z T\u00fcrk\u00e7e dil paketi',
					],
				},
				{
					heading: 'G\u00f6m\u00fcl\u00fc Yarat\u0131c\u0131 ve Ofis \u00c7ekirdekleri',
					paragraphs: ['D\u00f6rt etkile\u015fimli st\u00fcdyo, tek bir tutarl\u0131 siyah, beyaz ve k\u0131rm\u0131z\u0131 \u00e7al\u0131\u015fma alan\u0131n\u0131 payla\u015f\u0131r.'],
					bullets: [
						'Godot Oyun \u00c7ekirde\u011fi: 2B ve 3B etkile\u015fimli g\u00f6r\u00fcn\u00fcm, .tscn sahneleri ve GDScript 4',
						'Blender 3B \u00c7ekirde\u011fi: prosed\u00fcrel y\u00f6r\u00fcnge g\u00f6r\u00fcn\u00fcm\u00fc, OBJ, STL ve Python bpy d\u0131\u015fa aktar\u0131m\u0131',
						'Motion Devinim \u00c7ekirde\u011fi: 60 FPS anahtar kare zaman \u00e7izelgesi, WebM ve MP4 d\u0131\u015fa aktar\u0131m\u0131',
						'LibreOffice Belge \u00c7ekirde\u011fi: Yaz\u0131c\u0131, Hesap Tablosu ve Sunum ile OpenDocument, PDF, DOCX, XLSX ve PPTX',
					],
				},
				{
					heading: 'Lansman Haz\u0131rl\u0131k Denetim Listesi',
					paragraphs: ['\u00dcretim yap\u0131tlar\u0131 yay\u0131mlanmadan \u00f6nce t\u00fcm s\u00fcr\u00fcm kap\u0131lar\u0131 ge\u00e7melidir.'],
					bullets: [
						'Rust \u00c7ekirdek birim ve b\u00fct\u00fcnle\u015fme s\u0131namalar\u0131 s\u0131f\u0131r uyar\u0131yla ge\u00e7er',
						'TypeScript istemci t\u00fcr denetimi, derleme t\u00fcr denetimi ve katman denetimleri ge\u00e7er',
						'Windows x64 ve Linux x64 kurulumlar\u0131 do\u011frulanm\u0131\u015f SHA-256 \u00f6zetleriyle derlenir',
						'\u00dcretim yap\u0131tlar\u0131nda s\u0131f\u0131r eski marka izi ve s\u0131f\u0131r telemetri u\u00e7 noktas\u0131 kal\u0131r',
					],
					callout: 'O Code 1.152.0 s\u00fcr\u00fcm\u00fcn\u00fc Windows ve Linux i\u00e7in yerel \u00f6ncelikli g\u00fcvenle yay\u0131mlay\u0131n.',
				},
			],
		};
	}
	return {
		title: 'O Code 1.152.0 Production Launch Specification',
		subtitle: 'Embedded AI Development Workbench \u00b7 Zero Data Retention',
		author: 'O Code Product Engineering',
		date: '2026-12-26',
		summaryMetrics: [
			{ label: 'Release Version', value: '1.152.0' },
			{ label: 'Data Retention', value: 'Zero' },
			{ label: 'Rust Core', value: 'Memory-Safe' },
			{ label: 'Platforms', value: 'Windows & Linux' },
		],
		sections: [
			{
				heading: 'Executive Summary',
				paragraphs: [
					'O Code 1.152.0 ships a fast, private desktop workbench for AI-assisted engineering with strict Zero Data Retention enabled by default.',
					'Every document, spreadsheet, slide deck, 3D scene, and motion composition is generated and processed locally on the device with no telemetry and no external CDN dependencies.',
				],
				callout: 'Zero Data Retention is the default: prompts, code, and office files never leave the local machine.',
			},
			{
				heading: 'Architecture & Zero Data Retention',
				paragraphs: ['The desktop shell pairs a branded TypeScript workbench with a memory-safe Rust Core Engine exposed over JSON-RPC 2.0.'],
				bullets: [
					'Rust Core Engine with #![forbid(unsafe_code)] and zero external crates',
					'Embedded Godot, Blender, FFmpeg, and LibreOffice runtimes under ~/.o-code/engines/',
					'Strict Zero Data Retention with no telemetry, crash uploads, or prompt storage',
					'Offline \u00d6z T\u00fcrk\u00e7e language pack with one-click switching',
				],
			},
			{
				heading: 'Embedded Creative & Office Cores',
				paragraphs: ['Four interactive studios share one cohesive pitch-black, white, and crimson workspace.'],
				bullets: [
					'Godot Engine Core: 2D and 3D interactive viewports, .tscn scenes, and GDScript 4 runtime',
					'Blender 3D Core: procedural orbit viewport with OBJ, STL, and Python bpy export',
					'Motion Video Core: 60 FPS keyframe timeline with WebM and MP4 export',
					'LibreOffice Document Core: Writer, Calc, and Impress with OpenDocument, PDF, DOCX, XLSX, and PPTX output',
				],
			},
			{
				heading: 'Launch Readiness Checklist',
				paragraphs: ['All release gates must pass before production artifacts are published.'],
				bullets: [
					'Rust Core unit and integration tests pass with zero warnings',
					'TypeScript client typecheck, build tooling typecheck, and layer checks pass',
					'Windows x64 and Linux x64 installers build with verified SHA-256 checksums',
					'Zero legacy editor branding and zero telemetry endpoints remain in production artifacts',
				],
				callout: 'Ship O Code 1.152.0 on Windows and Linux with local-first confidence.',
			},
		],
	};
}

function makeSheetCell(raw: string, extra?: Omit<ILibreOfficeSheetCell, 'raw'>): ILibreOfficeSheetCell {
	return { raw, ...(extra ?? {}) };
}

/** Default Calc spreadsheet: O Code Q1-Q4 Production Launch Budget & Unit Economics. */
export function getDefaultSpreadsheet(isTr = false): ILibreOfficeSpreadsheet {
	const columns = isTr
		? ['\u00c7eyrek', 'Gelir', 'Maliyet', 'Br\u00fct K\u00e2r', 'Marj %']
		: ['Quarter', 'Revenue', 'Cost', 'Gross Profit', 'Margin %'];
	const periodLabels = isTr
		? ['1. \u00c7eyrek Lansman', '2. \u00c7eyrek \u00d6l\u00e7ekleme', '3. \u00c7eyrek Kurumsal', '4. \u00c7eyrek K\u00fcresel']
		: ['Q1 Launch', 'Q2 Scale', 'Q3 Enterprise', 'Q4 Global'];
	const revenue = [120000, 185000, 260000, 340000];
	const cost = [54000, 78000, 104000, 128000];
	const cells: Record<string, ILibreOfficeSheetCell> = {};
	for (let i = 0; i < 4; i++) {
		const row = i + 2;
		cells[`A${row}`] = makeSheetCell(periodLabels[i], { format: 'text' });
		cells[`B${row}`] = makeSheetCell(String(revenue[i]), { value: revenue[i], format: 'currency' });
		cells[`C${row}`] = makeSheetCell(String(cost[i]), { value: cost[i], format: 'currency' });
		cells[`D${row}`] = makeSheetCell(`=B${row}-C${row}`, { format: 'currency' });
		cells[`E${row}`] = makeSheetCell(`=(D${row}/B${row})*100`, { format: 'percent' });
	}
	const totalLabel = isTr ? 'Toplam' : 'Total';
	const averageLabel = isTr ? 'Ortalama' : 'Average';
	const peakLabel = isTr ? 'En \u0130yi \u00c7eyrek' : 'Best Quarter';
	const runRateLabel = isTr ? 'Ayl\u0131k H\u0131z' : 'Monthly Run-Rate';
	cells['A6'] = makeSheetCell(totalLabel, { format: 'text', bold: true });
	cells['B6'] = makeSheetCell('=SUM(B2:B5)', { format: 'currency', bold: true });
	cells['C6'] = makeSheetCell('=SUM(C2:C5)', { format: 'currency', bold: true });
	cells['D6'] = makeSheetCell('=SUM(D2:D5)', { format: 'currency', bold: true });
	cells['E6'] = makeSheetCell('=(D6/B6)*100', { format: 'percent', bold: true });
	cells['A7'] = makeSheetCell(averageLabel, { format: 'text' });
	cells['B7'] = makeSheetCell('=AVG(B2:B5)', { format: 'currency' });
	cells['C7'] = makeSheetCell('=AVG(C2:C5)', { format: 'currency' });
	cells['D7'] = makeSheetCell('=AVG(D2:D5)', { format: 'currency' });
	cells['E7'] = makeSheetCell('=AVG(E2:E5)', { format: 'percent' });
	cells['A8'] = makeSheetCell(peakLabel, { format: 'text' });
	cells['B8'] = makeSheetCell('=MAX(B2:B5)', { format: 'currency' });
	cells['C8'] = makeSheetCell('=MIN(C2:C5)', { format: 'currency' });
	cells['D8'] = makeSheetCell('=MAX(D2:D5)', { format: 'currency' });
	cells['E8'] = makeSheetCell('=MAX(E2:E5)', { format: 'percent' });
	cells['A9'] = makeSheetCell(runRateLabel, { format: 'text' });
	cells['B9'] = makeSheetCell('=ROUND(B6/12, 0)', { format: 'currency' });
	cells['C9'] = makeSheetCell('=ROUND(C6/12, 0)', { format: 'currency' });
	cells['D9'] = makeSheetCell('=ROUND(D6/12, 0)', { format: 'currency' });
	cells['E9'] = makeSheetCell('=COUNT(B2:B5)', { format: 'number' });
	return {
		name: isTr ? 'O Code Q1-Q4 \u00dcretim Lansman B\u00fct\u00e7esi' : 'O Code Q1-Q4 Production Launch Budget',
		columns,
		rows: 9,
		cells,
	};
}

/** Default Impress presentation: 5-slide 16:9 O Code Production Launch Deck. */
export function getDefaultPresentation(isTr = false): ILibreOfficePresentation {
	if (isTr) {
		return {
			title: 'O Code \u00dcretim Lansman Sunumu',
			author: 'O Code',
			aspectRatio: '16:9',
			slides: [
				{
					id: 'slide-1',
					title: 'O Code',
					subtitle: 'S\u0131f\u0131r Veri Saklama ile Daha H\u0131zl\u0131 Geli\u015ftirin',
					layout: 'title',
					bullets: ['Yerel \u00d6ncelikli Yapay Zek\u00e2 \u00c7al\u0131\u015fma Tezg\u00e2h\u0131', 'Bellek G\u00fcvenli Rust \u00c7ekirde\u011fi', 'Windows ve Linux \u0130\u00e7in Tasarland\u0131'],
					footer: 'O Code 1.152.0 \u00b7 \u00dcretim Lansman\u0131',
				},
				{
					id: 'slide-2',
					title: 'Lansman \u00d6l\u00e7\u00fctleri',
					subtitle: '\u00dcretim \u00d6l\u00e7e\u011fi Anl\u0131k G\u00f6r\u00fcn\u00fcm\u00fc',
					layout: 'metrics',
					bullets: ['\u00d6ntan\u0131ml\u0131 S\u0131f\u0131r Telemetri', 'JSON-RPC 2.0 \u00dcze\u00e7rinden Yerel Rust \u00c7ekirde\u011fi', 'D\u00f6rt G\u00f6m\u00fcl\u00fc St\u00fcdyo \u00c7ekirde\u011fi'],
					metrics: [
						{ label: 'Veri Saklama', value: 'S\u0131f\u0131r' },
						{ label: 'Rust \u00c7ekirde\u011fi', value: 'Bellek G\u00fcvenli' },
						{ label: 'G\u00f6m\u00fcl\u00fc \u00c7ekirdek', value: '4' },
						{ label: 'Platformlar', value: 'Windows + Linux' },
					],
				},
				{
					id: 'slide-3',
					title: 'Yarat\u0131c\u0131 ve Ofis \u00c7ekirdekleri',
					subtitle: 'Tek St\u00fcdyo, D\u00f6rt \u00c7al\u0131\u015fma Zaman\u0131',
					layout: 'two-column',
					bullets: [
						'Godot Oyun \u00c7ekirde\u011fi',
						'Blender 3B \u00c7ekirde\u011fi',
						'Motion Devinim \u00c7ekirde\u011fi',
						'LibreOffice Belge \u00c7ekirde\u011fi',
						'Yaz\u0131c\u0131 \u00b7 Hesap Tablosu \u00b7 Sunum',
						'Ba\u015fs\u0131z PDF, DOCX, XLSX ve PPTX',
					],
				},
				{
					id: 'slide-4',
					title: 'Lansman Yol Haritas\u0131',
					subtitle: 'Belirtimden K\u00fcresel S\u00fcr\u00fcme',
					layout: 'roadmap',
					bullets: [
						'1. \u00c7eyrek - Temel Platform ve ZDR Denetimi',
						'2. \u00c7eyrek - G\u00f6m\u00fcl\u00fc \u00c7ekirdekler ve Rust Core',
						'3. \u00c7eyrek - Kurumsal Profiller ve Dil Paketi',
						'4. \u00c7eyrek - K\u00fcresel Lansman ve Open VSX',
					],
				},
				{
					id: 'slide-5',
					title: 'Yay\u0131na Haz\u0131r',
					subtitle: 'O Code 1.152.0 \u00b7 Yerel, Gizli, H\u0131zl\u0131',
					layout: 'closing',
					bullets: ['Yerle\u015fik \u00d6z T\u00fcrk\u00e7e ve \u0130ngilizce', '\u00d6ntan\u0131ml\u0131 S\u0131f\u0131r Telemetri'],
					footer: 'Te\u015fekk\u00fcrler \u00b7 O Code',
				},
			],
		};
	}
	return {
		title: 'O Code Production Launch Deck',
		author: 'O Code',
		aspectRatio: '16:9',
		slides: [
			{
				id: 'slide-1',
				title: 'O Code',
				subtitle: 'Ship Faster with Zero Data Retention',
				layout: 'title',
				bullets: ['Local First AI Workbench', 'Memory-Safe Rust Core', 'Built for Windows and Linux'],
				footer: 'O Code 1.152.0 \u00b7 Production Launch',
			},
			{
				id: 'slide-2',
				title: 'Launch Metrics',
				subtitle: 'Production Scale Snapshot',
				layout: 'metrics',
				bullets: ['Zero Telemetry by Default', 'Native Rust Core Over JSON-RPC 2.0', 'Four Embedded Studio Cores'],
				metrics: [
					{ label: 'Data Retention', value: 'Zero' },
					{ label: 'Rust Core', value: 'Memory-Safe' },
					{ label: 'Embedded Cores', value: '4' },
					{ label: 'Platforms', value: 'Windows + Linux' },
				],
			},
			{
				id: 'slide-3',
				title: 'Creative & Office Cores',
				subtitle: 'One Studio, Four Runtimes',
				layout: 'two-column',
				bullets: [
					'Godot Engine Core',
					'Blender 3D Core',
					'Motion Video Core',
					'LibreOffice Document Core',
					'Writer \u00b7 Calc \u00b7 Impress',
					'Headless PDF, DOCX, XLSX & PPTX',
				],
			},
			{
				id: 'slide-4',
				title: 'Launch Roadmap',
				subtitle: 'From Spec to Global Release',
				layout: 'roadmap',
				bullets: [
					'Q1 - Core Platform & ZDR Audit',
					'Q2 - Embedded Cores & Rust Core',
					'Q3 - Enterprise Profiles & Language Pack',
					'Q4 - Global Launch & Open VSX',
				],
			},
			{
				id: 'slide-5',
				title: 'Ready to Ship',
				subtitle: 'O Code 1.152.0 \u00b7 Local, Private, Fast',
				layout: 'closing',
				bullets: ['Built-In \u00d6z T\u00fcrk\u00e7e & English', 'Zero Telemetry by Default'],
				footer: 'Thank You \u00b7 O Code',
			},
		],
	};
}

const OFFICE_CALC_KEYWORDS_RE = /b\u00fct\u00e7e|tablo|fatura|gelir|maliyet|hesap|calc|sheet|budget|invoice|forecast|revenue|roi/i;
const OFFICE_IMPRESS_KEYWORDS_RE = /sunum|slayt|lansman|pitch|deck|slide|impress|presentation/i;
const OFFICE_TURKISH_RE = /[\u00e7\u011f\u0131\u00f6\u015f\u00fc\u00c7\u011e\u0130\u00d6\u015e\u00dc]|\b(?:sunum|slayt|lansman|rapor|tablo|fatura|gelir|maliyet|hesap|belge|taslak|ile|ve|bir|i\u00e7in)\b/i;

/** Detects the best LibreOffice app mode for a natural-language prompt. */
export function detectOfficeMode(prompt: string): LibreOfficeAppMode {
	const text = typeof prompt === 'string' ? prompt : '';
	if (OFFICE_CALC_KEYWORDS_RE.test(text)) {
		return 'calc';
	}
	if (OFFICE_IMPRESS_KEYWORDS_RE.test(text)) {
		return 'impress';
	}
	return 'writer';
}

/** Deterministically converts a prompt into an ASCII kebab-case file slug. */
export function slugifyOfficePrompt(prompt: string, fallback = 'ocode-office'): string {
	const map: Record<string, string> = {
		'\u00e7': 'c', '\u00c7': 'c', '\u011f': 'g', '\u011e': 'g', '\u0131': 'i', '\u0130': 'i',
		'\u00f6': 'o', '\u00d6': 'o', '\u015f': 's', '\u015e': 's', '\u00fc': 'u', '\u00dc': 'u',
		'\u00e2': 'a', '\u00c2': 'a', '\u00ee': 'i', '\u00db': 'u', '\u00fb': 'u',
	};
	const ascii = String(prompt ?? '').replace(/[\u00c0-\u017f]/g, ch => map[ch] ?? ch).toLowerCase();
	const slug = ascii.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
	return slug || fallback;
}

const OFFICE_CONNECTORS: ReadonlySet<string> = new Set([
	'a', 'an', 'the', 'and', 'or', 'of', 'for', 'to', 'in', 'with', 'on', 'by', 'at',
	've', 'veya', 'ile', 'i\u00e7in', 'gibi', 'kadar', 'g\u00f6re', 'de', 'da',
]);

const OFFICE_ACRONYMS: ReadonlySet<string> = new Set([
	'AI', 'ZDR', 'ROI', 'PDF', 'DOCX', 'XLSX', 'PPTX', 'ODT', 'ODS', 'ODP', 'ODF', 'API', 'OSS', 'UI', 'UX', 'KPI', 'Q1', 'Q2', 'Q3', 'Q4',
]);

function upperFirstOfficeWord(word: string, isTr: boolean): string {
	if (!word) {
		return word;
	}
	const first = word.charAt(0);
	const upper = isTr && first === 'i' ? '\u0130' : (first.toUpperCase());
	return `${upper}${word.slice(1).toLowerCase()}`;
}

function toOfficeTitleCase(text: string, isTr: boolean): string {
	const words = text.split(/\s+/).filter(Boolean);
	return words.map((word, index) => {
		const lower = word.toLowerCase();
		if (index > 0 && OFFICE_CONNECTORS.has(lower)) {
			return lower;
		}
		const upper = word.toUpperCase();
		if (OFFICE_ACRONYMS.has(upper)) {
			return upper;
		}
		const stripped = word.replace(/[^A-Za-z0-9\u00c0-\u017f]/g, '');
		if (stripped.length >= 2 && stripped === stripped.toUpperCase()) {
			return upperFirstOfficeWord(lower, isTr);
		}
		return `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
	}).join(' ');
}

function extractPromptTitle(prompt: string, fallback: string, isTr: boolean): string {
	const text = String(prompt ?? '').trim();
	if (!text) {
		return fallback;
	}
	const quoted = /["'\u201c\u201d\u2018\u2019]([^"'\u201c\u201d\u2018\u2019]{2,60})["'\u201c\u201d\u2018\u2019]/.exec(text);
	if (quoted) {
		return toOfficeTitleCase(quoted[1].trim(), isTr);
	}
	const firstLine = text.split(/\r?\n/)[0].trim();
	const cleaned = firstLine
		.replace(/^(?:please\s+)?(?:create|generate|make|build|prepare|write|draft|design|plan)\s+(?:an?\s+|the\s+)?/i, '')
		.replace(/^(?:l\u00fctfen\s+)?(?:olu\u015ftur|olu\u015fturun|haz\u0131rla|haz\u0131rlay\u0131n|yap|yap\u0131n|\u00fcret|\u00fcretin|tasarla|tasarlay\u0131n|yaz|yaz\u0131n)\s*/i, '')
		.replace(/[.!?]+$/g, '')
		.trim();
	if (!cleaned) {
		return fallback;
	}
	const words = cleaned.split(/\s+/).filter(Boolean);
	const shortened = words.slice(0, 9).join(' ');
	const trimmed = shortened.length > 60 ? shortened.slice(0, 57).trim() : shortened;
	return toOfficeTitleCase(trimmed, isTr) || fallback;
}

function extractPromptNumbers(text: string): number[] {
	const numbers: number[] = [];
	const re = /\d[\d,]*(?:\.\d+)?/g;
	let match: RegExpExecArray | null;
	while ((match = re.exec(text)) !== null) {
		const parsed = Number(match[0].replace(/,/g, ''));
		if (Number.isFinite(parsed) && !numbers.includes(parsed)) {
			numbers.push(parsed);
		}
		if (numbers.length >= 8) {
			break;
		}
	}
	return numbers;
}

function extractPromptClauses(prompt: string, isTr: boolean): string[] {
	const clauses = String(prompt ?? '')
		.split(/[\r\n;]+|,\s*/)
		.map(part => part.replace(/\s+/g, ' ').trim())
		.filter(part => part.length >= 3 && part.length <= 120)
		.map(part => part
			.replace(/^(?:please\s+)?(?:create|generate|make|build|prepare|write|draft|design|plan)\s+(?:an?\s+|the\s+)?/i, '')
			.replace(/^(?:l\u00fctfen\s+)?(?:olu\u015ftur|olu\u015fturun|haz\u0131rla|haz\u0131rlay\u0131n|yap|yap\u0131n|\u00fcret|\u00fcretin|tasarla|tasarlay\u0131n|yaz|yaz\u0131n)\s*/i, '')
			.trim())
		.filter(part => part.length >= 2);
	const unique: string[] = [];
	for (const clause of clauses) {
		const cased = toOfficeTitleCase(clause, isTr);
		if (cased && !unique.includes(cased)) {
			unique.push(cased);
		}
		if (unique.length >= 8) {
			break;
		}
	}
	return unique;
}

function buildPromptMetrics(numbers: readonly number[], isTr: boolean): ReadonlyArray<{ readonly label: string; readonly value: string }> {
	if (numbers.length > 0) {
		return numbers.slice(0, 4).map((num, index) => ({
			label: isTr ? `\u00d6l\u00e7\u00fct ${index + 1}` : `Metric ${index + 1}`,
			value: formatSpreadsheetNumber(num, 2),
		}));
	}
	if (isTr) {
		return [
			{ label: 'Sahip', value: 'O Code' },
			{ label: 'Veri Saklama', value: 'S\u0131f\u0131r' },
			{ label: '\u00c7al\u0131\u015fma Zaman\u0131', value: 'Yerel' },
		];
	}
	return [
		{ label: 'Owner', value: 'O Code' },
		{ label: 'Data Retention', value: 'Zero' },
		{ label: 'Runtime', value: 'Local' },
	];
}

function buildWriterBundleFromPrompt(prompt: string, isTr: boolean, mode: LibreOfficeAppMode): ILibreOfficeOfficeBundle {
	const fallbackTitle = isTr ? 'O Code Belge Tasla\u011f\u0131' : 'O Code Office Document';
	const title = extractPromptTitle(prompt, fallbackTitle, isTr);
	const slug = slugifyOfficePrompt(prompt, 'ocode-document');
	const numbers = extractPromptNumbers(prompt);
	const clauses = extractPromptClauses(prompt, isTr);
	const summaryMetrics = buildPromptMetrics(numbers, isTr);

	const highlightBullets = clauses.length > 0
		? clauses.slice(0, 6)
		: (isTr
			? ['Yerel \u00f6ncelikli belge i\u015fleme', 'S\u0131f\u0131r veri saklama', 'OpenDocument uyumlu \u00e7\u0131kt\u0131']
			: ['Local-first document processing', 'Zero Data Retention by default', 'OpenDocument compatible output']);

	const planBullets = isTr
		? [
			`${title} i\u00e7in kapsam\u0131, sahipleri ve ba\u015far\u0131 \u00f6l\u00e7\u00fctlerini tan\u0131mlay\u0131n`,
			'Tasla\u011f\u0131 OpenDocument bi\u00e7iminde d\u00fczenleyin ve yerel olarak do\u011frulay\u0131n',
			'Ba\u015fs\u0131z LibreOffice ile PDF ve DOCX \u00e7\u0131kt\u0131lar\u0131n\u0131 \u00fcretin',
		]
		: [
			`Define scope, owners, and success criteria for ${title}`,
			'Edit the OpenDocument draft and review every section locally',
			'Export PDF and DOCX deliverables with headless LibreOffice Core',
		];

	const metricsParagraph = numbers.length > 0
		? (isTr
			? `\u0130stemden \u00e7\u0131kar\u0131lan say\u0131sal de\u011ferler: ${numbers.slice(0, 6).map(num => formatSpreadsheetNumber(num, 2)).join(', ')}.`
			: `Numeric targets extracted from the prompt: ${numbers.slice(0, 6).map(num => formatSpreadsheetNumber(num, 2)).join(', ')}.`)
		: (isTr
			? 'Bu belge i\u00e7in say\u0131sal hedefler eklendi\u011finde \u00f6zet \u00f6l\u00e7\u00fct kartlar\u0131 otomatik g\u00fcncellenir.'
			: 'Summary metric cards update automatically when numeric targets are added to this document.');

	const document: ILibreOfficeDocument = {
		title,
		subtitle: isTr ? 'O Code LibreOffice Belge \u00c7ekirde\u011fi ile Yerel Olarak Olu\u015fturuldu' : 'Generated Locally with O Code LibreOffice Document Core',
		author: 'O Code',
		date: '2026-12-26',
		summaryMetrics,
		sections: [
			{
				heading: isTr ? 'Genel Bak\u0131\u015f' : 'Overview',
				paragraphs: [
					isTr
						? `${title} belgesi, S\u0131f\u0131r Veri Saklama ile yerel istemden t\u00fcretilen amac\u0131, kapsam\u0131 ve teslim plan\u0131n\u0131 \u00f6zetler.`
						: `The ${title} document outlines the objective, scope, and delivery plan derived from the local prompt with Zero Data Retention.`,
					metricsParagraph,
				],
				callout: isTr
					? 'A\u015fa\u011f\u0131daki her b\u00f6l\u00fcm bu cihazda belirlenimci olarak \u00fcretildi; hi\u00e7bir istem verisi makineden ayr\u0131lmaz.'
					: 'Every section below was generated deterministically on this device; no prompt data leaves the machine.',
			},
			{
				heading: isTr ? 'Temel Noktalar' : 'Key Highlights',
				paragraphs: [
					isTr
						? 'A\u015fa\u011f\u0131daki maddeler istemden \u00e7\u0131kar\u0131lan ana gereksinimleri \u00f6zetler.'
						: 'The following items summarize the primary requirements captured from the prompt.',
				],
				bullets: highlightBullets,
			},
			{
				heading: isTr ? 'Eylem Plan\u0131' : 'Action Plan',
				paragraphs: [],
				bullets: planBullets,
			},
			{
				heading: isTr ? 'Sonraki Ad\u0131mlar' : 'Next Steps',
				paragraphs: [
					isTr
						? `${title} belgesini \u00e7al\u0131\u015fma alan\u0131na yaz\u0131n, ard\u0131ndan ba\u015fs\u0131z LibreOffice ile PDF veya DOCX olarak d\u00f6n\u00fc\u015ft\u00fcr\u00fcn.`
						: `Write the ${title} document to the workspace, then convert it to PDF or DOCX with headless LibreOffice Core.`,
				],
				callout: isTr ? 'T\u00fcm i\u015flemler yereldir ve S\u0131f\u0131r Veri Saklama alt\u0131nda \u00e7al\u0131\u015f\u0131r.' : 'All processing stays local under strict Zero Data Retention.',
			},
		],
	};

	const files: Record<string, string> = {
		[`${slug}.fodt`]: serializeFodt(document),
		[`${slug}.md`]: serializeWriterMarkdown(document),
	};
	const primaryFile = `${slug}.fodt`;
	return {
		mode,
		slug,
		title,
		document,
		files,
		primaryFile,
		summary: isTr
			? `"${title}" Yaz\u0131c\u0131 belgesi olu\u015fturuldu (${Object.keys(files).length} k\u00fct\u00fck: .fodt + .md)`
			: `Generated Writer document "${title}" (${Object.keys(files).length} files: .fodt + .md)`,
	};
}

function buildCalcBundleFromPrompt(prompt: string, isTr: boolean, mode: LibreOfficeAppMode): ILibreOfficeOfficeBundle {
	const fallbackTitle = isTr ? 'O Code B\u00fct\u00e7e Tablosu' : 'O Code Budget Sheet';
	const title = extractPromptTitle(prompt, fallbackTitle, isTr);
	const slug = slugifyOfficePrompt(prompt, 'ocode-spreadsheet');
	const numbers = extractPromptNumbers(prompt);
	const amounts = numbers.filter(num => num >= 100);
	const baseRevenue = amounts.length > 0 ? amounts[0] : 120000;
	const baseCost = amounts.length > 1 && amounts[1] < baseRevenue ? amounts[1] : Math.round(baseRevenue * 0.45);

	const detectedQuarters: string[] = [];
	const qRe = /q([1-4])/gi;
	let qMatch: RegExpExecArray | null;
	while ((qMatch = qRe.exec(prompt)) !== null) {
		const label = `Q${qMatch[1].toUpperCase()}`;
		if (!detectedQuarters.includes(label)) {
			detectedQuarters.push(label);
		}
	}
	const periodLabels = detectedQuarters.length >= 2
		? detectedQuarters.slice(0, 4)
		: ['Q1', 'Q2', 'Q3', 'Q4'];
	const revenueFactors = [1, 1.25, 1.6, 2.05];
	const costRates = [0.45, 0.42, 0.4, 0.38];
	const useAmountsAsRevenue = amounts.length >= 4;
	const revenueValues = periodLabels.map((_, index) => useAmountsAsRevenue ? amounts[index] : Math.round(baseRevenue * revenueFactors[index]));
	const costValues = periodLabels.map((_, index) => {
		if (amounts.length >= 2 && index === 0) {
			return baseCost;
		}
		if (useAmountsAsRevenue && amounts.length >= 6) {
			return amounts[4 + index];
		}
		return Math.round(revenueValues[index] * costRates[index]);
	});

	const columns = isTr
		? ['\u00c7eyrek', 'Gelir', 'Maliyet', 'Br\u00fct K\u00e2r', 'Marj %']
		: ['Quarter', 'Revenue', 'Cost', 'Gross Profit', 'Margin %'];
	const cells: Record<string, ILibreOfficeSheetCell> = {};
	for (let i = 0; i < periodLabels.length; i++) {
		const row = i + 2;
		const label = isTr ? `${periodLabels[i].replace('Q', '')}. \u00c7eyrek` : periodLabels[i];
		cells[`A${row}`] = makeSheetCell(label, { format: 'text' });
		cells[`B${row}`] = makeSheetCell(String(revenueValues[i]), { value: revenueValues[i], format: 'currency' });
		cells[`C${row}`] = makeSheetCell(String(costValues[i]), { value: costValues[i], format: 'currency' });
		cells[`D${row}`] = makeSheetCell(`=B${row}-C${row}`, { format: 'currency' });
		cells[`E${row}`] = makeSheetCell(`=(D${row}/B${row})*100`, { format: 'percent' });
	}
	const lastPeriodRow = periodLabels.length + 1;
	const totalRow = lastPeriodRow + 1;
	const averageRow = totalRow + 1;
	const peakRow = averageRow + 1;
	const runRateRow = peakRow + 1;
	cells[`A${totalRow}`] = makeSheetCell(isTr ? 'Toplam' : 'Total', { format: 'text', bold: true });
	cells[`B${totalRow}`] = makeSheetCell(`=SUM(B2:B${lastPeriodRow})`, { format: 'currency', bold: true });
	cells[`C${totalRow}`] = makeSheetCell(`=SUM(C2:C${lastPeriodRow})`, { format: 'currency', bold: true });
	cells[`D${totalRow}`] = makeSheetCell(`=SUM(D2:D${lastPeriodRow})`, { format: 'currency', bold: true });
	cells[`E${totalRow}`] = makeSheetCell(`=(D${totalRow}/B${totalRow})*100`, { format: 'percent', bold: true });
	cells[`A${averageRow}`] = makeSheetCell(isTr ? 'Ortalama' : 'Average', { format: 'text' });
	cells[`B${averageRow}`] = makeSheetCell(`=AVG(B2:B${lastPeriodRow})`, { format: 'currency' });
	cells[`C${averageRow}`] = makeSheetCell(`=AVG(C2:C${lastPeriodRow})`, { format: 'currency' });
	cells[`D${averageRow}`] = makeSheetCell(`=AVG(D2:D${lastPeriodRow})`, { format: 'currency' });
	cells[`E${averageRow}`] = makeSheetCell(`=AVG(E2:E${lastPeriodRow})`, { format: 'percent' });
	cells[`A${peakRow}`] = makeSheetCell(isTr ? 'En \u0130yi \u00c7eyrek' : 'Best Quarter', { format: 'text' });
	cells[`B${peakRow}`] = makeSheetCell(`=MAX(B2:B${lastPeriodRow})`, { format: 'currency' });
	cells[`C${peakRow}`] = makeSheetCell(`=MIN(C2:C${lastPeriodRow})`, { format: 'currency' });
	cells[`D${peakRow}`] = makeSheetCell(`=MAX(D2:D${lastPeriodRow})`, { format: 'currency' });
	cells[`E${peakRow}`] = makeSheetCell(`=MAX(E2:E${lastPeriodRow})`, { format: 'percent' });
	cells[`A${runRateRow}`] = makeSheetCell(isTr ? 'Ayl\u0131k H\u0131z' : 'Monthly Run-Rate', { format: 'text' });
	cells[`B${runRateRow}`] = makeSheetCell(`=ROUND(B${totalRow}/12, 0)`, { format: 'currency' });
	cells[`C${runRateRow}`] = makeSheetCell(`=ROUND(C${totalRow}/12, 0)`, { format: 'currency' });
	cells[`D${runRateRow}`] = makeSheetCell(`=ROUND(D${totalRow}/12, 0)`, { format: 'currency' });
	cells[`E${runRateRow}`] = makeSheetCell(`=COUNT(B2:B${lastPeriodRow})`, { format: 'number' });

	const spreadsheet: ILibreOfficeSpreadsheet = {
		name: title,
		columns,
		rows: runRateRow,
		cells,
	};
	const evaluation = evaluateSpreadsheet(spreadsheet);
	const files: Record<string, string> = {
		[`${slug}.fods`]: serializeFods(spreadsheet),
		[`${slug}.csv`]: serializeCsv(spreadsheet),
	};
	const primaryFile = `${slug}.fods`;
	return {
		mode,
		slug,
		title,
		spreadsheet,
		files,
		primaryFile,
		summary: isTr
			? `"${title}" Hesap tablosu olu\u015fturuldu (${evaluation.formulaCount} canl\u0131 form\u00fcl, ${Object.keys(files).length} k\u00fct\u00fck: .fods + .csv)`
			: `Generated Calc spreadsheet "${title}" (${evaluation.formulaCount} live formulas, ${Object.keys(files).length} files: .fods + .csv)`,
	};
}

function buildImpressBundleFromPrompt(prompt: string, isTr: boolean, mode: LibreOfficeAppMode): ILibreOfficeOfficeBundle {
	const fallbackTitle = isTr ? 'O Code Sunum Tasla\u011f\u0131' : 'O Code Presentation Deck';
	const title = extractPromptTitle(prompt, fallbackTitle, isTr);
	const slug = slugifyOfficePrompt(prompt, 'ocode-presentation');
	const numbers = extractPromptNumbers(prompt);
	const clauses = extractPromptClauses(prompt, isTr);
	const metrics = buildPromptMetrics(numbers, isTr);
	const footerText = (index: number): string => `${title} \u00b7 ${index + 1} / 5`;

	const titleBullets = clauses.length > 0
		? clauses.slice(0, 3)
		: (isTr
			? ['Yerel \u00d6ncelikli Yapay Zek\u00e2 \u00c7al\u0131\u015fma Tezg\u00e2h\u0131', 'Bellek G\u00fcvenli Rust \u00c7ekirde\u011fi', 'S\u0131f\u0131r Veri Saklama']
			: ['Local First AI Workbench', 'Memory-Safe Rust Core', 'Zero Data Retention']);
	const scopeBullets = clauses.length >= 2
		? clauses.slice(0, 6)
		: (isTr
			? ['Godot Oyun \u00c7ekirde\u011fi', 'Blender 3B \u00c7ekirde\u011fi', 'Motion Devinim \u00c7ekirde\u011fi', 'LibreOffice Belge \u00c7ekirde\u011fi', 'Yaz\u0131c\u0131 \u00b7 Hesap Tablosu \u00b7 Sunum', 'Ba\u015fs\u0131z PDF, DOCX, XLSX ve PPTX']
			: ['Godot Engine Core', 'Blender 3D Core', 'Motion Video Core', 'LibreOffice Document Core', 'Writer \u00b7 Calc \u00b7 Impress', 'Headless PDF, DOCX, XLSX & PPTX']);
	const roadmapBullets = clauses.length >= 4
		? clauses.slice(0, 4)
		: (isTr
			? ['Kapsam ve Sahipleri Belirleyin', 'Yerel Tasla\u011f\u0131 Olu\u015fturun ve Do\u011frulay\u0131n', 'Kalite Denetimi ve ZDR Do\u011frulamas\u0131 Yap\u0131n', 'Lansman\u0131 Yay\u0131nlay\u0131n ve \u00d6l\u00e7\u00fcn']
			: ['Define Scope & Owners', 'Build and Validate Local Draft', 'Run Quality and ZDR Audit', 'Ship Launch and Measure Impact']);

	const presentation: ILibreOfficePresentation = {
		title,
		author: 'O Code',
		aspectRatio: '16:9',
		slides: [
			{
				id: 'slide-1',
				title,
				subtitle: isTr ? 'O Code LibreOffice Belge \u00c7ekirde\u011fi ile Olu\u015fturuldu' : 'Generated with O Code LibreOffice Document Core',
				layout: 'title',
				bullets: titleBullets,
				footer: footerText(0),
			},
			{
				id: 'slide-2',
				title: isTr ? 'Temel \u00d6l\u00e7\u00fctler' : 'Key Metrics',
				subtitle: isTr ? 'Say\u0131sal G\u00f6r\u00fcn\u00fcm' : 'Quantitative Snapshot',
				layout: 'metrics',
				bullets: [],
				metrics,
				footer: footerText(1),
			},
			{
				id: 'slide-3',
				title: isTr ? 'Kapsam ve \u00d6ne \u00c7\u0131kanlar' : 'Scope & Highlights',
				subtitle: isTr ? '\u0130stem \u00c7\u00f6z\u00fcmlemesi' : 'Prompt Breakdown',
				layout: 'two-column',
				bullets: scopeBullets,
				footer: footerText(2),
			},
			{
				id: 'slide-4',
				title: isTr ? 'Uygulama Yol Haritas\u0131' : 'Implementation Roadmap',
				subtitle: isTr ? 'Plandan Lansmana' : 'From Plan to Launch',
				layout: 'roadmap',
				bullets: roadmapBullets,
				footer: footerText(3),
			},
			{
				id: 'slide-5',
				title: isTr ? 'Te\u015fekk\u00fcrler' : 'Thank You',
				subtitle: title,
				layout: 'closing',
				bullets: isTr
					? ['\u00d6ntan\u0131ml\u0131 S\u0131f\u0131r Veri Saklama', 'Yerel \u00d6ncelikli Yapay Zek\u00e2 \u00c7al\u0131\u015fma Tezg\u00e2h\u0131']
					: ['Zero Data Retention by Default', 'Local First AI Workbench'],
				footer: footerText(4),
			},
		],
	};
	const files: Record<string, string> = {
		[`${slug}.fodp`]: serializeFodp(presentation),
	};
	const primaryFile = `${slug}.fodp`;
	return {
		mode,
		slug,
		title,
		presentation,
		files,
		primaryFile,
		summary: isTr
			? `"${title}" Sunumu olu\u015fturuldu (${presentation.slides.length} slayt, 16:9, .fodp)`
			: `Generated Impress presentation "${title}" (${presentation.slides.length} slides, 16:9, .fodp)`,
	};
}

/**
 * Deterministically generates a complete LibreOffice office bundle (Writer,
 * Calc or Impress) from a natural-language prompt in English or Turkish.
 * Auto-detects the target app mode unless `preferredMode` is provided.
 */
export function generateOfficeFromPrompt(prompt: string, preferredMode?: LibreOfficeAppMode): ILibreOfficeOfficeBundle {
	const text = typeof prompt === 'string' ? prompt.trim() : '';
	const mode: LibreOfficeAppMode = preferredMode === 'writer' || preferredMode === 'calc' || preferredMode === 'impress'
		? preferredMode
		: detectOfficeMode(text);
	const isTr = OFFICE_TURKISH_RE.test(text);
	switch (mode) {
		case 'calc':
			return buildCalcBundleFromPrompt(text, isTr, mode);
		case 'impress':
			return buildImpressBundleFromPrompt(text, isTr, mode);
		default:
			return buildWriterBundleFromPrompt(text, isTr, mode);
	}
}

//#endregion
