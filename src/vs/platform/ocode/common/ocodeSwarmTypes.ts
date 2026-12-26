/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code Orchestrator-Subagent-Swarm shared contracts, presets, and pure helpers.
 *
 * Zero Node-only imports so this module is safe for browser, workbench, and unit
 * test layers. All outbound AI Gateway calls require Strict Zero Data Retention
 * headers (`X-OCode-ZDR`, `DNT: 1`, `Sec-GPC: 1`).
 */

import { OCODE_ZDR_HEADERS, OCODE_ZDR_POLICY } from './ocodeBackend.js';

export type OCodeAgentMode = 'orchestrator' | 'subagent' | 'swarm';
export const OCODE_AGENT_MODES: readonly OCodeAgentMode[] = ['orchestrator', 'subagent', 'swarm'];

export type SwarmReasoningEffort = 'low' | 'medium' | 'high' | 'max';
export const SWARM_REASONING_EFFORTS: readonly SwarmReasoningEffort[] = ['low', 'medium', 'high', 'max'];

export type SwarmWorkerState = 'idle' | 'queued' | 'working' | 'completed' | 'failed' | 'cancelled';

export type SwarmBoardMessageKind = 'brief' | 'progress' | 'handoff' | 'conflict' | 'result' | 'system';
export const SWARM_BOARD_MESSAGE_KINDS: readonly SwarmBoardMessageKind[] = ['brief', 'progress', 'handoff', 'conflict', 'result', 'system'];

export type SwarmPlanStatus = 'draft' | 'running' | 'completed' | 'failed';

export type SwarmExecutionBackend = 'local' | 'gateway' | 'cli-harness';
export const SWARM_EXECUTION_BACKENDS: readonly SwarmExecutionBackend[] = ['local', 'gateway', 'cli-harness'];

export type SwarmLocale = 'en' | 'tr';

/**
 * Detects whether the given VS Code display language or locale should use the
 * Turkish (`Oz Turkce`) UI strings.
 */
export function isTurkishLanguage(language: string | undefined): boolean {
	return typeof language === 'string' && language.toLowerCase().startsWith('tr');
}

export function resolveSwarmLocale(language: string | undefined): SwarmLocale {
	return isTurkishLanguage(language) ? 'tr' : 'en';
}

export interface ISwarmWorkerSpec {
	id: string;
	name: string;
	role: string;
	model: string;
	effort: SwarmReasoningEffort;
	ownedPaths: string[];
	prompt: string;
	wave: number;
	state: SwarmWorkerState;
	output?: string;
	startedAt?: number;
	finishedAt?: number;
	error?: string;
}

export interface ISwarmBoardMessage {
	id: string;
	timestamp: number;
	author: string;
	mentions: string[];
	wave: number;
	kind: SwarmBoardMessageKind;
	body: string;
}

export interface ISwarmFileLock {
	path: string;
	ownerWorkerId: string;
	ownerName: string;
	acquiredAt: number;
}

export interface ISwarmPlan {
	id: string;
	goal: string;
	mode: OCodeAgentMode;
	orchestratorModel: string;
	subagentModel: string;
	effort: SwarmReasoningEffort;
	createdAt: number;
	workers: ISwarmWorkerSpec[];
	messages: ISwarmBoardMessage[];
	locks: ISwarmFileLock[];
	injectedBrainContext?: string;
	status: SwarmPlanStatus;
}

export interface ISwarmPresetWorker {
	readonly id: string;
	readonly name: string;
	readonly role: string;
	readonly modelSlot: 'orchestrator' | 'subagent';
	readonly effort?: SwarmReasoningEffort;
	readonly ownedPaths: readonly string[];
	readonly prompt: string;
	readonly wave: number;
}

export interface ISwarmPreset {
	readonly id: string;
	readonly name: string;
	readonly nameTr: string;
	readonly description: string;
	readonly descriptionTr: string;
	readonly goal: string;
	readonly mode: OCodeAgentMode;
	readonly effort: SwarmReasoningEffort;
	readonly workers: readonly ISwarmPresetWorker[];
}

