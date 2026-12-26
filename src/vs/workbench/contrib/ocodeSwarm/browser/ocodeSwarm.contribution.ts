/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { isWindows, language } from '../../../../base/common/platform.js';
import { URI } from '../../../../base/common/uri.js';
import { ILocalizedString, localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ConfigurationScope, Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { IFileService, IFileStat } from '../../../../platform/files/common/files.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import {
	clampSwarmParallelWorkers,
	getSwarmPreset,
	isOCodeAgentMode,
	isSwarmReasoningEffort,
	OCODE_SWARM_CONFIGURATION_ID,
	OCODE_SWARM_DEFAULT_API_BASE_URL,
	OCODE_SWARM_DEFAULT_CLI_HARNESS_COMMAND,
	OCODE_SWARM_DEFAULT_MAX_PARALLEL_WORKERS,
	OCODE_SWARM_DEFAULT_MODE,
	OCODE_SWARM_DEFAULT_ORCHESTRATOR_MODEL,
	OCODE_SWARM_DEFAULT_REASONING_EFFORT,
	OCODE_SWARM_DEFAULT_SUBAGENT_MODEL,
	OCODE_SWARM_MAX_PARALLEL_WORKERS,
	OCODE_SWARM_MIN_PARALLEL_WORKERS,
	OCODE_SWARM_SETTING_API_BASE_URL,
	OCODE_SWARM_SETTING_CLI_HARNESS_COMMAND,
	OCODE_SWARM_SETTING_DEFAULT_MODE,
	OCODE_SWARM_SETTING_MAX_PARALLEL_WORKERS,
	OCODE_SWARM_SETTING_ORCHESTRATOR_MODEL,
	OCODE_SWARM_SETTING_REASONING_EFFORT,
	OCODE_SWARM_SETTING_SUBAGENT_MODEL,
	resolveSwarmLocale,
	SWARM_NEVER_CANCELLED,
	SWARM_PRESETS,
	type ISwarmExecutor,
	type ISwarmExecutorRequest,
	type ISwarmPlan,
	type ISwarmRuntimeConfig,
	type ISwarmWorkspaceSummary,
	type OCodeAgentMode,
	type SwarmExecutionBackend,
	type SwarmReasoningEffort,
} from '../../../../platform/ocode/common/ocodeSwarmTypes.js';
import { IQuickInputService } from '../../../../platform/quickinput/common/quickInput.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { asText, IRequestService, NO_FETCH_TELEMETRY } from '../../../../platform/request/common/request.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { ViewPaneContainer } from '../../../browser/parts/views/viewPaneContainer.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import {
	Extensions as ViewContainerExtensions,
	IViewContainersRegistry,
	IViewDescriptor,
	IViewsRegistry,
	ViewContainerLocation,
} from '../../../common/views.js';
import { ACTIVE_GROUP } from '../../../services/editor/common/editorService.js';
import { ITerminalInstance, ITerminalService } from '../../terminal/browser/terminal.js';
import { WebviewInput } from '../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../webviewPanel/browser/webviewWorkbenchService.js';
import { WebviewViewPane } from '../../webviewView/browser/webviewViewPane.js';
import { IWebviewViewService, WebviewView } from '../../webviewView/browser/webviewViewService.js';
import {
	buildCliHarnessCommand,
	buildSwarmWorkerPrompt,
	createSwarmGatewayExecutor,
	createSwarmLocalExecutor,
	findPlanConflicts,
	getPlanStats,
	normalizeSwarmRuntimeConfig,
	OCodeSwarmEngine,
	SwarmCancelledError,
	type ISwarmExecuteOptions,
	type ISwarmGatewayFetch,
	type ISwarmGatewayFetchInit,
} from '../common/swarmEngine.js';
import {
	createSwarmNonce,
	renderSwarmSidebarHtml,
	renderSwarmStudioHtml,
	resolveSwarmUiLocale,
	type ISwarmStudioState,
} from './swarmStudioHtml.js';

export const OCODE_SWARM_VIEW_CONTAINER_ID = 'workbench.view.ocodeSwarm';
export const OCODE_SWARM_SIDEBAR_VIEW_ID = 'ocode.swarm.sidebar';
export const OCODE_SWARM_STUDIO_VIEW_TYPE = 'ocode.swarm.studio';

export const OCODE_SWARM_COMMAND_OPEN_STUDIO = 'ocode.swarm.openStudio';
export const OCODE_SWARM_COMMAND_NEW_SWARM = 'ocode.swarm.newSwarm';
export const OCODE_SWARM_COMMAND_SPAWN_SUBAGENT = 'ocode.swarm.spawnSubagent';
export const OCODE_SWARM_COMMAND_RUN_VIA_TERMINAL_HARNESS = 'ocode.swarm.runViaTerminalHarness';

const SWARM_IGNORED_DIRECTORIES: ReadonlySet<string> = new Set([
	'node_modules',
	'.git',
	'.o-code',
	'.build',
	'.next',
	'out',
	'out-build',
	'out-vscode',
	'out-vscode-min',
	'dist',
	'coverage',
	'__pycache__',
	'.venv',
	'target',
	'bin',
	'obj',
]);

const OCODE_CATEGORY_LABEL = localize2('ocodeSwarm.category', 'O Code');

function pickSwarmLocalizedText(en: string, tr: string): string {
	return resolveSwarmLocale(language) === 'tr' ? tr : en;
}

