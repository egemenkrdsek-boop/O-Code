/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import {
	getAnalysisModeTitle,
	OCODE_ANALYSIS_MODES,
	type IAnalysisFileInput,
	type IAnalysisReport,
} from '../../../../../platform/ocode/common/ocodeAnalysisTypes.js';
import {
	buildSwarmFixBrief,
	formatReportAsMarkdown,
	runAnalysisByMode,
	runArchitectureAnalysis,
	runDebugAnalysis,
	runSecurityAnalysis,
	runTechnicalDebtAnalysis,
} from '../../common/analyzers.js';

function makeFile(relativePath: string, lines: readonly string[]): IAnalysisFileInput {
	return { relativePath, content: lines.join('\n') };
}

function findingsForRule(report: IAnalysisReport, ruleId: string) {
	return report.findings.filter(finding => finding.ruleId === ruleId);
}

suite('O Code Debug Analysis', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('correlates Node.js stack trace frames with workspace files and surfaces root error', () => {
		const appFile = makeFile('src/app.ts', [
			'export function runJob(payload: { id?: string }) {',
			'  const id = payload.id;',
			'  if (id === undefined) {',
			'    throw new Error("missing id");',
			'  }',
			'  return id;',
			'}',
			'',
			'export function start() {',
			'  const payload: { id?: string } = {};',
			'  const value = payload.id;',
			'  return runJob({ id: value });',
			'}',
		]);
		const errorLog = [
			'TypeError: Cannot read properties of undefined (reading "id")',
			'    at runJob (/workspace/src/app.ts:12:9)',
			'    at Object.<anonymous> (/workspace/src/main.ts:4:1)',
		].join('\n');

		const report = runDebugAnalysis([appFile], errorLog);

		assert.strictEqual(report.mode, 'debug');
		assert.strictEqual(report.filesScanned, 1);
		assert.strictEqual(report.linesScanned, 13);
		assert.strictEqual(report.metrics.rootError, 'TypeError: Cannot read properties of undefined (reading "id")');
		assert.strictEqual(report.metrics.stackFrames, 2);
		assert.strictEqual(report.metrics.correlatedFrames, 1);

		const frameFindings = findingsForRule(report, 'DBG-000');
		assert.strictEqual(frameFindings.length, 1);
		const frame = frameFindings[0];
		assert.strictEqual(frame.filePath, 'src/app.ts');
		assert.strictEqual(frame.line, 12);
		assert.strictEqual(frame.column, 9);
		assert.strictEqual(frame.severity, 'high');
		assert.ok(frame.title.includes('Correlated Crash Frame: TypeError'));
		assert.ok(frame.message.includes('src/app.ts:12:9'));
		assert.ok(frame.message.includes('runJob()'));
		assert.ok(frame.snippet?.includes('runJob'));
		assert.ok(frame.remediation.includes('src/app.ts:12:9'));
	});

	test('correlates Python traceback deepest frame and GDScript res:// frames', () => {
		const appFile = makeFile('pkg/app.py', [
			'def main():',
			'    return utils.load()',
		]);
		const utilsFile = makeFile('pkg/utils.py', [
			'def load():',
			'    data = {}',
			'    return data["missing_key"]',
		]);
		const pythonLog = [
			'Traceback (most recent call last):',
			'  File "/home/user/pkg/app.py", line 2, in main',
			'    return utils.load()',
			'  File "/home/user/pkg/utils.py", line 3, in load',
			'    return data["missing_key"]',
			'KeyError: \'missing_key\'',
		].join('\n');

		const pythonReport = runDebugAnalysis([appFile, utilsFile], pythonLog);
		const pythonFrame = findingsForRule(pythonReport, 'DBG-000')[0];
		assert.strictEqual(pythonFrame.filePath, 'pkg/utils.py');
		assert.strictEqual(pythonFrame.line, 3);
		assert.ok(pythonFrame.title.includes('KeyError'));
		assert.strictEqual(pythonReport.metrics.correlatedFrames, 2);

		const playerFile = makeFile('scripts/player.gd', [
			'extends CharacterBody2D',
			'',
			'func _ready() -> void:',
			'	var missing := get_node("Missing")',
			'	missing.queue_free()',
		]);
		const gdscriptLog = [
			'SCRIPT ERROR: Invalid call. Nonexistent function \'queue_free\' in base \'Nil\'.',
			'   at: _ready (res://scripts/player.gd:5)',
		].join('\n');
		const gdscriptReport = runDebugAnalysis([playerFile], gdscriptLog);
		const gdscriptFrame = findingsForRule(gdscriptReport, 'DBG-000')[0];
		assert.strictEqual(gdscriptFrame.filePath, 'scripts/player.gd');
		assert.strictEqual(gdscriptFrame.line, 5);
		assert.ok(gdscriptFrame.title.includes('GDScript'));
	});

	test('correlates TypeScript compiler diagnostics and Rust errors', () => {
		const tsFile = makeFile('src/main.ts', [
			'const a = 1;',
			'const b = 2;',
			'const c = 3;',
			'const d = 4;',
			'const e = 5;',
			'const f = 6;',
			'const broken: number = "text";',
		]);
		const tsLog = 'src/main.ts(7,7): error TS2322: Type \'string\' is not assignable to type \'number\'.';
		const tsReport = runDebugAnalysis([tsFile], tsLog);
		const tsFinding = findingsForRule(tsReport, 'DBG-000')[0];
		assert.strictEqual(tsFinding.filePath, 'src/main.ts');
		assert.strictEqual(tsFinding.line, 7);
		assert.strictEqual(tsFinding.column, 7);
		assert.ok(tsFinding.title.includes('TypeScript TS2322'));
		assert.strictEqual(tsFinding.severity, 'high');

		const rustFile = makeFile('src/lib.rs', Array.from({ length: 12 }, (_, i) => `let value_${i} = ${i};`));
		const rustLog = [
			'error[E0308]: mismatched types',
			' --> src/lib.rs:10:5',
			'  |',
			'  |     expected `u32`, found `&str`',
		].join('\n');
		const rustReport = runDebugAnalysis([rustFile], rustLog);
		const rustFinding = findingsForRule(rustReport, 'DBG-000')[0];
		assert.strictEqual(rustFinding.filePath, 'src/lib.rs');
		assert.strictEqual(rustFinding.line, 10);
		assert.strictEqual(rustFinding.column, 5);
		assert.ok(rustFinding.title.includes('Rust E0308'));
	});

	test('flags uncorrelated crashes, fatal errors and unrecognized logs', () => {
		const unrelated = makeFile('src/other.ts', ['export const value = 1;']);
		const uncorrelatedLog = [
			'ReferenceError: missingFn is not defined',
			'    at /opt/app/unknown/file.js:15:2',
		].join('\n');
		const uncorrelated = runDebugAnalysis([unrelated], uncorrelatedLog);
		const uncorrelatedFinding = findingsForRule(uncorrelated, 'DBG-000')[0];
		assert.ok(uncorrelatedFinding.title.startsWith('Uncorrelated Crash'));
		assert.strictEqual(uncorrelated.metrics.correlatedFrames, 0);
		assert.strictEqual(uncorrelatedFinding.filePath, '/opt/app/unknown/file.js');

		const fatalLog = 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n    at node:internal/main:1:1';
		const fatal = runDebugAnalysis([], fatalLog);
		assert.strictEqual(findingsForRule(fatal, 'DBG-000')[0].severity, 'critical');

		const unstructured = runDebugAnalysis([unrelated], 'something went wrong with the flux capacitor');
		const unstructuredFinding = findingsForRule(unstructured, 'DBG-000')[0];
		assert.strictEqual(unstructuredFinding.title, 'Unrecognized Error Log');
		assert.strictEqual(unstructuredFinding.severity, 'info');
	});

	test('detects DBG-001 empty catch blocks and silently discarded rejections', () => {
		const hazardFile = makeFile('src/hazards.ts', [
			'try { risky(); } catch (error) { }',
			'const ignored = fetch("/api").catch(() => {});',
			'try { throw new Error("x"); } catch (error) { console.error(error); }',
			'const text = "try { x(); } catch (e) { }";',
			'// try { x(); } catch (e) { }',
		]);
		const report = runDebugAnalysis([hazardFile]);
		const found = findingsForRule(report, 'DBG-001');
		assert.strictEqual(found.length, 2);
		assert.deepStrictEqual(found.map(f => f.line), [1, 2]);
		assert.ok(found.every(f => f.severity === 'high'));
		assert.ok(found[0].title === 'Empty Catch Block');
		assert.ok(found[1].title === 'Empty Promise Rejection Handler');
	});

	test('detects DBG-002 unguarded JSON.parse() outside try/catch', () => {
		const jsonFile = makeFile('src/json.ts', [
			'const first = JSON.parse(raw);',
			'function safe(raw: string) {',
			'  try {',
			'    return JSON.parse(raw);',
			'  } catch (error) {',
			'    console.error(error);',
			'    return null;',
			'  }',
			'}',
			'function alsoSafe(raw: string) {',
			'  try {',
			'    if (raw) {',
			'      return JSON.parse(raw);',
			'    }',
			'  } catch (error) {',
			'    return null;',
			'  }',
			'}',
			'// JSON.parse(commented)',
		]);
		const report = runDebugAnalysis([jsonFile]);
		const found = findingsForRule(report, 'DBG-002');
		assert.strictEqual(found.length, 1);
		assert.strictEqual(found[0].line, 1);
		assert.strictEqual(found[0].severity, 'medium');
		assert.strictEqual(found[0].title, 'Unguarded JSON.parse()');
	});

	test('detects DBG-003 debugger and ignores comments and identifiers', () => {
		const debugFile = makeFile('src/debug.ts', [
			'export function run() {',
			'  const value = 1;',
			'  debugger;',
			'  // debugger;',
			'  const debuggerLabel = "debugger";',
			'  return value;',
			'}',
		]);
		const report = runDebugAnalysis([debugFile]);
		const found = findingsForRule(report, 'DBG-003');
		assert.strictEqual(found.length, 1);
		assert.strictEqual(found[0].line, 3);
		assert.strictEqual(found[0].severity, 'medium');
	});

	test('detects DBG-004 uncleared intervals and respects clearInterval', () => {
		const leakFile = makeFile('src/timerLeak.ts', [
			'export function poll() {',
			'  const handle = setInterval(() => tick(), 100);',
			'  return handle;',
			'}',
		]);
		const leakReport = runDebugAnalysis([leakFile]);
		const leakFindings = findingsForRule(leakReport, 'DBG-004');
		assert.strictEqual(leakFindings.length, 1);
		assert.strictEqual(leakFindings[0].line, 2);
		assert.strictEqual(leakFindings[0].severity, 'medium');
		assert.ok(leakFindings[0].message.includes('clearInterval()'));

		const cleanFile = makeFile('src/timerClean.ts', [
			'export function poll(disposables: { add(d: () => void): void }) {',
			'  const handle = setInterval(() => tick(), 100);',
			'  disposables.add(() => clearInterval(handle));',
			'}',
		]);
		const cleanReport = runDebugAnalysis([cleanFile]);
		assert.strictEqual(findingsForRule(cleanReport, 'DBG-004').length, 0);
	});

	test('detects DBG-005 duplicate-free infinite loops without exit statements', () => {
		const loopFile = makeFile('src/loops.ts', [
			'async function run() {',
			'  while (true) {',
			'    await work();',
			'  }',
			'  for (;;) {',
			'    if (done) {',
			'      break;',
			'    }',
			'    await tick();',
			'  }',
			'  while (true) {',
			'    return finish();',
			'  }',
			'  while (true) {',
			'    try {',
			'      await tick();',
			'    } catch (error) {',
			'      throw error;',
			'    }',
			'  }',
			'}',
		]);
		const report = runDebugAnalysis([loopFile]);
		const found = findingsForRule(report, 'DBG-005');
		assert.strictEqual(found.length, 1);
		assert.strictEqual(found[0].line, 2);
		assert.strictEqual(found[0].severity, 'high');
		assert.strictEqual(found[0].endLine, 4);
	});

	test('detects DBG-006 async Promise executors and DBG-007 direct NaN comparisons', () => {
		const antiPatterns = makeFile('src/anti.ts', [
			'const promise = new Promise(async (resolve) => {',
			'  resolve(await load());',
			'});',
			'if (value === NaN) { return; }',
			'if (NaN !== other) { return; }',
			'if (Number.isNaN(value)) { return; }',
			'if (Object.is(value, NaN)) { return; }',
			'const text = "x === NaN";',
		]);
		const report = runDebugAnalysis([antiPatterns]);
		const promiseFindings = findingsForRule(report, 'DBG-006');
		assert.strictEqual(promiseFindings.length, 1);
		assert.strictEqual(promiseFindings[0].line, 1);
		assert.strictEqual(promiseFindings[0].severity, 'medium');

		const nanFindings = findingsForRule(report, 'DBG-007');
		assert.strictEqual(nanFindings.length, 2);
		assert.deepStrictEqual(nanFindings.map(f => f.line), [4, 5]);
		assert.ok(nanFindings.every(f => f.severity === 'medium'));
	});

	test('returns a clean grade A report when no hazards are present', () => {
		const clean = makeFile('src/clean.ts', [
			'export function add(a: number, b: number): number {',
			'  return a + b;',
			'}',
		]);
		const report = runDebugAnalysis([clean]);
		assert.strictEqual(report.findings.length, 0);
		assert.strictEqual(report.score, 100);
		assert.strictEqual(report.grade, 'A');
		assert.strictEqual(report.metrics.crashHazards, 0);
		assert.strictEqual(report.metrics.rootError, 'none');
	});
});