export interface ISwarmPlanConfig {
	readonly orchestratorModel: string;
	readonly subagentModel: string;
	readonly effort: SwarmReasoningEffort;
	readonly maxParallelWorkers: number;
}

export interface ISwarmRuntimeConfig {
	readonly mode: OCodeAgentMode;
	readonly apiBaseUrl: string;
	readonly orchestratorModel: string;
	readonly subagentModel: string;
	readonly effort: SwarmReasoningEffort;
	readonly maxParallelWorkers: number;
	readonly cliHarnessCommand: string;
}

export interface ISwarmWorkspaceSummary {
	readonly rootName?: string;
	readonly files: readonly string[];
}

/**
 * Structural subset of VS Code's `CancellationToken` so the pure swarm engine
 * stays runnable without workbench dependencies.
 */
export interface ISwarmCancellationToken {
	readonly isCancellationRequested: boolean;
	readonly onCancellationRequested: (listener: (e: void) => unknown) => { dispose(): void };
}

export const SWARM_NEVER_CANCELLED: ISwarmCancellationToken = Object.freeze({
	isCancellationRequested: false,
	onCancellationRequested: () => ({ dispose: () => { } }),
});

export interface ISwarmExecutorRequest {
	readonly plan: ISwarmPlan;
	readonly worker: ISwarmWorkerSpec;
	readonly prompt: string;
	readonly boardContext: string;
	readonly model: string;
	readonly effort: SwarmReasoningEffort;
	readonly token: ISwarmCancellationToken;
}

export interface ISwarmExecutorResult {
	readonly output: string;
	readonly summary?: string;
	readonly touchedFiles?: readonly string[];
	readonly success?: boolean;
	readonly error?: string;
}

export type ISwarmExecutor = (request: ISwarmExecutorRequest) => Promise<ISwarmExecutorResult>;

export interface ISwarmPathConflict {
	readonly pathA: string;
	readonly pathB: string;
}

export interface ISwarmWorkerConflict {
	readonly wave: number;
	readonly workerAId: string;
	readonly workerBId: string;
	readonly workerAName: string;
	readonly workerBName: string;
	readonly pathA: string;
	readonly pathB: string;
}

export interface ISwarmLockAcquisitionResult {
	readonly acquired: boolean;
	readonly locks: readonly ISwarmFileLock[];
	readonly conflicts: readonly ISwarmPathConflict[];
	readonly conflictingLocks: readonly ISwarmFileLock[];
	readonly message?: ISwarmBoardMessage;
}

export interface ISwarmPlanStats {
	readonly total: number;
	readonly idle: number;
	readonly queued: number;
	readonly working: number;
	readonly completed: number;
	readonly failed: number;
	readonly cancelled: number;
	readonly waves: readonly number[];
	readonly activeWave: number | undefined;
	readonly conflicts: number;
}

export interface ISwarmWaveResult {
	readonly wave: number;
	readonly completed: number;
	readonly failed: number;
	readonly cancelled: number;
	readonly blocked: number;
	readonly workers: readonly ISwarmWorkerSpec[];
}

export interface ISwarmPlanExecutionResult {
	readonly status: SwarmPlanStatus;
	readonly waves: readonly ISwarmWaveResult[];
	readonly completedWorkers: number;
	readonly failedWorkers: number;
}

export type SwarmEngineEvent =
	| { readonly type: 'planCreated'; readonly plan: ISwarmPlan }
	| { readonly type: 'planUpdated'; readonly plan: ISwarmPlan }
	| { readonly type: 'workerState'; readonly plan: ISwarmPlan; readonly worker: ISwarmWorkerSpec }
	| { readonly type: 'message'; readonly plan: ISwarmPlan; readonly message: ISwarmBoardMessage }
	| { readonly type: 'lockAcquired'; readonly plan: ISwarmPlan; readonly lock: ISwarmFileLock }
	| { readonly type: 'lockReleased'; readonly plan: ISwarmPlan; readonly path: string }
	| { readonly type: 'waveStarted'; readonly plan: ISwarmPlan; readonly wave: number; readonly workers: readonly ISwarmWorkerSpec[] }
	| { readonly type: 'waveCompleted'; readonly plan: ISwarmPlan; readonly result: ISwarmWaveResult }
	| { readonly type: 'planCompleted'; readonly plan: ISwarmPlan; readonly status: SwarmPlanStatus };

