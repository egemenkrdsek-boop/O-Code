/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code Swarm Studio and sidebar webview HTML builders.
 *
 * 100% self-contained: zero external CDN scripts, fonts, or stylesheets.
 * Strict CSP (`default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-...'`).
 * Palette: pitch black (#000000), obsidian cards (#0A0A0A / #111111 / #161616), crisp borders
 * (#1F1F1F / #2A2A2A), white text (#FFFFFF / #E5E5E5), crimson accents (#FF0000 / #D90000).
 */

import { language } from '../../../../base/common/platform.js';
import {
	resolveSwarmLocale,
	type ISwarmPlan,
	type ISwarmPreset,
	type ISwarmRuntimeConfig,
	type ISwarmWorkerConflict,
	type OCodeAgentMode,
	type SwarmBoardMessageKind,
	type SwarmExecutionBackend,
	type SwarmLocale,
	type SwarmWorkerState,
} from '../../../../platform/ocode/common/ocodeSwarmTypes.js';

export interface ISwarmStudioNotice {
	readonly kind: 'info' | 'success' | 'error';
	readonly text: string;
}

export interface ISwarmStudioWorkspaceInfo {
	readonly rootName: string;
	readonly fileCount: number;
	readonly folders: readonly string[];
}

export interface ISwarmStudioState {
	readonly locale: SwarmLocale;
	readonly plan?: ISwarmPlan;
	readonly presets: readonly ISwarmPreset[];
	readonly config: ISwarmRuntimeConfig;
	readonly workspace: ISwarmStudioWorkspaceInfo;
	readonly backend: SwarmExecutionBackend;
	readonly busy: boolean;
	readonly running: boolean;
	readonly activeWave: number | undefined;
	readonly conflicts: readonly ISwarmWorkerConflict[];
	readonly brainContextLength: number;
	readonly notice?: ISwarmStudioNotice;
}

export interface ISwarmStudioHtmlOptions {
	readonly nonce: string;
	readonly state: ISwarmStudioState;
}

export type SwarmWebviewToHostMessage =
	| { readonly type: 'ready' }
	| { readonly type: 'openStudio' }
	| { readonly type: 'newSwarm' }
	| { readonly type: 'loadPreset'; readonly presetId: string; readonly config?: Partial<ISwarmRuntimeConfig> }
	| { readonly type: 'createPlan'; readonly goal: string; readonly mode: OCodeAgentMode; readonly config?: Partial<ISwarmRuntimeConfig> }
	| { readonly type: 'runAll'; readonly backend: SwarmExecutionBackend; readonly apiKey?: string; readonly config?: Partial<ISwarmRuntimeConfig> }
	| { readonly type: 'runWorker'; readonly workerId: string; readonly backend: SwarmExecutionBackend; readonly apiKey?: string; readonly config?: Partial<ISwarmRuntimeConfig> }
	| { readonly type: 'cancelRun' }
	| { readonly type: 'spawnCliTerminal'; readonly workerId: string; readonly config?: Partial<ISwarmRuntimeConfig> }
	| { readonly type: 'injectBrain' }
	| { readonly type: 'postBoard'; readonly author?: string; readonly body: string }
	| { readonly type: 'selectBackend'; readonly backend: SwarmExecutionBackend };

/** Resolves the current UI locale directly from the host display language. */
export function resolveSwarmUiLocale(): SwarmLocale {
	return resolveSwarmLocale(language);
}

export function createSwarmNonce(): string {
	const cryptoApi = typeof crypto !== 'undefined' ? crypto : undefined;
	const raw = cryptoApi && typeof cryptoApi.randomUUID === 'function'
		? cryptoApi.randomUUID()
		: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
	return `swarm-${raw}`;
}

export interface ISwarmStudioStrings {
	readonly studioTitle: string;
	readonly sidebarTitle: string;
	readonly zeroDataRetention: string;
	readonly orchestrator: string;
	readonly subagent: string;
	readonly swarm: string;
	readonly localPlanner: string;
	readonly aiGateway: string;
	readonly cliHarness: string;
	readonly presets: string;
	readonly goalPrompt: string;
	readonly goalPlaceholder: string;
	readonly ephemeralApiKey: string;
	readonly apiKeyPlaceholder: string;
	readonly injectBrain: string;
	readonly brainInjected: string;
	readonly buildPlan: string;
	readonly runSwarm: string;
	readonly cancelRun: string;
	readonly swarmConfiguration: string;
	readonly orchestratorModel: string;
	readonly subagentModel: string;
	readonly reasoningEffort: string;
	readonly effortLow: string;
	readonly effortMedium: string;
	readonly effortHigh: string;
	readonly effortMax: string;
	readonly maxParallelWorkers: string;
	readonly apiBaseUrl: string;
	readonly waveTimeline: string;
	readonly specialistWorkers: string;
	readonly waveLabel: string;
	readonly completeProgress: string;
	readonly ownedPaths: string;
	readonly directive: string;
	readonly output: string;
	readonly runWorker: string;
	readonly retryWorker: string;
	readonly rerunWorker: string;
	readonly cancel: string;
	readonly spawnCliTerminal: string;
	readonly sharedMessageBoard: string;
	readonly messages: string;
	readonly postToBoardPlaceholder: string;
	readonly send: string;
	readonly lockMatrixTitle: string;
	readonly locked: string;
	readonly reserved: string;
	readonly released: string;
	readonly conflictDetected: string;
	readonly clean: string;
	readonly conflict: string;
	readonly workspaceSummary: string;
	readonly filesIndexed: string;
	readonly strictZdrFooter: string;
	readonly noActivePlan: string;
	readonly noActivePlanHint: string;
	readonly openSwarmStudio: string;
	readonly launchNewSwarm: string;
	readonly viewFullStudio: string;
	readonly charsLabel: string;
	readonly settings: string;
	readonly close: string;
	readonly noMessages: string;
	readonly noWorkers: string;
	readonly allPathsClean: string;
	readonly activeWaveLabel: string;
	readonly boardComposerHint: string;
	readonly gatewayKeyHint: string;
	readonly localHint: string;
	readonly cliHint: string;
	readonly backendsLabel: string;
	readonly modeLabel: string;
	readonly workerFailed: string;
	readonly recentBoard: string;
	readonly emptyGoalHint: string;
	readonly planPreviewHint: string;
}

const SWARM_STRINGS_EN: ISwarmStudioStrings = {
	studioTitle: 'O Code Swarm Studio',
	sidebarTitle: 'O Code Swarm',
	zeroDataRetention: 'Zero Data Retention',
	orchestrator: 'Orchestrator',
	subagent: 'Subagent',
	swarm: 'Swarm',
	localPlanner: 'Local Planner',
	aiGateway: 'AI Gateway',
	cliHarness: 'CLI Harness',
	presets: 'Presets',
	goalPrompt: 'Goal Prompt',
	goalPlaceholder: 'Describe the objective for the Orchestrator, Subagent, or Swarm...',
	ephemeralApiKey: 'Ephemeral Session API Key',
	apiKeyPlaceholder: 'Optional for Local Planner — Never Stored to Disk',
	injectBrain: 'Inject Second Brain Context',
	brainInjected: 'Second Brain Context: {0} Chars',
	buildPlan: 'Build Plan',
	runSwarm: 'Run Swarm',
	cancelRun: 'Cancel Run',
	swarmConfiguration: 'Swarm Configuration',
	orchestratorModel: 'Orchestrator Model',
	subagentModel: 'Subagent Model',
	reasoningEffort: 'Reasoning Effort',
	effortLow: 'Low',
	effortMedium: 'Medium',
	effortHigh: 'High',
	effortMax: 'Max',
	maxParallelWorkers: 'Max Parallel Workers',
	apiBaseUrl: 'AI Base URL',
	waveTimeline: 'Wave Timeline',
	specialistWorkers: 'Specialist Workers',
	waveLabel: 'Wave {0}',
	completeProgress: '{0}/{1} Complete',
	ownedPaths: 'Owned Paths',
	directive: 'Directive',
	output: 'Output',
	runWorker: 'Run Worker',
	retryWorker: 'Retry Worker',
	rerunWorker: 'Re-run Worker',
	cancel: 'Cancel',
	spawnCliTerminal: 'Spawn CLI Terminal',
	sharedMessageBoard: 'Shared Message Board',
	messages: 'Messages',
	postToBoardPlaceholder: 'Post to Board (Mention @worker — Use @all for Broadcast)',
	send: 'Send',
	lockMatrixTitle: 'File Ownership Lock Matrix',
	locked: 'Locked',
	reserved: 'Reserved',
	released: 'Released',
	conflictDetected: 'File Ownership Conflict Detected',
	clean: 'Clean',
	conflict: 'Conflict',
	workspaceSummary: 'Workspace: {0} | {1} Files Indexed',
	filesIndexed: 'Files Indexed',
	strictZdrFooter: 'Strict Zero Data Retention | X-OCode-ZDR | DNT: 1 | Sec-GPC: 1 | Telemetry Off | Ephemeral Key Only',
	noActivePlan: 'No Active Swarm Plan',
	noActivePlanHint: 'Choose a preset or enter a goal to decompose work into waves with conflict-free file ownership.',
	openSwarmStudio: 'Open Swarm Studio',
	launchNewSwarm: 'Launch New Swarm',
	viewFullStudio: 'View Full Studio',
	charsLabel: 'Chars',
	settings: 'Settings',
	close: 'Close',
	noMessages: 'No Board Messages Yet.',
	noWorkers: 'No Workers Planned Yet.',
	allPathsClean: 'All File Ownership Paths Are Clean and Conflict-Free.',
	activeWaveLabel: 'Active Wave: {0}',
	boardComposerHint: 'Use @worker mentions for direct handoffs and @all for broadcast.',
	gatewayKeyHint: 'AI Gateway requires an Ephemeral Session API Key. It stays in memory and is never saved to settings or disk.',
	localHint: 'Local Planner inspects indexed workspace files offline with zero API key and zero network calls.',
	cliHint: 'CLI Harness launches claude -p in an O Code terminal with your configured model and reasoning effort.',
	backendsLabel: 'Execution Backend',
	modeLabel: 'Agent Mode',
	workerFailed: 'Worker Failed',
	recentBoard: 'Recent Board Activity',
	emptyGoalHint: 'Enter a Goal Prompt Before Building a Plan.',
	planPreviewHint: 'Plan Preview',
};

const SWARM_STRINGS_TR: ISwarmStudioStrings = {
	studioTitle: 'O Code Sürü Stüdyosu',
	sidebarTitle: 'O Code Sürü',
	zeroDataRetention: 'Sıfır Veri Saklama',
	orchestrator: 'Orkestratör',
	subagent: 'Alt Ajan',
	swarm: 'Sürü',
	localPlanner: 'Yerel Planlayıcı',
	aiGateway: 'Yapay Zeka Ağ Geçidi',
	cliHarness: 'CLI Aracı',
	presets: 'Hazır Şablonlar',
	goalPrompt: 'Hedef İstemi',
	goalPlaceholder: 'Orkestratör, Alt Ajan veya Sürü için hedefi açıklayın...',
	ephemeralApiKey: 'Geçici Oturum API Anahtarı',
	apiKeyPlaceholder: 'Yerel Planlayıcı için isteğe bağlı — Diske asla yazılmaz',
	injectBrain: 'İkinci Beyin Bağlamını Ekle',
	brainInjected: 'İkinci Beyin Bağlamı: {0} Karakter',
	buildPlan: 'Plan Oluştur',
	runSwarm: 'Sürüyü Çalıştır',
	cancelRun: 'Çalıştırmayı İptal Et',
	swarmConfiguration: 'Sürü Yapılandırması',
	orchestratorModel: 'Orkestratör Modeli',
	subagentModel: 'Alt Ajan Modeli',
	reasoningEffort: 'Akıl Yürütme Düzeyi',
	effortLow: 'Düşük',
	effortMedium: 'Orta',
	effortHigh: 'Yüksek',
	effortMax: 'Maksimum',
	maxParallelWorkers: 'En Fazla Paralel Çalışan',
	apiBaseUrl: 'Yapay Zeka Ana URL Adresi',
	waveTimeline: 'Dalga Zaman Çizelgesi',
	specialistWorkers: 'Uzman Çalışanlar',
	waveLabel: 'Dalga {0}',
	completeProgress: '{0}/{1} Tamamlandı',
	ownedPaths: 'Sahiplenilen Yollar',
	directive: 'Yönerge',
	output: 'Çıktı',
	runWorker: 'Çalışanı Çalıştır',
	retryWorker: 'Çalışanı Yeniden Dene',
	rerunWorker: 'Çalışanı Yeniden Çalıştır',
	cancel: 'İptal Et',
	spawnCliTerminal: 'CLI Terminali Aç',
	sharedMessageBoard: 'Ortak Mesaj Panosu',
	messages: 'Mesajlar',
	postToBoardPlaceholder: 'Panoya Yaz (@çalışan bahset veya @all ile herkese duyur)',
	send: 'Gönder',
	lockMatrixTitle: 'Dosya Sahiplik Kilidi Matrisi',
	locked: 'Kilitli',
	reserved: 'Ayrıldı',
	released: 'Serbest Bırakıldı',
	conflictDetected: 'Dosya Sahiplik Çakışması Algılandı',
	clean: 'Temiz',
	conflict: 'Çakışma',
	workspaceSummary: 'Çalışma Alanı: {0} | {1} Dosya Dizine Alındı',
	filesIndexed: 'Dosya Dizine Alındı',
	strictZdrFooter: 'Katı Sıfır Veri Saklama | X-OCode-ZDR | DNT: 1 | Sec-GPC: 1 | Telemetri Kapalı | Yalnızca Geçici Anahtar',
	noActivePlan: 'Etkin Sürü Planı Yok',
	noActivePlanHint: 'Çalışmayı çakışmasız dosya sahipliğiyle dalgalara ayırmak için bir şablon seçin veya hedef girin.',
	openSwarmStudio: 'Sürü Stüdyosunu Aç',
	launchNewSwarm: 'Yeni Sürü Başlat',
	viewFullStudio: 'Tam Stüdyoyu Görüntüle',
	charsLabel: 'Karakter',
	settings: 'Ayarlar',
	close: 'Kapat',
	noMessages: 'Henüz Pano Mesajı Yok.',
	noWorkers: 'Henüz Planlanmış Çalışan Yok.',
	allPathsClean: 'Tüm Dosya Sahiplik Yolları Temiz ve Çakışmasız.',
	activeWaveLabel: 'Etkin Dalga: {0}',
	boardComposerHint: 'Doğrudan devir teslim için @çalışan, herkese duyuru için @all kullanın.',
	gatewayKeyHint: 'Yapay Zeka Ağ Geçidi Geçici Oturum API Anahtarı gerektirir. Anahtar yalnızca bellekte tutulur; ayarlara veya diske asla kaydedilmez.',
	localHint: 'Yerel Planlayıcı dizine alınan çalışma alanı dosyalarını çevrimdışı inceler; API anahtarı ve ağ çağrısı gerektirmez.',
	cliHint: 'CLI Aracı, yapılandırılan model ve akıl yürütme düzeyiyle O Code terminalinde claude -p komutunu başlatır.',
	backendsLabel: 'Çalıştırma Arka Ucu',
	modeLabel: 'Ajan Kipi',
	workerFailed: 'Çalışan Başarısız',
	recentBoard: 'Son Pano Etkinliği',
	emptyGoalHint: 'Plan Oluşturmadan Önce Bir Hedef İstemi Girin.',
	planPreviewHint: 'Plan Önizlemesi',
};

export function getSwarmStudioStrings(locale: SwarmLocale): ISwarmStudioStrings {
	return locale === 'tr' ? SWARM_STRINGS_TR : SWARM_STRINGS_EN;
}

const SWARM_STATE_LABELS: Readonly<Record<SwarmLocale, Readonly<Record<SwarmWorkerState, string>>>> = {
	en: { idle: 'Idle', queued: 'Queued', working: 'Working', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled' },
	tr: { idle: 'Boşta', queued: 'Sırada', working: 'Çalışıyor', completed: 'Tamamlandı', failed: 'Başarısız', cancelled: 'İptal Edildi' },
};

const SWARM_KIND_LABELS: Readonly<Record<SwarmLocale, Readonly<Record<SwarmBoardMessageKind, string>>>> = {
	en: { brief: 'Brief', progress: 'Progress', handoff: 'Handoff', conflict: 'Conflict', result: 'Result', system: 'System' },
	tr: { brief: 'Brifing', progress: 'İlerleme', handoff: 'Devir Teslim', conflict: 'Çakışma', result: 'Sonuç', system: 'Sistem' },
};

const SWARM_ROLE_TR: Readonly<Record<string, string>> = {
	'Coordinator': 'Koordinatör',
	'Swarm Orchestrator': 'Sürü Orkestratörü',
	'Verification Lead': 'Doğrulama Lideri',
	'QA Checklist Auditor': 'Kalite Listesi Denetçisi',
	'Specialist Subagent': 'Uzman Alt Ajan',
	'Architect & Scout': 'Mimar ve Keşifçi',
	'System Architect': 'Sistem Mimarı',
	'Independent QA Verifier': 'Bağımsız Kalite Doğrulayıcı',
	'QA Verifier': 'Kalite Doğrulayıcı',
	'Documentation Specialist': 'Dokümantasyon Uzmanı',
	'Test Specialist': 'Test Uzmanı',
	'Extension Specialist': 'Uzantı Uzmanı',
	'Build and Tooling Specialist': 'Derleme ve Araç Uzmanı',
	'UI Specialist': 'Arayüz Uzmanı',
	'Security Specialist': 'Güvenlik Uzmanı',
	'Backend Specialist': 'Sunucu Uzmanı',
	'Specialist Engineer': 'Uzman Mühendis',
	'Platform Engineer': 'Platform Mühendisi',
	'Platform and Core Services Engineer': 'Platform ve Çekirdek Hizmet Mühendisi',
	'Editor Engineer': 'Düzenleyici Mühendisi',
	'Editor Engine Engineer': 'Düzenleyici Motoru Mühendisi',
	'Workbench Engineer': 'Çalışma Tezgahı Mühendisi',
	'Workbench Feature Engineer': 'Çalışma Tezgahı Özellik Mühendisi',
	'Desktop Engineer': 'Masaüstü Mühendisi',
	'Desktop and Server Engineer': 'Masaüstü ve Sunucu Mühendisi',
	'Extension Engineer': 'Uzantı Mühendisi',
	'Built-In Extension Engineer': 'Yerleşik Uzantı Mühendisi',
	'Build Engineer': 'Derleme Mühendisi',
	'Build and Tooling Engineer': 'Derleme ve Araç Mühendisi',
	'QA Engineer': 'Kalite Mühendisi',
	'Test Engineer': 'Test Mühendisi',
	'Test Infrastructure Engineer': 'Test Altyapı Mühendisi',
	'Technical Writer': 'Teknik Yazar',
	'Documentation Engineer': 'Dokümantasyon Mühendisi',
	'Media Engineer': 'Medya Mühendisi',
	'Resource and Media Engineer': 'Kaynak ve Medya Mühendisi',
	'Core Engineer': 'Çekirdek Mühendis',
	'Core Implementation Engineer': 'Çekirdek Uygulama Mühendisi',
	'Application Engineer': 'Uygulama Mühendisi',
	'Library Engineer': 'Kütüphane Mühendisi',
	'Feature Engineer': 'Özellik Mühendisi',
	'Test Engineering': 'Test Mühendisliği',
	'Asset Engineer': 'Varlık Mühendisi',
	'Scene Engineer': 'Sahne Mühendisi',
	'Scene Systems Engineer': 'Sahne Sistemleri Mühendisi',
	'Composition Engineer': 'Kompozisyon Mühendisi',
	'Motion Graphics Engineer': 'Hareket Grafikleri Mühendisi',
	'3D Modeler': '3B Modelleyici',
	'3D Modeling Specialist': '3B Modelleme Uzmanı',
	'Material Artist': 'Materyal Sanatçısı',
	'Material and Shader Specialist': 'Materyal ve Gölgelendirici Uzmanı',
};

export function localizeSwarmRole(name: string, locale: SwarmLocale): string {
	return locale === 'tr' ? (SWARM_ROLE_TR[name] ?? name) : name;
}

// Shared self-contained stylesheet for Studio and Sidebar views.
const SWARM_STYLES = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #000000; color: #FFFFFF; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Inter', 'Helvetica Neue', Arial, sans-serif; font-size: 13px; line-height: 1.45; }
body { min-height: 100vh; }
::selection { background: #FF0000; color: #FFFFFF; }
button, input, textarea, select { font-family: inherit; font-size: inherit; color: inherit; }
button { cursor: pointer; }
button:disabled { cursor: default; opacity: 0.45; }
.mono { font-family: 'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace; }
::-webkit-scrollbar { width: 9px; height: 9px; }
::-webkit-scrollbar-track { background: #000000; }
::-webkit-scrollbar-thumb { background: #2A2A2A; border-radius: 5px; border: 2px solid #000000; }
::-webkit-scrollbar-thumb:hover { background: #FF0000; }
.shell { display: flex; flex-direction: column; height: 100vh; overflow: hidden; background: #000000; }
.topbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 11px 16px; border-bottom: 1px solid #1F1F1F; background: #000000; flex: 0 0 auto; z-index: 10; }
.brand { display: flex; align-items: center; font-weight: 700; font-size: 14px; letter-spacing: 0.01em; color: #FFFFFF; white-space: nowrap; min-width: 0; }
.zdr-badge { display: inline-flex; align-items: center; padding: 4px 10px; border: 1px solid #2A2A2A; border-radius: 999px; background: rgba(255,0,0,0.14); color: #FFFFFF; font-size: 11px; font-weight: 600; white-space: nowrap; flex: 0 0 auto; }
.spacer { flex: 1 1 auto; min-width: 0; }
.topbar-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.segmented { display: inline-flex; border: 1px solid #1F1F1F; border-radius: 7px; overflow: hidden; background: #0A0A0A; max-width: 100%; }
.segmented button { border: 0; background: transparent; color: #E5E5E5; padding: 5px 10px; font-size: 12px; font-weight: 600; border-right: 1px solid #1F1F1F; white-space: nowrap; }
.segmented button:last-child { border-right: 0; }
.segmented button:hover { background: #111111; color: #FFFFFF; }
.segmented button.active { background: #FF0000; color: #FFFFFF; }
.segmented button.active:hover { background: #D90000; }
.studio-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.presets { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 0 10px; border-bottom: 1px solid #1F1F1F; background: transparent; align-items: center; }
.presets-label { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #E5E5E5; opacity: 0.7; margin-right: 2px; }
.preset-pill { border: 1px solid #1F1F1F; background: #0A0A0A; color: #E5E5E5; border-radius: 999px; padding: 4px 11px; font-size: 11px; font-weight: 600; }
.preset-pill:hover { border-color: #FF0000; color: #FFFFFF; background: rgba(255,0,0,0.14); }
.preset-pill.active { border-color: #FF0000; background: rgba(255,0,0,0.14); color: #FFFFFF; }
.notice { margin: 0; padding: 8px 12px; border: 1px solid #2A2A2A; background: #0A0A0A; border-radius: 7px; display: flex; align-items: center; gap: 8px; font-size: 12px; color: #FFFFFF; min-width: 0; }
.notice > span { min-width: 0; overflow-wrap: anywhere; }
.notice.error { border-color: #FF0000; background: rgba(255,0,0,0.14); }
.notice.success { border-color: #FFFFFF; }
.notice .close-btn { margin-left: auto; background: transparent; border: 0; color: #E5E5E5; font-size: 14px; padding: 0 4px; flex: 0 0 auto; }
.main { padding: 0; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.grid { display: grid; grid-template-columns: minmax(380px, 1.25fr) minmax(320px, 1fr); gap: 14px; align-items: start; min-width: 0; }
@media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }
.panel { background: #0A0A0A; border: 1px solid #1F1F1F; border-radius: 10px; padding: 14px; min-width: 0; }
.panel-header { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-bottom: 10px; min-width: 0; }
.panel-title { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #FFFFFF; min-width: 0; overflow-wrap: anywhere; }
.badge { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; border: 1px solid #2A2A2A; font-size: 10px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #E5E5E5; background: #0A0A0A; flex: 0 0 auto; max-width: 100%; }
.badge.red { border-color: #FF0000; background: rgba(255,0,0,0.14); color: #FFFFFF; }
.badge.green { border-color: #FFFFFF; color: #FFFFFF; background: rgba(255,255,255,0.08); }
.field-label { display: block; font-size: 11px; font-weight: 600; color: #E5E5E5; margin-bottom: 5px; letter-spacing: 0.03em; }
textarea, input[type="text"], input[type="password"], input[type="number"], select { width: 100%; background: #000000; border: 1px solid #1F1F1F; border-radius: 7px; padding: 8px 10px; color: #FFFFFF; outline: none; }
textarea:focus, input:focus, select:focus { border-color: #FF0000; }
textarea { min-height: 86px; resize: vertical; }
select option { background: #0A0A0A; color: #FFFFFF; }
.btn { border: 1px solid #2A2A2A; background: #111111; color: #FFFFFF; border-radius: 7px; padding: 7px 12px; font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; justify-content: center; gap: 6px; max-width: 100%; }
.btn:hover { border-color: #FF0000; background: #161616; }
.btn.primary { background: #FF0000; border-color: #FF0000; color: #FFFFFF; }
.btn.primary:hover { background: #D90000; border-color: #D90000; }
.btn.danger { border-color: #FF0000; color: #FFFFFF; background: rgba(255,0,0,0.14); }
.btn.ghost { background: transparent; border-color: #1F1F1F; color: #E5E5E5; }
.btn.small { padding: 4px 9px; font-size: 11px; }
.form-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; margin-top: 10px; min-width: 0; }
.form-row .grow { flex: 1 1 220px; min-width: 0; }
.form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; min-width: 0; }
.advanced { margin-top: 10px; border: 1px solid #1F1F1F; border-radius: 7px; background: #000000; min-width: 0; }
.advanced summary { cursor: pointer; padding: 7px 10px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; color: #E5E5E5; user-select: none; }
.advanced-body { padding: 10px; border-top: 1px solid #1F1F1F; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.hint { font-size: 11px; color: #E5E5E5; opacity: 0.65; overflow-wrap: anywhere; }
.wave-timeline { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 10px; }
.wave-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 8px; border: 1px solid #1F1F1F; background: #0A0A0A; font-size: 11px; color: #E5E5E5; max-width: 100%; }
.wave-chip.active { border-color: #FF0000; background: rgba(255,0,0,0.14); color: #FFFFFF; }
.wave-chip.done { border-color: #FFFFFF; color: #FFFFFF; }
.wave-chip .dot { width: 6px; height: 6px; border-radius: 50%; background: #2A2A2A; flex: 0 0 auto; }
.wave-chip.active .dot { background: #FF0000; }
.wave-chip.done .dot { background: #FFFFFF; }
.wave-section-title { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin: 14px 0 8px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #E5E5E5; }
.wave-section-title:first-child { margin-top: 0; }
.worker-list { display: flex; flex-direction: column; gap: 10px; }
.worker-card { background: #0A0A0A; border: 1px solid #1F1F1F; border-left: 2px solid #1F1F1F; border-radius: 9px; padding: 11px 12px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.worker-card.state-working { border-left-color: #FF0000; box-shadow: 0 0 0 1px rgba(255,0,0,0.25) inset; background: #0A0A0A; }
.worker-card.state-completed { border-left-color: #FFFFFF; }
.worker-card.state-failed { border-left-color: #FF0000; }
.worker-card.state-cancelled { opacity: 0.72; }
.worker-head { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; min-width: 0; }
.worker-name { font-weight: 700; color: #FFFFFF; font-size: 13px; min-width: 0; overflow-wrap: anywhere; }
.worker-role { color: #E5E5E5; font-size: 11px; opacity: 0.8; min-width: 0; overflow-wrap: anywhere; }
.pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; border: 1px solid #2A2A2A; color: #E5E5E5; background: #111111; white-space: nowrap; flex: 0 0 auto; }
.pill.working { border-color: #FF0000; background: #FF0000; color: #FFFFFF; }
.pill.completed { border-color: #FFFFFF; color: #FFFFFF; }
.pill.failed { border-color: #FF0000; background: rgba(255,0,0,0.14); color: #FFFFFF; }
.pill.cancelled { opacity: 0.7; }
.pill .dot { width: 5px; height: 5px; border-radius: 50%; background: #E5E5E5; }
.pill.working .dot { background: #FFFFFF; animation: swarmPulse 1.1s infinite ease-in-out; }
.pill.completed .dot { background: #FFFFFF; }
.pill.failed .dot { background: #FF0000; }
@keyframes swarmPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
.meta-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; min-width: 0; }
.chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 5px; border: 1px solid #1F1F1F; background: #000000; color: #E5E5E5; font-size: 10px; max-width: 100%; min-width: 0; }
.chip.path { font-family: 'SFMono-Regular', Menlo, Consolas, monospace; color: #FFFFFF; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.paths-row { display: flex; flex-wrap: wrap; gap: 5px; min-width: 0; }
.section-caption { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #E5E5E5; opacity: 0.75; margin-bottom: 4px; }
details.worker-details { border: 1px solid #1F1F1F; border-radius: 6px; background: #000000; min-width: 0; }
details.worker-details summary { cursor: pointer; padding: 6px 9px; font-size: 11px; color: #E5E5E5; font-weight: 600; user-select: none; overflow-wrap: anywhere; }
details.worker-details pre { margin: 0; padding: 8px 10px; border-top: 1px solid #1F1F1F; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; font-family: 'SFMono-Regular', Menlo, Consolas, monospace; font-size: 11px; color: #E5E5E5; max-height: 160px; overflow: auto; }
.output-box { border: 1px solid #1F1F1F; border-radius: 6px; background: #000000; overflow: hidden; min-width: 0; }
.output-box.error { border-color: #FF0000; }
.output-head { padding: 5px 9px; font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #E5E5E5; border-bottom: 1px solid #1F1F1F; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 8px; }
.output-box.error .output-head { color: #FF0000; }
.output-pre { margin: 0; padding: 8px 10px; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; font-family: 'SFMono-Regular', Menlo, Consolas, monospace; font-size: 11px; color: #E5E5E5; max-height: 220px; overflow: auto; }
.worker-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.board-list { display: flex; flex-direction: column; gap: 8px; max-height: 320px; overflow-y: auto; padding: 10px 12px 14px; border: 1px solid #1F1F1F; border-radius: 8px; background: #000000; min-width: 0; }
.board-msg { border: 1px solid #1F1F1F; border-left: 2px solid #2A2A2A; border-radius: 7px; background: #0A0A0A; padding: 8px 10px; min-width: 0; }
.board-msg.kind-conflict { border-color: #FF0000; border-left: 3px solid #FF0000; background: rgba(255,0,0,0.14); }
.board-msg.kind-brief { border-left-color: #FFFFFF; }
.board-msg.kind-result { border-left-color: #FFFFFF; }
.board-msg-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 4px; min-width: 0; }
.board-author { font-weight: 700; font-size: 11px; color: #FFFFFF; overflow-wrap: anywhere; }
.board-wave { font-size: 10px; color: #E5E5E5; opacity: 0.7; white-space: nowrap; }
.board-time { margin-left: auto; font-size: 10px; color: #E5E5E5; opacity: 0.55; white-space: nowrap; }
.board-body { font-size: 12px; color: #E5E5E5; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
.mention { color: #FF0000; font-weight: 700; }
.board-composer { display: flex; align-items: center; gap: 6px; margin-top: 10px; padding-top: 10px; border-top: 1px solid #1F1F1F; min-width: 0; }
.board-composer input { flex: 1 1 auto; min-width: 0; }
.board-composer .btn { flex: 0 0 auto; }
.lock-list { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.lock-row { display: flex; align-items: center; gap: 8px; border: 1px solid #1F1F1F; border-radius: 6px; background: #0A0A0A; padding: 7px 9px; font-size: 11px; min-width: 0; }
.lock-row.conflict { border-color: #FF0000; background: rgba(255,0,0,0.14); }
.lock-dot { width: 7px; height: 7px; border-radius: 50%; flex: 0 0 auto; background: #E5E5E5; }
.lock-row.clean .lock-dot { background: #FFFFFF; box-shadow: 0 0 0 2px rgba(255,255,255,0.22); }
.lock-row.conflict .lock-dot { background: #FF0000; box-shadow: 0 0 0 2px rgba(255,0,0,0.28); }
.lock-path { font-family: 'SFMono-Regular', Menlo, Consolas, monospace; color: #FFFFFF; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; }
.lock-owner { color: #E5E5E5; opacity: 0.8; white-space: nowrap; flex: 0 0 auto; max-width: 180px; overflow: hidden; text-overflow: ellipsis; }
.lock-state { flex: 0 0 auto; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #E5E5E5; white-space: nowrap; padding: 1px 7px; border: 1px solid #2A2A2A; border-radius: 999px; background: #111111; }
.lock-row.clean .lock-state { border-color: #FFFFFF; color: #FFFFFF; }
.lock-row.conflict .lock-state { border-color: #FF0000; color: #FFFFFF; background: rgba(255,0,0,0.14); }
.conflict-banner { border: 1px solid #FF0000; background: rgba(255,0,0,0.14); border-radius: 7px; padding: 8px 10px; margin-bottom: 8px; font-size: 11px; color: #FFFFFF; overflow-wrap: anywhere; }
.conflict-banner strong { color: #FF0000; }
.empty-state { border: 1px dashed #2A2A2A; border-radius: 8px; padding: 14px; text-align: center; color: #E5E5E5; opacity: 0.75; font-size: 12px; overflow-wrap: anywhere; }
.footer { border-top: 1px solid #1F1F1F; padding: 10px 0 0; font-size: 10px; color: #E5E5E5; opacity: 0.75; display: flex; flex-wrap: wrap; gap: 6px 12px; justify-content: space-between; }
.sidebar { display: flex; flex-direction: column; gap: 10px; padding: 12px; background: #000000; min-width: 0; }
.sidebar .panel { padding: 11px; }
.sidebar-topbar { padding: 10px 12px; }
.sidebar-goal { font-weight: 600; color: #FFFFFF; font-size: 12px; overflow-wrap: anywhere; word-break: break-word; }
.sidebar-actions { display: flex; flex-direction: column; gap: 7px; }
.sidebar-actions .btn { width: 100%; }
.sidebar-stat-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; }
.sidebar-msg { border-top: 1px solid #1F1F1F; padding: 6px 0; font-size: 11px; color: #E5E5E5; overflow-wrap: anywhere; }
.sidebar-msg:first-child { border-top: 0; padding-top: 0; }
.sidebar-msg-author { color: #FFFFFF; font-weight: 700; }
.side-stack { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
@media (max-height: 760px) {
	.studio-body { padding: 12px; gap: 10px; }
	.board-list { max-height: 246px; }
	.lock-list { max-height: 182px; overflow-y: auto; padding-right: 4px; }
}
`;

function buildSwarmCsp(nonce: string): string {
	return `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data:; font-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none';`;
}

function serializeSwarmBootstrap(state: ISwarmStudioState): string {
	const locale = state.locale;
	const bootstrap = {
		state,
		strings: getSwarmStudioStrings(locale),
		stateLabels: SWARM_STATE_LABELS[locale],
		kindLabels: SWARM_KIND_LABELS[locale],
		roleNames: locale === 'tr' ? SWARM_ROLE_TR : {},
	};
	return JSON.stringify(bootstrap)
		.replace(/</g, '\\u003c')
		.replace(/>/g, '\\u003e')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');
}

/**
 * Renders the full interactive O Code Swarm Studio webview document.
 */
export function renderSwarmStudioHtml(options: ISwarmStudioHtmlOptions): string {
	const { nonce, state } = options;
	const htmlLang = state.locale === 'tr' ? 'tr' : 'en';
	const title = state.locale === 'tr' ? 'O Code Sürü Stüdyosu' : 'O Code Swarm Studio';
	const bootstrapJson = serializeSwarmBootstrap(state);
	return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${buildSwarmCsp(nonce)}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<style>${SWARM_STYLES}</style>
</head>
<body>
<div id="app" class="shell"></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const BOOTSTRAP = ${bootstrapJson};
${SWARM_STUDIO_SCRIPT}
</script>
</body>
</html>`;
}

const SWARM_STUDIO_SCRIPT = `
(function () {
	'use strict';

	var bootstrap = BOOTSTRAP;
	var state = bootstrap.state;
	var T = bootstrap.strings;
	var root = document.getElementById('app');
	var form = {
		mode: state.config.mode,
		backend: state.backend,
		effort: state.config.effort,
		maxParallelWorkers: state.config.maxParallelWorkers,
		orchestratorModel: state.config.orchestratorModel,
		subagentModel: state.config.subagentModel,
		apiBaseUrl: state.config.apiBaseUrl,
		activePresetId: null
	};
	var localNotice = null;
	var detailOpenState = {};
	var knownDetailKeys = {};

	function esc(value) {
		return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
			return ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;';
		});
	}
	var escAttr = esc;

	function fmt(template, a, b) {
		return String(template == null ? '' : template)
			.replace('{0}', a == null ? '' : String(a))
			.replace('{1}', b == null ? '' : String(b));
	}

	function mentionHtml(text) {
		return esc(text).replace(/@([A-Za-z0-9][A-Za-z0-9_-]*)/g, '<span class="mention">@$1</span>');
	}

	function roleName(name) {
		var map = bootstrap.roleNames || {};
		return Object.prototype.hasOwnProperty.call(map, name) ? map[name] : name;
	}

	function stateLabel(value) {
		return (bootstrap.stateLabels && bootstrap.stateLabels[value]) || value;
	}

	function kindLabel(value) {
		return (bootstrap.kindLabels && bootstrap.kindLabels[value]) || value;
	}

	function el(id) {
		return document.getElementById(id);
	}

	function modeButton(mode, label) {
		return '<button type="button" data-mode="' + mode + '">' + esc(label) + '</button>';
	}

	function backendButton(backend, label) {
		return '<button type="button" data-backend="' + backend + '">' + esc(label) + '</button>';
	}

	function inputField(id, label, type, extra) {
		return '<div><label class="field-label" for="' + id + '">' + esc(label) + '</label>' +
			'<input id="' + id + '" type="' + type + '" spellcheck="false" autocomplete="off" ' + (extra || '') + '></div>';
	}

	function buildShell() {
		root.innerHTML =
			'<header class="topbar">' +
				'<div class="brand">' + esc(T.studioTitle) + '</div>' +
				'<span class="zdr-badge">' + esc(T.zeroDataRetention) + '</span>' +
				'<div class="spacer"></div>' +
				'<div class="topbar-controls">' +
					'<div class="segmented" id="mode-selector" role="group" aria-label="' + escAttr(T.modeLabel) + '">' +
						modeButton('orchestrator', T.orchestrator) +
						modeButton('subagent', T.subagent) +
						modeButton('swarm', T.swarm) +
					'</div>' +
					'<div class="segmented" id="backend-selector" role="group" aria-label="' + escAttr(T.backendsLabel) + '">' +
						backendButton('local', T.localPlanner) +
						backendButton('gateway', T.aiGateway) +
						backendButton('cli-harness', T.cliHarness) +
					'</div>' +
				'</div>' +
			'</header>' +
			'<div class="studio-body">' +
				'<div class="presets" id="preset-row"></div>' +
				'<div id="notice-slot"></div>' +
				'<main class="main">' +
					'<section class="panel goal-panel">' +
					'<div class="panel-header"><span class="panel-title">' + esc(T.goalPrompt) + '</span><span class="spacer"></span><span class="badge" id="plan-status-badge"></span></div>' +
					'<textarea id="goal-input" placeholder="' + escAttr(T.goalPlaceholder) + '" spellcheck="false"></textarea>' +
					'<div class="form-row">' +
						'<div class="grow"><label class="field-label" for="api-key-input">' + esc(T.ephemeralApiKey) + '</label>' +
						'<input id="api-key-input" type="password" autocomplete="off" spellcheck="false" placeholder="' + escAttr(T.apiKeyPlaceholder) + '"></div>' +
						'<button class="btn ghost" id="inject-brain-btn" type="button">' + esc(T.injectBrain) + '</button>' +
						'<button class="btn" id="build-plan-btn" type="button">' + esc(T.buildPlan) + '</button>' +
						'<button class="btn primary" id="run-all-btn" type="button">' + esc(T.runSwarm) + '</button>' +
						'<button class="btn danger" id="cancel-run-btn" type="button">' + esc(T.cancelRun) + '</button>' +
					'</div>' +
					'<div class="hint" id="backend-hint"></div>' +
					'<details class="advanced" id="advanced-settings">' +
						'<summary>' + esc(T.swarmConfiguration) + '</summary>' +
						'<div class="advanced-body">' +
							'<div class="form-grid">' +
								inputField('orch-model-input', T.orchestratorModel, 'text') +
								inputField('sub-model-input', T.subagentModel, 'text') +
								'<div><label class="field-label" for="effort-select">' + esc(T.reasoningEffort) + '</label>' +
								'<select id="effort-select">' +
									'<option value="low">' + esc(T.effortLow) + '</option>' +
									'<option value="medium">' + esc(T.effortMedium) + '</option>' +
									'<option value="high">' + esc(T.effortHigh) + '</option>' +
									'<option value="max">' + esc(T.effortMax) + '</option>' +
								'</select></div>' +
								inputField('parallel-input', T.maxParallelWorkers, 'number', 'min="1" max="20"') +
							'</div>' +
							inputField('api-base-input', T.apiBaseUrl, 'text') +
						'</div>' +
					'</details>' +
				'</section>' +
				'<div class="grid">' +
					'<section class="panel workers-panel">' +
						'<div class="panel-header"><span class="panel-title">' + esc(T.specialistWorkers) + '</span><span class="spacer"></span><span class="badge" id="worker-count-badge"></span></div>' +
						'<div id="wave-timeline" class="wave-timeline"></div>' +
						'<div id="workers-root"></div>' +
					'</section>' +
					'<div class="side-stack">' +
						'<section class="panel board-panel">' +
							'<div class="panel-header"><span class="panel-title">' + esc(T.sharedMessageBoard) + '</span><span class="spacer"></span><span class="badge" id="board-count-badge"></span></div>' +
							'<div id="board-root" class="board-list"></div>' +
							'<form id="board-form" class="board-composer">' +
								'<input id="board-input" type="text" placeholder="' + escAttr(T.postToBoardPlaceholder) + '" autocomplete="off">' +
								'<button class="btn" type="submit">' + esc(T.send) + '</button>' +
							'</form>' +
						'</section>' +
						'<section class="panel locks-panel">' +
							'<div class="panel-header"><span class="panel-title">' + esc(T.lockMatrixTitle) + '</span><span class="spacer"></span><span class="badge" id="locks-count-badge"></span></div>' +
							'<div id="locks-root"></div>' +
						'</section>' +
					'</div>' +
				'</div>' +
				'</main>' +
				'<footer class="footer" id="footer-bar"></footer>' +
			'</div>';
	}

	function applyConfigToInputs() {
		el('orch-model-input').value = form.orchestratorModel;
		el('sub-model-input').value = form.subagentModel;
		el('effort-select').value = form.effort;
		el('parallel-input').value = String(form.maxParallelWorkers);
		el('api-base-input').value = form.apiBaseUrl;
	}

	function collectConfig() {
		var parallel = parseInt(el('parallel-input').value, 10);
		if (!isFinite(parallel)) {
			parallel = state.config.maxParallelWorkers || 5;
		}
		parallel = Math.max(1, Math.min(20, parallel));
		return {
			mode: form.mode,
			backend: form.backend,
			apiBaseUrl: el('api-base-input').value.trim() || state.config.apiBaseUrl,
			orchestratorModel: el('orch-model-input').value.trim() || state.config.orchestratorModel,
			subagentModel: el('sub-model-input').value.trim() || state.config.subagentModel,
			effort: el('effort-select').value || state.config.effort,
			maxParallelWorkers: parallel,
			cliHarnessCommand: state.config.cliHarnessCommand
		};
	}

	function renderPresets() {
		var row = el('preset-row');
		row.innerHTML = '<span class="presets-label">' + esc(T.presets) + '</span>' +
			(state.presets || []).map(function (preset) {
				var label = state.locale === 'tr' ? preset.nameTr : preset.name;
				var title = state.locale === 'tr' ? preset.descriptionTr : preset.description;
				return '<button type="button" class="preset-pill' + (form.activePresetId === preset.id ? ' active' : '') + '" data-preset-id="' + escAttr(preset.id) + '" title="' + escAttr(title) + '">' + esc(label) + '</button>';
			}).join('');
	}

	function renderNotice() {
		var slot = el('notice-slot');
		var notice = localNotice || state.notice;
		if (!notice) {
			slot.innerHTML = '';
			return;
		}
		var kind = notice.kind === 'error' || notice.kind === 'success' ? notice.kind : 'info';
		slot.innerHTML = '<div class="notice ' + kind + '"><span>' + esc(notice.text) + '</span>' +
			'<button type="button" class="close-btn" data-close-notice="1" aria-label="' + escAttr(T.close) + '">&times;</button></div>';
	}

	function syncFormControls() {
		var modeButtons = document.querySelectorAll('#mode-selector [data-mode]');
		for (var i = 0; i < modeButtons.length; i++) {
			modeButtons[i].className = modeButtons[i].getAttribute('data-mode') === form.mode ? 'active' : '';
		}
		var backendButtons = document.querySelectorAll('#backend-selector [data-backend]');
		for (var j = 0; j < backendButtons.length; j++) {
			backendButtons[j].className = backendButtons[j].getAttribute('data-backend') === form.backend ? 'active' : '';
		}
		el('backend-hint').textContent = form.backend === 'gateway' ? T.gatewayKeyHint : (form.backend === 'cli-harness' ? T.cliHint : T.localHint);
		el('build-plan-btn').disabled = Boolean(state.busy);
		el('run-all-btn').disabled = Boolean(state.busy);
		el('cancel-run-btn').disabled = !state.running;
		el('inject-brain-btn').textContent = state.brainContextLength > 0 ? fmt(T.brainInjected, state.brainContextLength) : T.injectBrain;
	}

	function renderPlanBadge() {
		var badge = el('plan-status-badge');
		if (!state.plan) {
			badge.textContent = '';
			badge.className = 'badge';
			return;
		}
		var modeLabel = state.plan.mode === 'orchestrator' ? T.orchestrator : (state.plan.mode === 'subagent' ? T.subagent : T.swarm);
		var status = String(state.plan.status || 'draft');
		badge.textContent = modeLabel + ' | ' + status.toUpperCase();
		badge.className = 'badge' + (status === 'completed' ? ' green' : (status === 'running' || status === 'failed' ? ' red' : ''));
	}

	function readDetailState(container) {
		if (!container) {
			return;
		}
		var nodes = container.querySelectorAll('details[data-detail-key]');
		for (var i = 0; i < nodes.length; i++) {
			var key = nodes[i].getAttribute('data-detail-key');
			detailOpenState[key] = nodes[i].open;
			knownDetailKeys[key] = true;
		}
	}

	function detailOpenAttr(key, defaultOpen) {
		if (Object.prototype.hasOwnProperty.call(knownDetailKeys, key)) {
			return detailOpenState[key] ? ' open' : '';
		}
		return defaultOpen ? ' open' : '';
	}

	function workerCardHtml(worker) {
		var isWorking = worker.state === 'working';
		var outputKey = 'output-' + worker.id;
		var errorKey = 'output-' + worker.id + '-error';
		var directiveKey = 'directive-' + worker.id;
		var actions = '';
		if (isWorking) {
			actions += '<button type="button" class="btn small danger" data-action="cancel">' + esc(T.cancel) + '</button>';
		} else if (worker.state === 'failed' || worker.state === 'cancelled') {
			actions += '<button type="button" class="btn small primary" data-action="run-worker" data-worker-id="' + escAttr(worker.id) + '"' + (state.busy ? ' disabled' : '') + '>' + esc(T.retryWorker) + '</button>';
		} else if (worker.state === 'completed') {
			actions += '<button type="button" class="btn small" data-action="run-worker" data-worker-id="' + escAttr(worker.id) + '"' + (state.busy ? ' disabled' : '') + '>' + esc(T.rerunWorker) + '</button>';
		} else {
			actions += '<button type="button" class="btn small primary" data-action="run-worker" data-worker-id="' + escAttr(worker.id) + '"' + (state.busy ? ' disabled' : '') + '>' + esc(T.runWorker) + '</button>';
		}
		actions += '<button type="button" class="btn small ghost" data-action="spawn-cli" data-worker-id="' + escAttr(worker.id) + '"' + (state.busy ? ' disabled' : '') + '>' + esc(T.spawnCliTerminal) + '</button>';
		var pathsHtml = (worker.ownedPaths || []).map(function (path) {
			return '<span class="chip path">' + esc(path) + '</span>';
		}).join('');
		var outputHtml = '';
		if (worker.error) {
			outputHtml += '<details class="output-box error" data-detail-key="' + escAttr(errorKey) + '"' + detailOpenAttr(errorKey, true) + '>' +
				'<summary class="output-head"><span>' + esc(T.workerFailed) + '</span></summary>' +
				'<pre class="output-pre">' + esc(worker.error) + '</pre></details>';
		}
		if (worker.output) {
			outputHtml += '<details class="output-box" data-detail-key="' + escAttr(outputKey) + '"' + detailOpenAttr(outputKey, true) + '>' +
				'<summary class="output-head"><span>' + esc(T.output) + '</span></summary>' +
				'<pre class="output-pre">' + esc(worker.output) + '</pre></details>';
		}
		return '<article class="worker-card state-' + escAttr(worker.state) + '" data-worker-id="' + escAttr(worker.id) + '">' +
			'<div class="worker-head">' +
				'<span class="worker-name">' + esc(roleName(worker.name)) + '</span>' +
				'<span class="worker-role">' + esc(roleName(worker.role)) + '</span>' +
				'<span class="spacer"></span>' +
				'<span class="pill ' + escAttr(worker.state) + '"><span class="dot"></span>' + esc(stateLabel(worker.state)) + '</span>' +
			'</div>' +
			'<div class="meta-row">' +
				'<span class="chip mono">' + esc(worker.model) + '</span>' +
				'<span class="chip">' + esc(T.reasoningEffort) + ': ' + esc(String(worker.effort).toUpperCase()) + '</span>' +
				'<span class="chip">' + esc(fmt(T.waveLabel, worker.wave)) + '</span>' +
			'</div>' +
			'<div><div class="section-caption">' + esc(T.ownedPaths) + '</div><div class="paths-row">' + pathsHtml + '</div></div>' +
			'<details class="worker-details" data-detail-key="' + escAttr(directiveKey) + '"' + detailOpenAttr(directiveKey, false) + '>' +
				'<summary>' + esc(T.directive) + '</summary><pre>' + esc(worker.prompt) + '</pre></details>' +
			outputHtml +
			'<div class="worker-actions">' + actions + '</div>' +
		'</article>';
	}

	function renderWorkers() {
		var workersRoot = el('workers-root');
		var timeline = el('wave-timeline');
		var workerBadge = el('worker-count-badge');
		var plan = state.plan;
		if (!plan || !plan.workers || plan.workers.length === 0) {
			timeline.innerHTML = '';
			workersRoot.innerHTML = '<div class="empty-state">' + esc(T.noWorkers) + '</div>';
			workerBadge.textContent = '';
			workerBadge.className = 'badge';
			return;
		}
		readDetailState(workersRoot);
		var waves = [];
		plan.workers.forEach(function (worker) {
			if (waves.indexOf(worker.wave) === -1) {
				waves.push(worker.wave);
			}
		});
		waves.sort(function (a, b) { return a - b; });
		var completed = plan.workers.filter(function (worker) { return worker.state === 'completed'; }).length;
		workerBadge.textContent = fmt(T.completeProgress, completed, plan.workers.length);
		workerBadge.className = 'badge' + (completed === plan.workers.length ? ' green' : ' red');
		timeline.innerHTML = waves.map(function (wave) {
			var waveWorkers = plan.workers.filter(function (worker) { return worker.wave === wave; });
			var doneCount = waveWorkers.filter(function (worker) { return worker.state === 'completed'; }).length;
			var anyWorking = waveWorkers.some(function (worker) { return worker.state === 'working'; });
			var isDone = doneCount === waveWorkers.length;
			var isActive = state.activeWave === wave || anyWorking;
			var cls = 'wave-chip' + (isActive ? ' active' : (isDone ? ' done' : ''));
			return '<span class="' + cls + '"><span class="dot"></span><span>' + esc(fmt(T.waveLabel, wave)) + ' &middot; ' + doneCount + '/' + waveWorkers.length + '</span></span>';
		}).join('');
		var html = '';
		waves.forEach(function (wave) {
			var waveWorkers = plan.workers.filter(function (worker) { return worker.wave === wave; });
			var doneCount = waveWorkers.filter(function (worker) { return worker.state === 'completed'; }).length;
			var isActive = state.activeWave === wave || waveWorkers.some(function (worker) { return worker.state === 'working'; });
			html += '<div class="wave-section-title"><span>' + esc(fmt(T.waveLabel, wave)) + ' &middot; ' + doneCount + '/' + waveWorkers.length + '</span>' +
				(isActive ? '<span class="badge red">' + esc(fmt(T.activeWaveLabel, wave)) + '</span>' : '') + '</div>';
			html += '<div class="worker-list">' + waveWorkers.map(workerCardHtml).join('') + '</div>';
		});
		workersRoot.innerHTML = html;
	}

	function renderBoard() {
		var boardRoot = el('board-root');
		var boardBadge = el('board-count-badge');
		var plan = state.plan;
		var messages = plan && plan.messages ? plan.messages : [];
		boardBadge.textContent = String(messages.length);
		boardBadge.className = 'badge';
		if (messages.length === 0) {
			boardRoot.innerHTML = '<div class="empty-state">' + esc(T.noMessages) + '</div>';
			return;
		}
		boardRoot.innerHTML = messages.slice().reverse().map(function (msg) {
			var time = '';
			try {
				time = new Date(msg.timestamp).toLocaleTimeString(state.locale === 'tr' ? 'tr-TR' : 'en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
			} catch (err) {
				time = '';
			}
			return '<div class="board-msg kind-' + escAttr(msg.kind) + '">' +
				'<div class="board-msg-head">' +
					'<span class="badge' + (msg.kind === 'conflict' ? ' red' : '') + '">' + esc(kindLabel(msg.kind)) + '</span>' +
					'<span class="board-author">' + esc(roleName(msg.author)) + '</span>' +
					'<span class="board-wave">' + esc(fmt(T.waveLabel, msg.wave)) + '</span>' +
					'<span class="board-time">' + esc(time) + '</span>' +
				'</div>' +
				'<div class="board-body">' + mentionHtml(msg.body) + '</div>' +
			'</div>';
		}).join('');
	}

	function renderLocks() {
		var locksRoot = el('locks-root');
		var locksBadge = el('locks-count-badge');
		var plan = state.plan;
		var conflicts = state.conflicts || [];
		var rows = [];
		if (plan && plan.workers) {
			var lockByPath = {};
			(plan.locks || []).forEach(function (lock) {
				lockByPath[String(lock.path).toLowerCase()] = lock;
			});
			var conflictSet = {};
			conflicts.forEach(function (conflict) {
				conflictSet[(conflict.workerAId + '|' + conflict.pathA).toLowerCase()] = true;
				conflictSet[(conflict.workerBId + '|' + conflict.pathB).toLowerCase()] = true;
			});
			plan.workers.forEach(function (worker) {
				(worker.ownedPaths || []).forEach(function (path) {
					var isConflict = Boolean(conflictSet[(worker.id + '|' + path).toLowerCase()]);
					var lock = lockByPath[String(path).toLowerCase()];
					var rowClass = 'lock-row';
					var text = T.reserved;
					if (isConflict) {
						rowClass += ' conflict';
						text = T.conflict;
					} else if (lock) {
						rowClass += ' clean';
						text = T.locked;
					} else if (worker.state === 'completed') {
						text = T.released;
					}
					rows.push('<div class="' + rowClass + '">' +
						'<span class="lock-dot"></span>' +
						'<span class="lock-path" title="' + escAttr(path) + '">' + esc(path) + '</span>' +
						'<span class="lock-owner">' + esc(roleName(worker.name)) + '</span>' +
						'<span class="lock-state">' + esc(text) + '</span>' +
					'</div>');
				});
			});
		}
		var html = '';
		if (conflicts.length > 0) {
			html += '<div class="conflict-banner"><strong>' + esc(T.conflictDetected) + '</strong><br>' + conflicts.map(function (conflict) {
				return esc(roleName(conflict.workerAName)) + ': ' + esc(conflict.pathA) + ' &harr; ' + esc(roleName(conflict.workerBName)) + ': ' + esc(conflict.pathB);
			}).join('<br>') + '</div>';
		}
		if (rows.length === 0) {
			html += '<div class="empty-state">' + esc(T.allPathsClean) + '</div>';
		} else {
			html += '<div class="lock-list">' + rows.join('') + '</div>';
		}
		locksRoot.innerHTML = html;
		if (conflicts.length > 0) {
			locksBadge.textContent = T.conflict + ' (' + conflicts.length + ')';
			locksBadge.className = 'badge red';
		} else {
			locksBadge.textContent = T.clean;
			locksBadge.className = 'badge green';
		}
	}

	function renderFooter() {
		var workspace = state.workspace || { rootName: 'Workspace', fileCount: 0, folders: [] };
		var workspaceText = fmt(T.workspaceSummary, workspace.rootName || 'Workspace', workspace.fileCount || 0);
		el('footer-bar').innerHTML = '<span>' + esc(workspaceText) + '</span><span>' + esc(T.strictZdrFooter) + '</span>';
	}

	function render() {
		renderNotice();
		syncFormControls();
		renderPresets();
		renderPlanBadge();
		renderWorkers();
		renderBoard();
		renderLocks();
		renderFooter();
	}

	buildShell();
	applyConfigToInputs();

	document.getElementById('mode-selector').addEventListener('click', function (event) {
		var target = event.target && event.target.closest ? event.target.closest('[data-mode]') : null;
		if (!target) {
			return;
		}
		form.mode = target.getAttribute('data-mode');
		syncFormControls();
	});

	document.getElementById('backend-selector').addEventListener('click', function (event) {
		var target = event.target && event.target.closest ? event.target.closest('[data-backend]') : null;
		if (!target) {
			return;
		}
		form.backend = target.getAttribute('data-backend');
		syncFormControls();
		vscode.postMessage({ type: 'selectBackend', backend: form.backend });
	});

	document.getElementById('preset-row').addEventListener('click', function (event) {
		var target = event.target && event.target.closest ? event.target.closest('[data-preset-id]') : null;
		if (!target) {
			return;
		}
		var presetId = target.getAttribute('data-preset-id');
		var preset = (state.presets || []).filter(function (item) { return item.id === presetId; })[0];
		if (!preset) {
			return;
		}
		form.activePresetId = presetId;
		form.mode = preset.mode;
		form.effort = preset.effort || form.effort;
		el('goal-input').value = preset.goal;
		el('effort-select').value = form.effort;
		syncFormControls();
		vscode.postMessage({ type: 'loadPreset', presetId: presetId, config: collectConfig() });
	});

	document.getElementById('workers-root').addEventListener('click', function (event) {
		var target = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
		if (!target) {
			return;
		}
		var action = target.getAttribute('data-action');
		var workerId = target.getAttribute('data-worker-id');
		if (action === 'cancel') {
			vscode.postMessage({ type: 'cancelRun' });
			return;
		}
		if (action === 'spawn-cli' && workerId) {
			vscode.postMessage({ type: 'spawnCliTerminal', workerId: workerId, config: collectConfig() });
			return;
		}
		if (action === 'run-worker' && workerId) {
			vscode.postMessage({ type: 'runWorker', workerId: workerId, backend: form.backend, apiKey: el('api-key-input').value, config: collectConfig() });
		}
	});

	document.getElementById('build-plan-btn').addEventListener('click', function () {
		var goal = el('goal-input').value.trim();
		if (!goal) {
			localNotice = { kind: 'error', text: T.emptyGoalHint };
			renderNotice();
			return;
		}
		form.activePresetId = null;
		renderPresets();
		vscode.postMessage({ type: 'createPlan', goal: goal, mode: form.mode, config: collectConfig() });
	});

	document.getElementById('run-all-btn').addEventListener('click', function () {
		if (state.busy) {
			return;
		}
		vscode.postMessage({ type: 'runAll', backend: form.backend, apiKey: el('api-key-input').value, config: collectConfig() });
	});

	document.getElementById('cancel-run-btn').addEventListener('click', function () {
		vscode.postMessage({ type: 'cancelRun' });
	});

	document.getElementById('inject-brain-btn').addEventListener('click', function () {
		vscode.postMessage({ type: 'injectBrain' });
	});

	document.getElementById('board-form').addEventListener('submit', function (event) {
		event.preventDefault();
		var input = el('board-input');
		var body = input.value.trim();
		if (!body) {
			return;
		}
		vscode.postMessage({ type: 'postBoard', author: 'operator', body: body });
		input.value = '';
	});

	document.getElementById('notice-slot').addEventListener('click', function (event) {
		var target = event.target && event.target.closest ? event.target.closest('[data-close-notice]') : null;
		if (!target) {
			return;
		}
		localNotice = null;
		state.notice = undefined;
		renderNotice();
	});

	window.addEventListener('message', function (event) {
		var message = event.data;
		if (!message || message.type !== 'state' || !message.state) {
			return;
		}
		state = message.state;
		localNotice = null;
		if (message.draft) {
			if (typeof message.draft.goal === 'string') {
				el('goal-input').value = message.draft.goal;
			}
			if (message.draft.mode) {
				form.mode = message.draft.mode;
			}
		}
		render();
	});

	render();
	vscode.postMessage({ type: 'ready' });
})();
`;

/**
 * Renders the compact Activity Bar sidebar quick-launcher webview document.
 */
export function renderSwarmSidebarHtml(options: ISwarmStudioHtmlOptions): string {
	const { nonce, state } = options;
	const htmlLang = state.locale === 'tr' ? 'tr' : 'en';
	const title = state.locale === 'tr' ? 'O Code Sürü' : 'O Code Swarm';
	const bootstrapJson = serializeSwarmBootstrap(state);
	return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${buildSwarmCsp(nonce)}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<style>${SWARM_STYLES}</style>
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const BOOTSTRAP = ${bootstrapJson};
${SWARM_SIDEBAR_SCRIPT}
</script>
</body>
</html>`;
}

const SWARM_SIDEBAR_SCRIPT = `
(function () {
	'use strict';

	var bootstrap = BOOTSTRAP;
	var state = bootstrap.state;
	var T = bootstrap.strings;
	var root = document.getElementById('app');

	function esc(value) {
		return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
			return ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;';
		});
	}

	function fmt(template, a, b) {
		return String(template == null ? '' : template)
			.replace('{0}', a == null ? '' : String(a))
			.replace('{1}', b == null ? '' : String(b));
	}

	function mentionHtml(text) {
		return esc(text).replace(/@([A-Za-z0-9][A-Za-z0-9_-]*)/g, '<span class="mention">@$1</span>');
	}

	function roleName(name) {
		var map = bootstrap.roleNames || {};
		return Object.prototype.hasOwnProperty.call(map, name) ? map[name] : name;
	}

	function stateLabel(value) {
		return (bootstrap.stateLabels && bootstrap.stateLabels[value]) || value;
	}

	function kindLabel(value) {
		return (bootstrap.kindLabels && bootstrap.kindLabels[value]) || value;
	}

	function el(id) {
		return document.getElementById(id);
	}

	function buildShell() {
		root.innerHTML =
			'<div class="topbar sidebar-topbar">' +
				'<div class="brand">' + esc(T.sidebarTitle) + '</div>' +
				'<div class="spacer"></div>' +
				'<span class="zdr-badge">' + esc(T.zeroDataRetention) + '</span>' +
			'</div>' +
			'<div class="sidebar">' +
				'<section class="panel" id="status-panel"></section>' +
				'<section class="panel sidebar-actions">' +
					'<button type="button" class="btn primary" id="open-studio-btn">' + esc(T.openSwarmStudio) + '</button>' +
					'<button type="button" class="btn" id="new-swarm-btn">' + esc(T.launchNewSwarm) + '</button>' +
					'<button type="button" class="btn ghost" id="inject-brain-btn">' + esc(T.injectBrain) + '</button>' +
				'</section>' +
				'<section class="panel">' +
					'<div class="panel-header"><span class="panel-title">' + esc(T.recentBoard) + '</span><span class="spacer"></span><span class="badge" id="sidebar-board-count"></span></div>' +
					'<div id="sidebar-board"></div>' +
				'</section>' +
				'<div class="hint" id="sidebar-zdr"></div>' +
			'</div>';
	}

	function renderStatus() {
		var panel = el('status-panel');
		var plan = state.plan;
		if (!plan) {
			panel.innerHTML = '<div class="panel-header"><span class="panel-title">' + esc(T.planPreviewHint) + '</span></div>' +
				'<div class="empty-state"><div style="font-weight:700;color:#FFFFFF;margin-bottom:4px">' + esc(T.noActivePlan) + '</div><div>' + esc(T.noActivePlanHint) + '</div></div>';
			return;
		}
		var workers = plan.workers || [];
		var completed = workers.filter(function (worker) { return worker.state === 'completed'; }).length;
		var failed = workers.filter(function (worker) { return worker.state === 'failed'; }).length;
		var working = workers.filter(function (worker) { return worker.state === 'working'; }).length;
		var modeLabel = plan.mode === 'orchestrator' ? T.orchestrator : (plan.mode === 'subagent' ? T.subagent : T.swarm);
		var conflicts = state.conflicts || [];
		var statusBadge = plan.status === 'completed' ? ' green' : (plan.status === 'running' || plan.status === 'failed' || failed > 0 ? ' red' : '');
		var html = '<div class="panel-header"><span class="panel-title">' + esc(T.planPreviewHint) + '</span><span class="spacer"></span>' +
			'<span class="badge' + statusBadge + '">' + esc(modeLabel + ' | ' + String(plan.status || 'draft').toUpperCase()) + '</span></div>';
		html += '<div class="sidebar-goal">' + esc(plan.goal) + '</div>';
		html += '<div class="sidebar-stat-row">';
		html += '<span class="badge' + (completed === workers.length && workers.length > 0 ? ' green' : ' red') + '">' + esc(fmt(T.completeProgress, completed, workers.length)) + '</span>';
		if (working > 0) {
			html += '<span class="badge red">' + esc(stateLabel('working')) + ': ' + working + '</span>';
		}
		if (failed > 0) {
			html += '<span class="badge red">' + esc(stateLabel('failed')) + ': ' + failed + '</span>';
		}
		if (state.activeWave != null) {
			html += '<span class="badge red">' + esc(fmt(T.activeWaveLabel, state.activeWave)) + '</span>';
		}
		if (conflicts.length > 0) {
			html += '<span class="badge red">' + esc(T.conflict + ' (' + conflicts.length + ')') + '</span>';
		}
		html += '</div>';
		var workspace = state.workspace || { rootName: 'Workspace', fileCount: 0, folders: [] };
		html += '<div class="hint" style="margin-top:7px">' + esc(fmt(T.workspaceSummary, workspace.rootName || 'Workspace', workspace.fileCount || 0)) + '</div>';
		panel.innerHTML = html;
	}

	function renderBoard() {
		var board = el('sidebar-board');
		var badge = el('sidebar-board-count');
		var plan = state.plan;
		var messages = plan && plan.messages ? plan.messages : [];
		badge.textContent = String(messages.length);
		badge.className = 'badge';
		if (messages.length === 0) {
			board.innerHTML = '<div class="hint">' + esc(T.noMessages) + '</div>';
			return;
		}
		board.innerHTML = messages.slice(-3).reverse().map(function (msg) {
			var body = msg.body.length > 160 ? msg.body.slice(0, 157) + '...' : msg.body;
			return '<div class="sidebar-msg"><span class="sidebar-msg-author">' + esc(roleName(msg.author)) + '</span> ' +
				'<span class="badge' + (msg.kind === 'conflict' ? ' red' : '') + '">' + esc(kindLabel(msg.kind)) + '</span>' +
				'<div>' + mentionHtml(body) + '</div></div>';
		}).join('');
	}

	function renderControls() {
		el('open-studio-btn').disabled = Boolean(state.busy);
		el('new-swarm-btn').disabled = Boolean(state.busy);
		el('inject-brain-btn').disabled = Boolean(state.busy);
		el('inject-brain-btn').textContent = state.brainContextLength > 0 ? fmt(T.brainInjected, state.brainContextLength) : T.injectBrain;
		el('sidebar-zdr').textContent = T.strictZdrFooter;
	}

	function render() {
		renderStatus();
		renderBoard();
		renderControls();
	}

	buildShell();
	el('open-studio-btn').addEventListener('click', function () { vscode.postMessage({ type: 'openStudio' }); });
	el('new-swarm-btn').addEventListener('click', function () { vscode.postMessage({ type: 'newSwarm' }); });
	el('inject-brain-btn').addEventListener('click', function () { vscode.postMessage({ type: 'injectBrain' }); });

	window.addEventListener('message', function (event) {
		var message = event.data;
		if (!message || message.type !== 'state' || !message.state) {
			return;
		}
		state = message.state;
		render();
	});

	render();
	vscode.postMessage({ type: 'ready' });
})();
`;