suite('O Code Technical Debt Analysis', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('flags high cyclomatic complexity above 18 (DEBT-001) for TypeScript and Python', () => {
		const complexTsLines = ['export function gnarly(a: number, b: number, c: number) {', '  let total = 0;'];
		for (let i = 0; i < 10; i++) {
			complexTsLines.push(`  if (a === ${i} && b > ${i}) { total += 1; } else if (a > ${i} || c > ${i}) { total += 2; }`);
		}
		complexTsLines.push('  return total;', '}');
		const simpleTs = makeFile('src/simple.ts', ['export function simple(x: number) {', '  return x > 0 ? x : -x;', '}']);

		const tsReport = runTechnicalDebtAnalysis([makeFile('src/gnarly.ts', complexTsLines), simpleTs]);
		const complexityFindings = findingsForRule(tsReport, 'DEBT-001');
		assert.strictEqual(complexityFindings.length, 1);
		assert.strictEqual(complexityFindings[0].filePath, 'src/gnarly.ts');
		assert.strictEqual(complexityFindings[0].line, 1);
		assert.ok(complexityFindings[0].title === 'High Cyclomatic Complexity');
		assert.ok(complexityFindings[0].message.includes('gnarly'));
		assert.strictEqual(complexityFindings[0].severity, 'high');
		assert.strictEqual(tsReport.metrics.functionCount, 2);
		assert.strictEqual(tsReport.metrics.maxComplexity, 41);
		assert.strictEqual(tsReport.metrics.averageComplexity, 21.5);

		const pythonLines = ['def process(items):', '    total = 0'];
		for (let i = 0; i < 20; i++) {
			pythonLines.push(`    if items == ${i} and total > 0:`);
			pythonLines.push(`        total += ${i}`);
		}
		pythonLines.push('    return total');
		const pythonReport = runTechnicalDebtAnalysis([makeFile('scripts/process.py', pythonLines)]);
		const pythonFindings = findingsForRule(pythonReport, 'DEBT-001');
		assert.strictEqual(pythonFindings.length, 1);
		assert.ok(pythonFindings[0].message.includes('process'));
		assert.strictEqual(pythonReport.metrics.maxComplexity, 41);
	});

	test('flags oversized files over 500 lines (DEBT-002) only above the threshold', () => {
		const bigFile = makeFile('src/big.ts', Array.from({ length: 510 }, (_, i) => `const value_${i} = ${i};`));
		const exactFile = makeFile('src/exact.ts', Array.from({ length: 500 }, (_, i) => `const item_${i} = ${i};`));

		const bigReport = runTechnicalDebtAnalysis([bigFile]);
		const bigFindings = findingsForRule(bigReport, 'DEBT-002');
		assert.strictEqual(bigFindings.length, 1);
		assert.strictEqual(bigFindings[0].line, 501);
		assert.strictEqual(bigFindings[0].severity, 'low');
		assert.strictEqual(bigFindings[0].title, 'Oversized Source File');
		assert.strictEqual(bigReport.metrics.filesOver500Loc, 1);

		const exactReport = runTechnicalDebtAnalysis([exactFile]);
		assert.strictEqual(findingsForRule(exactReport, 'DEBT-002').length, 0);
		assert.strictEqual(exactReport.metrics.filesOver500Loc, 0);
	});

	test('flags deep nesting above 5 levels (DEBT-003) for braces and indentation', () => {
		const deepFile = makeFile('src/deep.ts', [
			'function deep(a: boolean, b: boolean, c: boolean, d: boolean, e: boolean, f: boolean) {',
			'  if (a) {',
			'    if (b) {',
			'      if (c) {',
			'        if (d) {',
			'          if (e) {',
			'            if (f) {',
			'              return 1;',
			'            }',
			'          }',
			'        }',
			'      }',
			'    }',
			'  }',
			'  return 0;',
			'}',
		]);
		const report = runTechnicalDebtAnalysis([deepFile]);
		const found = findingsForRule(report, 'DEBT-003');
		assert.strictEqual(found.length, 1);
		assert.strictEqual(found[0].line, 6);
		assert.strictEqual(found[0].severity, 'medium');
		assert.ok(found[0].message.includes('Nesting depth reaches 7 levels'));
		assert.ok((report.metrics.maxNestingDepth as number) >= 7);

		const pythonDeep = [
			'def nested(a, b, c, d, e, f):',
			'    if a:',
			'        if b:',
			'            if c:',
			'                if d:',
			'                    if e:',
			'                        if f:',
			'                            return 1',
			'    return 0',
		];
		const pyReport = runTechnicalDebtAnalysis([makeFile('scripts/nested.py', pythonDeep)]);
		const pyFindings = findingsForRule(pyReport, 'DEBT-003');
		assert.strictEqual(pyFindings.length, 1);
		assert.ok((pyReport.metrics.maxNestingDepth as number) >= 6);
	});

	test('detects debt annotations (DEBT-004) and tracks estimated debt time', () => {
		const annotated = makeFile('src/annotations.ts', [
			'export const value = 1;',
			'// TODO: Extract this helper into its own module',
			'export const second = 2; // FIXME: Handles negative values incorrectly',
			'// HACK: Temporary retry loop until the API migration finishes',
			'// XXX: Revisit rounding behavior for currency values',
			'// WORKAROUND: Legacy browser quirk for pointer events',
			'// Regular comment with no debt marker',
		]);
		const report = runTechnicalDebtAnalysis([annotated]);
		const found = findingsForRule(report, 'DEBT-004');
		assert.strictEqual(found.length, 5);
		assert.strictEqual(report.metrics.todoCount, 5);
		assert.deepStrictEqual(found.map(f => f.line).sort((a, b) => a - b), [2, 3, 4, 5, 6]);
		const fixme = found.find(f => f.title.startsWith('FIXME'));
		const hack = found.find(f => f.title.startsWith('HACK'));
		const todo = found.find(f => f.title.startsWith('TODO'));
		assert.strictEqual(fixme?.severity, 'medium');
		assert.strictEqual(hack?.severity, 'medium');
		assert.strictEqual(todo?.severity, 'low');
		assert.ok(todo?.message.includes('Extract this helper into its own module'));
		assert.ok((report.metrics.estimatedDebtMinutes as number) >= 170);
	});

	test('detects lint/type suppression directives and excessive any usage (DEBT-005)', () => {
		const suppressed = makeFile('src/suppressed.ts', [
			'// @ts-ignore',
			'export const first: any = loadUnknown();',
			'export const second: any = loadUnknown();',
			'export const third: any = loadUnknown();',
			'export const fourth: any = loadUnknown();',
			'export const fifth = unknownValue as any;',
			'// @ts-nocheck',
			'// eslint-disable-next-line no-console',
			'console.log(first);',
		]);
		const report = runTechnicalDebtAnalysis([suppressed]);
		const found = findingsForRule(report, 'DEBT-005');
		assert.strictEqual(found.length, 4);
		assert.strictEqual(report.metrics.suppressionDirectives, 3);
		assert.strictEqual(report.metrics.anyUsages, 5);
		assert.strictEqual(report.metrics.lintBypasses, 8);
		assert.ok(found.some(f => f.title === 'Excessive TypeScript any Usage' && f.severity === 'low'));
		assert.ok(found.filter(f => f.title === 'Lint or Type Suppression Directive').length === 3);

		const belowThreshold = makeFile('src/fewAny.ts', [
			'export const a: any = 1;',
			'export const b: any = 2;',
			'export const c = 3;',
		]);
		const cleanReport = runTechnicalDebtAnalysis([belowThreshold]);
		assert.strictEqual(cleanReport.metrics.anyUsages, 2);
		assert.strictEqual(findingsForRule(cleanReport, 'DEBT-005').length, 0);
	});

	test('detects duplicate 6-line blocks across files (DEBT-006) and ignores license headers', () => {
		const sharedLines = [
			'  const base = input + 1;',
			'  const doubled = base * 2;',
			'  const shifted = doubled - 3;',
			'  const scaled = shifted / 4;',
			'  const clamped = Math.max(0, scaled);',
			'  return clamped * 5 + base + doubled;',
		];
		const fileA = makeFile('src/featureA.ts', ['export function computeA(input: number) {', ...sharedLines, '}']);
		const fileB = makeFile('src/featureB.ts', ['export function computeB(input: number) {', ...sharedLines, '}']);
		const fileC = makeFile('src/unique.ts', ['export function unique(v: number) {', '  return v * 42;', '}']);

		const report = runTechnicalDebtAnalysis([fileA, fileB, fileC]);
		const duplicates = findingsForRule(report, 'DEBT-006');
		assert.strictEqual(duplicates.length, 1);
		assert.strictEqual(duplicates[0].filePath, 'src/featureB.ts');
		assert.strictEqual(duplicates[0].line, 2);
		assert.strictEqual(duplicates[0].severity, 'low');
		assert.ok(duplicates[0].message.includes('src/featureA.ts:2'));
		assert.strictEqual(report.metrics.duplicateBlocks, 1);

		const licenseA = makeFile('src/licenseA.ts', [
			'/*---------------------------------------------------------------------------------------------',
			' *  Copyright (c) Example Corp. All rights reserved.',
			' *  Licensed under the MIT License. See License.txt in the project root for license information.',
			' *--------------------------------------------------------------------------------------------*/',
			'',
			'export const a = 1;',
		]);
		const licenseB = makeFile('src/licenseB.ts', [
			'/*---------------------------------------------------------------------------------------------',
			' *  Copyright (c) Example Corp. All rights reserved.',
			' *  Licensed under the MIT License. See License.txt in the project root for license information.',
			' *--------------------------------------------------------------------------------------------*/',
			'',
			'export const b = 2;',
		]);
		const licenseReport = runTechnicalDebtAnalysis([licenseA, licenseB]);
		assert.strictEqual(findingsForRule(licenseReport, 'DEBT-006').length, 0);
	});

	test('computes score, grade, debt estimate and sorts findings by severity', () => {
		const noisy = makeFile('src/noisy.ts', [
			'// TODO: Resolve this later',
			'// FIXME: Broken boundary handling',
			'// @ts-ignore',
			'export const value: any = 1;',
		]);
		const report = runTechnicalDebtAnalysis([noisy]);
		assert.ok(report.score >= 0 && report.score <= 100);
		assert.ok((report.metrics.estimatedDebtMinutes as number) > 0);
		const expectedPenalty = report.summary.critical * 25 + report.summary.high * 12 + report.summary.medium * 5 + report.summary.low * 1.5;
		assert.strictEqual(report.score, Math.max(0, Math.min(100, Math.round(100 - expectedPenalty))));
		const expectedGrade = report.score >= 90 ? 'A' : report.score >= 80 ? 'B' : report.score >= 70 ? 'C' : report.score >= 60 ? 'D' : 'F';
		assert.strictEqual(report.grade, expectedGrade);
		const order = { critical: 0, high: 1, medium: 2, low: 3, info: 4 } as const;
		for (let i = 1; i < report.findings.length; i++) {
			assert.ok(order[report.findings[i - 1].severity] <= order[report.findings[i].severity]);
		}

		const empty = runTechnicalDebtAnalysis([]);
		assert.strictEqual(empty.score, 100);
		assert.strictEqual(empty.grade, 'A');
		assert.strictEqual(empty.findings.length, 0);
	});
});