// Configuration keys and defaults (registered under the `ocode` settings section).
export const OCODE_SWARM_CONFIGURATION_ID = 'ocode.swarm';
export const OCODE_SWARM_SETTING_DEFAULT_MODE = 'ocode.swarm.defaultMode';
export const OCODE_SWARM_SETTING_API_BASE_URL = 'ocode.swarm.apiBaseUrl';
export const OCODE_SWARM_SETTING_ORCHESTRATOR_MODEL = 'ocode.swarm.orchestratorModel';
export const OCODE_SWARM_SETTING_SUBAGENT_MODEL = 'ocode.swarm.subagentModel';
export const OCODE_SWARM_SETTING_REASONING_EFFORT = 'ocode.swarm.reasoningEffort';
export const OCODE_SWARM_SETTING_MAX_PARALLEL_WORKERS = 'ocode.swarm.maxParallelWorkers';
export const OCODE_SWARM_SETTING_CLI_HARNESS_COMMAND = 'ocode.swarm.cliHarnessCommand';

export const OCODE_SWARM_DEFAULT_MODE: OCodeAgentMode = 'swarm';
export const OCODE_SWARM_DEFAULT_API_BASE_URL = 'https://ai-gateway.vercel.sh/v1';
export const OCODE_SWARM_DEFAULT_ORCHESTRATOR_MODEL = 'google/gemini-4-neon';
export const OCODE_SWARM_DEFAULT_SUBAGENT_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
export const OCODE_SWARM_DEFAULT_REASONING_EFFORT: SwarmReasoningEffort = 'max';
export const OCODE_SWARM_DEFAULT_MAX_PARALLEL_WORKERS = 5;
export const OCODE_SWARM_MIN_PARALLEL_WORKERS = 1;
export const OCODE_SWARM_MAX_PARALLEL_WORKERS = 20;
export const OCODE_SWARM_DEFAULT_CLI_HARNESS_COMMAND = 'claude -p --model {model} --effort {effort} --dangerously-skip-permissions';

export const OCODE_SWARM_ZDR_HEADERS: Readonly<Record<string, string>> = OCODE_ZDR_HEADERS;
export const OCODE_SWARM_ZDR_POLICY = OCODE_ZDR_POLICY;

export function isOCodeAgentMode(value: unknown): value is OCodeAgentMode {
	return typeof value === 'string' && (OCODE_AGENT_MODES as readonly string[]).includes(value);
}

export function isSwarmReasoningEffort(value: unknown): value is SwarmReasoningEffort {
	return typeof value === 'string' && (SWARM_REASONING_EFFORTS as readonly string[]).includes(value);
}

export function clampSwarmParallelWorkers(value: unknown): number {
	const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : OCODE_SWARM_DEFAULT_MAX_PARALLEL_WORKERS;
	return Math.min(OCODE_SWARM_MAX_PARALLEL_WORKERS, Math.max(OCODE_SWARM_MIN_PARALLEL_WORKERS, numeric));
}

export function getSwarmPresetName(preset: ISwarmPreset, locale: SwarmLocale): string {
	return locale === 'tr' ? preset.nameTr : preset.name;
}

export function getSwarmPresetDescription(preset: ISwarmPreset, locale: SwarmLocale): string {
	return locale === 'tr' ? preset.descriptionTr : preset.description;
}

/**
 * Five ready-to-launch Orchestrator-Subagent-Swarm presets with strictly
 * disjoint per-wave file ownership.
 */
