/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import {
	getSwarmPresetName,
	OCODE_SWARM_DEFAULT_CLI_HARNESS_COMMAND,
	OCODE_SWARM_ZDR_HEADERS,
	SWARM_NEVER_CANCELLED,
	SWARM_PRESETS,
	type ISwarmCancellationToken,
	type ISwarmExecutor,
	type ISwarmExecutorRequest,
	type ISwarmPlan,
	type ISwarmPlanConfig,
	type ISwarmWorkspaceSummary,
	type SwarmEngineEvent,
} from '../../../../../platform/ocode/common/ocodeSwarmTypes.js';
import {
	buildCliHarnessCommand,
	buildSwarmGatewayHeaders,
	buildSwarmWorkerPrompt,
	createSwarmGatewayExecutor,
	createSwarmLocalExecutor,
	detectPathConflicts,
	findPlanConflicts,
	getPlanStats,
	getPlanWaves,
	getWorkersByWave,
	normalizeSwarmRuntimeConfig,
	OCodeSwarmEngine,
	resolveSwarmGatewayEndpoint,
	shellQuoteSwarmValue,
	SwarmCancelledError,
	swarmPatternMatches,
	type ISwarmGatewayFetch,
	type ISwarmGatewayFetchInit,
} from '../../common/swarmEngine.js';

const CONFIG: ISwarmPlanConfig = {
	orchestratorModel: 'google/gemini-4-neon',
	subagentModel: 'deepseek/deepseek-v4.1-flash-1214',
	effort: 'max',
	maxParallelWorkers: 5,
};

const VS_WORKSPACE: ISwarmWorkspaceSummary = {
	rootName: 'O-Code',
	files: [
		'src/vs/base/common/strings.ts',
		'src/vs/platform/ocode/common/ocodeBackend.ts',
		'src/vs/editor/common/model.ts',
		'src/vs/workbench/contrib/chat/browser/chat.ts',
		'src/vs/code/electron-main/app.ts',
		'extensions/ocode-language-pack-tr/package.json',
		'build/gulpfile.ts',
		'scripts/test.sh',
		'test/unit/node/index.ts',
		'docs/README.md',
		'README.md',
	],
};

function createEngine(events?: SwarmEngineEvent[]): OCodeSwarmEngine {
	let now = 1000;
	let id = 0;
	return new OCodeSwarmEngine({
		now: () => ++now,
		idFactory: () => `id-${++id}`,
		onEvent: events ? event => events.push(event) : undefined,
	});
}

function createTestToken(): { readonly token: ISwarmCancellationToken; cancel(): void } {
	let cancelled = false;
	const listeners = new Set<(e: void) => unknown>();
	return {
		token: {
			get isCancellationRequested() {
				return cancelled;
			},
			onCancellationRequested(listener: (e: void) => unknown) {
				if (cancelled) {
					listener();
					return { dispose() { } };
				}
				listeners.add(listener);
				return {
					dispose() {
						listeners.delete(listener);
					}
				};
			},
		},
		cancel() {
			if (cancelled) {
				return;
			}
			cancelled = true;
			for (const listener of [...listeners]) {
				listener();
			}
		},
	};
}

function createManualPlan(workers: ISwarmPlan['workers']): ISwarmPlan {
	return {
		id: 'swarm-manual',
		goal: 'Manual Conflict Test',
		mode: 'swarm',
		orchestratorModel: CONFIG.orchestratorModel,
		subagentModel: CONFIG.subagentModel,
		effort: CONFIG.effort,
		createdAt: 1,
		workers,
		messages: [],
		locks: [],
		status: 'draft',
	};
}