suite('O Code Security Analysis', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('detects hardcoded secrets and private keys with CWE-798 and redacts values (SEC-001)', () => {
		const fakeGithubToken = ['gh', 'p_'].join('') + 'A'.repeat(36);
		const fakeOpenAiKey = ['s', 'k-'].join('') + 'B'.repeat(24);
		const fakeAwsKey = ['AK', 'IA'].join('') + 'IOSFODNN7EXAMPLE';
		const fakePassword = ['Adm1nPass', '!2026'].join('');
		const privateKeyHeader = ['-----BEGIN ', 'RSA PRIVATE KEY', '-----'].join('');
		const secretsFile = makeFile('src/secrets.ts', [
			`export const token = '${fakeGithubToken}';`,
			`export const password = '${fakePassword}';`,
			`export const openAi = "${fakeOpenAiKey}";`,
			`export const aws = '${fakeAwsKey}';`,
			privateKeyHeader,
			'MIIEowIBAAKCAQEAexamplekeymaterial',
			'export const envPassword = process.env.PASSWORD;',
			`export const placeholder = 'your_password_here';`,
			`export const example = 'example_secret_value';`,
		]);
		const report = runSecurityAnalysis([secretsFile]);
		const found = findingsForRule(report, 'SEC-001');
		assert.strictEqual(found.length, 5);
		assert.strictEqual(report.metrics.secretsDetected, 5);
		assert.strictEqual(report.metrics.filesWithSecrets, 1);
		assert.ok(found.every(f => f.cwe === 'CWE-798'));
		assert.ok(found.every(f => f.owasp?.includes('A07:2021')));

		const privateKeyFinding = found.find(f => f.title === 'Private Key Material Committed');
		assert.strictEqual(privateKeyFinding?.severity, 'critical');
		const awsFinding = found.find(f => f.title === 'Hardcoded AWS Access Key');
		assert.strictEqual(awsFinding?.severity, 'critical');
		assert.ok(awsFinding?.snippet?.includes('[REDACTED]'));
		assert.ok(!awsFinding?.snippet?.includes(fakeAwsKey));
		const credentialFinding = found.find(f => f.title === 'Hardcoded Credential');
		assert.strictEqual(credentialFinding?.severity, 'high');
		assert.ok(credentialFinding?.snippet?.includes('[REDACTED]'));
		assert.ok(!credentialFinding?.snippet?.includes(fakePassword));
		assert.ok(!credentialFinding?.message.includes(fakePassword));

		for (const finding of found) {
			assert.ok(!finding.message.includes(fakeGithubToken));
			assert.ok(!finding.message.includes(fakeOpenAiKey));
			assert.ok(!finding.message.includes(fakeAwsKey));
		}
	});

	test('detects code injection, DOM XSS, command injection and SQL injection sinks (SEC-002..SEC-005)', () => {
		const sinkFile = makeFile('src/sinks.ts', [
			'eval(userInput);',
			'const fn = new Function("a", "return a");',
			'el.innerHTML = "<b>" + name + "</b>";',
			`el.innerHTML = '';`,
			'document.write(rawMarkup);',
			'return <div dangerouslySetInnerHTML={{ __html: rawHtml }} />;',
			`el.insertAdjacentHTML('beforeend', userHtml);`,
			'child_process.exec(`rm -rf ${dir}`);',
			`execSync('ls ' + folder);`,
			`child_process.exec('git status');`,
			`const match = pattern.exec('sample');`,
			'const sql = `SELECT * FROM users WHERE id = ${userId}`;',
			`const sql2 = 'SELECT * FROM users WHERE id = ' + userId;`,
			`const sql3 = 'SELECT * FROM users WHERE id = $1';`,
			'const sql4 = `SELECT * FROM users`;',
		]);
		const report = runSecurityAnalysis([sinkFile]);

		const codeInjection = findingsForRule(report, 'SEC-002');
		assert.strictEqual(codeInjection.length, 2);
		assert.ok(codeInjection.every(f => f.cwe === 'CWE-95' && f.owasp === 'A03:2021 - Injection' && f.severity === 'high'));

		const xss = findingsForRule(report, 'SEC-003');
		assert.strictEqual(xss.length, 4);
		assert.ok(xss.every(f => f.cwe === 'CWE-79' && f.owasp === 'A03:2021 - Injection' && f.severity === 'high'));

		const command = findingsForRule(report, 'SEC-004');
		assert.strictEqual(command.length, 2);
		assert.ok(command.every(f => f.cwe === 'CWE-78' && f.owasp === 'A03:2021 - Injection' && f.severity === 'critical'));
		assert.deepStrictEqual(command.map(f => f.line).sort((a, b) => a - b), [8, 9]);

		const sql = findingsForRule(report, 'SEC-005');
		assert.strictEqual(sql.length, 2);
		assert.ok(sql.every(f => f.cwe === 'CWE-89' && f.owasp === 'A03:2021 - Injection' && f.severity === 'critical'));
		assert.deepStrictEqual(sql.map(f => f.line).sort((a, b) => a - b), [12, 13]);

		assert.strictEqual(report.metrics.codeInjectionSinks, 2);
		assert.strictEqual(report.metrics.xssSinks, 4);
		assert.strictEqual(report.metrics.commandInjectionSinks, 2);
		assert.strictEqual(report.metrics.sqlInjectionSinks, 2);
	});

	test('detects disabled TLS validation and weak cryptography (SEC-006, SEC-007)', () => {
		const cryptoFile = makeFile('src/crypto.ts', [
			'const agent = new https.Agent({ rejectUnauthorized: false });',
			`process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';`,
			'const request = { strictSSL: false };',
			`const bad = crypto.createHash('md5').update(data).digest('hex');`,
			`const alsoBad = crypto.createHash('sha1').update(data).digest('hex');`,
			'const hmac = crypto.createHmac("md5", key).update(data).digest("hex");',
			`const good = crypto.createHash('sha256').update(data).digest('hex');`,
		]);
		const report = runSecurityAnalysis([cryptoFile]);

		const tls = findingsForRule(report, 'SEC-006');
		assert.strictEqual(tls.length, 3);
		assert.ok(tls.every(f => f.cwe === 'CWE-295' && f.owasp === 'A02:2021 - Cryptographic Failures' && f.severity === 'high'));
		assert.strictEqual(report.metrics.tlsBypasses, 3);

		const weakCrypto = findingsForRule(report, 'SEC-007');
		assert.strictEqual(weakCrypto.length, 3);
		assert.ok(weakCrypto.every(f => f.cwe === 'CWE-327' && f.owasp === 'A02:2021 - Cryptographic Failures' && f.severity === 'medium'));
		assert.ok(weakCrypto.some(f => f.message.includes('"md5"')));
		assert.ok(weakCrypto.some(f => f.message.includes('"sha1"')));
		assert.strictEqual(report.metrics.weakCrypto, 3);
	});

	test('detects Zero Data Retention telemetry leaks (SEC-008) and reports zdrCompliant', () => {
		const leakFile = makeFile('src/telemetry.ts', [
			`fetch('https://www.google-analytics.com/collect');`,
			`fetch('https://mobile.events.data.microsoft.com/OneCollector/1.0');`,
			`gtag('config', 'G-TEST123');`,
			`mixpanel.track('page_view', eventProps);`,
			`import * as Sentry from '@sentry/browser';`,
		]);
		const leakReport = runSecurityAnalysis([leakFile]);
		const telemetry = findingsForRule(leakReport, 'SEC-008');
		assert.ok(telemetry.length >= 4);
		assert.ok(telemetry.every(f => f.cwe === 'CWE-359' && f.severity === 'critical'));
		assert.ok(telemetry.every(f => f.title === 'Zero Data Retention Telemetry Violation'));
		assert.ok((leakReport.metrics.telemetryViolations as number) >= 4);
		assert.strictEqual(leakReport.metrics.zdrCompliant, 'no');

		const cleanFile = makeFile('src/clean.ts', [
			'export function add(a: number, b: number): number {',
			'  return a + b;',
			'}',
		]);
		const cleanReport = runSecurityAnalysis([cleanFile]);
		assert.strictEqual(cleanReport.findings.length, 0);
		assert.strictEqual(cleanReport.metrics.zdrCompliant, 'yes');
		assert.strictEqual(cleanReport.metrics.telemetryViolations, 0);
		assert.strictEqual(cleanReport.score, 100);
		assert.strictEqual(cleanReport.grade, 'A');
	});

	test('computes security score, grade and CWE category metrics deterministically', () => {
		const privateKeyHeader = ['-----BEGIN ', 'PRIVATE KEY', '-----'].join('');
		const criticalOnly = makeFile('src/keyOnly.ts', [privateKeyHeader, 'MIIEowIBAAKCAQEAsample']);
		const criticalReport = runSecurityAnalysis([criticalOnly]);
		assert.strictEqual(criticalReport.findings.length, 1);
		assert.strictEqual(criticalReport.summary.critical, 1);
		assert.strictEqual(criticalReport.score, 75);
		assert.strictEqual(criticalReport.grade, 'C');
		assert.strictEqual(criticalReport.metrics.cweCategories, 1);

		const mixed = makeFile('src/mixed.ts', [
			`const h = crypto.createHash('md5').update(data).digest('hex');`,
			`eval(userInput);`,
		]);
		const mixedReport = runSecurityAnalysis([mixed]);
		const expectedPenalty = mixedReport.summary.critical * 25 + mixedReport.summary.high * 12 + mixedReport.summary.medium * 5 + mixedReport.summary.low * 1.5;
		assert.strictEqual(mixedReport.score, Math.max(0, Math.min(100, Math.round(100 - expectedPenalty))));
		assert.strictEqual(mixedReport.grade, mixedReport.score >= 90 ? 'A' : mixedReport.score >= 80 ? 'B' : mixedReport.score >= 70 ? 'C' : mixedReport.score >= 60 ? 'D' : 'F');
		assert.strictEqual(mixedReport.metrics.cweCategories, 2);
		assert.strictEqual(mixedReport.findings[0].severity, 'high');
	});
});