export const SWARM_PRESETS: readonly ISwarmPreset[] = [
	{
		id: 'full-stack-feature',
		name: 'Full-Stack Feature Swarm',
		nameTr: 'Tam Yığın Özellik Sürüsü',
		description: 'Multi-wave delivery with architecture, parallel backend, frontend, test and documentation workers, plus an independent QA gate.',
		descriptionTr: 'Mimari, paralel sunucu, arayüz, test ve dokümantasyon çalışanları ile çok dalgalı teslimat ve bağımsız kalite kapısı.',
		goal: 'Design and deliver a complete full-stack feature with backend API, frontend experience, automated tests, and documentation.',
		mode: 'swarm',
		effort: 'high',
		workers: [
			{
				id: 'architect',
				name: 'Architect & Scout',
				role: 'System Architect',
				modelSlot: 'orchestrator',
				ownedPaths: ['.o-code/swarm/architecture-brief.md'],
				prompt: 'Map the existing codebase, identify integration seams, API contracts, and data models. Write the architecture brief and hand off module boundaries to all wave 2 specialists.',
				wave: 1,
			},
			{
				id: 'backend-core',
				name: 'Backend Core Engineer',
				role: 'Backend and API Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['src/server/**', 'src/api/**', 'server/**'],
				prompt: 'Implement the backend API, data access, validation, and error handling defined by the architecture brief. Report endpoints, contracts, and touched files on the shared board.',
				wave: 2,
			},
			{
				id: 'frontend-ui',
				name: 'Frontend Experience Engineer',
				role: 'Frontend and UI Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['src/client/**', 'src/ui/**', 'src/web/**', 'web/**'],
				prompt: 'Implement the user interface, state management, and API integration defined by the architecture brief. Stay strictly inside owned paths and report UI flows on the shared board.',
				wave: 2,
			},
			{
				id: 'tests-quality',
				name: 'Test Automation Engineer',
				role: 'Test Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['tests/**', 'test/**'],
				prompt: 'Write unit and integration tests covering the backend and frontend contracts. Report coverage gaps and reproduction steps on the shared board.',
				wave: 2,
			},
			{
				id: 'docs-release',
				name: 'Documentation Engineer',
				role: 'Technical Writer',
				modelSlot: 'subagent',
				ownedPaths: ['docs/**', 'README.md'],
				prompt: 'Document the feature architecture, setup steps, API reference, and release notes. Keep documentation aligned with the architecture brief and hand off examples to QA.',
				wave: 2,
			},
			{
				id: 'qa-verifier',
				name: 'Independent QA Verifier',
				role: 'QA Verifier',
				modelSlot: 'subagent',
				ownedPaths: ['.o-code/swarm/qa-report.md'],
				prompt: 'Independently verify every wave 2 deliverable against the goal, contracts, and test results. Report defects, missing evidence, and the final release verdict in the QA report.',
				wave: 3,
			},
		],
	},
	{
		id: 'godot-game-swarm',
		name: 'Godot Game Development Swarm',
		nameTr: 'Godot Oyun Geliştirme Sürüsü',
		description: 'Parallel Godot scenes, gameplay scripts, art and audio assets, automated gameplay tests, and a release verification wave.',
		descriptionTr: 'Paralel Godot sahneleri, oynanış betikleri, sanat ve ses varlıkları, otomatik oynanış testleri ve sürüm doğrulama dalgası.',
		goal: 'Design and build a playable Godot game slice with scenes, gameplay scripts, assets, shaders, and automated gameplay tests.',
		mode: 'swarm',
		effort: 'high',
		workers: [
			{
				id: 'godot-architect',
				name: 'Game Architect',
				role: 'Game Systems Architect',
				modelSlot: 'orchestrator',
				ownedPaths: ['.o-code/swarm/godot-architecture.md'],
				prompt: 'Define the game loop, scene tree structure, node ownership, signal contracts, and asset pipeline. Write the Godot architecture brief and hand off boundaries to wave 2.',
				wave: 1,
			},
			{
				id: 'godot-scenes',
				name: 'Scene and UI Engineer',
				role: 'Scene Systems Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['scenes/**', 'ui/**'],
				prompt: 'Build and wire Godot scenes, menus, HUD components, and transitions according to the architecture brief. Report scene paths and signals on the shared board.',
				wave: 2,
			},
			{
				id: 'godot-scripts',
				name: 'Gameplay Script Engineer',
				role: 'Gameplay Programmer',
				modelSlot: 'subagent',
				ownedPaths: ['scripts/**', 'addons/**'],
				prompt: 'Implement GDScript gameplay systems, controllers, state machines, and reusable addons. Keep public signal contracts stable and report handoffs on the shared board.',
				wave: 2,
			},
			{
				id: 'godot-assets',
				name: 'Art and Audio Pipeline Engineer',
				role: 'Asset Pipeline Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['assets/**', 'shaders/**'],
				prompt: 'Prepare sprites, audio cues, materials, and shaders with consistent import settings and naming. Report asset paths and import notes on the shared board.',
				wave: 2,
			},
			{
				id: 'godot-tests',
				name: 'Gameplay QA Engineer',
				role: 'Game Test Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['tests/**', 'test/**'],
				prompt: 'Write headless Godot gameplay and scene-loading tests covering core mechanics, signals, and input flows. Report coverage and failures on the shared board.',
				wave: 2,
			},
			{
				id: 'godot-qa',
				name: 'Godot Release Verifier',
				role: 'QA Verifier',
				modelSlot: 'subagent',
				ownedPaths: ['.o-code/swarm/godot-qa-report.md'],
				prompt: 'Verify scene loading, gameplay tests, asset references, and goal acceptance criteria. Produce the final Godot QA report with release verdict and remaining risks.',
				wave: 3,
			},
		],
	},
	{
		id: 'blender-asset-pipeline',
		name: 'Blender 3D Asset Pipeline',
		nameTr: 'Blender 3B Varlık Hattı',
		description: 'Parallel 3D modeling, materials and shaders, Blender automation scripts, export and render checks, documentation, and asset QA.',
		descriptionTr: 'Paralel 3B modelleme, materyal ve gölgelendiriciler, Blender otomasyon betikleri, dışa aktarma ve render kontrolleri, dokümantasyon ve varlık kalite doğrulaması.',
		goal: 'Build a production-ready Blender 3D asset pipeline with models, materials, automation scripts, exports, renders, and documentation.',
		mode: 'swarm',
		effort: 'high',
		workers: [
			{
				id: 'blender-scout',
				name: 'Asset Pipeline Architect',
				role: 'Pipeline Architect',
				modelSlot: 'orchestrator',
				ownedPaths: ['.o-code/swarm/blender-architecture.md'],
				prompt: 'Define asset naming, scale, topology budget, material library conventions, and export targets. Write the Blender pipeline brief and hand off boundaries to wave 2.',
				wave: 1,
			},
			{
				id: 'blender-models',
				name: '3D Modeling Specialist',
				role: '3D Modeler',
				modelSlot: 'subagent',
				ownedPaths: ['models/**', 'meshes/**'],
				prompt: 'Create or refine clean, real-world-scale meshes with sane topology and UVs. Follow the naming and poly budget conventions and report asset paths on the shared board.',
				wave: 2,
			},
			{
				id: 'blender-materials',
				name: 'Material and Shader Specialist',
				role: 'Material Artist',
				modelSlot: 'subagent',
				ownedPaths: ['materials/**', 'shaders/**'],
				prompt: 'Author reusable PBR materials and shader node groups matching the pipeline brief. Document parameter names and report handoffs to the modeling and export workers.',
				wave: 2,
			},
			{
				id: 'blender-automation',
				name: 'Blender Scripting Specialist',
				role: 'Technical Artist',
				modelSlot: 'subagent',
				ownedPaths: ['scripts/blender/**', 'addons/**'],
				prompt: 'Write Blender Python automation for validation, batch processing, material assignment, and headless export. Report command usage and touched scripts on the shared board.',
				wave: 2,
			},
			{
				id: 'blender-exports',
				name: 'Export and Render Specialist',
				role: 'Render and Export Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['exports/**', 'renders/**'],
				prompt: 'Configure glTF/GLB and FBX export presets plus preview renders. Verify axis, scale, and material compatibility, and report export outputs on the shared board.',
				wave: 2,
			},
			{
				id: 'blender-docs',
				name: 'Pipeline Documentation Specialist',
				role: 'Technical Writer',
				modelSlot: 'subagent',
				ownedPaths: ['docs/**'],
				prompt: 'Document the asset pipeline, Blender version requirements, naming conventions, automation commands, and export matrix. Hand off quick-start steps to QA.',
				wave: 2,
			},
			{
				id: 'blender-qa',
				name: 'Asset QA Verifier',
				role: 'QA Verifier',
				modelSlot: 'subagent',
				ownedPaths: ['.o-code/swarm/blender-qa-report.md'],
				prompt: 'Verify mesh budgets, material references, automation scripts, exports, renders, and documentation against the goal. Produce the asset QA report with pass/fail evidence.',
				wave: 3,
			},
		],
	},
	{
		id: 'motion-video-production',
		name: 'Motion Video Production Swarm',
		nameTr: 'Motion Video Prodüksiyon Sürüsü',
		description: 'Parallel storyboards, motion compositions, audio design, visual assets, render and encoding workers, and playback QA verification.',
		descriptionTr: 'Paralel storyboard, hareket kompozisyonları, ses tasarımı, görsel varlıklar, render ve kodlama çalışanları ile oynatım kalite doğrulaması.',
		goal: 'Produce a polished motion video project with storyboards, animated compositions, audio design, visual assets, encoded renders, and playback QA.',
		mode: 'swarm',
		effort: 'high',
		workers: [
			{
				id: 'motion-director',
				name: 'Creative Director Scout',
				role: 'Creative Director',
				modelSlot: 'orchestrator',
				ownedPaths: ['.o-code/swarm/motion-brief.md'],
				prompt: 'Define the creative direction, timing, shot list, frame rate, resolution, audio mood, and delivery specs. Write the motion brief and hand off boundaries to wave 2.',
				wave: 1,
			},
			{
				id: 'motion-storyboard',
				name: 'Storyboard and Script Specialist',
				role: 'Storyboard Artist',
				modelSlot: 'subagent',
				ownedPaths: ['storyboards/**', 'script/**'],
				prompt: 'Write the shot-by-shot script, timing sheet, and storyboard frames aligned with the creative brief. Report scene timings on the shared board.',
				wave: 2,
			},
			{
				id: 'motion-compositions',
				name: 'Composition and Motion Engineer',
				role: 'Motion Graphics Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['compositions/**', 'components/**'],
				prompt: 'Build animated compositions, reusable motion components, and transitions matching the storyboard timing. Report composition entry points on the shared board.',
				wave: 2,
			},
			{
				id: 'motion-audio',
				name: 'Audio and Sound Designer',
				role: 'Sound Designer',
				modelSlot: 'subagent',
				ownedPaths: ['audio/**', 'music/**'],
				prompt: 'Design music cues, transitions, and sound effects with loudness targets and precise cue timestamps. Report audio assets and cue sheet on the shared board.',
				wave: 2,
			},
			{
				id: 'motion-assets',
				name: 'Visual Asset Specialist',
				role: 'Visual Designer',
				modelSlot: 'subagent',
				ownedPaths: ['assets/**', 'public/**'],
				prompt: 'Prepare typography, icons, textures, and imagery assets consistent with the creative direction. Report asset inventory and usage notes on the shared board.',
				wave: 2,
			},
			{
				id: 'motion-render',
				name: 'Render and Encoding Engineer',
				role: 'Render Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['renders/**', 'exports/**'],
				prompt: 'Configure deterministic rendering and FFmpeg encoding presets for delivery formats. Verify duration, frame rate, audio sync, and report outputs on the shared board.',
				wave: 2,
			},
			{
				id: 'motion-qa',
				name: 'Playback QA Verifier',
				role: 'QA Verifier',
				modelSlot: 'subagent',
				ownedPaths: ['.o-code/swarm/motion-qa-report.md'],
				prompt: 'Verify timing, visual consistency, audio sync, encoding specs, and delivery checklist against the brief. Produce the final motion QA report with verdict.',
				wave: 3,
			},
		],
	},
	{
		id: 'security-debt-remediation',
		name: 'Security and Debt Remediation Swarm',
		nameTr: 'Güvenlik ve Teknik Borç İyileştirme Sürüsü',
		description: 'Threat modeling, parallel security hardening, refactoring, dependency auditing, security tests, documentation, and independent verification.',
		descriptionTr: 'Tehdit modelleme, paralel güvenlik sertleştirme, yeniden düzenleme, bağımlılık denetimi, güvenlik testleri, dokümantasyon ve bağımsız doğrulama.',
		goal: 'Audit and remediate security risks and technical debt across the codebase with hardening, refactoring, dependency review, tests, and documentation.',
		mode: 'swarm',
		effort: 'max',
		workers: [
			{
				id: 'security-scout',
				name: 'Threat Model Scout',
				role: 'Security Architect',
				modelSlot: 'orchestrator',
				ownedPaths: ['.o-code/swarm/security-audit.md'],
				prompt: 'Perform a threat model and debt inventory: trust boundaries, input surfaces, secrets handling, dependency risks, and high-interest refactors. Write the security audit brief for wave 2.',
				wave: 1,
			},
			{
				id: 'security-hardening',
				name: 'Application Security Engineer',
				role: 'Security Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['src/security/**', 'src/auth/**'],
				prompt: 'Implement security hardening for authentication, authorization, input validation, and secret handling. Report mitigations and residual risks on the shared board.',
				wave: 2,
			},
			{
				id: 'debt-refactor',
				name: 'Refactoring and Debt Engineer',
				role: 'Refactoring Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['src/core/**', 'src/common/**'],
				prompt: 'Refactor risky hotspots and reduce technical debt without changing public behavior. Report structural changes and verification notes on the shared board.',
				wave: 2,
			},
			{
				id: 'dependency-audit',
				name: 'Dependency and Supply Chain Auditor',
				role: 'Supply Chain Auditor',
				modelSlot: 'subagent',
				ownedPaths: ['package.json', 'pnpm-lock.yaml', 'security/**'],
				prompt: 'Audit dependencies, lockfile integrity, and supply chain posture. Record findings, pinning recommendations, and accepted risks under security/ and on the shared board.',
				wave: 2,
			},
			{
				id: 'security-tests',
				name: 'Security Test Engineer',
				role: 'Security QA Engineer',
				modelSlot: 'subagent',
				ownedPaths: ['tests/**', 'test/**'],
				prompt: 'Write regression and security tests for hardened flows, privilege boundaries, and debt refactors. Report coverage and reproduction steps on the shared board.',
				wave: 2,
			},
			{
				id: 'security-docs',
				name: 'Security Documentation Engineer',
				role: 'Security Writer',
				modelSlot: 'subagent',
				ownedPaths: ['docs/**', 'SECURITY.md'],
				prompt: 'Document remediations, threat model changes, disclosure process, and operational guidance. Report documentation handoffs to the verifier.',
				wave: 2,
			},
			{
				id: 'security-verifier',
				name: 'Independent Security Verifier',
				role: 'QA Verifier',
				modelSlot: 'subagent',
				ownedPaths: ['.o-code/swarm/security-verification.md'],
				prompt: 'Independently verify hardening, refactors, dependency remediation, tests, and documentation against the audit brief. Produce the final security verdict with evidence.',
				wave: 3,
			},
		],
	},
];

export function getSwarmPreset(id: string): ISwarmPreset | undefined {
	return SWARM_PRESETS.find(preset => preset.id === id);
}