suite('O Code Swarm Engine', () => {

	suite('Path Conflict Detection', () => {

		test('detects exact, directory prefix, globstar and static prefix overlaps', () => {
			assert.deepStrictEqual({
				exact: detectPathConflicts(['src/a.ts'], ['src/a.ts']),
				disjointExact: detectPathConflicts(['src/a.ts'], ['src/b.ts']),
				dirPrefix: detectPathConflicts(['src/foo/**'], ['src/foo/bar.ts']),
				disjointDirs: detectPathConflicts(['src/foo/**'], ['src/bar/**']),
				nestedGlobs: detectPathConflicts(['src/**/*.ts'], ['src/foo/**']),
				disjointGlobSuffix: detectPathConflicts(['src/**/*.ts'], ['src/**/*.tsx']),
				singleWildcard: detectPathConflicts(['src/*.ts'], ['src/app.ts']),
				singleWildcardMiss: detectPathConflicts(['src/*.ts'], ['src/nested/app.ts']),
				staticParent: detectPathConflicts(['src'], ['src/foo.ts']),
				rootWildcard: detectPathConflicts(['**'], ['anything/at/all.ts']),
				normalizedSlashes: detectPathConflicts(['./src/foo/**'], ['src\\foo\\bar.ts']),
				trailingSlashPrefix: detectPathConflicts(['src/foo/'], ['src/foo/baz.ts']),
				docsVsDoc: detectPathConflicts(['docs/**', 'README.md'], ['docs/guide.md']),
				readmeVsDocs: detectPathConflicts(['README.md'], ['docs/**']),
				nestedWildcardMismatch: detectPathConflicts(['src/*/index.ts'], ['src/foo/main.ts']),
			}, {
				exact: [{ pathA: 'src/a.ts', pathB: 'src/a.ts' }],
				disjointExact: [],
				dirPrefix: [{ pathA: 'src/foo/**', pathB: 'src/foo/bar.ts' }],
				disjointDirs: [],
				nestedGlobs: [{ pathA: 'src/**/*.ts', pathB: 'src/foo/**' }],
				disjointGlobSuffix: [],
				singleWildcard: [{ pathA: 'src/*.ts', pathB: 'src/app.ts' }],
				singleWildcardMiss: [],
				staticParent: [{ pathA: 'src', pathB: 'src/foo.ts' }],
				rootWildcard: [{ pathA: '**', pathB: 'anything/at/all.ts' }],
				normalizedSlashes: [{ pathA: './src/foo/**', pathB: 'src\\foo\\bar.ts' }],
				trailingSlashPrefix: [{ pathA: 'src/foo/', pathB: 'src/foo/baz.ts' }],
				docsVsDoc: [{ pathA: 'docs/**', pathB: 'docs/guide.md' }],
				readmeVsDocs: [],
				nestedWildcardMismatch: [],
			});
		});

		test('matches concrete workspace files against ownership patterns', () => {
			assert.deepStrictEqual({
				exact: swarmPatternMatches('README.md', 'readme.md'),
				exactNoMatch: swarmPatternMatches('README.md', 'docs/readme.md'),
				directory: swarmPatternMatches('src/foo/**', 'src/foo/a/b.ts'),
				globstar: swarmPatternMatches('src/**/*.test.ts', 'src/vs/a.test.ts'),
				globstarMiss: swarmPatternMatches('src/**/*.test.ts', 'src/vs/a.ts'),
				staticDir: swarmPatternMatches('docs', 'docs/guide.md'),
				everything: swarmPatternMatches('**', 'anything'),
			}, {
				exact: true,
				exactNoMatch: false,
				directory: true,
				globstar: true,
				globstarMiss: false,
				staticDir: true,
				everything: true,
			});
		});
	});

	suite('Goal Decomposition', () => {

		test('orchestrator mode creates a Coordinator Plan plus Verification Checklist wave', () => {
			const engine = createEngine();
			const plan = engine.createPlanFromGoal('Ship the billing refactor', 'orchestrator', CONFIG, VS_WORKSPACE, 'Brain Context: prefer adapter pattern.');
			assert.deepStrictEqual({
				mode: plan.mode,
				status: plan.status,
				waves: getPlanWaves(plan),
				workers: plan.workers.map(worker => ({ id: worker.id, wave: worker.wave, model: worker.model, state: worker.state, paths: worker.ownedPaths })),
				conflicts: findPlanConflicts(plan),
				brain: plan.injectedBrainContext,
				kinds: plan.messages.map(message => message.kind),
				goal: plan.goal,
			}, {
				mode: 'orchestrator',
				status: 'draft',
				waves: [1, 2],
				workers: [
					{ id: 'coordinator', wave: 1, model: CONFIG.orchestratorModel, state: 'queued', paths: ['.o-code/swarm/coordinator-plan.md'] },
					{ id: 'verification-lead', wave: 2, model: CONFIG.subagentModel, state: 'queued', paths: ['.o-code/swarm/verification-checklist.md'] },
				],
				conflicts: [],
				brain: 'Brain Context: prefer adapter pattern.',
				kinds: ['system', 'system', 'system', 'brief', 'brief'],
				goal: 'Ship the billing refactor',
			});
		});

		test('subagent mode spawns a single specialist with strict scope and completion criteria', () => {
			const engine = createEngine();
			const plan = engine.createPlanFromGoal('Update the documentation for the new CLI', 'subagent', CONFIG, {
				rootName: 'demo',
				files: ['docs/guide.md', 'src/app.ts'],
			});
			assert.deepStrictEqual({
				waves: getPlanWaves(plan),
				workers: plan.workers.map(worker => ({ id: worker.id, name: worker.name, role: worker.role, model: worker.model, effort: worker.effort, paths: worker.ownedPaths })),
				promptHasStrictScope: plan.workers[0].prompt.includes('Strict Scope'),
				conflicts: findPlanConflicts(plan),
				messages: plan.messages.map(message => ({ author: message.author, kind: message.kind, mentions: message.mentions })),
			}, {
				waves: [1],
				workers: [{ id: 'specialist', name: 'Specialist Subagent', role: 'Documentation Specialist', model: CONFIG.subagentModel, effort: 'max', paths: ['docs/**'] }],
				promptHasStrictScope: true,
				conflicts: [],
				messages: [
					{ author: 'orchestrator', kind: 'system', mentions: [] },
					{ author: 'orchestrator', kind: 'system', mentions: [] },
					{ author: 'orchestrator', kind: 'brief', mentions: ['specialist'] },
				],
			});
		});

		test('swarm mode creates Architect, disjoint parallel specialists, and an Independent QA Verifier', () => {
			const engine = createEngine();
			const plan = engine.createPlanFromGoal('Add a new workbench command and platform service with tests', 'swarm', { ...CONFIG, maxParallelWorkers: 4 }, VS_WORKSPACE);
			const waveOne = getWorkersByWave(plan, 1);
			const waveTwo = getWorkersByWave(plan, 2);
			const waveThree = getWorkersByWave(plan, 3);
			assert.deepStrictEqual({
				waves: getPlanWaves(plan),
				waveOneModels: waveOne.map(worker => worker.model),
				waveTwoCount: waveTwo.length,
				waveTwoModels: [...new Set(waveTwo.map(worker => worker.model))],
				waveTwoEfforts: [...new Set(waveTwo.map(worker => worker.effort))],
				conflicts: findPlanConflicts(plan),
				waveThreeRoles: waveThree.map(worker => worker.role),
				waveThreePaths: waveThree.map(worker => worker.ownedPaths),
				allQueued: plan.workers.every(worker => worker.state === 'queued'),
				hasWorkspaceContext: plan.messages.some(message => message.body.includes('11 Files in O-Code')),
			}, {
				waves: [1, 2, 3],
				waveOneModels: [CONFIG.orchestratorModel],
				waveTwoCount: 4,
				waveTwoModels: [CONFIG.subagentModel],
				waveTwoEfforts: ['max'],
				conflicts: [],
				waveThreeRoles: ['QA Verifier'],
				waveThreePaths: [['.o-code/swarm/qa-report.md']],
				allQueued: true,
				hasWorkspaceContext: true,
			});
		});

		test('swarm mode detects domain goals and enforces maxParallelWorkers bounds', () => {
			const engine = createEngine();
			const godotPlan = engine.createPlanFromGoal('Build a Godot roguelike prototype', 'swarm', CONFIG);
			assert.deepStrictEqual({
				ids: godotPlan.workers.map(worker => worker.id),
				models: godotPlan.workers.map(worker => worker.model),
				waves: getPlanWaves(godotPlan),
				conflicts: findPlanConflicts(godotPlan),
				blenderIds: engine.createPlanFromGoal('Create a Blender 3D asset pipeline with GLB exports', 'swarm', CONFIG).workers.map(worker => worker.id),
				motionIds: engine.createPlanFromGoal('Produce a motion video storyboard with ffmpeg renders', 'swarm', CONFIG).workers.map(worker => worker.id),
				securityIds: engine.createPlanFromGoal('Run a security audit and technical debt remediation', 'swarm', CONFIG).workers.map(worker => worker.id),
			}, {
				ids: ['godot-architect', 'godot-scenes', 'godot-scripts', 'godot-assets', 'godot-tests', 'godot-qa'],
				models: [CONFIG.orchestratorModel, CONFIG.subagentModel, CONFIG.subagentModel, CONFIG.subagentModel, CONFIG.subagentModel, CONFIG.subagentModel],
				waves: [1, 2, 3],
				conflicts: [],
				blenderIds: ['blender-scout', 'blender-models', 'blender-materials', 'blender-automation', 'blender-exports', 'blender-docs', 'blender-qa'],
				motionIds: ['motion-director', 'motion-storyboard', 'motion-compositions', 'motion-audio', 'motion-assets', 'motion-render', 'motion-qa'],
				securityIds: ['security-scout', 'security-hardening', 'debt-refactor', 'dependency-audit', 'security-tests', 'security-docs', 'security-verifier'],
			});

			const clampedMin = engine.createPlanFromGoal('Build feature', 'swarm', { ...CONFIG, maxParallelWorkers: 0 }, VS_WORKSPACE);
			const cappedFour = engine.createPlanFromGoal('Build feature', 'swarm', { ...CONFIG, maxParallelWorkers: 4 }, VS_WORKSPACE);
			assert.deepStrictEqual({
				minWaveTwo: getWorkersByWave(clampedMin, 2).length,
				cappedWaveTwo: getWorkersByWave(cappedFour, 2).length,
				maxRuntime: normalizeSwarmRuntimeConfig({ maxParallelWorkers: 99 }).maxParallelWorkers,
				minRuntime: normalizeSwarmRuntimeConfig({ maxParallelWorkers: -5 }).maxParallelWorkers,
			}, {
				minWaveTwo: 1,
				cappedWaveTwo: 4,
				maxRuntime: 20,
				minRuntime: 1,
			});
			assert.throws(() => engine.createPlanFromGoal('   ', 'swarm', CONFIG), /Swarm Goal Is Required/);
		});
	});

	suite('Presets', () => {

		test('exposes five localized presets that produce conflict-free plans', () => {
			const engine = createEngine();
			const summaries = SWARM_PRESETS.map(preset => {
				const plan = engine.createPlanFromPreset(preset.id, CONFIG);
				return {
					id: preset.id,
					name: preset.name,
					nameTr: preset.nameTr,
					goal: plan.goal === preset.goal,
					mode: plan.mode,
					waves: getPlanWaves(plan),
					conflicts: findPlanConflicts(plan),
					effort: plan.effort,
					orchestratorWorkers: plan.workers.filter(worker => worker.model === CONFIG.orchestratorModel).length,
				};
			});
			assert.deepStrictEqual(summaries, [
				{ id: 'full-stack-feature', name: 'Full-Stack Feature Swarm', nameTr: 'Tam Yığın Özellik Sürüsü', goal: true, mode: 'swarm', waves: [1, 2, 3], conflicts: [], effort: 'high', orchestratorWorkers: 1 },
				{ id: 'godot-game-swarm', name: 'Godot Game Development Swarm', nameTr: 'Godot Oyun Geliştirme Sürüsü', goal: true, mode: 'swarm', waves: [1, 2, 3], conflicts: [], effort: 'high', orchestratorWorkers: 1 },
				{ id: 'blender-asset-pipeline', name: 'Blender 3D Asset Pipeline', nameTr: 'Blender 3B Varlık Hattı', goal: true, mode: 'swarm', waves: [1, 2, 3], conflicts: [], effort: 'high', orchestratorWorkers: 1 },
				{ id: 'motion-video-production', name: 'Motion Video Production Swarm', nameTr: 'Motion Video Prodüksiyon Sürüsü', goal: true, mode: 'swarm', waves: [1, 2, 3], conflicts: [], effort: 'high', orchestratorWorkers: 1 },
				{ id: 'security-debt-remediation', name: 'Security and Debt Remediation Swarm', nameTr: 'Güvenlik ve Teknik Borç İyileştirme Sürüsü', goal: true, mode: 'swarm', waves: [1, 2, 3], conflicts: [], effort: 'max', orchestratorWorkers: 1 },
			]);
			assert.strictEqual(getSwarmPresetName(SWARM_PRESETS[0], 'tr'), 'Tam Yığın Özellik Sürüsü');
			assert.strictEqual(getSwarmPresetName(SWARM_PRESETS[0], 'en'), 'Full-Stack Feature Swarm');
		});

		test('caps preset parallel workers and rejects unknown presets', () => {
			const engine = createEngine();
			const capped = engine.createPlanFromPreset('full-stack-feature', { ...CONFIG, maxParallelWorkers: 2 });
			assert.deepStrictEqual({
				waveTwo: getWorkersByWave(capped, 2).map(worker => worker.id),
				waveOne: getWorkersByWave(capped, 1).map(worker => worker.id),
				waveThree: getWorkersByWave(capped, 3).map(worker => worker.id),
			}, {
				waveTwo: ['backend-core', 'frontend-ui'],
				waveOne: ['architect'],
				waveThree: ['qa-verifier'],
			});
			assert.throws(() => engine.createPlanFromPreset('does-not-exist', CONFIG), /Unknown Swarm Preset/);
		});
	});

	suite('Shared Message Board', () => {

		test('routes @worker mentions and broadcasts to the right workers', () => {
			const engine = createEngine();
			const plan = engine.createPlanFromGoal('Add a new workbench command and platform service with tests', 'swarm', CONFIG, VS_WORKSPACE);
			const waveTwo = getWorkersByWave(plan, 2);
			const target = waveTwo[0];
			const other = waveTwo[1];
			const qa = getWorkersByWave(plan, 3)[0];
			const direct = engine.postMessage(plan, { author: 'architect', kind: 'handoff', mentions: [`@${target.id.toUpperCase()}`], body: `[test] @${target.id.toUpperCase()} Use The New Contract.` });
			const broadcast = engine.postMessage(plan, { author: 'architect', kind: 'progress', body: '[test] Wave 1 Brief Is Ready For Everyone.' });
			const privateToQa = engine.postMessage(plan, { author: 'architect', kind: 'handoff', body: `[test] @${qa.id} Verify The QA Report.` });
			const own = engine.postMessage(plan, { author: target.id, kind: 'progress', body: '[test] Working On My Owned Paths.' });

			const testMessagesFor = (workerId: string, includeOwn = false): string[] =>
				engine.getMessagesForWorker(plan, workerId, { includeOwn })
					.filter(message => message.body.startsWith('[test]'))
					.map(message => message.id);

			assert.deepStrictEqual({
				directMentions: direct.mentions,
				broadcastMentions: broadcast.mentions,
				privateMentions: privateToQa.mentions,
				forTarget: testMessagesFor(target.id),
				forTargetWithOwn: testMessagesFor(target.id, true),
				forOther: testMessagesFor(other.id),
				forQa: testMessagesFor(qa.id),
				lastForTarget: engine.getMessagesForWorker(plan, target.id, { limit: 1 }).map(message => message.id),
			}, {
				directMentions: [target.id],
				broadcastMentions: [],
				privateMentions: [qa.id],
				forTarget: [direct.id, broadcast.id],
				forTargetWithOwn: [direct.id, broadcast.id, own.id],
				forOther: [broadcast.id, own.id],
				forQa: [broadcast.id, privateToQa.id, own.id],
				lastForTarget: [broadcast.id],
			});

			const context = engine.formatBoardContext(plan, target.id);
			assert.deepStrictEqual({
				hasDirect: context.includes('Use The New Contract'),
				hasBroadcast: context.includes('Wave 1 Brief Is Ready For Everyone'),
				hasPrivateToQa: context.includes('Verify The QA Report'),
				hasOwn: context.includes('Working On My Owned Paths'),
				maxCharsRespected: engine.formatBoardContext(plan, target.id, 120).length < context.length,
				emptyBoard: engine.formatBoardContext(createManualPlan([]), 'nobody'),
			}, {
				hasDirect: true,
				hasBroadcast: true,
				hasPrivateToQa: false,
				hasOwn: false,
				maxCharsRespected: true,
				emptyBoard: '',
			});
			assert.throws(() => engine.postMessage(plan, { author: 'operator', body: '   ' }), /Board Message Body Is Required/);
		});
	});

	suite('File Ownership Lock Registry', () => {

		function createManualWorkers(): ISwarmPlan['workers'] {
			return [
				{ id: 'alpha', name: 'Alpha Engineer', role: 'Engineer', model: CONFIG.subagentModel, effort: 'high', ownedPaths: ['src/foo/**'], prompt: 'Alpha Prompt', wave: 1, state: 'queued' },
				{ id: 'beta', name: 'Beta Engineer', role: 'Engineer', model: CONFIG.subagentModel, effort: 'high', ownedPaths: ['src/foo/bar.ts'], prompt: 'Beta Prompt', wave: 1, state: 'queued' },
				{ id: 'gamma', name: 'Gamma Engineer', role: 'Engineer', model: CONFIG.subagentModel, effort: 'high', ownedPaths: ['src/baz/**'], prompt: 'Gamma Prompt', wave: 1, state: 'queued' },
			];
		}

		test('acquires locks, blocks overlapping workers, logs conflict messages, and releases cleanly', () => {
			const events: SwarmEngineEvent[] = [];
			const engine = createEngine(events);
			const plan = createManualPlan(createManualWorkers());
			const alphaLock = engine.acquireLocks(plan, 'alpha');
			const gammaLock = engine.acquireLocks(plan, 'gamma');
			const betaLock = engine.acquireLocks(plan, 'beta');
			const conflictMessage = plan.messages[plan.messages.length - 1];
			const releasedAlpha = engine.releaseLocks(plan, 'alpha');
			const betaAfterRelease = engine.acquireLocks(plan, 'beta');

			assert.deepStrictEqual({
				alphaAcquired: alphaLock.acquired,
				alphaLocks: alphaLock.locks.map(lock => lock.path),
				gammaAcquired: gammaLock.acquired,
				betaAcquired: betaLock.acquired,
				betaConflicts: betaLock.conflicts,
				betaConflictOwners: betaLock.conflictingLocks.map(lock => lock.ownerWorkerId),
				conflictKind: conflictMessage?.kind,
				conflictMentions: conflictMessage ? [...conflictMessage.mentions].sort() : [],
				conflictBodyHasBoth: Boolean(conflictMessage?.body.includes('@alpha') && conflictMessage?.body.includes('@beta')),
				releasedAlpha,
				betaAcquiredAfterRelease: betaAfterRelease.acquired,
				finalLockOwners: plan.locks.map(lock => `${lock.ownerWorkerId}:${lock.path}`),
				lockAcquiredEvents: events.filter(event => event.type === 'lockAcquired').length,
				lockReleasedEvents: events.filter(event => event.type === 'lockReleased').length,
				messageEvents: events.filter(event => event.type === 'message').length,
			}, {
				alphaAcquired: true,
				alphaLocks: ['src/foo/**'],
				gammaAcquired: true,
				betaAcquired: false,
				betaConflicts: [{ pathA: 'src/foo/bar.ts', pathB: 'src/foo/**' }],
				betaConflictOwners: ['alpha'],
				conflictKind: 'conflict',
				conflictMentions: ['alpha', 'beta'],
				conflictBodyHasBoth: true,
				releasedAlpha: ['src/foo/**'],
				betaAcquiredAfterRelease: true,
				finalLockOwners: ['gamma:src/baz/**', 'beta:src/foo/bar.ts'],
				lockAcquiredEvents: 3,
				lockReleasedEvents: 1,
				messageEvents: 1,
			});
			assert.throws(() => engine.acquireLocks(plan, 'missing-worker'), /Unknown Swarm Worker/);
		});

		test('blocks conflicting parallel assignments during wave execution', async () => {
			const engine = createEngine();
			const plan = createManualPlan(createManualWorkers());
			const executed: string[] = [];
			const executor: ISwarmExecutor = async request => {
				executed.push(request.worker.id);
				return { output: `Done ${request.worker.id}`, success: true };
			};
			const result = await engine.executeWave(plan, 1, executor, { maxParallelWorkers: 3 });
			const beta = plan.workers.find(worker => worker.id === 'beta')!;
			const conflictMessages = plan.messages.filter(message => message.kind === 'conflict');
			assert.deepStrictEqual({
				completed: result.completed,
				failed: result.failed,
				blocked: result.blocked,
				executed: [...executed].sort(),
				betaState: beta.state,
				betaBlockedError: beta.error?.includes('File Ownership Conflict Blocked Parallel Assignment'),
				conflictCount: conflictMessages.length,
				remainingLocks: plan.locks.length,
				alphaState: plan.workers.find(worker => worker.id === 'alpha')!.state,
				gammaState: plan.workers.find(worker => worker.id === 'gamma')!.state,
			}, {
				completed: 2,
				failed: 1,
				blocked: 1,
				executed: ['alpha', 'gamma'],
				betaState: 'failed',
				betaBlockedError: true,
				conflictCount: 1,
				remainingLocks: 0,
				alphaState: 'completed',
				gammaState: 'completed',
			});
		});
	});

	suite('Wave Scheduling and Execution', () => {

		test('executes all waves in order, posts result handoffs, and releases locks', async () => {
			const events: SwarmEngineEvent[] = [];
			const engine = createEngine(events);
			const plan = engine.createPlanFromGoal('Ship a cross-cutting feature with tests and docs', 'swarm', CONFIG, VS_WORKSPACE);
			const executed: string[] = [];
			const executor: ISwarmExecutor = async request => {
				executed.push(request.worker.id);
				return {
					output: `Output From ${request.worker.id}`,
					summary: `Summary ${request.worker.id}`,
					touchedFiles: [request.worker.ownedPaths[0]],
					success: true,
				};
			};
			const result = await engine.executePlan(plan, executor, { maxParallelWorkers: 5 });
			const stats = getPlanStats(plan);
			assert.deepStrictEqual({
				status: result.status,
				planStatus: plan.status,
				waveOrder: result.waves.map(wave => wave.wave),
				waveTwoCount: getWorkersByWave(plan, 2).length,
				firstExecuted: executed[0],
				lastExecuted: executed[executed.length - 1],
				executedCount: executed.length,
				completedWorkers: result.completedWorkers,
				failedWorkers: result.failedWorkers,
				allCompleted: plan.workers.every(worker => worker.state === 'completed'),
				outputsPresent: plan.workers.every(worker => worker.output === `Output From ${worker.id}`),
				timestampsPresent: plan.workers.every(worker => typeof worker.startedAt === 'number' && typeof worker.finishedAt === 'number'),
				remainingLocks: plan.locks.length,
				resultMessages: plan.messages.filter(message => message.kind === 'result').length,
				conflictMessages: plan.messages.filter(message => message.kind === 'conflict').length,
				stats: { total: stats.total, completed: stats.completed, failed: stats.failed, queued: stats.queued, conflicts: stats.conflicts, waves: stats.waves, activeWave: stats.activeWave },
				lastEvent: events[events.length - 1]?.type,
			}, {
				status: 'completed',
				planStatus: 'completed',
				waveOrder: [1, 2, 3],
				waveTwoCount: 5,
				firstExecuted: 'architect',
				lastExecuted: 'qa-verifier',
				executedCount: 7,
				completedWorkers: 7,
				failedWorkers: 0,
				allCompleted: true,
				outputsPresent: true,
				timestampsPresent: true,
				remainingLocks: 0,
				resultMessages: 7,
				conflictMessages: 0,
				stats: { total: 7, completed: 7, failed: 0, queued: 0, conflicts: 0, waves: [1, 2, 3], activeWave: undefined },
				lastEvent: 'planCompleted',
			});

			const worker = getWorkersByWave(plan, 2)[0];
			const prompt = buildSwarmWorkerPrompt(plan, worker, engine.formatBoardContext(plan, worker.id));
			assert.deepStrictEqual({
				hasGoal: prompt.includes(plan.goal),
				hasOwnedPaths: prompt.includes(worker.ownedPaths[0]),
				hasZdr: prompt.includes('Strict Zero Data Retention') && prompt.includes('X-OCode-ZDR'),
				hasBoard: prompt.includes('Shared Swarm Message Board'),
				hasCompletion: prompt.includes('Completion Criteria'),
				hasBoardResult: prompt.includes('Summary architect'),
			}, {
				hasGoal: true,
				hasOwnedPaths: true,
				hasZdr: true,
				hasBoard: true,
				hasCompletion: true,
				hasBoardResult: true,
			});
		});

		test('enforces maxParallelWorkers concurrency while running parallel waves', async () => {
			const engine = createEngine();
			const plan = engine.createPlanFromGoal('Add a new workbench command and platform service with tests', 'swarm', CONFIG, VS_WORKSPACE);
			const waveTwo = getWorkersByWave(plan, 2);
			let active = 0;
			let maxActive = 0;
			const executor: ISwarmExecutor = async () => {
				active++;
				maxActive = Math.max(maxActive, active);
				await new Promise<void>(resolve => setTimeout(resolve, 5));
				active--;
				return { output: 'ok', success: true };
			};
			const result = await engine.executeWave(plan, 2, executor, { maxParallelWorkers: 2 });
			assert.deepStrictEqual({
				waveTwoCount: waveTwo.length,
				maxActive,
				completed: result.completed,
				failed: result.failed,
				allCompleted: waveTwo.every(worker => worker.state === 'completed'),
			}, {
				waveTwoCount: 5,
				maxActive: 2,
				completed: 5,
				failed: 0,
				allCompleted: true,
			});
		});

		test('recovers from worker failure via retryWorker and executePlan resume', async () => {
			const engine = createEngine();
			const plan = engine.createPlanFromGoal('Ship a cross-platform feature with tests', 'swarm', CONFIG, VS_WORKSPACE);
			let failArchitect = true;
			const executor: ISwarmExecutor = async request => {
				if (request.worker.id === 'architect' && failArchitect) {
					failArchitect = false;
					return { output: '', success: false, error: 'Architect Timed Out' };
				}
				return { output: `Done ${request.worker.id}`, success: true };
			};
			const first = await engine.executePlan(plan, executor, { maxParallelWorkers: 5 });
			const architect = plan.workers.find(worker => worker.id === 'architect')!;
			const firstState = {
				status: first.status,
				planStatus: plan.status,
				architectState: architect.state,
				architectError: architect.error,
				remainingLocks: plan.locks.length,
				waveTwoQueued: getWorkersByWave(plan, 2).every(worker => worker.state === 'queued'),
				qaState: getWorkersByWave(plan, 3)[0].state,
			};
			const retry = await engine.retryWorker(plan, 'architect', executor, { maxParallelWorkers: 5 });
			const afterRetry = {
				retryCompleted: retry.completed,
				architectState: architect.state,
				architectError: architect.error,
				planStatus: plan.status,
			};
			const resumed = await engine.executePlan(plan, executor, { maxParallelWorkers: 5 });
			const afterResume = {
				status: resumed.status,
				completedWorkers: resumed.completedWorkers,
				failedWorkers: resumed.failedWorkers,
				planStatus: plan.status,
				allCompleted: plan.workers.every(worker => worker.state === 'completed'),
				resultMessages: plan.messages.filter(message => message.kind === 'result').length,
				remainingLocks: plan.locks.length,
			};
			assert.deepStrictEqual({ firstState, afterRetry, afterResume }, {
				firstState: {
					status: 'failed',
					planStatus: 'failed',
					architectState: 'failed',
					architectError: 'Architect Timed Out',
					remainingLocks: 0,
					waveTwoQueued: true,
					qaState: 'queued',
				},
				afterRetry: {
					retryCompleted: 1,
					architectState: 'completed',
					architectError: undefined,
					planStatus: 'running',
				},
				afterResume: {
					status: 'completed',
					completedWorkers: plan.workers.length,
					failedWorkers: 0,
					planStatus: 'completed',
					allCompleted: true,
					resultMessages: plan.workers.length,
					remainingLocks: 0,
				},
			});
			await assert.rejects(() => engine.retryWorker(plan, 'missing-worker', executor), /Unknown Swarm Worker/);
		});

		test('retryWorker executes only the target worker when siblings are still queued', async () => {
			const engine = createEngine();
			const plan = engine.createPlanFromGoal('Add a new workbench command and platform service with tests', 'swarm', CONFIG, VS_WORKSPACE);
			const waveTwo = getWorkersByWave(plan, 2);
			const target = waveTwo[0];
			const executed: string[] = [];
			const executor: ISwarmExecutor = async request => {
				executed.push(request.worker.id);
				return { output: `Done ${request.worker.id}`, success: true };
			};
			await engine.retryWorker(plan, target.id, executor, { maxParallelWorkers: 2 });
			assert.deepStrictEqual({
				executed,
				targetState: target.state,
				siblingStates: waveTwo.slice(1).map(worker => worker.state),
				remainingLocks: plan.locks.length,
			}, {
				executed: [target.id],
				targetState: 'completed',
				siblingStates: waveTwo.slice(1).map(() => 'queued'),
				remainingLocks: 0,
			});
		});

		test('cancels in-flight workers and releases locks', async () => {
			const engine = createEngine();
			const plan = engine.createPlanFromGoal('Ship a feature with tests', 'swarm', CONFIG, VS_WORKSPACE);
			const cts = createTestToken();
			let started = 0;
			const executor: ISwarmExecutor = async request => {
				started++;
				await new Promise<void>(resolve => {
					request.token.onCancellationRequested(() => resolve());
				});
				throw new SwarmCancelledError();
			};
			const run = engine.executePlan(plan, executor, { maxParallelWorkers: 1, token: cts.token });
			await new Promise<void>(resolve => setTimeout(resolve, 0));
			cts.cancel();
			const result = await run;
			assert.deepStrictEqual({
				status: result.status,
				planStatus: plan.status,
				started,
				cancelledWorkers: plan.workers.filter(worker => worker.state === 'cancelled').length,
				completedWorkers: plan.workers.filter(worker => worker.state === 'completed').length,
				remainingLocks: plan.locks.length,
			}, {
				status: 'failed',
				planStatus: 'failed',
				started: 1,
				cancelledWorkers: 1,
				completedWorkers: 0,
				remainingLocks: 0,
			});
		});
	});

	suite('AI Gateway ZDR Executor', () => {

		test('enforces Strict Zero Data Retention headers on outbound gateway requests', () => {
			const headers: Record<string, string> = buildSwarmGatewayHeaders('sk-ephemeral-test-key');
			const headerSnapshot = {
				zdr: headers['X-OCode-ZDR'],
				dnt: headers['DNT'],
				gpc: headers['Sec-GPC'],
				hasUserAgent: 'User-Agent' in headers,
				hasCookie: 'Cookie' in headers,
			};
			assert.deepStrictEqual(headers, {
				'Authorization': 'Bearer sk-ephemeral-test-key',
				'Content-Type': 'application/json',
				'Accept': 'application/json',
				...OCODE_SWARM_ZDR_HEADERS,
			});
			assert.deepStrictEqual(headerSnapshot, {
				zdr: 'strict-zero-data-retention',
				dnt: '1',
				gpc: '1',
				hasUserAgent: false,
				hasCookie: false,
			});
			assert.throws(() => buildSwarmGatewayHeaders('   '), /Ephemeral Session API Key Is Required/);
		});

		test('resolves and validates OpenAI-compatible chat completions endpoints', () => {
			assert.deepStrictEqual({
				base: resolveSwarmGatewayEndpoint('https://ai-gateway.vercel.sh/v1'),
				trailing: resolveSwarmGatewayEndpoint('https://ai-gateway.vercel.sh/v1///'),
				full: resolveSwarmGatewayEndpoint('https://ai-gateway.vercel.sh/v1/chat/completions'),
				local: resolveSwarmGatewayEndpoint('http://localhost:8787/v1'),
			}, {
				base: 'https://ai-gateway.vercel.sh/v1/chat/completions',
				trailing: 'https://ai-gateway.vercel.sh/v1/chat/completions',
				full: 'https://ai-gateway.vercel.sh/v1/chat/completions',
				local: 'http://localhost:8787/v1/chat/completions',
			});
			assert.throws(() => resolveSwarmGatewayEndpoint('http://example.com/v1'), /HTTPS/);
			assert.throws(() => resolveSwarmGatewayEndpoint('https://user:pass@example.com/v1'), /Credentials/);
			assert.throws(() => resolveSwarmGatewayEndpoint('https://example.com/v1?key=1'), /Query Strings/);
			assert.throws(() => resolveSwarmGatewayEndpoint('   '), /API Base URL Is Required/);
		});

		test('posts model, prompt, and reasoning effort with ephemeral key and ZDR headers', async () => {
			const calls: { readonly url: string; readonly init: ISwarmGatewayFetchInit }[] = [];
			const fetchFn: ISwarmGatewayFetch = async (url, init) => {
				calls.push({ url, init });
				return {
					ok: true,
					status: 200,
					text: async () => JSON.stringify({ choices: [{ message: { content: 'Gateway Result' } }] }),
				};
			};
			const engine = createEngine();
			const plan = engine.createPlanFromGoal('Fix the documentation', 'subagent', CONFIG);
			const worker = plan.workers[0];
			const gateway = createSwarmGatewayExecutor({ apiBaseUrl: 'https://ai-gateway.vercel.sh/v1', apiKey: 'ephemeral-session-key', fetchFn });
			const prompt = buildSwarmWorkerPrompt(plan, worker, '');
			const result = await gateway({
				plan,
				worker,
				prompt,
				boardContext: '',
				model: worker.model,
				effort: 'max',
				token: SWARM_NEVER_CANCELLED,
			});
			const body = JSON.parse(calls[0].init.body) as { model: string; messages: { role: string; content: string }[]; reasoning: { effort: string }; stream: boolean };
			assert.deepStrictEqual({
				result,
				url: calls[0].url,
				method: calls[0].init.method,
				authorization: calls[0].init.headers['Authorization'],
				zdr: calls[0].init.headers['X-OCode-ZDR'],
				dnt: calls[0].init.headers['DNT'],
				gpc: calls[0].init.headers['Sec-GPC'],
				model: body.model,
				effort: body.reasoning.effort,
				stream: body.stream,
				roles: body.messages.map(message => message.role),
				userPromptHasGoal: body.messages[1].content.includes('Fix the documentation'),
				userPromptHasPaths: body.messages[1].content.includes('Exclusive File Ownership Lock'),
			}, {
				result: { output: 'Gateway Result', success: true },
				url: 'https://ai-gateway.vercel.sh/v1/chat/completions',
				method: 'POST',
				authorization: 'Bearer ephemeral-session-key',
				zdr: 'strict-zero-data-retention',
				dnt: '1',
				gpc: '1',
				model: CONFIG.subagentModel,
				effort: 'max',
				stream: false,
				roles: ['system', 'user'],
				userPromptHasGoal: true,
				userPromptHasPaths: true,
			});
			assert.strictEqual(calls.length, 1);
		});

		test('surfaces gateway errors without leaking the ephemeral API key', async () => {
			const engine = createEngine();
			const plan = engine.createPlanFromGoal('Fix the documentation', 'subagent', CONFIG);
			const worker = plan.workers[0];
			const request: ISwarmExecutorRequest = {
				plan,
				worker,
				prompt: buildSwarmWorkerPrompt(plan, worker, ''),
				boardContext: '',
				model: worker.model,
				effort: 'max',
				token: SWARM_NEVER_CANCELLED,
			};
			const failingFetch: ISwarmGatewayFetch = async () => ({ ok: false, status: 429, text: async () => 'rate limited' });
			const failingGateway = createSwarmGatewayExecutor({
				apiBaseUrl: 'https://ai-gateway.vercel.sh/v1',
				apiKey: 'secret-key-never-logged',
				fetchFn: failingFetch,
			});
			await assert.rejects(
				() => failingGateway(request),
				(error: unknown) => error instanceof Error
					&& error.message === 'AI Gateway Request Failed With HTTP 429: rate limited'
					&& !error.message.includes('secret-key-never-logged')
			);

			const arrayContentFetch: ISwarmGatewayFetch = async () => ({
				ok: true,
				status: 200,
				text: async () => JSON.stringify({ choices: [{ message: { content: [{ type: 'text', text: 'Part A ' }, { type: 'text', text: 'Part B' }] } }] }),
			});
			const arrayGateway = createSwarmGatewayExecutor({
				apiBaseUrl: 'https://ai-gateway.vercel.sh/v1',
				apiKey: 'ephemeral',
				fetchFn: arrayContentFetch,
			});
			assert.deepStrictEqual(await arrayGateway(request), { output: 'Part A Part B', success: true });
		});
	});

	suite('CLI Harness and Local Workspace Executor', () => {

		test('builds shell-safe CLI harness commands from templates', () => {
			const engine = createEngine();
			const plan = engine.createPlanFromGoal('Ship the documentation', 'subagent', CONFIG);
			const worker = plan.workers[0];
			const request: ISwarmExecutorRequest = {
				plan,
				worker,
				prompt: "Fix the user's docs\nsecond line",
				boardContext: '',
				model: CONFIG.subagentModel,
				effort: 'max',
				token: SWARM_NEVER_CANCELLED,
			};
			const posix = buildCliHarnessCommand(OCODE_SWARM_DEFAULT_CLI_HARNESS_COMMAND, request);
			const withPlaceholder = buildCliHarnessCommand('tool --prompt={prompt} --model {model} --effort {effort} --worker {worker}', request);
			assert.deepStrictEqual({
				startsWithHarness: posix.startsWith(`claude -p --model ${CONFIG.subagentModel} --effort max --dangerously-skip-permissions `),
				endsWithPrompt: posix.endsWith(shellQuoteSwarmValue("Fix the user's docs\nsecond line")),
				quoted: shellQuoteSwarmValue("it's ok"),
				windowsQuoted: shellQuoteSwarmValue('line one\nline "two"', true),
				placeholderPromptOccurrences: withPlaceholder.split('Fix the user').length - 1,
				placeholderHasModel: withPlaceholder.includes(`--model ${CONFIG.subagentModel}`),
				placeholderHasEffort: withPlaceholder.includes('--effort max'),
				placeholderHasWorker: withPlaceholder.includes('--worker specialist'),
			}, {
				startsWithHarness: true,
				endsWithPrompt: true,
				quoted: "'it'\\''s ok'",
				windowsQuoted: '"line one line \\"two\\""',
				placeholderPromptOccurrences: 1,
				placeholderHasModel: true,
				placeholderHasEffort: true,
				placeholderHasWorker: true,
			});
		});

		test('produces deterministic offline local workspace analysis', async () => {
			const engine = createEngine();
			const workspace: ISwarmWorkspaceSummary = {
				rootName: 'demo',
				files: ['src/app.ts', 'src/util/strings.ts', 'tests/app.test.ts', 'docs/guide.md', 'README.md'],
			};
			const plan = engine.createPlanFromGoal('Improve the source implementation', 'subagent', CONFIG, workspace, 'BRAIN-MEMORY-TOKEN');
			const worker = plan.workers[0];
			const localExecutor = createSwarmLocalExecutor(workspace);
			const request: ISwarmExecutorRequest = {
				plan,
				worker,
				prompt: buildSwarmWorkerPrompt(plan, worker, ''),
				boardContext: '',
				model: worker.model,
				effort: worker.effort,
				token: SWARM_NEVER_CANCELLED,
			};
			const first = await localExecutor(request);
			const second = await localExecutor(request);
			const prompt = buildSwarmWorkerPrompt(plan, worker, '');
			assert.deepStrictEqual({
				deterministic: first.output === second.output,
				success: first.success,
				touchedFiles: first.touchedFiles,
				hasOwnedPaths: first.output.includes('Owned Paths: src/**'),
				hasMatchedCount: first.output.includes('Matched Owned Files: 2'),
				hasZeroRetention: first.output.includes('Strict Zero Data Retention'),
				hasNoNetwork: first.output.includes('No Network Calls'),
				hasMatchedFile: first.output.includes('- src/app.ts'),
				promptHasBrain: prompt.includes('BRAIN-MEMORY-TOKEN'),
				promptHasZdr: prompt.includes('X-OCode-ZDR'),
			}, {
				deterministic: true,
				success: true,
				touchedFiles: ['src/app.ts', 'src/util/strings.ts'],
				hasOwnedPaths: true,
				hasMatchedCount: true,
				hasZeroRetention: true,
				hasNoNetwork: true,
				hasMatchedFile: true,
				promptHasBrain: true,
				promptHasZdr: true,
			});
		});
	});
});