function pickSwarmLocalized(en: ILocalizedString, tr: ILocalizedString): ILocalizedString {
	return resolveSwarmLocale(language) === 'tr' ? tr : en;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function parseSwarmBackend(value: unknown, fallback: SwarmExecutionBackend): SwarmExecutionBackend {
	if (value === 'local' || value === 'gateway' || value === 'cli-harness') {
		return value;
	}
	return fallback;
}

function readEphemeralApiKey(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function extractBrainContextResult(value: unknown): string | undefined {
	if (typeof value === 'string') {
		const trimmed = value.trim();
		return trimmed.length > 0 ? trimmed.slice(0, 20000) : undefined;
	}
	if (isRecord(value)) {
		for (const key of ['context', 'pack', 'text', 'content', 'markdown']) {
			const candidate = value[key];
			if (typeof candidate === 'string' && candidate.trim().length > 0) {
				return candidate.trim().slice(0, 20000);
			}
		}
	}
	return undefined;
}

function stripAnsiEscapes(value: string): string {
	return value.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r/g, '');
}

function truncateHarnessPrompt(prompt: string, maxLength = 20000): string {
	return prompt.length <= maxLength ? prompt : `${prompt.slice(0, maxLength - 3)}...`;
}

async function collectSwarmWorkspaceSummary(fileService: IFileService, workspaceService: IWorkspaceContextService): Promise<ISwarmWorkspaceSummary> {
	const folder = workspaceService.getWorkspace().folders[0];
	if (!folder) {
		return { files: [] };
	}
	const entries: string[] = [];
	const queue: { readonly uri: URI; readonly relative: string; readonly depth: number }[] = [{ uri: folder.uri, relative: '', depth: 0 }];
	const maxResolutionDepth = 3;
	const maxDirectories = 140;
	const maxEntries = 1200;
	let resolvedDirectories = 0;
	while (queue.length > 0 && entries.length < maxEntries && resolvedDirectories < maxDirectories) {
		const current = queue.shift();
		if (!current) {
			break;
		}
		resolvedDirectories++;
		let stat: IFileStat;
		try {
			stat = await fileService.resolve(current.uri, { resolveMetadata: false, maxChildren: 120 });
		} catch {
			continue;
		}
		if (!stat.children) {
			continue;
		}
		for (const child of stat.children) {
			if (entries.length >= maxEntries) {
				break;
			}
			const name = child.name;
			const relative = current.relative ? `${current.relative}/${name}` : name;
			if (child.isDirectory) {
				if (SWARM_IGNORED_DIRECTORIES.has(name) || name.startsWith('.')) {
					continue;
				}
				entries.push(relative);
				if (current.depth < maxResolutionDepth) {
					queue.push({ uri: child.resource, relative, depth: current.depth + 1 });
				}
			} else if (child.isFile) {
				entries.push(relative);
			}
		}
	}
	return { rootName: folder.name, files: entries };
}

// ============================================================================
// Activity Bar container and Sidebar view registration
// ============================================================================

const swarmViewIcon = registerIcon('ocode-swarm-view-icon', Codicon.hubot, localize('ocodeSwarm.viewIcon', 'O Code Swarm View Icon'));

const viewContainersRegistry = Registry.as<IViewContainersRegistry>(ViewContainerExtensions.ViewContainersRegistry);
const viewsRegistry = Registry.as<IViewsRegistry>(ViewContainerExtensions.ViewsRegistry);

const swarmContainer = viewContainersRegistry.registerViewContainer(
	{
		id: OCODE_SWARM_VIEW_CONTAINER_ID,
		title: pickSwarmLocalized(
			localize2('ocodeSwarm.container', 'O Code Swarm'),
			localize2('ocodeSwarm.container.tr', 'O Code Sürü')
		),
		icon: swarmViewIcon,
		ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [OCODE_SWARM_VIEW_CONTAINER_ID, { mergeViewWithContainerWhenSingleView: true }]),
		storageId: OCODE_SWARM_VIEW_CONTAINER_ID,
		hideIfEmpty: false,
		order: 7,
	},
	ViewContainerLocation.Sidebar,
);

const swarmSidebarViewName = pickSwarmLocalized(
	localize2('ocodeSwarm.view', 'O Code Swarm'),
	localize2('ocodeSwarm.view.tr', 'O Code Sürü')
);

const swarmSidebarViewDescriptor: IViewDescriptor = {
	id: OCODE_SWARM_SIDEBAR_VIEW_ID,
	name: swarmSidebarViewName,
	containerIcon: swarmViewIcon,
	ctorDescriptor: new SyncDescriptor(WebviewViewPane),
	canToggleVisibility: true,
	canMoveView: true,
	openCommandActionDescriptor: {
		id: `${OCODE_SWARM_SIDEBAR_VIEW_ID}.open`,
		title: swarmSidebarViewName,
	},
};

viewsRegistry.registerViews([swarmSidebarViewDescriptor], swarmContainer);

// ============================================================================
// Configuration (Application -> O Code)
// ============================================================================

