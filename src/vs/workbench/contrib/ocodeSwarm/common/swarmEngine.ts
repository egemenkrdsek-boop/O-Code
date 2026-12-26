/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code Orchestrator-Subagent-Swarm pure execution engine.
 *
 * Zero Node-only imports. Responsibilities:
 *  - Goal decomposition for Orchestrator, Subagent, and Swarm modes.
 *  - Conflict-free file ownership lock registry with exact and glob overlap detection.
 *  - Shared message board with @worker mention routing.
 *  - Multi-wave scheduling with bounded parallelism, cancellation, and failure recovery.
 *  - Pluggable executors: Local deterministic workspace analysis, Live AI Gateway (ZDR),
 *    and Local CLI Harness (Claude Code CLI command builder).
 */

import { buildZdrRequestHeaders } from '../../../../platform/ocode/common/ocodeBackend.js';
import {
	clampSwarmParallelWorkers,
	getSwarmPreset,
	isOCodeAgentMode,
	isSwarmReasoningEffort,
	OCODE_SWARM_DEFAULT_API_BASE_URL,
	OCODE_SWARM_DEFAULT_CLI_HARNESS_COMMAND,
	OCODE_SWARM_DEFAULT_MAX_PARALLEL_WORKERS,
	OCODE_SWARM_DEFAULT_MODE,
	OCODE_SWARM_DEFAULT_ORCHESTRATOR_MODEL,
	OCODE_SWARM_DEFAULT_REASONING_EFFORT,
	OCODE_SWARM_DEFAULT_SUBAGENT_MODEL,
	OCODE_SWARM_ZDR_POLICY,
	SWARM_NEVER_CANCELLED,
	type ISwarmBoardMessage,
	type ISwarmCancellationToken,
	type ISwarmExecutor,
	type ISwarmExecutorRequest,
	type ISwarmExecutorResult,
	type ISwarmFileLock,
	type ISwarmLockAcquisitionResult,
	type ISwarmPathConflict,
	type ISwarmPlan,
	type ISwarmPlanConfig,
	type ISwarmPlanExecutionResult,
	type ISwarmPlanStats,
	type ISwarmPreset,
	type ISwarmRuntimeConfig,
	type ISwarmWaveResult,
	type ISwarmWorkerConflict,
	type ISwarmWorkerSpec,
	type ISwarmWorkspaceSummary,
	type OCodeAgentMode,
	type SwarmBoardMessageKind,
	type SwarmEngineEvent,
	type SwarmPlanStatus,
	type SwarmReasoningEffort,
	type SwarmWorkerState,
} from '../../../../platform/ocode/common/ocodeSwarmTypes.js';

// ============================================================================
// Path normalization, glob compilation, and conflict detection
// ============================================================================

const REGEX_META_PATTERN = /[.+^${}()|[\]\\]/g;
const WILDCARD_PATTERN = /[*?]/;
const SAFE_SHELL_TOKEN_PATTERN = /^[A-Za-z0-9._:/@+-]+$/;
const MENTION_PATTERN = /@([a-zA-Z0-9][a-zA-Z0-9_-]*)/g;

const GLOBSTAR_DIR_MARKER = '\u0000DS\u0000';
const GLOBSTAR_END_MARKER = '\u0000EDS\u0000';
const GLOBSTAR_ANY_MARKER = '\u0000ANY\u0000';

const IGNORED_WORKSPACE_FOLDERS: ReadonlySet<string> = new Set([
	'.git',
	'.build',
	'.o-code',
	'.next',
	'node_modules',
	'out',
	'out-build',
	'out-vscode',
	'out-vscode-min',
	'dist',
	'coverage',
]);

function normalizeSwarmPath(filePath: string): string {
	let value = (filePath ?? '').trim().replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
	while (value.startsWith('./')) {
		value = value.slice(2);
	}
	value = value.replace(/^\/+/, '');
	while (value.endsWith('/') && value.length > 1) {
		value = value.slice(0, -1);
	}
	return value;
}

function normalizeSwarmPathPattern(rawPattern: string): string {
	let pattern = normalizeSwarmPath(rawPattern);
	if (!pattern || pattern === '.' || pattern === './') {
		pattern = '**';
	}
	if (rawPattern.trim().endsWith('/') && !pattern.endsWith('**')) {
		pattern = `${pattern}/**`;
	}
	return pattern;
}

function hasWildcard(value: string): boolean {
	return WILDCARD_PATTERN.test(value);
}