suite('O Code Architecture Analysis', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('detects circular import cycles across multiple files including extension mapping (ARCH-001)', () => {
		const files = [
			makeFile('src/a.ts', [`import { b } from './b.js';`, 'export const a = 1;', 'export { b };']),
			makeFile('src/b.ts', [`import { c } from './c';`, 'export const b = 2;', 'export { c };']),
			makeFile('src/c.ts', [`import { a } from './a';`, 'export const c = 3;', 'export { a };']),
			makeFile('src/standalone.ts', ['export const standalone = 4;']),
		];
		const report = runArchitectureAnalysis(files);
		const cycles = findingsForRule(report, 'ARCH-001');
		assert.strictEqual(cycles.length, 1);
		assert.strictEqual(report.metrics.circularImportCycles, 1);
		assert.strictEqual(report.metrics.importEdges, 3);
		assert.strictEqual(cycles[0].filePath, 'src/a.ts');
		assert.strictEqual(cycles[0].line, 1);
		assert.strictEqual(cycles[0].severity, 'medium');
		assert.ok(cycles[0].message.includes('Circular import cycle detected across 3 files'));
		assert.ok(cycles[0].message.includes('src/a.ts -> src/b.ts -> src/c.ts -> src/a.ts'));
	});

	test('detects index resolution, self-import and Python relative import cycles', () => {
		const indexFiles = [
			makeFile('src/a.ts', [`import { util } from './utils';`, 'export const a = util;']),
			makeFile('src/utils/index.ts', [`import { a } from '../a';`, 'export const util = a;']),
		];
		const indexReport = runArchitectureAnalysis(indexFiles);
		const indexCycles = findingsForRule(indexReport, 'ARCH-001');
		assert.strictEqual(indexCycles.length, 1);
		assert.ok(indexCycles[0].message.includes('src/a.ts -> src/utils/index.ts -> src/a.ts'));

		const selfFile = makeFile('src/self.ts', [`import { selfValue } from './self';`, 'export const selfValue = 1;']);
		const selfReport = runArchitectureAnalysis([selfFile]);
		const selfCycles = findingsForRule(selfReport, 'ARCH-001');
		assert.strictEqual(selfCycles.length, 1);
		assert.strictEqual(selfCycles[0].severity, 'medium');
		assert.ok(selfCycles[0].message.includes('Self-import cycle detected'));

		const pythonFiles = [
			makeFile('pkg/a.py', ['from .b import value_b', '', 'value_a = 1']),
			makeFile('pkg/b.py', ['from .a import value_a', '', 'value_b = 2']),
		];
		const pythonReport = runArchitectureAnalysis(pythonFiles);
		const pythonCycles = findingsForRule(pythonReport, 'ARCH-001');
		assert.strictEqual(pythonCycles.length, 1);
		assert.ok(pythonCycles[0].message.includes('pkg/a.py -> pkg/b.py -> pkg/a.py'));

		const acyclic = [makeFile('src/one.ts', [`import { two } from './two';`, 'export const one = two;']), makeFile('src/two.ts', ['export const two = 2;'])];
		const acyclicReport = runArchitectureAnalysis(acyclic);
		assert.strictEqual(acyclicReport.findings.length, 0);
		assert.strictEqual(acyclicReport.score, 100);
		assert.strictEqual(acyclicReport.grade, 'A');
	});

	test('flags high import fan-out above 25 distinct imports (ARCH-002)', () => {
		const manyImports = Array.from({ length: 26 }, (_, i) => `import { value_${i} } from './module_${i}';`);
		const fanOutFile = makeFile('src/fanout.ts', [...manyImports, '', 'export const combined = 1;']);
		const report = runArchitectureAnalysis([fanOutFile]);
		const found = findingsForRule(report, 'ARCH-002');
		assert.strictEqual(found.length, 1);
		assert.strictEqual(found[0].line, 26);
		assert.strictEqual(found[0].severity, 'medium');
		assert.ok(found[0].message.includes('26 distinct modules'));
		assert.strictEqual(report.metrics.highFanOutFiles, 1);
		assert.strictEqual(report.metrics.maxFanOut, 26);

		const boundaryLines = Array.from({ length: 25 }, (_, i) => `import { item_${i} } from './mod_${i}';`);
		const boundaryReport = runArchitectureAnalysis([makeFile('src/boundary.ts', boundaryLines)]);
		assert.strictEqual(findingsForRule(boundaryReport, 'ARCH-002').length, 0);
		assert.strictEqual(boundaryReport.metrics.maxFanOut, 25);
	});

	test('flags synchronous blocking calls inside async functions (ARCH-003)', () => {
		const asyncFile = makeFile('src/async.ts', [
			'export async function loadConfig() {',
			`  const raw = readFileSync('/etc/config.json', 'utf8');`,
			`  writeFileSync('/tmp/cache.json', raw);`,
			`  const output = execSync('cat /etc/hostname');`,
			'  return output;',
			'}',
			'export const loadAsyncArrow = async () => {',
			`  return readFileSync('/tmp/data.txt', 'utf8');`,
			'};',
			'export function syncHelper() {',
			`  return readFileSync('/tmp/ok.txt', 'utf8');`,
			'}',
			'const topLevel = readFileSync("/tmp/top.txt", "utf8");',
			'export async function modernAsync() {',
			`  return fs.promises.readFile('/tmp/async.txt', 'utf8');`,
			'}',
		]);
		const report = runArchitectureAnalysis([asyncFile]);
		const found = findingsForRule(report, 'ARCH-003');
		assert.strictEqual(found.length, 4);
		assert.strictEqual(report.metrics.blockingCallsInAsync, 4);
		const byLine = new Map(found.map(f => [f.line, f]));
		assert.deepStrictEqual([...byLine.keys()].sort((a, b) => a - b), [2, 3, 4, 8]);
		assert.strictEqual(byLine.get(2)?.severity, 'medium');
		assert.ok(byLine.get(2)?.message.includes('readFileSync()'));
		assert.ok(byLine.get(2)?.message.includes('loadConfig'));
		assert.strictEqual(byLine.get(4)?.severity, 'high');
		assert.ok(byLine.get(4)?.message.includes('execSync()'));
		assert.ok(byLine.get(8)?.message.includes('loadAsyncArrow'));
	});

	test('reports architecture metrics and clean grade for acyclic async-safe code', () => {
		const cleanFiles = [
			makeFile('src/index.ts', [`import { helper } from './helper';`, 'export const result = helper();']),
			makeFile('src/helper.ts', [
				'export function helper() {',
				'  return 42;',
				'}',
				'export async function load() {',
				'  return Promise.resolve(1);',
				'}',
			]),
		];
		const report = runArchitectureAnalysis(cleanFiles);
		assert.strictEqual(report.findings.length, 0);
		assert.strictEqual(report.score, 100);
		assert.strictEqual(report.grade, 'A');
		assert.strictEqual(report.metrics.circularImportCycles, 0);
		assert.strictEqual(report.metrics.highFanOutFiles, 0);
		assert.strictEqual(report.metrics.blockingCallsInAsync, 0);
		assert.strictEqual(report.metrics.importEdges, 1);
	});
});