const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
configurationRegistry.registerConfiguration({
	id: OCODE_SWARM_CONFIGURATION_ID,
	title: pickSwarmLocalizedText(
		localize('ocodeSwarm.configuration.title', 'O Code Swarm'),
		localize('ocodeSwarm.configuration.title.tr', 'O Code Sürü')
	),
	type: 'object',
	properties: {
		[OCODE_SWARM_SETTING_DEFAULT_MODE]: {
			type: 'string',
			enum: ['orchestrator', 'subagent', 'swarm'],
			default: OCODE_SWARM_DEFAULT_MODE,
			scope: ConfigurationScope.APPLICATION,
			enumDescriptions: [
				pickSwarmLocalizedText(
					localize('ocodeSwarm.setting.defaultMode.orchestrator', 'Coordinator Plan plus Verification Checklist wave.'),
					localize('ocodeSwarm.setting.defaultMode.orchestrator.tr', 'Koordinatör Planı ve Doğrulama Listesi Dalgası.')
				),
				pickSwarmLocalizedText(
					localize('ocodeSwarm.setting.defaultMode.subagent', 'Single specialist subagent with strict scope.'),
					localize('ocodeSwarm.setting.defaultMode.subagent.tr', 'Katı kapsamlı tek uzman alt ajan.')
				),
				pickSwarmLocalizedText(
					localize('ocodeSwarm.setting.defaultMode.swarm', 'Multi-wave parallel specialist swarm with independent QA.'),
					localize('ocodeSwarm.setting.defaultMode.swarm.tr', 'Bağımsız kalite doğrulamalı çok dalgalı paralel uzman sürüsü.')
				),
			],
			description: pickSwarmLocalizedText(
				localize('ocodeSwarm.setting.defaultMode.description', 'Default O Code Agent Mode shown in O Code Swarm Studio.'),
				localize('ocodeSwarm.setting.defaultMode.description.tr', 'O Code Sürü Stüdyosunda gösterilen varsayılan O Code Ajan Kipi.')
			),
		},
		[OCODE_SWARM_SETTING_API_BASE_URL]: {
			type: 'string',
			default: OCODE_SWARM_DEFAULT_API_BASE_URL,
			scope: ConfigurationScope.APPLICATION,
			markdownDescription: pickSwarmLocalizedText(
				localize('ocodeSwarm.setting.apiBaseUrl.description', 'OpenAI-compatible AI Gateway base URL used by the AI Gateway execution backend. Every request includes `X-OCode-ZDR: strict-zero-data-retention`, `DNT: 1`, and `Sec-GPC: 1`.'),
				localize('ocodeSwarm.setting.apiBaseUrl.description.tr', 'Yapay Zeka Ağ Geçidi çalıştırma arka ucu için OpenAI uyumlu temel URL. Her istek `X-OCode-ZDR: strict-zero-data-retention`, `DNT: 1` ve `Sec-GPC: 1` başlıklarını taşır.')
			),
		},
		[OCODE_SWARM_SETTING_ORCHESTRATOR_MODEL]: {
			type: 'string',
			default: OCODE_SWARM_DEFAULT_ORCHESTRATOR_MODEL,
			scope: ConfigurationScope.APPLICATION,
			description: pickSwarmLocalizedText(
				localize('ocodeSwarm.setting.orchestratorModel.description', 'Model used by the Orchestrator, Architect and Scout, and Coordinator workers.'),
				localize('ocodeSwarm.setting.orchestratorModel.description.tr', 'Orkestratör, Mimar ve Keşifçi ile Koordinatör çalışanlarının kullandığı model.')
			),
		},
		[OCODE_SWARM_SETTING_SUBAGENT_MODEL]: {
			type: 'string',
			default: OCODE_SWARM_DEFAULT_SUBAGENT_MODEL,
			scope: ConfigurationScope.APPLICATION,
			description: pickSwarmLocalizedText(
				localize('ocodeSwarm.setting.subagentModel.description', 'Model used by parallel Subagent, Specialist, and QA Verifier workers.'),
				localize('ocodeSwarm.setting.subagentModel.description.tr', 'Paralel Alt Ajan, Uzman ve Kalite Doğrulayıcı çalışanlarının kullandığı model.')
			),
		},
		[OCODE_SWARM_SETTING_REASONING_EFFORT]: {
			type: 'string',
			enum: ['low', 'medium', 'high', 'max'],
			default: OCODE_SWARM_DEFAULT_REASONING_EFFORT,
			scope: ConfigurationScope.APPLICATION,
			enumDescriptions: [
				pickSwarmLocalizedText(
					localize('ocodeSwarm.setting.effort.low', 'Low reasoning effort.'),
					localize('ocodeSwarm.setting.effort.low.tr', 'Düşük akıl yürütme düzeyi.')
				),
				pickSwarmLocalizedText(
					localize('ocodeSwarm.setting.effort.medium', 'Medium reasoning effort.'),
					localize('ocodeSwarm.setting.effort.medium.tr', 'Orta akıl yürütme düzeyi.')
				),
				pickSwarmLocalizedText(
					localize('ocodeSwarm.setting.effort.high', 'High reasoning effort.'),
					localize('ocodeSwarm.setting.effort.high.tr', 'Yüksek akıl yürütme düzeyi.')
				),
				pickSwarmLocalizedText(
					localize('ocodeSwarm.setting.effort.max', 'Maximum reasoning effort.'),
					localize('ocodeSwarm.setting.effort.max.tr', 'Maksimum akıl yürütme düzeyi.')
				),
			],
			description: pickSwarmLocalizedText(
				localize('ocodeSwarm.setting.reasoningEffort.description', 'Reasoning effort sent to AI Gateway (`reasoning.effort`) and CLI Harness (`--effort`).'),
				localize('ocodeSwarm.setting.reasoningEffort.description.tr', 'Yapay Zeka Ağ Geçidine (`reasoning.effort`) ve CLI Aracına (`--effort`) gönderilen akıl yürütme düzeyi.')
			),
		},
		[OCODE_SWARM_SETTING_MAX_PARALLEL_WORKERS]: {
			type: 'number',
			default: OCODE_SWARM_DEFAULT_MAX_PARALLEL_WORKERS,
			minimum: OCODE_SWARM_MIN_PARALLEL_WORKERS,
			maximum: OCODE_SWARM_MAX_PARALLEL_WORKERS,
			scope: ConfigurationScope.APPLICATION,
			description: pickSwarmLocalizedText(
				localize('ocodeSwarm.setting.maxParallelWorkers.description', 'Maximum number of specialists executed in parallel within a wave (1 to 20).'),
				localize('ocodeSwarm.setting.maxParallelWorkers.description.tr', 'Bir dalgada paralel çalıştırılacak en fazla uzman sayısı (1 ile 20 arası).')
			),
		},
		[OCODE_SWARM_SETTING_CLI_HARNESS_COMMAND]: {
			type: 'string',
			default: OCODE_SWARM_DEFAULT_CLI_HARNESS_COMMAND,
			scope: ConfigurationScope.APPLICATION,
			markdownDescription: pickSwarmLocalizedText(
				localize('ocodeSwarm.setting.cliHarnessCommand.description', 'CLI Harness command template executed inside an O Code terminal. Supports `{model}`, `{effort}`, `{worker}`, and `{prompt}` placeholders. When `{prompt}` is omitted, the shell-quoted worker prompt is appended.'),
				localize('ocodeSwarm.setting.cliHarnessCommand.description.tr', 'O Code terminalinde çalıştırılan CLI Aracı komut şablonu. `{model}`, `{effort}`, `{worker}` ve `{prompt}` yer tutucularını destekler. `{prompt}` yoksa kabuk tırnaklı çalışan istemi sona eklenir.')
			),
		},
	},
});

// ============================================================================
// Workbench contribution: Studio webview, sidebar webview, execution backends
// ============================================================================

let activeSwarmContribution: OCodeSwarmContribution | undefined;