function globToRegExp(normalizedPattern: string): RegExp {
	let out = normalizedPattern.replace(REGEX_META_PATTERN, '\\$&');
	out = out.replace(/\*\*\//g, GLOBSTAR_DIR_MARKER);
	out = out.replace(/\/\*\*$/g, GLOBSTAR_END_MARKER);
	out = out.replace(/\*\*/g, GLOBSTAR_ANY_MARKER);
	out = out.replace(/\*/g, '[^/]*');
	out = out.replace(/\?/g, '[^/]');
	out = out.split(GLOBSTAR_END_MARKER).join('(?:/.*)?');
	out = out.split(GLOBSTAR_DIR_MARKER).join('(?:.*/)?');
	out = out.split(GLOBSTAR_ANY_MARKER).join('.*');
	return new RegExp(`^${out}$`);
}

function segmentToRegExp(segment: string): RegExp {
	const out = segment.replace(REGEX_META_PATTERN, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]');
	return new RegExp(`^${out}$`);
}

function literalAffixes(segment: string): { prefix: string; suffix: string } {
	const first = segment.search(WILDCARD_PATTERN);
	if (first === -1) {
		return { prefix: segment, suffix: segment };
	}
	const lastStar = segment.lastIndexOf('*');
	const lastQuestion = segment.lastIndexOf('?');
	const last = Math.max(lastStar, lastQuestion);
	return { prefix: segment.slice(0, first), suffix: segment.slice(last + 1) };
}

function affixesCompatible(a: string, b: string, prefix: boolean): boolean {
	return prefix ? (a.startsWith(b) || b.startsWith(a)) : (a.endsWith(b) || b.endsWith(a));
}

function segmentsOverlap(segA: string, segB: string): boolean {
	if (segA === segB) {
		return true;
	}
	const wildA = hasWildcard(segA);
	const wildB = hasWildcard(segB);
	if (!wildA && !wildB) {
		return false;
	}
	if (!wildA) {
		return segmentToRegExp(segB).test(segA);
	}
	if (!wildB) {
		return segmentToRegExp(segA).test(segB);
	}
	const affA = literalAffixes(segA);
	const affB = literalAffixes(segB);
	return affixesCompatible(affA.prefix, affB.prefix, true) && affixesCompatible(affA.suffix, affB.suffix, false);
}

function segmentListsIntersect(a: readonly string[], b: readonly string[]): boolean {
	const memo = new Map<string, boolean>();
	const visit = (i: number, j: number): boolean => {
		const key = `${i}:${j}`;
		const cached = memo.get(key);
		if (cached !== undefined) {
			return cached;
		}
		let result: boolean;
		if (i === a.length && j === b.length) {
			result = true;
		} else if (i === a.length) {
			result = b.slice(j).every(segment => segment === '**');
		} else if (j === b.length) {
			result = a.slice(i).every(segment => segment === '**');
		} else if (a[i] === '**' || b[j] === '**') {
			result = visit(i + 1, j) || visit(i, j + 1);
		} else {
			result = segmentsOverlap(a[i], b[j]) && visit(i + 1, j + 1);
		}
		memo.set(key, result);
		return result;
	};
	return visit(0, 0);
}

function staticPrefixMatchesPattern(staticSegments: readonly string[], patternSegments: readonly string[]): boolean {
	return staticSegments.every((segment, index) => index < patternSegments.length && segmentsOverlap(segment, patternSegments[index]));
}

function patternsOverlap(rawA: string, rawB: string): boolean {
	const patternA = normalizeSwarmPathPattern(rawA);
	const patternB = normalizeSwarmPathPattern(rawB);
	if (patternA === patternB || patternA === '**' || patternB === '**') {
		return true;
	}
	const wildA = hasWildcard(patternA);
	const wildB = hasWildcard(patternB);
	const segA = patternA.split('/').filter(segment => segment.length > 0);
	const segB = patternB.split('/').filter(segment => segment.length > 0);
	if (!wildA && !wildB) {
		const shorter = segA.length <= segB.length ? segA : segB;
		const longer = segA.length <= segB.length ? segB : segA;
		return shorter.every((segment, index) => longer[index] === segment);
	}
	if (!wildA) {
		return segmentListsIntersect(segA, segB) || staticPrefixMatchesPattern(segA, segB);
	}
	if (!wildB) {
		return segmentListsIntersect(segA, segB) || staticPrefixMatchesPattern(segB, segA);
	}
	return segmentListsIntersect(segA, segB);
}

/**
 * Compares two path-ownership lists and returns every overlapping pair.
 * Supports exact files, directory prefixes (`src/foo/**`), single-segment
 * wildcards (`src/*.ts`), and recursive globstars (`src/**\/test.ts`).
 */
export function detectPathConflicts(pathsA: readonly string[], pathsB: readonly string[]): ISwarmPathConflict[] {
	const conflicts: ISwarmPathConflict[] = [];
	for (const pathA of pathsA) {
		for (const pathB of pathsB) {
			if (patternsOverlap(pathA, pathB)) {
				conflicts.push({ pathA, pathB });
			}
		}
	}
	return conflicts;
}

/** Returns true when a concrete workspace file path is covered by an ownership pattern. */
export function swarmPatternMatches(pattern: string, filePath: string): boolean {
	const normalizedPattern = normalizeSwarmPathPattern(pattern);
	const normalizedFile = normalizeSwarmPath(filePath);
	if (!normalizedFile) {
		return false;
	}
	if (normalizedPattern === '**') {
		return true;
	}
	if (!hasWildcard(normalizedPattern)) {
		return normalizedFile === normalizedPattern || normalizedFile.startsWith(`${normalizedPattern}/`);
	}
	return globToRegExp(normalizedPattern).test(normalizedFile);
}

// ============================================================================
// Configuration normalization and small helpers
// ============================================================================

export function normalizeSwarmRuntimeConfig(config?: Partial<ISwarmRuntimeConfig>): ISwarmRuntimeConfig {
	const orchestratorModel = typeof config?.orchestratorModel === 'string' && config.orchestratorModel.trim()
		? config.orchestratorModel.trim()
		: OCODE_SWARM_DEFAULT_ORCHESTRATOR_MODEL;
	const subagentModel = typeof config?.subagentModel === 'string' && config.subagentModel.trim()
		? config.subagentModel.trim()
		: OCODE_SWARM_DEFAULT_SUBAGENT_MODEL;
	return {
		mode: isOCodeAgentMode(config?.mode) ? config.mode : OCODE_SWARM_DEFAULT_MODE,
		apiBaseUrl: typeof config?.apiBaseUrl === 'string' && config.apiBaseUrl.trim() ? config.apiBaseUrl.trim() : OCODE_SWARM_DEFAULT_API_BASE_URL,
		orchestratorModel,
		subagentModel,
		effort: isSwarmReasoningEffort(config?.effort) ? config.effort : OCODE_SWARM_DEFAULT_REASONING_EFFORT,
		maxParallelWorkers: clampSwarmParallelWorkers(config?.maxParallelWorkers),
		cliHarnessCommand: typeof config?.cliHarnessCommand === 'string' && config.cliHarnessCommand.trim()
			? config.cliHarnessCommand.trim()
			: OCODE_SWARM_DEFAULT_CLI_HARNESS_COMMAND,
	};
}

export function normalizeSwarmPlanConfig(config?: Partial<ISwarmPlanConfig>): ISwarmPlanConfig {
	const runtime = normalizeSwarmRuntimeConfig({
		orchestratorModel: config?.orchestratorModel,
		subagentModel: config?.subagentModel,
		effort: config?.effort,
		maxParallelWorkers: config?.maxParallelWorkers,
	});
	return {
		orchestratorModel: runtime.orchestratorModel,
		subagentModel: runtime.subagentModel,
		effort: runtime.effort,
		maxParallelWorkers: runtime.maxParallelWorkers,
	};
}

function slugify(value: string): string {
	const slug = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
	return slug || 'worker';
}

function uniqueWorkerId(base: string, used: Set<string>): string {
	let candidate = slugify(base);
	let suffix = 2;
	while (used.has(candidate)) {
		candidate = `${slugify(base)}-${suffix++}`;
	}
	used.add(candidate);
	return candidate;
}

function truncateText(value: string, maxLength: number): string {
	if (value.length <= maxLength) {
		return value;
	}
	return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}

function capitalizeWords(value: string): string {
	return value
		.split(/[\s_-]+/)
		.filter(part => part.length > 0)
		.map(part => part.charAt(0).toUpperCase() + part.slice(1))
		.join(' ');
}

function createSwarmId(prefix: string): string {
	const cryptoApi = typeof crypto !== 'undefined' ? crypto : undefined;
	if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
		return `${prefix}-${cryptoApi.randomUUID()}`;
	}
	return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class SwarmCancelledError extends Error {
	constructor() {
		super('Swarm Operation Cancelled.');
		this.name = 'SwarmCancelledError';
	}
}

export function isSwarmCancelledError(error: unknown): boolean {
	return error instanceof SwarmCancelledError || (error instanceof Error && error.name === 'SwarmCancelledError');
}

// ============================================================================
// Goal decomposition helpers (workspace-aware worker blueprints)
// ============================================================================

interface ISwarmWorkerBlueprint {
	readonly key: string;
	readonly name: string;
	readonly role: string;
	readonly paths: string[];
	readonly directive: string;
}

const GOAL_STOP_WORDS: ReadonlySet<string> = new Set([
	'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'you', 'are', 'all', 'not', 'but', 'can', 'will',
	'code', 'codebase', 'project', 'workspace', 'implement', 'implementing', 'build', 'create', 'update', 'make', 'deliver',
	'complete', 'using', 'use', 'each', 'every', 'their', 'them', 'then', 'than', 'when', 'where', 'while', 'across',
]);

function tokenizeGoal(goal: string): string[] {
	return goal
		.toLowerCase()
		.split(/[^a-z0-9+#-]+/)
		.filter(token => token.length >= 3 && !GOAL_STOP_WORDS.has(token));
}

function collectTopLevelFileCounts(files: readonly string[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const file of files) {
		const slash = file.indexOf('/');
		const top = slash === -1 ? '' : file.slice(0, slash);
		if (!top || IGNORED_WORKSPACE_FOLDERS.has(top)) {
			continue;
		}
		counts.set(top, (counts.get(top) ?? 0) + 1);
	}
	return counts;
}

function describeTopLevelFolder(top: string): { readonly name: string; readonly role: string; readonly directive: string } {
	const folder = top.toLowerCase();
	if (folder === 'src') {
		return { name: 'Core Implementation Engineer', role: 'Core Engineer', directive: 'Implement core source modules, public interfaces, and runtime behavior required by the goal.' };
	}
	if (folder === 'app') {
		return { name: 'Application Engineer', role: 'Application Engineer', directive: 'Implement application-level composition, routing, and lifecycle wiring for the goal.' };
	}
	if (folder === 'lib') {
		return { name: 'Library Engineer', role: 'Library Engineer', directive: 'Implement reusable library modules and keep exported APIs backward compatible.' };
	}
	if (['test', 'tests', 'spec', '__tests__'].includes(folder)) {
		return { name: 'Test Engineer', role: 'QA Engineer', directive: 'Add or update automated tests covering the goal and report coverage evidence on the shared board.' };
	}
	if (['docs', 'documentation'].includes(folder)) {
		return { name: 'Documentation Engineer', role: 'Technical Writer', directive: 'Document the delivered changes, usage steps, and verification notes for the goal.' };
	}
	if (['scripts', 'tools', 'build'].includes(folder)) {
		return { name: 'Build and Tooling Engineer', role: 'Build Engineer', directive: 'Update build scripts, tooling, and automation required by the goal.' };
	}
	if (folder === 'extensions') {
		return { name: 'Extension Engineer', role: 'Extension Engineer', directive: 'Implement built-in extension contributions and verify manifests and localization files.' };
	}
	if (['assets', 'public', 'media', 'static'].includes(folder)) {
		return { name: 'Asset Engineer', role: 'Asset Engineer', directive: 'Prepare static assets, media, and resources required by the goal.' };
	}
	if (folder === 'scenes') {
		return { name: 'Scene Engineer', role: 'Scene Systems Engineer', directive: 'Build and wire scenes, nodes, and UI layouts required by the goal.' };
	}
	if (folder === 'compositions') {
		return { name: 'Composition Engineer', role: 'Motion Graphics Engineer', directive: 'Build animated compositions and reusable motion components required by the goal.' };
	}
	if (['models', 'meshes'].includes(folder)) {
		return { name: '3D Modeling Specialist', role: '3D Modeler', directive: 'Create or refine meshes with clean topology and UVs required by the goal.' };
	}
	if (['materials', 'shaders'].includes(folder)) {
		return { name: 'Material and Shader Specialist', role: 'Material Artist', directive: 'Author reusable PBR materials and shader node groups required by the goal.' };
	}
	return {
		name: `${capitalizeWords(top)} Engineer`,
		role: 'Feature Engineer',
		directive: `Implement changes for the goal inside ${top}/ and report handoffs on the shared board.`,
	};
}

function buildBlueprintsFromWorkspace(goal: string, workspaceSummary: ISwarmWorkspaceSummary | undefined, budget: number): ISwarmWorkerBlueprint[] {
	const files = (workspaceSummary?.files ?? []).map(normalizeSwarmPath).filter(file => file.length > 0);
	const blueprints: ISwarmWorkerBlueprint[] = [];

	const addFolderBlueprint = (key: string, name: string, role: string, candidates: readonly string[], directive: string): void => {
		const matched = candidates.filter(candidate => files.some(file => file === candidate || file.startsWith(`${candidate}/`)));
		if (matched.length > 0) {
			blueprints.push({ key, name, role, paths: matched.map(candidate => `${candidate}/**`), directive });
		}
	};

	if (files.some(file => file.startsWith('src/vs/'))) {
		addFolderBlueprint(
			'platform-core',
			'Platform and Core Services Engineer',
			'Platform Engineer',
			['src/vs/base', 'src/vs/platform'],
			'Harden foundation utilities and platform services; keep module layering intact and update dependency injection registrations.'
		);
		addFolderBlueprint(
			'editor-engine',
			'Editor Engine Engineer',
			'Editor Engineer',
			['src/vs/editor'],
			'Implement editor engine, language feature, and text model changes required by the goal.'
		);
		addFolderBlueprint(
			'workbench-features',
			'Workbench Feature Engineer',
			'Workbench Engineer',
			['src/vs/workbench'],
			'Implement workbench contributions, views, commands, and UI wiring for the goal.'
		);
		addFolderBlueprint(
			'desktop-server',
			'Desktop and Server Engineer',
			'Desktop Engineer',
			['src/vs/code', 'src/vs/server', 'src/vs/sessions'],
			'Implement desktop main-process, server, or agent-session changes required by the goal.'
		);
		addFolderBlueprint(
			'extensions',
			'Built-In Extension Engineer',
			'Extension Engineer',
			['extensions'],
			'Implement built-in extension contributions and verify manifests and localization files.'
		);
		addFolderBlueprint(
			'build-tooling',
			'Build and Tooling Engineer',
			'Build Engineer',
			['build', 'scripts'],
			'Update build scripts, packaging, and tooling pipelines required by the goal.'
		);
		addFolderBlueprint(
			'test-infrastructure',
			'Test Infrastructure Engineer',
			'QA Engineer',
			['test'],
			'Add or update integration and unit test infrastructure covering the goal.'
		);
		addFolderBlueprint(
			'documentation',
			'Documentation Engineer',
			'Technical Writer',
			['docs'],
			'Document or update documentation, guides, and release notes for the goal.'
		);
		addFolderBlueprint(
			'resources-media',
			'Resource and Media Engineer',
			'Media Engineer',
			['resources', 'media'],
			'Update icons, themes, static resources, and media assets required by the goal.'
		);

		const coveredTop = new Set(['src', 'extensions', 'build', 'scripts', 'test', 'docs', 'resources', 'media']);
		for (const top of collectTopLevelFileCounts(files).keys()) {
			if (coveredTop.has(top)) {
				continue;
			}
			const descriptor = describeTopLevelFolder(top);
			blueprints.push({ key: top, name: descriptor.name, role: descriptor.role, paths: [`${top}/**`], directive: descriptor.directive });
		}

		const coveredVs = new Set(['base', 'platform', 'editor', 'workbench', 'code', 'server', 'sessions']);
		const extraVsFolders = new Set<string>();
		for (const file of files) {
			if (!file.startsWith('src/vs/')) {
				continue;
			}
			const rest = file.slice('src/vs/'.length);
			const slash = rest.indexOf('/');
			if (slash === -1) {
				continue;
			}
			const sub = rest.slice(0, slash);
			if (!coveredVs.has(sub)) {
				extraVsFolders.add(sub);
			}
		}
		for (const sub of extraVsFolders) {
			blueprints.push({
				key: `src-vs-${sub}`,
				name: `${capitalizeWords(sub)} Engineer`,
				role: 'Feature Engineer',
				paths: [`src/vs/${sub}/**`],
				directive: `Implement changes for the goal inside src/vs/${sub}/ and report handoffs on the shared board.`,
			});
		}
	} else {
		for (const top of collectTopLevelFileCounts(files).keys()) {
			const descriptor = describeTopLevelFolder(top);
			blueprints.push({ key: top, name: descriptor.name, role: descriptor.role, paths: [`${top}/**`], directive: descriptor.directive });
		}
	}

	if (blueprints.length === 0) {
		blueprints.push({
			key: 'core-implementation',
			name: 'Core Implementation Engineer',
			role: 'Core Engineer',
			paths: ['src/**'],
			directive: 'Implement the core source changes required by the goal and report handoffs on the shared board.',
		});
	}

	const hasTestBlueprint = blueprints.some(blueprint => /\btest/i.test(blueprint.name) || /\btest/i.test(blueprint.role));
	const hasDocsBlueprint = blueprints.some(blueprint => /documentation|technical writer/i.test(`${blueprint.name} ${blueprint.role}`));
	if (!hasTestBlueprint) {
		blueprints.push({
			key: 'test-engineering',
			name: 'Test Engineering',
			role: 'QA Engineer',
			paths: ['tests/**'],
			directive: 'Add or update automated tests that cover the goal and report coverage evidence on the shared board.',
		});
	}
	if (!hasDocsBlueprint) {
		blueprints.push({
			key: 'documentation',
			name: 'Documentation Engineer',
			role: 'Technical Writer',
			paths: ['docs/**'],
			directive: 'Document the delivered changes, usage steps, and verification notes for the goal.',
		});
	}

	const goalTokens = tokenizeGoal(goal);
	const ranked = blueprints.map((blueprint, index) => {
		const haystack = `${blueprint.key} ${blueprint.name} ${blueprint.role} ${blueprint.directive} ${blueprint.paths.join(' ')}`.toLowerCase();
		let score = 0;
		for (const token of goalTokens) {
			if (haystack.includes(token)) {
				score += 10;
			}
		}
		const fileCount = files.filter(file => blueprint.paths.some(pattern => swarmPatternMatches(pattern, file))).length;
		return { blueprint, index, score, fileCount };
	});
	ranked.sort((a, b) => (b.score - a.score) || (b.fileCount - a.fileCount) || (a.index - b.index));
	return ranked.slice(0, budget).map(entry => entry.blueprint);
}

interface ISubagentScope {
	readonly paths: string[];
	readonly focus: string;
	readonly role: string;
}

function inferSubagentScope(goal: string, workspaceSummary: ISwarmWorkspaceSummary | undefined): ISubagentScope {
	const lower = goal.toLowerCase();
	const files = (workspaceSummary?.files ?? []).map(normalizeSwarmPath).filter(file => file.length > 0);
	const pick = (candidates: readonly string[], fallback: readonly string[]): string[] => {
		const existing = candidates.filter(candidate => files.some(file => file === candidate || file.startsWith(`${candidate}/`)));
		return existing.length > 0 ? existing.map(candidate => `${candidate}/**`) : [...fallback];
	};

	if (/\b(docs?|documentation|readme|guide|changelog)\b/.test(lower)) {
		return { paths: pick(['docs', 'documentation'], ['docs/**', 'README.md']), focus: 'documentation', role: 'Documentation Specialist' };
	}
	if (/\b(tests?|testing|spec|qa|coverage)\b/.test(lower)) {
		return { paths: pick(['test', 'tests', 'spec', '__tests__'], ['tests/**']), focus: 'test coverage', role: 'Test Specialist' };
	}
	if (/\b(extensions?|plugin|addon)\b/.test(lower)) {
		return { paths: pick(['extensions'], ['extensions/**']), focus: 'extension code and manifests', role: 'Extension Specialist' };
	}
	if (/\b(build|script|scripts|tooling|ci|pipeline|gulp|bundle|packag)\b/.test(lower)) {
		return { paths: pick(['build', 'scripts'], ['scripts/**', 'build/**']), focus: 'build and tooling automation', role: 'Build and Tooling Specialist' };
	}
	if (/\b(ui|frontend|front-end|workbench|browser|view|editor|webview|css|theme|web)\b/.test(lower)) {
		return { paths: pick(['src/vs/workbench', 'src/ui', 'src/web', 'src/client', 'web'], ['src/vs/workbench/**', 'src/ui/**', 'src/web/**']), focus: 'user interface and workbench experience', role: 'UI Specialist' };
	}
	if (/\b(security|auth|authentication|vulnerab\w*|cve|hardening|threat)\b/.test(lower)) {
		return { paths: pick(['src/security', 'src/auth', 'security'], ['src/security/**', 'src/auth/**']), focus: 'security hardening and authentication', role: 'Security Specialist' };
	}
	if (/\b(api|backend|server|database|service|endpoint)\b/.test(lower)) {
		return { paths: pick(['src/server', 'src/api', 'server', 'src/backend'], ['src/server/**', 'src/api/**']), focus: 'backend API and service logic', role: 'Backend Specialist' };
	}
	const existingSrc = pick(['src'], []);
	if (existingSrc.length > 0) {
		return { paths: existingSrc, focus: 'source implementation', role: 'Specialist Engineer' };
	}
	const firstRoot = files.find(file => file.includes('/'))?.split('/')[0];
	if (firstRoot && !IGNORED_WORKSPACE_FOLDERS.has(firstRoot)) {
		return { paths: [`${firstRoot}/**`], focus: `${firstRoot} implementation`, role: 'Specialist Engineer' };
	}
	return { paths: ['src/**'], focus: 'source implementation', role: 'Specialist Engineer' };
}

function detectDomainPresetId(goal: string): string | undefined {
	const lower = goal.toLowerCase();
	if (/\b(godot|gdscript|tscn|game scene|game loop|roguelike|platformer|gameplay)\b/.test(lower)) {
		return 'godot-game-swarm';
	}
	if (/\b(blender|glb|gltf|3d model|3d asset|mesh|rigging|shader|pbr|asset pipeline)\b/.test(lower)) {
		return 'blender-asset-pipeline';
	}
	if (/\b(motion|video|ffmpeg|storyboard|remotion|video render|animation|timeline|codec)\b/.test(lower)) {
		return 'motion-video-production';
	}
	if (/\b(security|vulnerab\w*|audit|hardening|cve|technical debt|debt|remediation|threat model)\b/.test(lower)) {
		return 'security-debt-remediation';
	}
	if (/\b(full[- ]?stack|frontend.*backend|backend.*frontend)\b/.test(lower)) {
		return 'full-stack-feature';
	}
	return undefined;
}

function capWaveWorkers(workers: readonly ISwarmWorkerSpec[], maxParallelWorkers: number): ISwarmWorkerSpec[] {
	const counts = new Map<number, number>();
	const capped: ISwarmWorkerSpec[] = [];
	for (const worker of workers) {
		const seen = counts.get(worker.wave) ?? 0;
		if (seen >= maxParallelWorkers) {
			continue;
		}
		counts.set(worker.wave, seen + 1);
		capped.push(worker);
	}
	return capped;
}

function buildWorkersFromPresetTemplates(preset: ISwarmPreset, config: ISwarmPlanConfig): ISwarmWorkerSpec[] {
	const used = new Set<string>();
	const workers: ISwarmWorkerSpec[] = preset.workers.map(template => ({
		id: uniqueWorkerId(template.id, used),
		name: template.name,
		role: template.role,
		model: template.modelSlot === 'orchestrator' ? config.orchestratorModel : config.subagentModel,
		effort: template.effort ?? preset.effort,
		ownedPaths: [...template.ownedPaths],
		prompt: template.prompt,
		wave: Math.max(1, Math.floor(template.wave)),
		state: 'queued',
	}));
	return capWaveWorkers(workers, config.maxParallelWorkers);
}

function buildSwarmWaveTwoWorkers(goal: string, config: ISwarmPlanConfig, workspaceSummary: ISwarmWorkspaceSummary | undefined, used: Set<string>): ISwarmWorkerSpec[] {
	const domainPresetId = detectDomainPresetId(goal);
	if (domainPresetId) {
		const preset = getSwarmPreset(domainPresetId);
		if (preset) {
			return preset.workers
				.filter(template => template.wave === 2)
				.slice(0, config.maxParallelWorkers)
				.map(template => ({
					id: uniqueWorkerId(template.id, used),
					name: template.name,
					role: template.role,
					model: template.modelSlot === 'orchestrator' ? config.orchestratorModel : config.subagentModel,
					effort: template.effort ?? config.effort,
					ownedPaths: [...template.ownedPaths],
					prompt: template.prompt,
					wave: 2,
					state: 'queued',
				}));
		}
	}

	const blueprints = buildBlueprintsFromWorkspace(goal, workspaceSummary, config.maxParallelWorkers);
	return blueprints.map(blueprint => ({
		id: uniqueWorkerId(blueprint.key, used),
		name: blueprint.name,
		role: blueprint.role,
		model: config.subagentModel,
		effort: config.effort,
		ownedPaths: [...blueprint.paths],
		prompt: `${blueprint.directive} Goal: ${goal}. Keep public contracts stable, stay strictly inside your owned paths, and report touched files plus verification evidence on the shared board.`,
		wave: 2,
		state: 'queued',
	}));
}

// ============================================================================
// Plan queries and conflict analysis
// ============================================================================

export function getPlanWaves(plan: ISwarmPlan): number[] {
	return [...new Set(plan.workers.map(worker => worker.wave))].sort((a, b) => a - b);
}

export function getWorkersByWave(plan: ISwarmPlan, wave: number): ISwarmWorkerSpec[] {
	return plan.workers.filter(worker => worker.wave === wave);
}

/**
 * Finds all overlapping owned-path assignments among workers in the same wave.
 */
export function findPlanConflicts(plan: ISwarmPlan): ISwarmWorkerConflict[] {
	const conflicts: ISwarmWorkerConflict[] = [];
	for (let i = 0; i < plan.workers.length; i++) {
		for (let j = i + 1; j < plan.workers.length; j++) {
			const workerA = plan.workers[i];
			const workerB = plan.workers[j];
			if (workerA.wave !== workerB.wave) {
				continue;
			}
			for (const conflict of detectPathConflicts(workerA.ownedPaths, workerB.ownedPaths)) {
				conflicts.push({
					wave: workerA.wave,
					workerAId: workerA.id,
					workerBId: workerB.id,
					workerAName: workerA.name,
					workerBName: workerB.name,
					pathA: conflict.pathA,
					pathB: conflict.pathB,
				});
			}
		}
	}
	return conflicts;
}

export function getPlanStats(plan: ISwarmPlan): ISwarmPlanStats {
	let idle = 0;
	let queued = 0;
	let working = 0;
	let completed = 0;
	let failed = 0;
	let cancelled = 0;
	for (const worker of plan.workers) {
		switch (worker.state) {
			case 'idle': idle++; break;
			case 'queued': queued++; break;
			case 'working': working++; break;
			case 'completed': completed++; break;
			case 'failed': failed++; break;
			case 'cancelled': cancelled++; break;
		}
	}
	const waves = getPlanWaves(plan);
	const workingWorker = plan.workers.find(worker => worker.state === 'working');
	let activeWave: number | undefined = workingWorker?.wave;
	if (activeWave === undefined) {
		activeWave = waves.find(wave => plan.workers.some(worker => worker.wave === wave && (worker.state === 'queued' || worker.state === 'idle')));
	}
	return {
		total: plan.workers.length,
		idle,
		queued,
		working,
		completed,
		failed,
		cancelled,
		waves,
		activeWave,
		conflicts: findPlanConflicts(plan).length,
	};
}

// ============================================================================
// Engine types
// ============================================================================

export interface ISwarmEngineOptions {
	readonly now?: () => number;
	readonly idFactory?: () => string;
	readonly onEvent?: (event: SwarmEngineEvent) => void;
}

export interface ISwarmBoardPostInput {
	readonly author: string;
	readonly body: string;
	readonly kind?: SwarmBoardMessageKind;
	readonly wave?: number;
	readonly mentions?: readonly string[];
}

export interface ISwarmMessageQueryOptions {
	readonly limit?: number;
	readonly includeOwn?: boolean;
}

export interface ISwarmExecuteOptions {
	readonly maxParallelWorkers?: number;
	readonly token?: ISwarmCancellationToken;
	readonly continueOnError?: boolean;
	/** When set, only the listed worker ids are eligible to run in the wave. */
	readonly onlyWorkerIds?: readonly string[];
}

const detectPathConflictsInternal = detectPathConflicts;

function normalizeMentions(explicitMentions: readonly string[] | undefined, body: string): string[] {
	const found = new Set<string>();
	const add = (raw: string): void => {
		const token = raw.trim().replace(/^@+/, '').toLowerCase();
		if (/^[a-z0-9][a-z0-9_-]*$/.test(token)) {
			found.add(token);
		}
	};
	if (explicitMentions) {
		for (const mention of explicitMentions) {
			add(mention);
		}
	}
	MENTION_PATTERN.lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = MENTION_PATTERN.exec(body)) !== null) {
		add(match[1]);
	}
	MENTION_PATTERN.lastIndex = 0;
	return [...found];
}

// ============================================================================
// O Code Swarm Engine
// ============================================================================

export class OCodeSwarmEngine {

	private readonly now: () => number;
	private readonly idFactory: () => string;
	private readonly onEvent?: (event: SwarmEngineEvent) => void;

	constructor(options: ISwarmEngineOptions = {}) {
		this.now = options.now ?? (() => Date.now());
		this.idFactory = options.idFactory ?? (() => createSwarmId('id'));
		this.onEvent = options.onEvent;
	}

	private nextId(): string {
		return this.idFactory();
	}

	private emit(event: SwarmEngineEvent): void {
		this.onEvent?.(event);
	}

	// ------------------------------------------------------------------------
	// Goal decomposition and plan creation
	// ------------------------------------------------------------------------

	/**
	 * Creates a plan from a free-form goal.
	 *
	 * - `orchestrator`: Coordinator Plan (wave 1) then Verification Checklist wave (wave 2).
	 * - `subagent`: a single specialist worker with strict scope and completion criteria.
	 * - `swarm`: Architect/Scout (wave 1), parallel implementation specialists with
	 *   disjoint owned paths (wave 2), and an Independent QA Verifier (wave 3).
	 */
	createPlanFromGoal(goal: string, mode: OCodeAgentMode, config?: Partial<ISwarmPlanConfig>, workspaceSummary?: ISwarmWorkspaceSummary, brainContext?: string): ISwarmPlan {
		const trimmedGoal = typeof goal === 'string' ? goal.trim() : '';
		if (!trimmedGoal) {
			throw new Error('A Swarm Goal Is Required.');
		}
		const resolvedMode: OCodeAgentMode = isOCodeAgentMode(mode) ? mode : OCODE_SWARM_DEFAULT_MODE;
		const normalizedConfig = normalizeSwarmPlanConfig(config);

		let workers: ISwarmWorkerSpec[];
		switch (resolvedMode) {
			case 'orchestrator':
				workers = this.buildOrchestratorWorkers(normalizedConfig);
				break;
			case 'subagent':
				workers = this.buildSubagentWorkers(trimmedGoal, normalizedConfig, workspaceSummary);
				break;
			case 'swarm':
			default:
				workers = this.buildSwarmWorkers(trimmedGoal, normalizedConfig, workspaceSummary);
				break;
		}

		return this.finalizePlan(trimmedGoal, resolvedMode, normalizedConfig, workers, workspaceSummary, brainContext);
	}

	/**
	 * Creates a plan from one of the built-in ready-to-launch presets.
	 */
	createPlanFromPreset(presetOrId: ISwarmPreset | string, config?: Partial<ISwarmPlanConfig>, workspaceSummary?: ISwarmWorkspaceSummary, brainContext?: string): ISwarmPlan {
		const preset = typeof presetOrId === 'string' ? getSwarmPreset(presetOrId) : presetOrId;
		if (!preset) {
			throw new Error(`Unknown Swarm Preset: ${typeof presetOrId === 'string' ? presetOrId : ''}`);
		}
		const normalizedConfig = normalizeSwarmPlanConfig(config);
		const planConfig: ISwarmPlanConfig = {
			...normalizedConfig,
			effort: isSwarmReasoningEffort(preset.effort) ? preset.effort : normalizedConfig.effort,
		};
		const workers = buildWorkersFromPresetTemplates(preset, planConfig);
		return this.finalizePlan(preset.goal, preset.mode, planConfig, workers, workspaceSummary, brainContext);
	}

	private finalizePlan(goal: string, mode: OCodeAgentMode, config: ISwarmPlanConfig, workers: readonly ISwarmWorkerSpec[], workspaceSummary?: ISwarmWorkspaceSummary, brainContext?: string): ISwarmPlan {
		const sortedWorkers = [...workers].sort((a, b) => a.wave - b.wave);
		const trimmedBrain = typeof brainContext === 'string' && brainContext.trim().length > 0 ? brainContext.trim() : undefined;
		const plan: ISwarmPlan = {
			id: `swarm-${this.nextId()}`,
			goal,
			mode,
			orchestratorModel: config.orchestratorModel,
			subagentModel: config.subagentModel,
			effort: config.effort,
			createdAt: this.now(),
			workers: sortedWorkers,
			messages: [],
			locks: [],
			injectedBrainContext: trimmedBrain,
			status: 'draft',
		};

		const waves = getPlanWaves(plan);
		const firstWave = waves[0] ?? 1;
		this.appendMessage(plan, {
			author: 'orchestrator',
			kind: 'system',
			wave: firstWave,
			body: `Plan Created | Mode: ${mode} | Effort: ${config.effort} | Workers: ${sortedWorkers.length} | Waves: ${waves.length} | Policy: ${OCODE_SWARM_ZDR_POLICY}`,
		}, false);

		const files = workspaceSummary?.files ?? [];
		if (files.length > 0) {
			const topFolders = [...new Set(
				files
					.map(file => normalizeSwarmPath(file))
					.filter(file => file.includes('/'))
					.map(file => file.split('/')[0])
					.filter(folder => folder.length > 0 && !IGNORED_WORKSPACE_FOLDERS.has(folder))
			)].sort().slice(0, 12);
			this.appendMessage(plan, {
				author: 'orchestrator',
				kind: 'system',
				wave: firstWave,
				body: `Workspace Indexed: ${files.length} Files${workspaceSummary?.rootName ? ` in ${workspaceSummary.rootName}` : ''}${topFolders.length > 0 ? ` | Top-Level Folders: ${topFolders.join(', ')}` : ''}`,
			}, false);
		}

		if (trimmedBrain) {
			this.appendMessage(plan, {
				author: 'orchestrator',
				kind: 'system',
				wave: firstWave,
				body: `Second Brain Context Injected (${trimmedBrain.length} chars) | Strict Zero Data Retention`,
			}, false);
		}

		for (const worker of sortedWorkers) {
			this.appendMessage(plan, {
				author: 'orchestrator',
				kind: 'brief',
				wave: worker.wave,
				mentions: [worker.id],
				body: `@${worker.id} | Wave ${worker.wave} Brief - ${worker.name} (${worker.role}). Owned Paths: ${worker.ownedPaths.join(', ')}. Model: ${worker.model} | Effort: ${worker.effort}. Directive: ${truncateText(worker.prompt, 260)}`,
			}, false);
		}

		this.emit({ type: 'planCreated', plan });
		return plan;
	}

	private buildOrchestratorWorkers(config: ISwarmPlanConfig): ISwarmWorkerSpec[] {
		return [
			{
				id: 'coordinator',
				name: 'Coordinator',
				role: 'Swarm Orchestrator',
				model: config.orchestratorModel,
				effort: config.effort,
				ownedPaths: ['.o-code/swarm/coordinator-plan.md'],
				prompt: 'Act As the Swarm Coordinator for This Goal. Inspect the workspace summary and goal, define delivery phases, dependencies, acceptance criteria, risks, and a numbered verification checklist. Do Not Edit Source Files; Write the Plan to .o-code/swarm/coordinator-plan.md and Hand Off Phase Boundaries on the Shared Board.',
				wave: 1,
				state: 'queued',
			},
			{
				id: 'verification-lead',
				name: 'Verification Lead',
				role: 'QA Checklist Auditor',
				model: config.subagentModel,
				effort: config.effort,
				ownedPaths: ['.o-code/swarm/verification-checklist.md'],
				prompt: 'Audit the Coordinator Plan Against the Original Goal. Build a Concrete, Executable Verification Checklist With Pass/Fail Criteria for Every Phase and Deliverable, Then Hand It to the Operator via the Shared Board. Own Only .o-code/swarm/verification-checklist.md.',
				wave: 2,
				state: 'queued',
			},
		];
	}

	private buildSubagentWorkers(goal: string, config: ISwarmPlanConfig, workspaceSummary?: ISwarmWorkspaceSummary): ISwarmWorkerSpec[] {
		const scope = inferSubagentScope(goal, workspaceSummary);
		return [
			{
				id: 'specialist',
				name: 'Specialist Subagent',
				role: scope.role,
				model: config.subagentModel,
				effort: config.effort,
				ownedPaths: scope.paths,
				prompt: `Execute the Assigned Goal Directly Within Strict Scope. Focus: ${scope.focus}. Only Modify Paths Inside the Exclusive File Ownership Lock. Implement the Smallest Complete Change That Satisfies the Goal, Verify It, and Report a Summary, Touched Files, Verification Evidence, and Remaining Risks.`,
				wave: 1,
				state: 'queued',
			},
		];
	}

	private buildSwarmWorkers(goal: string, config: ISwarmPlanConfig, workspaceSummary?: ISwarmWorkspaceSummary): ISwarmWorkerSpec[] {
		const used = new Set<string>(['architect', 'qa-verifier']);
		const domainPresetId = detectDomainPresetId(goal);
		if (domainPresetId) {
			const preset = getSwarmPreset(domainPresetId);
			if (preset) {
				const presetWorkers = buildWorkersFromPresetTemplates(preset, config);
				const architect = presetWorkers.find(worker => worker.wave === 1);
				const verifier = presetWorkers.find(worker => worker.wave === 3);
				const impl = presetWorkers.filter(worker => worker.wave === 2);
				const result: ISwarmWorkerSpec[] = [];
				if (architect) {
					result.push(architect);
				}
				result.push(...impl);
				if (verifier) {
					result.push(verifier);
				}
				if (result.length > 0) {
					return result;
				}
			}
		}

		const waveOne: ISwarmWorkerSpec = {
			id: 'architect',
			name: 'Architect & Scout',
			role: 'System Architect',
			model: config.orchestratorModel,
			effort: config.effort,
			ownedPaths: ['.o-code/swarm/architecture-brief.md'],
			prompt: 'Map the Workspace, Identify Integration Seams, Public Contracts, and Data Boundaries for the Goal. Write a Concise Architecture Brief to .o-code/swarm/architecture-brief.md and Hand Off Module Boundaries to All Wave 2 Specialists on the Shared Board.',
			wave: 1,
			state: 'queued',
		};
		const waveThree: ISwarmWorkerSpec = {
			id: 'qa-verifier',
			name: 'Independent QA Verifier',
			role: 'QA Verifier',
			model: config.subagentModel,
			effort: config.effort,
			ownedPaths: ['.o-code/swarm/qa-report.md'],
			prompt: 'Independently Verify Every Wave 2 Deliverable Against the Goal, Architecture Brief, and Shared Board Handoffs. Check Evidence, Run Validations Where Possible, and Report Defects Plus the Final Verdict in .o-code/swarm/qa-report.md.',
			wave: 3,
			state: 'queued',
		};
		const waveTwo = buildSwarmWaveTwoWorkers(goal, config, workspaceSummary, used);
		return [waveOne, ...waveTwo, waveThree];
	}

	// ------------------------------------------------------------------------
	// Shared message board
	// ------------------------------------------------------------------------

	private appendMessage(plan: ISwarmPlan, input: ISwarmBoardPostInput, emit: boolean): ISwarmBoardMessage {
		const body = (input.body ?? '').trim();
		if (!body) {
			throw new Error('Board Message Body Is Required.');
		}
		const author = (input.author || 'orchestrator').trim() || 'orchestrator';
		const authorWorker = plan.workers.find(worker => worker.id === author);
		const waves = getPlanWaves(plan);
		const wave = typeof input.wave === 'number' && Number.isFinite(input.wave)
			? input.wave
			: (authorWorker?.wave ?? waves[waves.length - 1] ?? 1);
		const message: ISwarmBoardMessage = {
			id: `msg-${this.nextId()}`,
			timestamp: this.now(),
			author,
			mentions: normalizeMentions(input.mentions, body),
			wave,
			kind: input.kind ?? (authorWorker ? 'progress' : 'system'),
			body,
		};
		plan.messages.push(message);
		if (emit) {
			this.emit({ type: 'message', plan, message });
		}
		return message;
	}

	/** Posts a message to the shared swarm board, extracting `@worker` mentions. */
	postMessage(plan: ISwarmPlan, input: ISwarmBoardPostInput): ISwarmBoardMessage {
		return this.appendMessage(plan, input, true);
	}

	/**
	 * Returns board messages relevant to a worker: broadcasts (no mentions) plus
	 * direct `@workerId` mentions and `@all` / `@swarm` broadcasts.
	 */
	getMessagesForWorker(plan: ISwarmPlan, workerId: string, options?: ISwarmMessageQueryOptions): ISwarmBoardMessage[] {
		const id = workerId.trim().toLowerCase();
		const includeOwn = options?.includeOwn === true;
		const relevant = plan.messages.filter(message => {
			if (!includeOwn && message.author.trim().toLowerCase() === id) {
				return false;
			}
			if (message.mentions.length === 0) {
				return true;
			}
			return message.mentions.includes(id) || message.mentions.includes('all') || message.mentions.includes('swarm');
		});
		const limit = options?.limit;
		if (typeof limit === 'number' && limit > 0 && relevant.length > limit) {
			return relevant.slice(-limit);
		}
		return relevant;
	}

	/** Formats recent board context for injection into a worker prompt. */
	formatBoardContext(plan: ISwarmPlan, workerId: string, maxChars = 6000): string {
		const messages = this.getMessagesForWorker(plan, workerId, { limit: 30 });
		const lines: string[] = [];
		let used = 0;
		for (let index = messages.length - 1; index >= 0; index--) {
			const message = messages[index];
			const mentionSuffix = message.mentions.length > 0 ? ` -> ${message.mentions.map(id => `@${id}`).join(' ')}` : ' -> @all';
			const body = truncateText(message.body, 700);
			const line = `- [Wave ${message.wave} | ${message.kind} | ${message.author}${mentionSuffix}] ${body}`;
			if (lines.length > 0 && used + line.length + 1 > maxChars) {
				break;
			}
			lines.unshift(line);
			used += line.length + 1;
		}
		if (lines.length === 0) {
			return '';
		}
		return `Shared Swarm Message Board (Latest Coordination Context):\n${lines.join('\n')}`;
	}

	// ------------------------------------------------------------------------
	// Conflict-free file ownership lock registry
	// ------------------------------------------------------------------------

	/** Pure conflict check between two path ownership lists. */
	detectPathConflicts(pathsA: readonly string[], pathsB: readonly string[]): ISwarmPathConflict[] {
		return detectPathConflictsInternal(pathsA, pathsB);
	}

	/** Returns overlapping same-wave worker assignments for the given worker. */
	findWorkerConflicts(plan: ISwarmPlan, worker: ISwarmWorkerSpec): ISwarmWorkerConflict[] {
		const conflicts: ISwarmWorkerConflict[] = [];
		for (const other of plan.workers) {
			if (other.id === worker.id || other.wave !== worker.wave) {
				continue;
			}
			for (const conflict of detectPathConflictsInternal(worker.ownedPaths, other.ownedPaths)) {
				conflicts.push({
					wave: worker.wave,
					workerAId: worker.id,
					workerBId: other.id,
					workerAName: worker.name,
					workerBName: other.name,
					pathA: conflict.pathA,
					pathB: conflict.pathB,
				});
			}
		}
		return conflicts;
	}

	/**
	 * Acquires exclusive file ownership locks for a worker. If any requested
	 * path overlaps an existing lock held by another worker, the acquisition is
	 * blocked and a `conflict` board message mentioning both workers is logged.
	 */
	acquireLocks(plan: ISwarmPlan, workerId: string, paths?: readonly string[], wave?: number): ISwarmLockAcquisitionResult {
		const worker = plan.workers.find(candidate => candidate.id === workerId);
		if (!worker) {
			throw new Error(`Unknown Swarm Worker: ${workerId}`);
		}
		const requestedPaths = paths && paths.length > 0 ? [...paths] : [...worker.ownedPaths];
		const existingLocks = plan.locks.filter(lock => lock.ownerWorkerId !== workerId);
		const conflicts: ISwarmPathConflict[] = [];
		const conflictingLocks: ISwarmFileLock[] = [];

		for (const requested of requestedPaths) {
			for (const lock of existingLocks) {
				if (patternsOverlap(requested, lock.path)) {
					conflicts.push({ pathA: requested, pathB: lock.path });
					if (!conflictingLocks.includes(lock)) {
						conflictingLocks.push(lock);
					}
				}
			}
		}

		if (conflicts.length > 0) {
			const owners = [...new Set(conflictingLocks.map(lock => lock.ownerWorkerId))];
			const message = this.postMessage(plan, {
				author: 'orchestrator',
				kind: 'conflict',
				wave: wave ?? worker.wave,
				mentions: [workerId, ...owners],
				body: `@${workerId} File Ownership Conflict Blocked. Conflicting Paths: ${conflicts.slice(0, 4).map(conflict => `${conflict.pathA} <-> ${conflict.pathB}`).join('; ')}. Blocked Worker: @${workerId}. Lock Holders: ${owners.map(owner => `@${owner}`).join(', ')}.`,
			});
			return { acquired: false, locks: [], conflicts, conflictingLocks, message };
		}

		const acquiredLocks: ISwarmFileLock[] = [];
		const acquiredAt = this.now();
		for (const path of requestedPaths) {
			const existingOwnLock = plan.locks.find(lock => lock.ownerWorkerId === workerId && normalizeSwarmPathPattern(lock.path) === normalizeSwarmPathPattern(path));
			if (existingOwnLock) {
				acquiredLocks.push(existingOwnLock);
				continue;
			}
			const lock: ISwarmFileLock = {
				path,
				ownerWorkerId: workerId,
				ownerName: worker.name,
				acquiredAt,
			};
			plan.locks.push(lock);
			acquiredLocks.push(lock);
			this.emit({ type: 'lockAcquired', plan, lock });
		}
		return { acquired: true, locks: acquiredLocks, conflicts: [], conflictingLocks: [] };
	}

	/** Releases all locks held by a worker (optionally limited to specific paths). */
	releaseLocks(plan: ISwarmPlan, workerId: string, paths?: readonly string[]): string[] {
		const pathFilter = paths && paths.length > 0 ? new Set(paths.map(path => normalizeSwarmPathPattern(path))) : undefined;
		const released: string[] = [];
		for (let index = plan.locks.length - 1; index >= 0; index--) {
			const lock = plan.locks[index];
			if (lock.ownerWorkerId !== workerId) {
				continue;
			}
			if (pathFilter && !pathFilter.has(normalizeSwarmPathPattern(lock.path))) {
				continue;
			}
			plan.locks.splice(index, 1);
			released.push(lock.path);
			this.emit({ type: 'lockReleased', plan, path: lock.path });
		}
		return released;
	}

	// ------------------------------------------------------------------------
	// Wave scheduler and live execution
	// ------------------------------------------------------------------------

	private setWorkerState(plan: ISwarmPlan, worker: ISwarmWorkerSpec, state: SwarmWorkerState): void {
		worker.state = state;
		this.emit({ type: 'workerState', plan, worker });
	}

	/**
	 * Executes all pending workers in a single wave with at most
	 * `maxParallelWorkers` concurrent executors. Locks are acquired before
	 * launch, conflicting workers are blocked with a `conflict` board message,
	 * and locks are released when each worker settles.
	 */
	async executeWave(plan: ISwarmPlan, wave: number, executor: ISwarmExecutor, options?: ISwarmExecuteOptions): Promise<ISwarmWaveResult> {
		if (typeof executor !== 'function') {
			throw new Error('A Swarm Executor Is Required.');
		}
		const token = options?.token ?? SWARM_NEVER_CANCELLED;
		const maxParallelWorkers = clampSwarmParallelWorkers(options?.maxParallelWorkers ?? OCODE_SWARM_DEFAULT_MAX_PARALLEL_WORKERS);
		const onlyWorkerIds = options?.onlyWorkerIds ? new Set(options.onlyWorkerIds) : undefined;
		const waveWorkers = plan.workers.filter(worker => worker.wave === wave && (worker.state === 'queued' || worker.state === 'idle') && (!onlyWorkerIds || onlyWorkerIds.has(worker.id)));
		if (waveWorkers.length === 0) {
			return { wave, completed: 0, failed: 0, cancelled: 0, blocked: 0, workers: [] };
		}

		if (plan.status !== 'running') {
			plan.status = 'running';
			this.emit({ type: 'planUpdated', plan });
		}
		this.emit({ type: 'waveStarted', plan, wave, workers: waveWorkers });

		const runnable: ISwarmWorkerSpec[] = [];
		let blocked = 0;
		for (const worker of waveWorkers) {
			if (token.isCancellationRequested) {
				this.setWorkerState(plan, worker, 'cancelled');
				continue;
			}
			const acquisition = this.acquireLocks(plan, worker.id);
			if (!acquisition.acquired) {
				blocked++;
				worker.error = `File Ownership Conflict Blocked Parallel Assignment (${acquisition.conflicts.slice(0, 4).map(conflict => `${conflict.pathA} <-> ${conflict.pathB}`).join(', ')}).`;
				worker.startedAt = this.now();
				worker.finishedAt = worker.startedAt;
				this.setWorkerState(plan, worker, 'failed');
				continue;
			}
			runnable.push(worker);
		}

		const runWorker = async (worker: ISwarmWorkerSpec): Promise<void> => {
			if (token.isCancellationRequested) {
				this.releaseLocks(plan, worker.id);
				this.setWorkerState(plan, worker, 'cancelled');
				return;
			}
			worker.startedAt = this.now();
			worker.finishedAt = undefined;
			worker.error = undefined;
			worker.output = undefined;
			this.setWorkerState(plan, worker, 'working');
			this.postMessage(plan, {
				author: 'orchestrator',
				kind: 'progress',
				wave,
				mentions: [worker.id],
				body: `@${worker.id} Started Wave ${wave} Task - ${worker.name} (${worker.role}) | Model: ${worker.model} | Effort: ${worker.effort} | Owned Paths: ${worker.ownedPaths.join(', ')}`,
			});
			try {
				const boardContext = this.formatBoardContext(plan, worker.id);
				const prompt = buildSwarmWorkerPrompt(plan, worker, boardContext);
				const request: ISwarmExecutorRequest = {
					plan,
					worker,
					prompt,
					boardContext,
					model: worker.model,
					effort: worker.effort,
					token,
				};
				const result = await executor(request);
				if (token.isCancellationRequested) {
					worker.error = undefined;
					this.setWorkerState(plan, worker, 'cancelled');
					this.postMessage(plan, {
						author: 'orchestrator',
						kind: 'system',
						wave,
						mentions: [worker.id],
						body: `@${worker.id} Cancelled - ${worker.name} stopped on operator request.`,
					});
					return;
				}
				const failed = result.success === false || (Boolean(result.error) && !result.output);
				if (failed) {
					const errorMessage = (result.error ?? 'Worker Reported Failure.').trim() || 'Worker Reported Failure.';
					worker.error = errorMessage;
					if (result.output) {
						worker.output = result.output;
					}
					worker.finishedAt = this.now();
					this.setWorkerState(plan, worker, 'failed');
					this.postMessage(plan, {
						author: 'orchestrator',
						kind: 'system',
						wave,
						mentions: [worker.id],
						body: `@${worker.id} Worker Failed - ${worker.name}: ${truncateText(errorMessage, 500)}. Locks Released for Retry.`,
					});
					return;
				}
				worker.output = result.output ?? '';
				worker.error = undefined;
				worker.finishedAt = this.now();
				this.setWorkerState(plan, worker, 'completed');
				const summarySource = (result.summary && result.summary.trim()) || (worker.output && worker.output.trim()) || 'Completed With No Output.';
				const touched = result.touchedFiles && result.touchedFiles.length > 0 ? ` | Touched: ${result.touchedFiles.slice(0, 12).join(', ')}` : '';
				this.postMessage(plan, {
					author: worker.id,
					kind: 'result',
					wave,
					mentions: [],
					body: `Result - ${worker.name} (${worker.role}): ${truncateText(summarySource, 1400)}${touched}`,
				});
			} catch (error) {
				if (token.isCancellationRequested || isSwarmCancelledError(error)) {
					worker.error = undefined;
					this.setWorkerState(plan, worker, 'cancelled');
					this.postMessage(plan, {
						author: 'orchestrator',
						kind: 'system',
						wave,
						mentions: [worker.id],
						body: `@${worker.id} Cancelled - ${worker.name} stopped on operator request.`,
					});
				} else {
					const errorMessage = error instanceof Error ? error.message : String(error);
					worker.error = errorMessage;
					worker.finishedAt = this.now();
					this.setWorkerState(plan, worker, 'failed');
					this.postMessage(plan, {
						author: 'orchestrator',
						kind: 'system',
						wave,
						mentions: [worker.id],
						body: `@${worker.id} Worker Failed - ${worker.name}: ${truncateText(errorMessage, 500)}. Locks Released for Retry.`,
					});
				}
			} finally {
				this.releaseLocks(plan, worker.id);
			}
		};

		let cursor = 0;
		const pump = async (): Promise<void> => {
			while (cursor < runnable.length) {
				const worker = runnable[cursor++];
				if (token.isCancellationRequested) {
					this.releaseLocks(plan, worker.id);
					this.setWorkerState(plan, worker, 'cancelled');
					continue;
				}
				await runWorker(worker);
			}
		};
		const laneCount = Math.min(maxParallelWorkers, Math.max(1, runnable.length));
		await Promise.all(Array.from({ length: laneCount }, () => pump()));

		const result: ISwarmWaveResult = {
			wave,
			completed: waveWorkers.filter(worker => worker.state === 'completed').length,
			failed: waveWorkers.filter(worker => worker.state === 'failed').length,
			cancelled: waveWorkers.filter(worker => worker.state === 'cancelled').length,
			blocked,
			workers: waveWorkers,
		};
		this.emit({ type: 'waveCompleted', plan, result });
		return result;
	}

	/**
	 * Executes all waves of a plan in order. Completed workers are skipped, so
	 * calling `executePlan` again after `retryWorker` resumes the remaining waves.
	 */
	async executePlan(plan: ISwarmPlan, executor: ISwarmExecutor, options?: ISwarmExecuteOptions): Promise<ISwarmPlanExecutionResult> {
		if (typeof executor !== 'function') {
			throw new Error('A Swarm Executor Is Required.');
		}
		const token = options?.token ?? SWARM_NEVER_CANCELLED;
		const waves = getPlanWaves(plan);
		const initiallyRunnable = plan.workers.some(worker => worker.state === 'queued' || worker.state === 'idle' || worker.state === 'working');
		if (!initiallyRunnable) {
			const stats = getPlanStats(plan);
			const status: SwarmPlanStatus = stats.failed > 0 || stats.cancelled > 0
				? 'failed'
				: (stats.completed === stats.total && stats.total > 0 ? 'completed' : 'draft');
			plan.status = status;
			this.emit({ type: 'planUpdated', plan });
			return { status, waves: [], completedWorkers: stats.completed, failedWorkers: stats.failed };
		}

		plan.status = 'running';
		this.emit({ type: 'planUpdated', plan });
		const results: ISwarmWaveResult[] = [];
		for (const wave of waves) {
			if (token.isCancellationRequested) {
				break;
			}
			const hasPending = plan.workers.some(worker => worker.wave === wave && (worker.state === 'queued' || worker.state === 'idle'));
			if (!hasPending) {
				continue;
			}
			const waveResult = await this.executeWave(plan, wave, executor, options);
			results.push(waveResult);
			if (waveResult.failed > 0 || waveResult.cancelled > 0) {
				if (!options?.continueOnError) {
					break;
				}
			}
		}

		const stats = getPlanStats(plan);
		const hasIncomplete = stats.queued > 0 || stats.idle > 0 || stats.working > 0;
		const status: SwarmPlanStatus = (stats.failed > 0 || stats.cancelled > 0 || hasIncomplete || (token.isCancellationRequested && stats.completed < stats.total))
			? 'failed'
			: 'completed';
		plan.status = status;
		const lastWave = waves[waves.length - 1] ?? 1;
		if (status === 'completed') {
			this.appendMessage(plan, {
				author: 'orchestrator',
				kind: 'system',
				wave: lastWave,
				body: `Swarm Completed - ${stats.completed}/${stats.total} Workers Finished | Policy: ${OCODE_SWARM_ZDR_POLICY}`,
			}, true);
		} else {
			this.appendMessage(plan, {
				author: 'orchestrator',
				kind: 'system',
				wave: lastWave,
				body: `Swarm Run Stopped - Completed: ${stats.completed}/${stats.total} | Failed: ${stats.failed} | Cancelled: ${stats.cancelled} | Queued: ${stats.queued}. Retry Failed Workers or Resume the Plan.`,
			}, true);
		}
		this.emit({ type: 'planCompleted', plan, status });
		return { status, waves: results, completedWorkers: stats.completed, failedWorkers: stats.failed };
	}

	/**
	 * Resets a failed or cancelled worker and executes it again in isolation.
	 * On success, call `executePlan` again to resume any queued downstream waves.
	 */
	async retryWorker(plan: ISwarmPlan, workerId: string, executor: ISwarmExecutor, options?: ISwarmExecuteOptions): Promise<ISwarmWaveResult> {
		if (typeof executor !== 'function') {
			throw new Error('A Swarm Executor Is Required.');
		}
		const worker = plan.workers.find(candidate => candidate.id === workerId);
		if (!worker) {
			throw new Error(`Unknown Swarm Worker: ${workerId}`);
		}
		if (worker.state === 'working') {
			throw new Error(`Swarm Worker Is Currently Working: ${workerId}`);
		}
		worker.error = undefined;
		worker.output = undefined;
		worker.startedAt = undefined;
		worker.finishedAt = undefined;
		plan.status = 'running';
		this.setWorkerState(plan, worker, 'queued');
		this.emit({ type: 'planUpdated', plan });
		this.postMessage(plan, {
			author: 'orchestrator',
			kind: 'progress',
			wave: worker.wave,
			mentions: [worker.id],
			body: `@${worker.id} Retry Requested - ${worker.name}. Previous Locks Were Released.`,
		});
		const retryOptions: ISwarmExecuteOptions = { ...options, onlyWorkerIds: [workerId] };
		const result = await this.executeWave(plan, worker.wave, executor, retryOptions);
		const stats = getPlanStats(plan);
		const status: SwarmPlanStatus = stats.failed > 0 || stats.cancelled > 0
			? 'failed'
			: (stats.queued > 0 || stats.idle > 0 || stats.working > 0 ? 'running' : 'completed');
		plan.status = status;
		this.emit({ type: 'planUpdated', plan });
		if (status === 'completed') {
			this.appendMessage(plan, {
				author: 'orchestrator',
				kind: 'system',
				wave: worker.wave,
				body: `Swarm Completed - ${stats.completed}/${stats.total} Workers Finished | Policy: ${OCODE_SWARM_ZDR_POLICY}`,
			}, true);
			this.emit({ type: 'planCompleted', plan, status });
		}
		return result;
	}
}

// ============================================================================
// Worker prompt composition
// ============================================================================

/** Builds the full worker prompt with ZDR policy, owned paths, brain context, and board context. */
export function buildSwarmWorkerPrompt(plan: ISwarmPlan, worker: ISwarmWorkerSpec, boardContext = ''): string {
	const brain = plan.injectedBrainContext
		? `Second Brain Context (Injected Reference):\n${truncateText(plan.injectedBrainContext, 12000)}`
		: 'Second Brain Context: None Injected.';
	const board = boardContext && boardContext.trim().length > 0
		? boardContext.trim()
		: 'Shared Swarm Message Board: No Prior Coordination Messages.';
	return [
		`You Are ${worker.name} (${worker.role}) - Wave ${worker.wave} Worker in the O Code Orchestrator-Subagent-Swarm.`,
		'',
		'Strict Zero Data Retention: Never Log Secrets, Credentials, or Personal Identifiers. Do Not Upload Workspace Data to Third Parties. Outbound AI Calls Carry X-OCode-ZDR, DNT, and Sec-GPC Headers.',
		'',
		`Swarm Goal: ${plan.goal}`,
		`Mode: ${plan.mode} | Model: ${worker.model} | Reasoning Effort: ${worker.effort} | Wave: ${worker.wave}`,
		'',
		'Exclusive File Ownership Lock:',
		...worker.ownedPaths.map(path => `- ${path}`),
		'Only Modify Files Inside Your Owned Paths. Never Edit Files Owned by Other Workers. Post Handoffs, Contract Notes, and Conflicts to the Shared Board Using @worker Mentions.',
		'',
		brain,
		'',
		board,
		'',
		'Worker Directive:',
		worker.prompt,
		'',
		'Completion Criteria:',
		'1. Deliver the directive using the smallest complete change.',
		'2. Stay strictly inside the owned paths listed above.',
		'3. Report a concise summary, touched files, verification evidence, and remaining risks.',
	].join('\n');
}

// ============================================================================
// Live AI Gateway executor (OpenAI-compatible, Strict Zero Data Retention)
// ============================================================================

export const OCODE_SWARM_GATEWAY_SYSTEM_PROMPT = 'You Are a Specialist Worker in the O Code Orchestrator-Subagent-Swarm. Strict Zero Data Retention Applies: Do Not Retain, Log, or Exfiltrate User Data. Stay Strictly Inside Your Owned Paths and Return a Concise, Actionable Result With Touched Files and Verification Evidence.';

export interface ISwarmGatewayFetchInit {
	readonly method: 'POST';
	readonly headers: Record<string, string>;
	readonly body: string;
	readonly signal?: AbortSignal;
}

export interface ISwarmGatewayFetchResponse {
	readonly ok: boolean;
	readonly status: number;
	text(): Promise<string>;
}

export type ISwarmGatewayFetch = (url: string, init: ISwarmGatewayFetchInit) => Promise<ISwarmGatewayFetchResponse>;

export interface ISwarmGatewayPayload {
	readonly model: string;
	readonly messages: readonly { readonly role: 'system' | 'user'; readonly content: string }[];
	readonly reasoning: { readonly effort: SwarmReasoningEffort };
	readonly stream: false;
}

/**
 * Builds the outbound header map for AI Gateway calls. Always enforces
 * `X-OCode-ZDR`, `DNT: 1`, and `Sec-GPC: 1` via {@link buildZdrRequestHeaders}
 * and never stores the ephemeral session API key.
 */
export function buildSwarmGatewayHeaders(apiKey: string): Record<string, string> {
	const key = typeof apiKey === 'string' ? apiKey.trim() : '';
	if (!key) {
		throw new Error('An Ephemeral Session API Key Is Required for AI Gateway Mode.');
	}
	return buildZdrRequestHeaders({
		'Authorization': `Bearer ${key}`,
		'Content-Type': 'application/json',
		'Accept': 'application/json',
	});
}

/** Resolves and validates the OpenAI-compatible `/chat/completions` endpoint. */
export function resolveSwarmGatewayEndpoint(apiBaseUrl: string): string {
	const trimmed = typeof apiBaseUrl === 'string' ? apiBaseUrl.trim() : '';
	if (!trimmed) {
		throw new Error('An AI Gateway API Base URL Is Required.');
	}
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		throw new Error('Invalid AI Gateway API Base URL.');
	}
	if (parsed.username || parsed.password) {
		throw new Error('AI Gateway API Base URL Must Not Contain Credentials.');
	}
	const isLocalHttp = parsed.protocol === 'http:'
		&& (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1' || parsed.hostname === '[::1]');
	if (parsed.protocol !== 'https:' && !isLocalHttp) {
		throw new Error('AI Gateway API Base URL Must Use HTTPS (HTTP Allowed Only for Localhost).');
	}
	if (parsed.search || parsed.hash) {
		throw new Error('AI Gateway API Base URL Must Not Contain Query Strings or Fragments.');
	}
	const basePath = parsed.pathname.replace(/\/+$/, '');
	const base = `${parsed.origin}${basePath}`;
	return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

export function buildSwarmGatewayPayload(request: ISwarmExecutorRequest, systemPrompt?: string): ISwarmGatewayPayload {
	return {
		model: request.model,
		messages: [
			{ role: 'system', content: (systemPrompt ?? OCODE_SWARM_GATEWAY_SYSTEM_PROMPT).trim() },
			{ role: 'user', content: request.prompt },
		],
		reasoning: { effort: request.effort },
		stream: false,
	};
}

function defaultSwarmGatewayFetch(): ISwarmGatewayFetch {
	return async (url, init) => {
		if (typeof globalThis.fetch !== 'function') {
			throw new Error('Fetch API Is Unavailable in This Environment. Use Local Planner or CLI Harness Mode.');
		}
		const response = await globalThis.fetch(url, { method: init.method, headers: init.headers, body: init.body, signal: init.signal });
		return {
			ok: response.ok,
			status: response.status,
			text: () => response.text(),
		};
	};
}

function extractSwarmGatewayOutput(payload: unknown): string {
	if (!payload || typeof payload !== 'object') {
		return '';
	}
	const choices = (payload as { choices?: unknown }).choices;
	if (!Array.isArray(choices) || choices.length === 0) {
		return '';
	}
	const first = choices[0] as { message?: { content?: unknown }; text?: unknown } | undefined;
	const content = first?.message?.content;
	if (typeof content === 'string') {
		return content.trim();
	}
	if (Array.isArray(content)) {
		return content.map(part => {
			if (typeof part === 'string') {
				return part;
			}
			if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
				return (part as { text: string }).text;
			}
			return '';
		}).join('').trim();
	}
	if (typeof first?.text === 'string') {
		return first.text.trim();
	}
	return '';
}

export interface ISwarmGatewayExecutorOptions {
	readonly apiBaseUrl: string;
	readonly apiKey: string;
	readonly fetchFn?: ISwarmGatewayFetch;
	readonly systemPrompt?: string;
}

/**
 * Creates an OpenAI-compatible AI Gateway executor.
 *
 * Request contract: `POST ${apiBaseUrl}/chat/completions` with `Authorization:
 * Bearer <ephemeralKey>`, Strict Zero Data Retention headers, and a JSON body
 * containing `model`, `messages`, `reasoning: { effort }`, and `stream: false`.
 */
export function createSwarmGatewayExecutor(options: ISwarmGatewayExecutorOptions): ISwarmExecutor {
	const endpoint = resolveSwarmGatewayEndpoint(options.apiBaseUrl);
	const headers = buildSwarmGatewayHeaders(options.apiKey);
	const fetchFn = options.fetchFn ?? defaultSwarmGatewayFetch();
	return async (request: ISwarmExecutorRequest): Promise<ISwarmExecutorResult> => {
		if (request.token.isCancellationRequested) {
			throw new SwarmCancelledError();
		}
		const payload = buildSwarmGatewayPayload(request, options.systemPrompt);
		const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
		const subscription = request.token.onCancellationRequested(() => controller?.abort());
		try {
			const response = await fetchFn(endpoint, {
				method: 'POST',
				headers,
				body: JSON.stringify(payload),
				signal: controller?.signal,
			});
			const raw = await response.text();
			if (!response.ok) {
				throw new Error(`AI Gateway Request Failed With HTTP ${response.status}${raw ? `: ${truncateText(raw.trim(), 300)}` : ''}`);
			}
			if (request.token.isCancellationRequested) {
				throw new SwarmCancelledError();
			}
			let parsed: unknown;
			try {
				parsed = JSON.parse(raw);
			} catch {
				throw new Error('AI Gateway Returned Invalid JSON.');
			}
			const output = extractSwarmGatewayOutput(parsed);
			if (!output) {
				throw new Error('AI Gateway Returned an Empty Response.');
			}
			return { output, success: true };
		} catch (error) {
			if (request.token.isCancellationRequested) {
				throw new SwarmCancelledError();
			}
			throw error instanceof Error ? error : new Error(String(error));
		} finally {
			subscription.dispose();
		}
	};
}

// ============================================================================
// Local CLI Harness command builder
// ============================================================================

/** Quotes a shell argument using POSIX single quotes or Windows double quotes. */
export function shellQuoteSwarmValue(value: string, windows = false): string {
	if (windows) {
		const normalized = value.replace(/\r?\n/g, ' ');
		return `"${normalized.replace(/"/g, '\\"')}"`;
	}
	return `'${value.replace(/'/g, `'\\''`)}'`;
}

function quoteShellToken(value: string, windows: boolean): string {
	return SAFE_SHELL_TOKEN_PATTERN.test(value) ? value : shellQuoteSwarmValue(value, windows);
}

/**
 * Expands a CLI harness template such as
 * `claude -p --model {model} --effort {effort} --dangerously-skip-permissions`.
 * When the template has no `{prompt}` placeholder, the shell-quoted worker
 * prompt is appended as the final argument.
 */
export function buildCliHarnessCommand(template: string, request: ISwarmExecutorRequest, windows = false): string {
	const resolvedTemplate = (typeof template === 'string' && template.trim().length > 0)
		? template.trim()
		: OCODE_SWARM_DEFAULT_CLI_HARNESS_COMMAND;
	const model = quoteShellToken(request.model, windows);
	const effort = quoteShellToken(request.effort, windows);
	const workerId = quoteShellToken(request.worker.id, windows);
	const prompt = shellQuoteSwarmValue(request.prompt, windows);
	let command = resolvedTemplate
		.replace(/\{model\}/g, model)
		.replace(/\{effort\}/g, effort)
		.replace(/\{worker\}/g, workerId)
		.replace(/\{prompt\}/g, prompt);
	if (!resolvedTemplate.includes('{prompt}')) {
		command = `${command} ${prompt}`;
	}
	return command;
}

// ============================================================================
// Deterministic Local Workspace Analysis executor
// ============================================================================

/**
 * Creates an offline, zero-API-key executor that inspects the real workspace
 * file list and produces actionable wave briefs, lock summaries, and next
 * steps for every worker. Never performs network calls or writes files.
 */
export function createSwarmLocalExecutor(workspaceSummary?: ISwarmWorkspaceSummary): ISwarmExecutor {
	const files = (workspaceSummary?.files ?? []).map(normalizeSwarmPath).filter(file => file.length > 0);
	return async (request: ISwarmExecutorRequest): Promise<ISwarmExecutorResult> => {
		if (request.token.isCancellationRequested) {
			throw new SwarmCancelledError();
		}
		const worker = request.worker;
		const matched = files.filter(file => worker.ownedPaths.some(pattern => swarmPatternMatches(pattern, file)));
		const siblings = request.plan.workers.filter(candidate => candidate.wave === worker.wave).map(candidate => candidate.name);
		const boardLineCount = request.boardContext ? Math.max(0, request.boardContext.split('\n').length - 1) : 0;
		const sample = matched.slice(0, 12).map(file => `- ${file}`).join('\n');
		const output = [
			`Local Workspace Analysis - ${worker.name} (${worker.role}) | Wave ${worker.wave}`,
			`Goal: ${request.plan.goal}`,
			`Model: ${request.model} | Reasoning Effort: ${request.effort}`,
			`Owned Paths: ${worker.ownedPaths.join(', ')}`,
			`Workspace Files Indexed: ${files.length} | Matched Owned Files: ${matched.length}`,
			matched.length > 0 ? `Matched Files:\n${sample}` : 'Matched Files: No Indexed Workspace Files Within Owned Paths.',
			`Wave Roster: ${siblings.join(', ')}`,
			`Shared Board Signals: ${boardLineCount} Relevant Messages`,
			'Action Plan:',
			'1. Inspect the matched files and confirm ownership boundaries.',
			`2. Apply the directive: ${truncateText(worker.prompt, 420)}`,
			'3. Verify the change and post touched files plus evidence on the shared board.',
			'4. Escalate any cross-path dependency or conflict before editing outside owned paths.',
			`ZDR Status: Strict Zero Data Retention (${OCODE_SWARM_ZDR_POLICY}) - No Network Calls, No Telemetry, No Cloud Persistence.`,
		].join('\n');
		return {
			output,
			summary: `Local analysis complete for ${worker.name}: ${matched.length}/${files.length} indexed files within owned paths.`,
			touchedFiles: matched.slice(0, 50),
			success: true,
		};
	};
}