suite('O Code Analysis Markdown Export & Dispatcher', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('dispatches all four modes and returns bilingual mode titles', () => {
		const file = makeFile('src/sample.ts', ['export const answer = 42;']);
		const reports = OCODE_ANALYSIS_MODES.map(mode => runAnalysisByMode(mode, [file], ''));
		assert.deepStrictEqual(reports.map(report => report.mode), [...OCODE_ANALYSIS_MODES]);
		assert.strictEqual(reports[3].filesScanned, 1);
		assert.strictEqual(reports[3].linesScanned, 1);
		assert.strictEqual(getAnalysisModeTitle('debug', false), 'Debug Analysis');
		assert.strictEqual(getAnalysisModeTitle('tech-debt', false), 'Technical Debt Analysis');
		assert.strictEqual(getAnalysisModeTitle('security', false), 'Security Analysis');
		assert.strictEqual(getAnalysisModeTitle('architecture', false), 'Architecture Analysis');
		assert.strictEqual(getAnalysisModeTitle('debug', true), 'Hata Ayıklama Çözümlemesi');
		assert.strictEqual(getAnalysisModeTitle('tech-debt', true), 'Teknik Borç Çözümlemesi');
		assert.strictEqual(getAnalysisModeTitle('security', true), 'Güvenlik Çözümlemesi');
		assert.strictEqual(getAnalysisModeTitle('architecture', true), 'Mimari ve Performans Çözümlemesi');
	});

	test('formats reports as Markdown with summary, metrics, findings, remediation and ZDR notice', () => {
		const fakeGithubToken = ['gh', 'p_'].join('') + 'A'.repeat(36);
		const files = [
			makeFile('src/vuln.ts', [
				`export const token = '${fakeGithubToken}';`,
				'const q = `SELECT * FROM users WHERE id = ${userId}`;',
			]),
		];
		const report = runSecurityAnalysis(files);
		const markdown = formatReportAsMarkdown(report);
		assert.ok(markdown.startsWith('# O Code Security Analysis Report'));
		assert.ok(markdown.includes('Strict Zero Data Retention'));
		assert.ok(markdown.includes(`**Score:** ${report.score}/100`));
		assert.ok(markdown.includes(`**Grade:** ${report.grade}`));
		assert.ok(markdown.includes('**Files Scanned:** 1'));
		assert.ok(markdown.includes('| Critical |'));
		assert.ok(markdown.includes('| secretsDetected | 1 |'));
		assert.ok(markdown.includes('[CRITICAL] SEC-001 - Hardcoded API Token'));
		assert.ok(markdown.includes('`src/vuln.ts:1:'));
		assert.ok(markdown.includes('**CWE:** CWE-798'));
		assert.ok(markdown.includes('**OWASP:** A07:2021'));
		assert.ok(markdown.includes('**Remediation:**'));
		assert.ok(markdown.includes('[REDACTED]'));
		assert.ok(!markdown.includes(fakeGithubToken));
		assert.ok(markdown.includes('SQL Injection'));
		assert.ok(markdown.endsWith('\n'));

		const cleanReport = runArchitectureAnalysis([makeFile('src/clean.ts', ['export const ok = true;'])]);
		const cleanMarkdown = formatReportAsMarkdown(cleanReport);
		assert.ok(cleanMarkdown.includes('_No findings detected.'));
	});

	test('builds a concise prioritized Swarm fix brief capped at 25 tasks', () => {
		const lines: string[] = [];
		for (let i = 0; i < 30; i++) {
			lines.push(`if (value === NaN) { return ${i}; }`);
		}
		const report = runDebugAnalysis([makeFile('src/nans.ts', lines)]);
		assert.ok(report.findings.length > 25);
		const brief = buildSwarmFixBrief(report);
		assert.ok(brief.startsWith('# O Code Swarm Fix Brief - Debug Analysis'));
		assert.ok(brief.includes('Strict Zero Data Retention'));
		assert.ok(brief.includes('## Fix Tasks'));
		assert.ok(brief.includes('DBG-007'));
		assert.ok(brief.includes('additional lower-priority finding(s) were omitted'));
		const taskLines = brief.split('\n').filter(line => /^\d+\. /.test(line));
		assert.strictEqual(taskLines.length, 25);

		const clean = runArchitectureAnalysis([]);
		const cleanBrief = buildSwarmFixBrief(clean);
		assert.ok(cleanBrief.includes('No findings to fix.'));
	});
});