export class OCodeSwarmContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.ocodeSwarm';

	private readonly engine: OCodeSwarmEngine;
	private readonly sidebarWebviews = new Set<WebviewView>();
	private readonly studioDisposables = this._register(new DisposableStore());

	private studioInput: WebviewInput | undefined;
	private plan: ISwarmPlan | undefined;
	private activeConfig: ISwarmRuntimeConfig;
	private backend: SwarmExecutionBackend = 'local';
	private brainContext: string | undefined;
	private notice: { readonly kind: 'info' | 'success' | 'error'; readonly text: string } | undefined;
	private busy = false;
	private running = false;
	private cancelSource: CancellationTokenSource | undefined;
	private workspaceSummary: ISwarmWorkspaceSummary = { files: [] };
	private workspaceScanned = false;
	private readonly workspaceSummaryPromise: Promise<ISwarmWorkspaceSummary>;

	constructor(
		@IWebviewViewService private readonly webviewViewService: IWebviewViewService,
		@IWebviewWorkbenchService private readonly webviewWorkbenchService: IWebviewWorkbenchService,
		@ICommandService private readonly commandService: ICommandService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IFileService private readonly fileService: IFileService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@ITerminalService private readonly terminalService: ITerminalService,
		@IRequestService private readonly requestService: IRequestService,
	) {
		super();
		activeSwarmContribution = this;
		this.activeConfig = this.readSettingsConfig();
		this.engine = new OCodeSwarmEngine({ onEvent: () => this.handleEngineEvent() });
		this.workspaceSummaryPromise = this.refreshWorkspaceSummary();
		this._register(this.webviewViewService.register(OCODE_SWARM_SIDEBAR_VIEW_ID, {
			resolve: async (webviewView, token) => {
				this.resolveSidebarWebview(webviewView, token);
			},
		}));
		this._register(this.configurationService.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration(OCODE_SWARM_CONFIGURATION_ID) && !this.busy && !this.plan) {
				this.activeConfig = this.readSettingsConfig();
				this.pushState();
			}
		}));
	}

	override dispose(): void {
		if (activeSwarmContribution === this) {
			activeSwarmContribution = undefined;
		}
		this.cancelSource?.cancel();
		this.cancelSource?.dispose();
		this.cancelSource = undefined;
		this.sidebarWebviews.clear();
		this.studioInput = undefined;
		super.dispose();
	}

	private t(en: string, tr: string, ...args: Array<string | number>): string {
		let text = resolveSwarmUiLocale() === 'tr' ? tr : en;
		for (let index = 0; index < args.length; index++) {
			text = text.split(`{${index}}`).join(String(args[index]));
		}
		return text;
	}

	private readSettingsConfig(): ISwarmRuntimeConfig {
		return normalizeSwarmRuntimeConfig({
			mode: this.configurationService.getValue<OCodeAgentMode>(OCODE_SWARM_SETTING_DEFAULT_MODE),
			apiBaseUrl: this.configurationService.getValue<string>(OCODE_SWARM_SETTING_API_BASE_URL),
			orchestratorModel: this.configurationService.getValue<string>(OCODE_SWARM_SETTING_ORCHESTRATOR_MODEL),
			subagentModel: this.configurationService.getValue<string>(OCODE_SWARM_SETTING_SUBAGENT_MODEL),
			effort: this.configurationService.getValue<SwarmReasoningEffort>(OCODE_SWARM_SETTING_REASONING_EFFORT),
			maxParallelWorkers: this.configurationService.getValue<number>(OCODE_SWARM_SETTING_MAX_PARALLEL_WORKERS),
			cliHarnessCommand: this.configurationService.getValue<string>(OCODE_SWARM_SETTING_CLI_HARNESS_COMMAND),
		});
	}

	private mergeWebviewConfig(raw: unknown): ISwarmRuntimeConfig {
		const base = this.activeConfig;
		if (!isRecord(raw)) {
			return normalizeSwarmRuntimeConfig({ ...base });
		}
		return normalizeSwarmRuntimeConfig({
			mode: isOCodeAgentMode(raw.mode) ? raw.mode : base.mode,
			effort: isSwarmReasoningEffort(raw.effort) ? raw.effort : base.effort,
			maxParallelWorkers: typeof raw.maxParallelWorkers === 'number' ? clampSwarmParallelWorkers(raw.maxParallelWorkers) : base.maxParallelWorkers,
			apiBaseUrl: typeof raw.apiBaseUrl === 'string' && raw.apiBaseUrl.trim() ? raw.apiBaseUrl.trim() : base.apiBaseUrl,
			orchestratorModel: typeof raw.orchestratorModel === 'string' && raw.orchestratorModel.trim() ? raw.orchestratorModel.trim() : base.orchestratorModel,
			subagentModel: typeof raw.subagentModel === 'string' && raw.subagentModel.trim() ? raw.subagentModel.trim() : base.subagentModel,
			cliHarnessCommand: typeof raw.cliHarnessCommand === 'string' && raw.cliHarnessCommand.trim() ? raw.cliHarnessCommand.trim() : base.cliHarnessCommand,
		});
	}

	private async refreshWorkspaceSummary(): Promise<ISwarmWorkspaceSummary> {
		try {
			const summary = await collectSwarmWorkspaceSummary(this.fileService, this.workspaceService);
			this.workspaceSummary = summary;
			this.workspaceScanned = true;
			this.pushState();
			return summary;
		} catch {
			this.workspaceScanned = true;
			return this.workspaceSummary;
		}
	}

	private async getWorkspaceSummary(): Promise<ISwarmWorkspaceSummary> {
		if (!this.workspaceScanned) {
			await this.workspaceSummaryPromise;
		}
		return this.workspaceSummary;
	}

	private computeWorkspaceFolders(): string[] {
		return [...new Set(
			this.workspaceSummary.files
				.filter(entry => entry.includes('/'))
				.map(entry => entry.split('/')[0])
				.filter(folder => folder.length > 0)
		)].sort().slice(0, 12);
	}

	private buildState(): ISwarmStudioState {
		const plan = this.plan;
		const stats = plan ? getPlanStats(plan) : undefined;
		return {
			locale: resolveSwarmUiLocale(),
			plan,
			presets: SWARM_PRESETS,
			config: this.activeConfig,
			workspace: {
				rootName: this.workspaceSummary.rootName ?? this.workspaceService.getWorkspace().folders[0]?.name ?? 'Workspace',
				fileCount: this.workspaceSummary.files.length,
				folders: this.computeWorkspaceFolders(),
			},
			backend: this.backend,
			busy: this.busy,
			running: this.running,
			activeWave: stats?.activeWave,
			conflicts: plan ? findPlanConflicts(plan) : [],
			brainContextLength: this.brainContext?.length ?? 0,
			notice: this.notice,
		};
	}

	private pushState(draft?: { readonly goal?: string; readonly mode?: OCodeAgentMode }): void {
		const state = this.buildState();
		const message = draft ? { type: 'state', state, draft } : { type: 'state', state };
		if (this.studioInput) {
			void this.studioInput.webview.postMessage(message);
		}
		for (const webviewView of this.sidebarWebviews) {
			void webviewView.webview.postMessage({ type: 'state', state });
		}
	}

	private handleEngineEvent(): void {
		this.pushState();
	}

	private setNotice(kind: 'info' | 'success' | 'error', text: string): void {
		this.notice = { kind, text };
		this.pushState();
	}

	private async safeRun(action: () => Promise<void>): Promise<void> {
		try {
			await action();
		} catch (error) {
			this.setNotice('error', error instanceof Error ? error.message : String(error));
		}
	}

	private resolveSidebarWebview(webviewView: WebviewView, token: CancellationToken): void {
		if (token.isCancellationRequested) {
			return;
		}
		webviewView.webview.contentOptions = { allowScripts: true, allowForms: false, localResourceRoots: [] };
		webviewView.description = resolveSwarmUiLocale() === 'tr' ? 'Sürü Orkestrasyonu' : 'Swarm Orchestration';
		this.sidebarWebviews.add(webviewView);
		const disposables = new DisposableStore();
		disposables.add(webviewView.webview.onMessage(event => {
			this.handleWebviewMessage(event.message);
		}));
		disposables.add(webviewView.onDispose(() => {
			this.sidebarWebviews.delete(webviewView);
			disposables.dispose();
		}));
		webviewView.webview.setHtml(renderSwarmSidebarHtml({ nonce: createSwarmNonce(), state: this.buildState() }));
	}

	openStudio(): void {
		if (this.studioInput) {
			this.webviewWorkbenchService.revealWebview(this.studioInput, ACTIVE_GROUP, false);
			this.pushState();
			return;
		}
		const title = resolveSwarmUiLocale() === 'tr' ? 'O Code Sürü Stüdyosu' : 'O Code Swarm Studio';
		const input = this.webviewWorkbenchService.openWebview(
			{
				providedViewType: OCODE_SWARM_STUDIO_VIEW_TYPE,
				title,
				options: { retainContextWhenHidden: true, enableFindWidget: false },
				contentOptions: { allowScripts: true, allowForms: false, localResourceRoots: [] },
				extension: undefined,
			},
			OCODE_SWARM_STUDIO_VIEW_TYPE,
			title,
			Codicon.hubot,
			{ group: ACTIVE_GROUP, preserveFocus: false }
		);
		this.studioInput = input;
		this.studioDisposables.clear();
		this.studioDisposables.add(input.onWillDispose(() => {
			if (this.studioInput === input) {
				this.studioInput = undefined;
				this.studioDisposables.clear();
				this.cancelSource?.cancel();
			}
		}));
		this.studioDisposables.add(input.webview.onMessage(event => {
			this.handleWebviewMessage(event.message);
		}));
		input.webview.setHtml(renderSwarmStudioHtml({ nonce: createSwarmNonce(), state: this.buildState() }));
	}

	newSwarm(): void {
		if (this.busy) {
			this.setNotice('error', this.t('Wait for the Current Swarm Run to Finish First.', 'Önce Devam Eden Sürü Çalıştırmasının Bitmesini Bekleyin.'));
			return;
		}
		this.plan = undefined;
		this.notice = undefined;
		this.openStudio();
		this.pushState();
	}

	async startSubagentFlow(goal: string): Promise<void> {
		const trimmed = goal.trim();
		if (!trimmed) {
			return;
		}
		if (this.busy) {
			this.setNotice('error', this.t('Wait for the Current Swarm Run to Finish First.', 'Önce Devam Eden Sürü Çalıştırmasının Bitmesini Bekleyin.'));
			return;
		}
		const config = normalizeSwarmRuntimeConfig({ ...this.activeConfig, mode: 'subagent' });
		this.activeConfig = config;
		const summary = await this.getWorkspaceSummary();
		const plan = this.engine.createPlanFromGoal(trimmed, 'subagent', config, summary, this.brainContext);
		this.plan = plan;
		const worker = plan.workers[0];
		this.notice = {
			kind: 'success',
			text: this.t(
				'Specialist Subagent Planned — {0} | Owned Paths: {1}',
				'Uzman Alt Ajan Planlandı — {0} | Sahiplenilen Yollar: {1}',
				worker ? worker.name : 'Subagent',
				worker ? worker.ownedPaths.join(', ') : ''
			),
		};
		this.openStudio();
		this.pushState({ goal: trimmed, mode: 'subagent' });
	}

	async runSubagentViaCliHarness(goal: string): Promise<void> {
		const trimmed = goal.trim();
		if (!trimmed) {
			return;
		}
		await this.startSubagentFlow(trimmed);
		const worker = this.plan?.workers[0];
		if (!worker || this.busy) {
			return;
		}
		this.backend = 'cli-harness';
		await this.spawnCliTerminal(worker.id, this.activeConfig);
	}

	private handleWebviewMessage(raw: unknown): void {
		if (!isRecord(raw) || typeof raw.type !== 'string') {
			return;
		}
		const type = raw.type;
		if (type === 'ready') {
			this.pushState();
			return;
		}
		if (type === 'openStudio') {
			this.openStudio();
			return;
		}
		if (type === 'newSwarm') {
			this.newSwarm();
			return;
		}
		if (type === 'selectBackend') {
			this.backend = parseSwarmBackend(raw.backend, this.backend);
			this.pushState();
			return;
		}
		if (type === 'cancelRun') {
			this.cancelRun();
			return;
		}
		if (type === 'injectBrain') {
			void this.safeRun(() => this.injectBrainContext());
			return;
		}
		if (type === 'loadPreset') {
			const presetId = typeof raw.presetId === 'string' ? raw.presetId : '';
			const config = this.mergeWebviewConfig(raw.config);
			void this.safeRun(() => this.loadPreset(presetId, config));
			return;
		}
		if (type === 'createPlan') {
			const goal = typeof raw.goal === 'string' ? raw.goal : '';
			const config = this.mergeWebviewConfig(raw.config);
			const mode: OCodeAgentMode = isOCodeAgentMode(raw.mode) ? raw.mode : config.mode;
			void this.safeRun(() => this.createPlan(goal, mode, { ...config, mode }));
			return;
		}
		if (type === 'runAll') {
			const backend = parseSwarmBackend(raw.backend, this.backend);
			const apiKey = readEphemeralApiKey(raw.apiKey);
			const config = this.mergeWebviewConfig(raw.config);
			void this.safeRun(() => this.runAll(backend, apiKey, config));
			return;
		}
		if (type === 'runWorker') {
			const workerId = typeof raw.workerId === 'string' ? raw.workerId : '';
			const backend = parseSwarmBackend(raw.backend, this.backend);
			const apiKey = readEphemeralApiKey(raw.apiKey);
			const config = this.mergeWebviewConfig(raw.config);
			void this.safeRun(() => this.runWorker(workerId, backend, apiKey, config));
			return;
		}
		if (type === 'spawnCliTerminal') {
			const workerId = typeof raw.workerId === 'string' ? raw.workerId : '';
			const config = this.mergeWebviewConfig(raw.config);
			void this.safeRun(() => this.spawnCliTerminal(workerId, config));
			return;
		}
		if (type === 'postBoard') {
			const author = typeof raw.author === 'string' ? raw.author : 'operator';
			const body = typeof raw.body === 'string' ? raw.body : '';
			void this.safeRun(() => this.postBoard(author, body));
		}
	}

	private async loadPreset(presetId: string, config: ISwarmRuntimeConfig): Promise<void> {
		if (this.busy) {
			this.setNotice('error', this.t('Wait for the Current Swarm Run to Finish First.', 'Önce Devam Eden Sürü Çalıştırmasının Bitmesini Bekleyin.'));
			return;
		}
		const preset = getSwarmPreset(presetId);
		if (!preset) {
			this.setNotice('error', this.t('Unknown Swarm Preset: {0}', 'Bilinmeyen Sürü Şablonu: {0}', presetId));
			return;
		}
		this.activeConfig = normalizeSwarmRuntimeConfig({ ...config, mode: preset.mode, effort: preset.effort });
		const summary = await this.getWorkspaceSummary();
		const plan = this.engine.createPlanFromPreset(preset, this.activeConfig, summary, this.brainContext);
		this.plan = plan;
		const stats = getPlanStats(plan);
		const presetName = resolveSwarmUiLocale() === 'tr' ? preset.nameTr : preset.name;
		this.notice = {
			kind: 'success',
			text: this.t(
				'Preset Loaded — {0}: {1} Workers Across {2} Waves.',
				'Şablon Yüklendi — {0}: {2} Dalgada {1} Çalışan.',
				presetName,
				stats.total,
				stats.waves.length
			),
		};
		this.pushState();
	}

	private async createPlan(goal: string, mode: OCodeAgentMode, config: ISwarmRuntimeConfig): Promise<void> {
		if (this.busy) {
			this.setNotice('error', this.t('Wait for the Current Swarm Run to Finish First.', 'Önce Devam Eden Sürü Çalıştırmasının Bitmesini Bekleyin.'));
			return;
		}
		const trimmedGoal = goal.trim();
		if (!trimmedGoal) {
			this.setNotice('error', this.t('Enter a Goal Prompt Before Building a Plan.', 'Plan Oluşturmadan Önce Bir Hedef İstemi Girin.'));
			return;
		}
		this.activeConfig = { ...config, mode };
		const summary = await this.getWorkspaceSummary();
		const plan = this.engine.createPlanFromGoal(trimmedGoal, mode, this.activeConfig, summary, this.brainContext);
		this.plan = plan;
		const conflicts = findPlanConflicts(plan);
		const stats = getPlanStats(plan);
		if (conflicts.length > 0) {
			this.notice = {
				kind: 'error',
				text: this.t(
					'Plan Created With {0} File Ownership Conflicts. Resolve Overlaps Before Running.',
					'Plan {0} Dosya Sahipliği Çakışmasıyla Oluşturuldu. Çalıştırmadan Önce Çakışmaları Giderin.',
					conflicts.length
				),
			};
		} else {
			this.notice = {
				kind: 'success',
				text: this.t(
					'Plan Created — {0} Workers Across {1} Waves. File Ownership Is Conflict-Free.',
					'Plan Oluşturuldu — {1} Dalgada {0} Çalışan. Dosya Sahipliği Çakışmasız.',
					stats.total,
					stats.waves.length
				),
			};
		}
		this.pushState();
	}

	private async runAll(backend: SwarmExecutionBackend, apiKey: string, config: ISwarmRuntimeConfig): Promise<void> {
		if (this.busy) {
			this.setNotice('error', this.t('Wait for the Current Swarm Run to Finish First.', 'Önce Devam Eden Sürü Çalıştırmasının Bitmesini Bekleyin.'));
			return;
		}
		this.activeConfig = config;
		this.backend = backend;
		const plan = this.plan;
		if (!plan) {
			this.setNotice('error', this.t('Build a Plan Before Running the Swarm.', 'Sürüyü Çalıştırmadan Önce Bir Plan Oluşturun.'));
			return;
		}
		const hasRunnable = plan.workers.some(worker => worker.state === 'queued' || worker.state === 'idle' || worker.state === 'working');
		if (!hasRunnable && plan.workers.length > 0) {
			for (const worker of plan.workers) {
				worker.state = 'queued';
				worker.output = undefined;
				worker.error = undefined;
				worker.startedAt = undefined;
				worker.finishedAt = undefined;
			}
			plan.status = 'draft';
			this.engine.postMessage(plan, {
				author: 'orchestrator',
				kind: 'system',
				body: this.t('Swarm Restart Requested — All Workers Re-Queued.', 'Sürü Yeniden Başlatma İsteği — Tüm Çalışanlar Yeniden Sıraya Alındı.'),
			});
		}
		let executor: ISwarmExecutor;
		try {
			executor = this.createExecutor(backend, apiKey);
		} catch (error) {
			this.setNotice('error', error instanceof Error ? error.message : String(error));
			return;
		}
		this.notice = undefined;
		const tokenSource = new CancellationTokenSource();
		this.cancelSource?.dispose();
		this.cancelSource = tokenSource;
		this.busy = true;
		this.running = true;
		this.pushState();
		try {
			const executeOptions: ISwarmExecuteOptions = { maxParallelWorkers: config.maxParallelWorkers, token: tokenSource.token };
			const result = await this.engine.executePlan(plan, executor, executeOptions);
			const stats = getPlanStats(plan);
			if (result.status === 'completed') {
				this.notice = {
					kind: 'success',
					text: this.t(
						'Swarm Completed — {0}/{1} Workers Finished.',
						'Sürü Tamamlandı — {1} Çalışandan {0} Tanesi Bitti.',
						result.completedWorkers,
						plan.workers.length
					),
				};
			} else {
				this.notice = {
					kind: 'error',
					text: this.t(
						'Swarm Stopped — {0} Completed, {1} Failed, {2} Queued. Retry Failed Workers or Resume the Plan.',
						'Sürü Durduruldu — {0} Tamamlandı, {1} Başarısız, {2} Sırada. Başarısız Çalışanları Yeniden Deneyin veya Planı Sürdürün.',
						stats.completed,
						stats.failed,
						stats.queued
					),
				};
			}
		} finally {
			this.busy = false;
			this.running = false;
			if (this.cancelSource === tokenSource) {
				this.cancelSource = undefined;
			}
			tokenSource.dispose();
			this.pushState();
		}
	}

	private async runWorker(workerId: string, backend: SwarmExecutionBackend, apiKey: string, config: ISwarmRuntimeConfig): Promise<void> {
		if (this.busy) {
			this.setNotice('error', this.t('Wait for the Current Swarm Run to Finish First.', 'Önce Devam Eden Sürü Çalıştırmasının Bitmesini Bekleyin.'));
			return;
		}
		this.activeConfig = config;
		this.backend = backend;
		const plan = this.plan;
		if (!plan) {
			this.setNotice('error', this.t('Build a Plan Before Running a Worker.', 'Bir Çalışanı Çalıştırmadan Önce Plan Oluşturun.'));
			return;
		}
		const worker = plan.workers.find(candidate => candidate.id === workerId);
		if (!worker) {
			this.setNotice('error', this.t('Unknown Swarm Worker: {0}', 'Bilinmeyen Sürü Çalışanı: {0}', workerId));
			return;
		}
		let executor: ISwarmExecutor;
		try {
			executor = this.createExecutor(backend, apiKey);
		} catch (error) {
			this.setNotice('error', error instanceof Error ? error.message : String(error));
			return;
		}
		this.notice = undefined;
		const tokenSource = new CancellationTokenSource();
		this.cancelSource?.dispose();
		this.cancelSource = tokenSource;
		this.busy = true;
		this.running = true;
		this.pushState();
		try {
			const executeOptions: ISwarmExecuteOptions = { maxParallelWorkers: config.maxParallelWorkers, token: tokenSource.token };
			await this.engine.retryWorker(plan, workerId, executor, executeOptions);
			if (worker.state === 'completed') {
				this.notice = { kind: 'success', text: this.t('Worker Completed — {0}.', 'Çalışan Tamamlandı — {0}.', worker.name) };
			} else if (worker.state === 'failed') {
				this.notice = { kind: 'error', text: this.t('Worker Failed — {0}: {1}', 'Çalışan Başarısız — {0}: {1}', worker.name, worker.error ?? 'Unknown Error') };
			} else if (worker.state === 'cancelled') {
				this.notice = { kind: 'info', text: this.t('Worker Cancelled — {0}.', 'Çalışan İptal Edildi — {0}.', worker.name) };
			}
		} finally {
			this.busy = false;
			this.running = false;
			if (this.cancelSource === tokenSource) {
				this.cancelSource = undefined;
			}
			tokenSource.dispose();
			this.pushState();
		}
	}

	private cancelRun(): void {
		if (!this.running) {
			return;
		}
		this.cancelSource?.cancel();
		this.notice = { kind: 'info', text: this.t('Cancelling Swarm Run...', 'Sürü Çalıştırması İptal Ediliyor...') };
		this.pushState();
	}

	private createExecutor(backend: SwarmExecutionBackend, apiKey: string): ISwarmExecutor {
		switch (backend) {
			case 'gateway': {
				const trimmedKey = apiKey.trim();
				if (!trimmedKey) {
					throw new Error(this.t('An Ephemeral Session API Key Is Required for AI Gateway Mode.', 'Yapay Zeka Ağ Geçidi Kipi İçin Geçici Oturum API Anahtarı Gerekli.'));
				}
				return createSwarmGatewayExecutor({
					apiBaseUrl: this.activeConfig.apiBaseUrl,
					apiKey: trimmedKey,
					fetchFn: this.createRequestServiceFetch(),
				});
			}
			case 'cli-harness':
				return this.createTerminalHarnessExecutor();
			case 'local':
			default:
				return createSwarmLocalExecutor(this.workspaceSummary);
		}
	}

	private createRequestServiceFetch(): ISwarmGatewayFetch {
		return async (url: string, init: ISwarmGatewayFetchInit) => {
			const cancellationSource = new CancellationTokenSource();
			const abortListener = () => cancellationSource.cancel();
			if (init.signal) {
				if (init.signal.aborted) {
					cancellationSource.cancel();
				} else {
					init.signal.addEventListener('abort', abortListener, { once: true });
				}
			}
			try {
				const response = await this.requestService.request({
					type: 'POST',
					url,
					headers: init.headers,
					data: init.body,
					disableCache: true,
					logUrl: false,
					callSite: NO_FETCH_TELEMETRY,
					timeout: 120000,
				}, cancellationSource.token);
				const body = (await asText(response)) ?? '';
				const status = response.res.statusCode ?? 0;
				return {
					ok: status >= 200 && status < 300,
					status,
					text: async () => body,
				};
			} finally {
				if (init.signal) {
					init.signal.removeEventListener('abort', abortListener);
				}
				cancellationSource.dispose();
			}
		};
	}

	private createTerminalHarnessExecutor(): ISwarmExecutor {
		const windows = isWindows;
		const template = this.activeConfig.cliHarnessCommand;
		const cwd = this.workspaceService.getWorkspace().folders[0]?.uri.fsPath;
		return async (request: ISwarmExecutorRequest) => {
			if (request.token.isCancellationRequested) {
				throw new SwarmCancelledError();
			}
			const command = buildCliHarnessCommand(template, { ...request, prompt: truncateHarnessPrompt(request.prompt) }, windows);
			const instance: ITerminalInstance = await this.terminalService.createTerminal({
				config: { name: `O Code - ${request.worker.name}`, cwd, isFeatureTerminal: true },
			});
			try {
				await this.terminalService.revealTerminal(instance, false);
			} catch {
				// Revealing is best-effort; the terminal still receives the command.
			}
			let output = '';
			let resolveExit: (code: number | undefined) => void = () => { };
			const exitPromise = new Promise<number | undefined>(resolve => { resolveExit = resolve; });
			const dataListener = instance.onData(data => {
				if (output.length < 200000) {
					output += data;
				}
			});
			const exitListener = instance.onExit(code => {
				resolveExit(typeof code === 'number' ? code : undefined);
			});
			const cancelListener = request.token.onCancellationRequested(() => {
				void instance.sendText('\x03', false);
			});
			try {
				await instance.sendText(command, true);
				const exitCode = await exitPromise;
				const cleanOutput = stripAnsiEscapes(output).trim();
				if (exitCode !== 0) {
					return { output: cleanOutput, success: false, error: `CLI Harness Exited With Code ${exitCode ?? 'Unknown'}.` };
				}
				return { output: cleanOutput, success: true };
			} finally {
				dataListener.dispose();
				exitListener.dispose();
				cancelListener.dispose();
			}
		};
	}

	private async spawnCliTerminal(workerId: string, config: ISwarmRuntimeConfig): Promise<void> {
		const plan = this.plan;
		if (!plan) {
			this.setNotice('error', this.t('Build a Plan Before Spawning a CLI Terminal.', 'CLI Terminali Açmadan Önce Bir Plan Oluşturun.'));
			return;
		}
		const worker = plan.workers.find(candidate => candidate.id === workerId);
		if (!worker) {
			this.setNotice('error', this.t('Unknown Swarm Worker: {0}', 'Bilinmeyen Sürü Çalışanı: {0}', workerId));
			return;
		}
		const windows = isWindows;
		const cwd = this.workspaceService.getWorkspace().folders[0]?.uri.fsPath;
		const prompt = truncateHarnessPrompt(buildSwarmWorkerPrompt(plan, worker, this.engine.formatBoardContext(plan, worker.id)));
		const request: ISwarmExecutorRequest = {
			plan,
			worker,
			prompt,
			boardContext: '',
			model: worker.model,
			effort: worker.effort,
			token: SWARM_NEVER_CANCELLED,
		};
		const command = buildCliHarnessCommand(config.cliHarnessCommand, request, windows);
		const instance = await this.terminalService.createAndFocusTerminal({
			config: { name: `O Code - ${worker.name}`, cwd, isFeatureTerminal: true },
		});
		await instance.sendText(command, true);
		this.backend = 'cli-harness';
		this.setNotice('info', this.t('CLI Harness Terminal Spawned for {0}.', '{0} İçin CLI Aracı Terminali Açıldı.', worker.name));
	}

	private async collectBrainContext(): Promise<string | undefined> {
		try {
			const commandResult = await this.commandService.executeCommand<unknown>('ocode.brain.getContextPack');
			const extracted = extractBrainContextResult(commandResult);
			if (extracted) {
				return extracted;
			}
		} catch {
			// Second Brain command is optional; fall through to local .o-code/second-brain storage.
		}
		const folder = this.workspaceService.getWorkspace().folders[0];
		if (!folder) {
			return undefined;
		}
		const brainDirectory = URI.joinPath(folder.uri, '.o-code', 'second-brain');
		try {
			const stat = await this.fileService.resolve(brainDirectory, { resolveMetadata: false, maxChildren: 24 });
			const children = (stat.children ?? []).filter(child => child.isFile && /\.(md|markdown|txt|json)$/i.test(child.name)).slice(0, 6);
			if (children.length === 0) {
				return undefined;
			}
			const parts: string[] = [];
			let totalLength = 0;
			for (const child of children) {
				if (totalLength > 20000) {
					break;
				}
				try {
					const content = await this.fileService.readFile(child.resource);
					const text = content.value.toString().trim();
					if (text.length > 0) {
						const part = `## ${child.name}\n${text.slice(0, 6000)}`;
						parts.push(part);
						totalLength += part.length;
					}
				} catch {
					// Skip unreadable brain files.
				}
			}
			return parts.length > 0 ? parts.join('\n\n').slice(0, 20000) : undefined;
		} catch {
			return undefined;
		}
	}

	private async injectBrainContext(): Promise<void> {
		if (this.busy) {
			return;
		}
		const context = await this.collectBrainContext();
		if (!context) {
			this.setNotice('error', this.t('No Second Brain Context Found. Index the Second Brain or Run the O Code Brain Command First.', 'İkinci Beyin Bağlamı Bulunamadı. Önce İkinci Beyni Dizine Alın veya O Code Beyin Komutunu Çalıştırın.'));
			return;
		}
		this.brainContext = context;
		this.notice = {
			kind: 'success',
			text: this.t(
				'Second Brain Context Injected ({0} Chars). It Will Be Added to Plans.',
				'İkinci Beyin Bağlamı Eklendi ({0} Karakter). Planlara Dahil Edilecek.',
				context.length
			),
		};
		if (this.plan && this.plan.status !== 'running') {
			this.plan.injectedBrainContext = context;
			this.engine.postMessage(this.plan, {
				author: 'orchestrator',
				kind: 'system',
				body: this.t(
					'Second Brain Context Injected ({0} Chars) | Strict Zero Data Retention',
					'İkinci Beyin Bağlamı Eklendi ({0} Karakter) | Katı Sıfır Veri Saklama',
					context.length
				),
			});
		}
		this.pushState();
	}

	private async postBoard(author: string, body: string): Promise<void> {
		const plan = this.plan;
		if (!plan) {
			this.setNotice('error', this.t('Build a Plan Before Posting to the Shared Board.', 'Ortak Panoya Yazmadan Önce Bir Plan Oluşturun.'));
			return;
		}
		const trimmedBody = body.trim();
		if (!trimmedBody) {
			return;
		}
		const cleanAuthor = author.trim() || 'operator';
		this.engine.postMessage(plan, {
			author: cleanAuthor,
			kind: cleanAuthor === 'operator' ? 'brief' : 'progress',
			body: trimmedBody,
		});
		this.pushState();
	}
}

// ============================================================================
// Commands (F1 / Command Palette, category: O Code)
// ============================================================================

function getActiveSwarmContribution(accessor: ServicesAccessor): OCodeSwarmContribution | undefined {
	if (activeSwarmContribution) {
		return activeSwarmContribution;
	}
	accessor.get(INotificationService).warn(pickSwarmLocalizedText(
		localize('ocodeSwarm.notReady', 'O Code Swarm Is Still Starting. Try Again in a Moment.'),
		localize('ocodeSwarm.notReady.tr', 'O Code Sürü Hâlâ Başlatılıyor. Biraz Sonra Tekrar Deneyin.')
	));
	return undefined;
}

async function promptSwarmGoal(accessor: ServicesAccessor): Promise<string | undefined> {
	const quickInputService = accessor.get(IQuickInputService);
	const goal = await quickInputService.input({
		title: pickSwarmLocalizedText(
			localize('ocodeSwarm.goalInput.title', 'O Code Swarm — Enter Goal'),
			localize('ocodeSwarm.goalInput.title.tr', 'O Code Sürü — Hedef Girin')
		),
		placeHolder: pickSwarmLocalizedText(
			localize('ocodeSwarm.goalInput.placeholder', 'Describe the objective for the Specialist Subagent...'),
			localize('ocodeSwarm.goalInput.placeholder.tr', 'Uzman Alt Ajan için hedefi açıklayın...')
		),
		prompt: pickSwarmLocalizedText(
			localize('ocodeSwarm.goalInput.prompt', 'Strict Zero Data Retention Applies. Goal prompts stay in memory and are never persisted.'),
			localize('ocodeSwarm.goalInput.prompt.tr', 'Katı Sıfır Veri Saklama Geçerlidir. Hedef istemleri bellekte kalır ve asla kaydedilmez.')
		),
	});
	const trimmed = goal?.trim();
	return trimmed ? trimmed : undefined;
}

function parseSwarmCommandPrompt(args: unknown): string | undefined {
	if (typeof args === 'string') {
		const trimmed = args.trim();
		return trimmed ? trimmed : undefined;
	}
	if (args && typeof args === 'object' && typeof (args as { prompt?: unknown }).prompt === 'string') {
		const trimmed = (args as { prompt: string }).prompt.trim();
		return trimmed ? trimmed : undefined;
	}
	return undefined;
}

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_SWARM_COMMAND_OPEN_STUDIO,
			title: pickSwarmLocalized(
				localize2('ocodeSwarm.openStudio.title', 'Open Orchestrator-Subagent-Swarm Studio'),
				localize2('ocodeSwarm.openStudio.title.tr', 'Orkestratör-Alt Ajan-Sürü Stüdyosunu Aç')
			),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor, args?: unknown): Promise<void> {
		const contribution = getActiveSwarmContribution(accessor);
		if (!contribution) {
			return;
		}
		contribution.openStudio();
		const prompt = parseSwarmCommandPrompt(args);
		if (prompt) {
			await contribution.startSubagentFlow(prompt);
		}
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_SWARM_COMMAND_NEW_SWARM,
			title: pickSwarmLocalized(
				localize2('ocodeSwarm.newSwarm.title', 'Launch New Swarm Session'),
				localize2('ocodeSwarm.newSwarm.title.tr', 'Yeni Sürü Oturumu Başlat')
			),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	run(accessor: ServicesAccessor): void {
		getActiveSwarmContribution(accessor)?.newSwarm();
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_SWARM_COMMAND_SPAWN_SUBAGENT,
			title: pickSwarmLocalized(
				localize2('ocodeSwarm.spawnSubagent.title', 'Spawn Specialist Subagent'),
				localize2('ocodeSwarm.spawnSubagent.title.tr', 'Uzman Alt Ajan Başlat')
			),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor, args?: unknown): Promise<void> {
		const contribution = getActiveSwarmContribution(accessor);
		if (!contribution) {
			return;
		}
		const goal = parseSwarmCommandPrompt(args) ?? await promptSwarmGoal(accessor);
		if (goal) {
			await contribution.startSubagentFlow(goal);
		}
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_SWARM_COMMAND_RUN_VIA_TERMINAL_HARNESS,
			title: pickSwarmLocalized(
				localize2('ocodeSwarm.runViaTerminalHarness.title', 'Run Subagent via CLI Harness'),
				localize2('ocodeSwarm.runViaTerminalHarness.title.tr', 'Alt Ajanı CLI Aracı ile Çalıştır')
			),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor, args?: unknown): Promise<void> {
		const contribution = getActiveSwarmContribution(accessor);
		if (!contribution) {
			return;
		}
		const goal = parseSwarmCommandPrompt(args) ?? await promptSwarmGoal(accessor);
		if (goal) {
			await contribution.runSubagentViaCliHarness(goal);
		}
	}
});

registerWorkbenchContribution2(OCodeSwarmContribution.ID, OCodeSwarmContribution, WorkbenchPhase.AfterRestored);
