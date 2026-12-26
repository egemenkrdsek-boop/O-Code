/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code Analysis Modes - self-contained webview HTML for the sidebar quick
 * launcher and the full interactive Analysis Studio editor tab.
 *
 * Design constraints:
 *  - Strict O Code palette: pitch black (#000000), cards (#0A0A0A / #111111),
 *    borders (#1F1F1F / #2A2A2A), text (#FFFFFF / #E5E5E5), crimson (#FF0000)
 *    and a crimson-to-white grayscale severity ramp. Zero blues or purples.
 *  - Title Case labels, buttons, headings, badges and commands.
 *  - Bilingual English + O Code Turkish via platform language detection.
 *  - Strict Zero Data Retention: no external scripts, fonts, styles, images,
 *    or network connections. Everything runs on-device behind a strict CSP.
 */

import { language } from '../../../../base/common/platform.js';
import {
	getAnalysisModeTitle,
	OCODE_ANALYSIS_MODES,
	type IAnalysisReport,
	type OCodeAnalysisMode,
} from '../../../../platform/ocode/common/ocodeAnalysisTypes.js';

export function isOCodeTurkishLanguage(): boolean {
	return language.toLowerCase().startsWith('tr');
}

interface IModeTitles {
	readonly debug: string;
	readonly 'tech-debt': string;
	readonly security: string;
	readonly architecture: string;
}

export interface IAnalysisStudioLabels {
	readonly appTitle: string;
	readonly appTagline: string;
	readonly zdrBadge: string;
	readonly modeTitles: IModeTitles;
	readonly runButton: string;
	readonly runButtonBusy: string;
	readonly clearDiagnostics: string;
	readonly saveSecondBrain: string;
	readonly fixWithSwarm: string;
	readonly copyMarkdown: string;
	readonly exportMarkdown: string;
	readonly scoreLabel: string;
	readonly gradeLabel: string;
	readonly severityBreakdown: string;
	readonly metricsTitle: string;
	readonly findingsTitle: string;
	readonly filterAriaLabel: string;
	readonly searchPlaceholder: string;
	readonly logPanelTitle: string;
	readonly logPlaceholder: string;
	readonly analyzeLogButton: string;
	readonly clearLogButton: string;
	readonly rootErrorLabel: string;
	readonly rootErrorNone: string;
	readonly filterAll: string;
	readonly severityNames: { readonly critical: string; readonly high: string; readonly medium: string; readonly low: string; readonly info: string };
	readonly emptyNoReportTitle: string;
	readonly emptyNoReportBody: string;
	readonly emptyNoFindingsTitle: string;
	readonly emptyNoFindingsBody: string;
	readonly emptyFilteredTitle: string;
	readonly emptyFilteredBody: string;
	readonly openInEditor: string;
	readonly remediationLabel: string;
	readonly locationLabel: string;
	readonly footerNote: string;
	readonly statusReady: string;
	readonly statusAnalyzing: string;
	readonly statusReportLoaded: string;
	readonly statusNoReport: string;
	readonly statusCleared: string;
	readonly statusSavedBrain: string;
	readonly statusBrainFallback: string;
	readonly statusSwarm: string;
	readonly statusSwarmCopied: string;
	readonly statusSwarmFallback: string;
	readonly statusCopied: string;
	readonly statusExported: string;
	readonly metricLabels: { readonly [key: string]: string };
	readonly zdrCompliant: string;
	readonly zdrViolation: string;
}

export interface IAnalysisSidebarLabels {
	readonly title: string;
	readonly subtitle: string;
	readonly zdrBadge: string;
	readonly openStudio: string;
	readonly quickActions: string;
	readonly clearDiagnostics: string;
	readonly latestReport: string;
	readonly noReport: string;
	readonly modeTitles: IModeTitles;
	readonly modeDescriptions: IModeTitles;
	readonly statusReady: string;
	readonly footer: string;
}

export function getAnalysisStudioLabels(isTurkish: boolean): IAnalysisStudioLabels {
	const t = <T>(english: T, turkish: T): T => isTurkish ? turkish : english;
	return {
		appTitle: t('O Code Analysis Studio', 'O Code Çözümleme Stüdyosu'),
		appTagline: t('Debug, Technical Debt, Security & Architecture', 'Hata Ayıklama, Teknik Borç, Güvenlik ve Mimari'),
		zdrBadge: t('Zero Data Retention · 100% Local', 'Sıfır Veri Saklama · %100 Yerel'),
		modeTitles: {
			'debug': getAnalysisModeTitle('debug', isTurkish),
			'tech-debt': getAnalysisModeTitle('tech-debt', isTurkish),
			'security': getAnalysisModeTitle('security', isTurkish),
			'architecture': getAnalysisModeTitle('architecture', isTurkish),
		},
		runButton: t('Run Analysis', 'Çözümlemeyi Çalıştır'),
		runButtonBusy: t('Analyzing...', 'Çözümleniyor...'),
		clearDiagnostics: t('Clear Diagnostics', 'Tanılamaları Temizle'),
		saveSecondBrain: t('Save to Second Brain', 'İkinci Beyne Kaydet'),
		fixWithSwarm: t('Fix with Swarm', 'Sürü ile Düzelt'),
		copyMarkdown: t('Copy Markdown', 'Markdown Kopyala'),
		exportMarkdown: t('Export Markdown', 'Markdown Dışa Aktar'),
		scoreLabel: t('Score', 'Puan'),
		gradeLabel: t('Grade', 'Not'),
		severityBreakdown: t('Severity Breakdown', 'Önem Dağılımı'),
		metricsTitle: t('Metrics', 'Ölçümler'),
		findingsTitle: t('Findings', 'Bulgular'),
		filterAriaLabel: t('Filter by Severity', 'Önem Düzeyine Göre Filtrele'),
		searchPlaceholder: t('Search File, Rule, or Title...', 'Dosya, Kural veya Başlık Ara...'),
		logPanelTitle: t('Stack Trace & Error Log Input', 'Yığın İzi ve Hata Günlüğü Girdisi'),
		logPlaceholder: t(
			'Paste a Node.js, Python, GDScript, Rust, Go, or TypeScript stack trace here, then run Debug Analysis.',
			'Node.js, Python, GDScript, Rust, Go veya TypeScript yığın izini buraya yapıştırın, ardından Hata Ayıklama Çözümlemesi çalıştırın.',
		),
		analyzeLogButton: t('Analyze Stack Trace', 'Yığın İzini Çözümle'),
		clearLogButton: t('Clear Log', 'Günlüğü Temizle'),
		rootErrorLabel: t('Root Error', 'Kök Hata'),
		rootErrorNone: t('No Error Log Parsed', 'Hata Günlüğü Çözümlenmedi'),
		filterAll: t('All Severities', 'Tüm Önem Düzeyleri'),
		severityNames: {
			critical: t('Critical', 'Kritik'),
			high: t('High', 'Yüksek'),
			medium: t('Medium', 'Orta'),
			low: t('Low', 'Düşük'),
			info: t('Info', 'Bilgi'),
		},
		emptyNoReportTitle: t('No Analysis Results Yet', 'Henüz Çözümleme Sonucu Yok'),
		emptyNoReportBody: t(
			'Run an analysis to inspect your workspace on-device. No data leaves this machine.',
			'Çalışma alanınızı cihaz üzerinde incelemek için bir çözümleme çalıştırın. Hiçbir veri bu makineden çıkmaz.',
		),
		emptyNoFindingsTitle: t('No Findings Detected', 'Bulgu Tespit Edilmedi'),
		emptyNoFindingsBody: t(
			'Clean result for this mode. Keep shipping with Zero Data Retention.',
			'Bu kip için temiz sonuç. Sıfır Veri Saklama ile geliştirmeye devam edin.',
		),
		emptyFilteredTitle: t('No Findings Match Your Filter', 'Filtrenizle Eşleşen Bulgu Yok'),
		emptyFilteredBody: t(
			'Try a different severity or clear the search query.',
			'Farklı bir önem düzeyi deneyin veya aramayı temizleyin.',
		),
		openInEditor: t('Open in Editor', 'Düzenleyicide Aç'),
		remediationLabel: t('Remediation', 'Çözüm'),
		locationLabel: t('Location', 'Konum'),
		footerNote: t(
			'Strict Zero Data Retention · 100% On-Device Analysis · No Code Leaves This Machine',
			'Sıkı Sıfır Veri Saklama · %100 Cihaz Üzerinde Çözümleme · Hiçbir Kod Bu Makineden Çıkmaz',
		),
		statusReady: t('Ready', 'Hazır'),
		statusAnalyzing: t('Scanning Workspace On-Device...', 'Çalışma Alanı Cihaz Üzerinde Taranıyor...'),
		statusReportLoaded: t('Analysis Complete', 'Çözümleme Tamamlandı'),
		statusNoReport: t('Run an Analysis First', 'Önce Bir Çözümleme Çalıştırın'),
		statusCleared: t('Diagnostics Cleared', 'Tanılamalar Temizlendi'),
		statusSavedBrain: t('Saved to Second Brain', 'İkinci Beyne Kaydedildi'),
		statusBrainFallback: t('Report Copied — Open a Folder for Second Brain Vault', 'Rapor Kopyalandı — İkinci Beyin Kasası İçin Bir Klasör Açın'),
		statusSwarm: t('Fix Brief Sent to Swarm', 'Düzeltme Özeti Sürüye Gönderildi'),
		statusSwarmCopied: t('Fix Brief Copied for Swarm Studio', 'Düzeltme Özeti Sürü Stüdyosu İçin Kopyalandı'),
		statusSwarmFallback: t('Fix Brief Copied — Swarm Unavailable', 'Düzeltme Özeti Kopyalandı — Sürü Kullanılamıyor'),
		statusCopied: t('Markdown Copied', 'Markdown Kopyalandı'),
		statusExported: t('Markdown Export Opened', 'Markdown Dışa Aktarımı Açıldı'),
		metricLabels: {
			filesScanned: t('Files Scanned', 'Taranan Dosyalar'),
			linesScanned: t('Lines Scanned', 'Taranan Satırlar'),
			totalFindings: t('Total Findings', 'Toplam Bulgu'),
			stackFrames: t('Stack Frames', 'Yığın Çerçeveleri'),
			correlatedFrames: t('Correlated Frames', 'Eşleşen Çerçeveler'),
			crashHazards: t('Crash Hazards', 'Çökme Riskleri'),
			averageComplexity: t('Average Complexity', 'Ortalama Karmaşıklık'),
			maxComplexity: t('Max Complexity', 'En Yüksek Karmaşıklık'),
			duplicateBlocks: t('Duplicate Blocks', 'Tekrarlanan Bloklar'),
			estimatedDebtMinutes: t('Estimated Debt (Min)', 'Tahmini Borç (Dk)'),
			secretsDetected: t('Secrets Found', 'Bulunan Gizli Anahtarlar'),
			telemetryViolations: t('Telemetry Violations', 'Telemetri İhlalleri'),
			zdrStatus: t('ZDR Status', 'ZDR Durumu'),
			circularImportCycles: t('Circular Import Cycles', 'Döngüsel İçe Aktarım Döngüleri'),
			importEdges: t('Import Edges', 'İçe Aktarım Bağları'),
			blockingCallsInAsync: t('Blocking Sync Calls', 'Engelleyici Eşzamanlı Çağrılar'),
		},
		zdrCompliant: t('Compliant', 'Uyumlu'),
		zdrViolation: t('Violation', 'İhlal'),
	};
}

export function getAnalysisSidebarLabels(isTurkish: boolean): IAnalysisSidebarLabels {
	const t = <T>(english: T, turkish: T): T => isTurkish ? turkish : english;
	return {
		title: t('Analysis Modes', 'Çözümleme Kipleri'),
		subtitle: t('On-Device Code Intelligence', 'Cihaz Üzerinde Kod Zekası'),
		zdrBadge: t('Zero Data Retention', 'Sıfır Veri Saklama'),
		openStudio: t('Open Analysis Studio', 'Çözümleme Stüdyosunu Aç'),
		quickActions: t('Quick Actions', 'Hızlı İşlemler'),
		clearDiagnostics: t('Clear Diagnostics', 'Tanılamaları Temizle'),
		latestReport: t('Latest Report', 'Son Rapor'),
		noReport: t('No Analysis Run Yet', 'Henüz Çözümleme Çalıştırılmadı'),
		modeTitles: {
			'debug': getAnalysisModeTitle('debug', isTurkish),
			'tech-debt': getAnalysisModeTitle('tech-debt', isTurkish),
			'security': getAnalysisModeTitle('security', isTurkish),
			'architecture': getAnalysisModeTitle('architecture', isTurkish),
		},
		modeDescriptions: {
			'debug': t('Stack Trace Correlation & Crash Hazards', 'Yığın İzi Eşleştirme ve Çökme Riskleri'),
			'tech-debt': t('Complexity, Duplication & Debt Tags', 'Karmaşıklık, Tekrarlama ve Borç Etiketleri'),
			'security': t('SAST, Secrets & ZDR Privacy', 'SAST, Gizli Anahtarlar ve ZDR Gizliliği'),
			'architecture': t('Circular Imports & Blocking Calls', 'Döngüsel İçe Aktarımlar ve Engelleyici Çağrılar'),
		},
		statusReady: t('Ready', 'Hazır'),
		footer: t('Zero Data Retention · 100% Local', 'Sıfır Veri Saklama · %100 Yerel'),
	};
}

export interface IAnalysisStudioInitialPayload {
	readonly isTurkish: boolean;
	readonly modes: readonly OCodeAnalysisMode[];
	readonly initialMode: OCodeAnalysisMode;
	readonly initialReports: Partial<Record<OCodeAnalysisMode, IAnalysisReport>>;
	readonly initialErrorLog: string;
	readonly labels: IAnalysisStudioLabels;
}

export interface IAnalysisSidebarInitialPayload {
	readonly isTurkish: boolean;
	readonly modes: readonly OCodeAnalysisMode[];
	readonly initialReport?: IAnalysisReport;
	readonly labels: IAnalysisSidebarLabels;
}

function serializeForInlineScript(value: object): string {
	return JSON.stringify(value)
		.replace(/</g, '\\u003c')
		.replace(/>/g, '\\u003e')
		.replace(/&/g, '\\u0026')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function sanitizeNonce(nonce: string): string {
	const cleaned = nonce.replace(/[^A-Za-z0-9_-]/g, '');
	return cleaned.length > 0 ? cleaned : 'ocodeanalysis';
}

function buildContentSecurityPolicy(nonce: string): string {
	return [
		'default-src \'none\'',
		'img-src data:',
		'style-src \'unsafe-inline\'',
		`script-src 'nonce-${nonce}'`,
		'connect-src \'none\'',
		'font-src \'none\'',
		'media-src \'none\'',
		'frame-src \'none\'',
		'object-src \'none\'',
		'base-uri \'none\'',
		'form-action \'none\'',
	].join('; ');
}

const STUDIO_CSS = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; height: 100%; background: #000000; color: #FFFFFF; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; font-size: 13px; line-height: 1.45; }
button, input, textarea { font-family: inherit; font-size: inherit; color: inherit; }
button:focus-visible, [tabindex]:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid #FF0000; outline-offset: 2px; }
.app { display: flex; flex-direction: column; height: 100vh; overflow: hidden; background: #000000; }
.topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 14px 20px; background: #0A0A0A; border-bottom: 1px solid #1F1F1F; flex: none; min-width: 0; }
.brand { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; min-width: 0; flex: 1 1 auto; }
.brand > div { min-width: 0; }
.brand-title { margin: 0; font-size: 16px; font-weight: 700; letter-spacing: 0.2px; color: #FFFFFF; overflow-wrap: anywhere; }
.brand-subtitle { margin: 1px 0 0; font-size: 11px; color: #A3A3A3; overflow-wrap: anywhere; }
.zdr-badge { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 4px 10px; border: 1px solid #2A2A2A; border-radius: 999px; background: #111111; color: #E5E5E5; font-size: 11px; font-weight: 600; white-space: nowrap; flex: 0 1 auto; }
.mode-tabs { display: flex; flex-wrap: wrap; gap: 4px 8px; padding: 4px 20px 0; background: #0A0A0A; border-bottom: 1px solid #1F1F1F; flex: none; min-width: 0; }
.mode-tab { appearance: none; border: none; border-bottom: 2px solid transparent; background: transparent; color: #A3A3A3; padding: 8px 12px; font-weight: 600; cursor: pointer; white-space: nowrap; max-width: 100%; min-width: 0; }
.mode-tab:hover { color: #FFFFFF; }
.mode-tab.active { color: #FFFFFF; border-bottom-color: #FF0000; }
.actions-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 20px; background: #0A0A0A; border-bottom: 1px solid #1F1F1F; flex: none; min-width: 0; }
.btn { appearance: none; border: 1px solid #2A2A2A; background: #111111; color: #E5E5E5; padding: 6px 12px; border-radius: 4px; font-weight: 600; cursor: pointer; white-space: nowrap; max-width: 100%; flex: 0 0 auto; }
.btn:hover:not(:disabled) { border-color: #FFFFFF; color: #FFFFFF; }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-primary { background: #FF0000; border-color: #FF0000; color: #FFFFFF; font-weight: 700; }
.btn-primary:hover:not(:disabled) { background: #D90000; border-color: #D90000; color: #FFFFFF; }
.status-pill { margin-left: auto; font-size: 11px; color: #E5E5E5; display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; }
.status-pill #status-text { overflow-wrap: anywhere; }
.status-pill.error #status-text { color: #FF0000; }
.status-spinner { display: none; width: 10px; height: 10px; border: 2px solid #2A2A2A; border-top-color: #FF0000; border-radius: 50%; animation: ocode-spin 0.8s linear infinite; flex: 0 0 auto; }
.status-pill.busy .status-spinner { display: inline-block; }
@keyframes ocode-spin { to { transform: rotate(360deg); } }
.content { flex: 1 1 auto; min-height: 0; min-width: 0; overflow-y: auto; overflow-x: hidden; padding: 18px 20px 24px; display: flex; flex-direction: column; gap: 16px; max-width: 1400px; width: 100%; margin: 0 auto; }
.overview-grid { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 16px; align-items: stretch; min-width: 0; }
@media (max-width: 760px) { .overview-grid { grid-template-columns: 1fr; } }
.panel { background: #0A0A0A; border: 1px solid #1F1F1F; border-radius: 8px; padding: 14px 16px; min-width: 0; }
.panel-title { margin: 0 0 10px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #A3A3A3; }
.score-card { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; background: #0A0A0A; border: 1px solid #1F1F1F; border-radius: 8px; padding: 16px; min-width: 0; }
.score-ring-wrap { position: relative; width: 130px; height: 130px; }
.score-ring { width: 130px; height: 130px; transform: rotate(-90deg); display: block; }
.score-ring-track { fill: none; stroke: #1F1F1F; stroke-width: 8; }
.score-ring-value { fill: none; stroke: #FF0000; stroke-width: 8; stroke-linecap: round; transition: stroke-dashoffset 0.4s ease, stroke 0.3s ease; }
.score-center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.score-value { font-size: 30px; font-weight: 800; color: #FFFFFF; line-height: 1; }
.score-grade { font-size: 14px; font-weight: 700; color: #FF0000; margin-top: 2px; }
.score-caption { font-size: 11px; color: #A3A3A3; text-transform: uppercase; letter-spacing: 0.6px; text-align: center; overflow-wrap: anywhere; }
.summary-panel { display: flex; flex-direction: column; gap: 12px; }
.severity-bar { display: flex; width: 100%; height: 10px; border-radius: 999px; overflow: hidden; background: #111111; border: 1px solid #1F1F1F; }
.severity-seg { height: 100%; min-width: 0; }
.severity-seg.critical { background: #FF0000; }
.severity-seg.high { background: #D90000; }
.severity-seg.medium { background: #E5E5E5; }
.severity-seg.low { background: #A3A3A3; }
.severity-seg.info { background: #FFFFFF; }
.severity-legend { display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; }
.legend-item { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; color: #E5E5E5; background: #111111; border: 1px solid #1F1F1F; border-radius: 4px; padding: 2px 7px; max-width: 100%; }
.legend-dot { width: 8px; height: 8px; border-radius: 2px; display: inline-block; flex: 0 0 auto; }
.metrics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; min-width: 0; }
.metric-tile { background: #111111; border: 1px solid #1F1F1F; border-radius: 6px; padding: 8px 10px; min-width: 0; }
.metric-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: #A3A3A3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.metric-value { font-size: 16px; font-weight: 700; color: #FFFFFF; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.log-panel { display: flex; flex-direction: column; gap: 8px; }
.log-textarea { width: 100%; min-height: 110px; resize: vertical; background: #111111; color: #FFFFFF; border: 1px solid #2A2A2A; border-radius: 6px; padding: 8px 10px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.log-textarea::placeholder { color: #A3A3A3; }
.log-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.root-error { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: #FF0000; background: #111111; border: 1px solid #1F1F1F; border-radius: 4px; padding: 6px 8px; word-break: break-word; overflow-wrap: anywhere; flex: 1 1 240px; min-width: 0; }
.findings-panel { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.findings-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.findings-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; flex: 1 1 auto; }
.filter-chips { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.filter-chip { appearance: none; border: 1px solid #2A2A2A; background: #111111; color: #E5E5E5; border-radius: 999px; padding: 3px 10px; font-size: 11px; font-weight: 600; cursor: pointer; white-space: nowrap; max-width: 100%; }
.filter-chip:hover { border-color: #FFFFFF; color: #FFFFFF; }
.filter-chip.active { background: #FF0000; border-color: #FF0000; color: #FFFFFF; }
.search-input { flex: 1 1 220px; min-width: 160px; max-width: 320px; background: #111111; border: 1px solid #2A2A2A; border-radius: 4px; color: #FFFFFF; padding: 5px 10px; }
.search-input::placeholder { color: #A3A3A3; }
.findings-list { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.finding-card { background: #0A0A0A; border: 1px solid #1F1F1F; border-left: 4px solid #A3A3A3; border-radius: 6px; padding: 10px 12px; cursor: pointer; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.finding-card:hover { border-color: #2A2A2A; border-left-color: #FFFFFF; background: #111111; }
.finding-card.sev-critical { border-left-color: #FF0000; }
.finding-card.sev-high { border-left-color: #D90000; }
.finding-card.sev-medium { border-left-color: #E5E5E5; }
.finding-card.sev-low { border-left-color: #A3A3A3; }
.finding-card.sev-info { border-left-color: #FFFFFF; }
.finding-top { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px; min-width: 0; }
.finding-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; flex: 1 1 240px; }
.sev-badge { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px; font-size: 10px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; white-space: nowrap; flex: 0 0 auto; }
.sev-badge.critical { background: #FF0000; color: #FFFFFF; }
.sev-badge.high { background: #D90000; color: #FFFFFF; }
.sev-badge.medium { background: #E5E5E5; color: #000000; }
.sev-badge.low { background: #A3A3A3; color: #000000; }
.sev-badge.info { background: #FFFFFF; color: #000000; }
.rule-id { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; color: #E5E5E5; background: #111111; border: 1px solid #1F1F1F; border-radius: 3px; padding: 1px 5px; max-width: 100%; overflow-wrap: anywhere; word-break: break-word; }
.finding-title { font-size: 13px; font-weight: 700; color: #FFFFFF; min-width: 0; overflow-wrap: anywhere; }
.finding-location { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; color: #E5E5E5; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; background: transparent; border: none; padding: 0; min-width: 0; max-width: 100%; white-space: normal; text-align: left; overflow-wrap: anywhere; word-break: break-word; flex: 0 1 auto; }
.finding-location:hover { color: #FFFFFF; }
.finding-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.meta-chip { font-size: 10px; color: #E5E5E5; background: #111111; border: 1px solid #1F1F1F; border-radius: 3px; padding: 1px 6px; max-width: 100%; overflow-wrap: anywhere; }
.finding-snippet { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; color: #E5E5E5; background: #111111; border: 1px solid #1F1F1F; border-radius: 4px; padding: 5px 8px; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; overflow: hidden; }
.finding-message { font-size: 12px; color: #E5E5E5; margin: 0; word-break: break-word; overflow-wrap: anywhere; }
.finding-remediation { font-size: 12px; color: #E5E5E5; margin: 0; word-break: break-word; overflow-wrap: anywhere; }
.finding-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.empty-state { text-align: center; padding: 26px 16px; border: 1px dashed #2A2A2A; border-radius: 8px; background: #0A0A0A; overflow-wrap: anywhere; }
.empty-title { font-size: 14px; font-weight: 700; color: #FFFFFF; }
.empty-body { font-size: 12px; color: #A3A3A3; margin-top: 4px; }
.footer { flex: none; padding: 10px 20px; background: #0A0A0A; border-top: 1px solid #1F1F1F; color: #A3A3A3; font-size: 11px; text-align: center; overflow-wrap: anywhere; }
@media (max-height: 760px) {
	.topbar { padding: 10px 20px; }
	.actions-bar { padding: 8px 20px; }
	.content { padding: 12px 20px 16px; gap: 12px; }
	.panel { padding: 12px 14px; }
	.findings-panel { gap: 10px; }
	.finding-card { padding: 8px 12px; gap: 5px; }
	.footer { padding: 8px 20px; }
}
.hidden { display: none !important; }
`;

const SIDEBAR_CSS = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #000000; color: #FFFFFF; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; font-size: 12px; line-height: 1.4; }
button { font-family: inherit; font-size: inherit; color: inherit; }
button:focus-visible { outline: 2px solid #FF0000; outline-offset: 2px; }
.sidebar { padding: 10px 12px 14px; display: flex; flex-direction: column; gap: 10px; background: #000000; min-width: 0; }
.sidebar-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px; min-width: 0; }
.sidebar-header > div { min-width: 0; flex: 1 1 auto; }
.sidebar-title { margin: 0; font-size: 13px; font-weight: 700; color: #FFFFFF; overflow-wrap: anywhere; }
.sidebar-subtitle { font-size: 10px; color: #A3A3A3; margin-top: 1px; overflow-wrap: anywhere; }
.zdr-badge { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; padding: 2px 7px; border: 1px solid #2A2A2A; border-radius: 999px; background: #111111; color: #E5E5E5; font-size: 10px; font-weight: 600; white-space: nowrap; flex: 0 1 auto; }
.section-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.6px; color: #A3A3A3; font-weight: 700; }
.mode-list { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.mode-btn { appearance: none; text-align: left; border: 1px solid #1F1F1F; border-left: 3px solid #2A2A2A; background: #0A0A0A; color: #FFFFFF; border-radius: 6px; padding: 8px 10px; cursor: pointer; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.mode-btn:hover:not(:disabled) { border-color: #FFFFFF; border-left-color: #FF0000; background: #111111; }
.mode-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.mode-name { font-size: 12px; font-weight: 700; color: #FFFFFF; overflow-wrap: anywhere; }
.mode-desc { font-size: 10px; color: #A3A3A3; overflow-wrap: anywhere; }
.btn { appearance: none; border: 1px solid #2A2A2A; background: #111111; color: #E5E5E5; border-radius: 4px; padding: 6px 10px; font-weight: 600; cursor: pointer; max-width: 100%; }
.btn:hover:not(:disabled) { border-color: #FFFFFF; color: #FFFFFF; }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-primary { background: #FF0000; border-color: #FF0000; color: #FFFFFF; font-weight: 700; }
.btn-primary:hover:not(:disabled) { background: #D90000; border-color: #D90000; }
.btn-row { display: flex; gap: 6px; flex-wrap: wrap; min-width: 0; }
.btn-row .btn { flex: 1 1 auto; }
.report-card { background: #0A0A0A; border: 1px solid #1F1F1F; border-radius: 6px; padding: 10px; display: flex; flex-direction: column; gap: 6px; cursor: pointer; min-width: 0; }
.report-card:hover { border-color: #FFFFFF; background: #111111; }
.report-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 8px; min-width: 0; }
.report-mode { font-size: 11px; font-weight: 700; color: #E5E5E5; min-width: 0; overflow-wrap: anywhere; }
.report-score { font-size: 16px; font-weight: 800; color: #FFFFFF; }
.report-grade { font-size: 11px; font-weight: 700; margin-left: 4px; }
.report-counts { display: flex; gap: 4px; flex-wrap: wrap; min-width: 0; }
.count-chip { font-size: 10px; padding: 1px 5px; border-radius: 3px; background: #111111; border: 1px solid #1F1F1F; color: #E5E5E5; }
.count-chip.critical { color: #FF0000; border-color: #FF0000; }
.count-chip.high { color: #D90000; }
.count-chip.medium { color: #E5E5E5; }
.count-chip.low { color: #A3A3A3; }
.empty-note { font-size: 11px; color: #A3A3A3; padding: 8px; border: 1px dashed #2A2A2A; border-radius: 6px; text-align: center; overflow-wrap: anywhere; }
.status-line { font-size: 10px; color: #A3A3A3; min-height: 14px; word-break: break-word; overflow-wrap: anywhere; }
.sidebar-footer { font-size: 10px; color: #A3A3A3; border-top: 1px solid #1F1F1F; padding-top: 8px; text-align: center; overflow-wrap: anywhere; }
`;

const STUDIO_SCRIPT = `
(function () {
	'use strict';
	var L = INITIAL.labels;
	var MODES = INITIAL.modes || ['debug', 'tech-debt', 'security', 'architecture'];
	var SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
	var GRADE_COLORS = { A: '#FFFFFF', B: '#E5E5E5', C: '#A3A3A3', D: '#D90000', F: '#FF0000' };
	var SEVERITY_COLORS = { critical: '#FF0000', high: '#D90000', medium: '#E5E5E5', low: '#A3A3A3', info: '#FFFFFF' };
	var METRIC_KEYS_BY_MODE = {
		'debug': ['stackFrames', 'correlatedFrames', 'crashHazards'],
		'tech-debt': ['averageComplexity', 'maxComplexity', 'duplicateBlocks', 'estimatedDebtMinutes'],
		'security': ['secretsDetected', 'telemetryViolations', 'zdrStatus'],
		'architecture': ['circularImportCycles', 'importEdges', 'blockingCallsInAsync']
	};
	var vscode = (typeof acquireVsCodeApi === 'function') ? acquireVsCodeApi() : { postMessage: function () { } };
	var state = {
		mode: INITIAL.initialMode,
		reports: INITIAL.initialReports || {},
		severityFilter: 'all',
		searchQuery: '',
		busy: false,
		statusMessage: L.statusReady,
		statusIsError: false
	};
	var RING_CIRCUMFERENCE = 2 * Math.PI * 52;

	function $(id) { return document.getElementById(id); }
	function clearNode(node) { while (node.firstChild) { node.removeChild(node.firstChild); } }
	function mk(tag, className, text) {
		var node = document.createElement(tag);
		if (className) { node.className = className; }
		if (text !== undefined && text !== null) { node.textContent = String(text); }
		return node;
	}
	function post(message) { vscode.postMessage(message); }
	function currentReport() { return state.reports[state.mode] || null; }
	function formatValue(value) {
		if (value === undefined || value === null) { return '-'; }
		return String(value);
	}
	function metricLabel(key) {
		if (L.metricLabels && L.metricLabels[key]) { return L.metricLabels[key]; }
		return key.replace(/([A-Z])/g, ' $1').replace(/^./, function (c) { return c.toUpperCase(); }).replace(/_/g, ' ');
	}
	function applyStaticLabels() {
		$('brand-title').textContent = L.appTitle;
		$('brand-subtitle').textContent = L.appTagline;
		$('zdr-badge-text').textContent = L.zdrBadge;
		$('severity-breakdown-title').textContent = L.severityBreakdown;
		$('metrics-title').textContent = L.metricsTitle;
		$('log-panel-title').textContent = L.logPanelTitle;
		$('error-log-input').placeholder = L.logPlaceholder;
		$('error-log-input').value = INITIAL.initialErrorLog || '';
		$('analyze-log-btn').textContent = L.analyzeLogButton;
		$('clear-log-btn').textContent = L.clearLogButton;
		$('search-input').placeholder = L.searchPlaceholder;
		$('filter-chips').setAttribute('aria-label', L.filterAriaLabel);
		$('footer-note').textContent = L.footerNote;
		$('clear-diagnostics-btn').textContent = L.clearDiagnostics;
		$('save-brain-btn').textContent = L.saveSecondBrain;
		$('fix-swarm-btn').textContent = L.fixWithSwarm;
		$('copy-markdown-btn').textContent = L.copyMarkdown;
		$('export-markdown-btn').textContent = L.exportMarkdown;
		renderStatus();
	}
	function renderStatus() {
		var pill = $('status-pill');
		var text = $('status-text');
		$('run-btn').textContent = state.busy ? L.runButtonBusy : L.runButton;
		$('run-btn').disabled = state.busy;
		$('analyze-log-btn').disabled = state.busy;
		pill.className = 'status-pill' + (state.busy ? ' busy' : '') + (state.statusIsError ? ' error' : '');
		text.textContent = state.statusMessage || '';
	}
	function renderTabs() {
		var tabs = $('mode-tabs');
		clearNode(tabs);
		for (var i = 0; i < MODES.length; i++) {
			var mode = MODES[i];
			var active = mode === state.mode;
			var tab = mk('button', 'mode-tab' + (active ? ' active' : ''), L.modeTitles[mode]);
			tab.type = 'button';
			tab.setAttribute('role', 'tab');
			tab.setAttribute('data-mode', mode);
			tab.setAttribute('aria-selected', active ? 'true' : 'false');
			tab.addEventListener('click', (function (selectedMode) {
				return function () { selectMode(selectedMode); };
			})(mode));
			tabs.appendChild(tab);
		}
	}
	function selectMode(mode) {
		if (mode === state.mode) { return; }
		state.mode = mode;
		state.severityFilter = 'all';
		renderAll();
	}
	function renderOverview() {
		var report = currentReport();
		var ring = $('score-ring-value');
		var scoreValue = $('score-value');
		var gradeValue = $('score-grade');
		var caption = $('score-caption');
		var bar = $('severity-bar');
		var legend = $('severity-legend');
		var grid = $('metrics-grid');
		clearNode(bar);
		clearNode(legend);
		clearNode(grid);
		if (!report) {
			scoreValue.textContent = '--';
			gradeValue.textContent = '-';
			gradeValue.style.color = '#A3A3A3';
			ring.style.stroke = '#2A2A2A';
			ring.setAttribute('stroke-dasharray', String(RING_CIRCUMFERENCE));
			ring.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE));
			caption.textContent = L.modeTitles[state.mode] + ' · ' + L.scoreLabel + ' / ' + L.gradeLabel;
			bar.setAttribute('aria-label', L.severityBreakdown + ': 0');
			for (var z = 0; z < SEVERITIES.length; z++) {
				addLegendItem(legend, SEVERITIES[z], 0);
			}
			addMetricTile(grid, L.metricLabels.filesScanned, 0);
			addMetricTile(grid, L.metricLabels.linesScanned, 0);
			addMetricTile(grid, L.metricLabels.totalFindings, 0);
			return;
		}
		var score = Math.max(0, Math.min(100, Number(report.score) || 0));
		var grade = report.grade || 'F';
		scoreValue.textContent = String(score);
		gradeValue.textContent = grade;
		gradeValue.style.color = GRADE_COLORS[grade] || '#D90000';
		ring.style.stroke = GRADE_COLORS[grade] || '#D90000';
		ring.setAttribute('stroke-dasharray', String(RING_CIRCUMFERENCE));
		ring.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE * (1 - score / 100)));
		caption.textContent = L.modeTitles[report.mode] + ' · ' + L.scoreLabel + ' ' + score + ' · ' + L.gradeLabel + ' ' + grade;
		var summary = report.summary || { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
		var total = 0;
		for (var i = 0; i < SEVERITIES.length; i++) { total += Number(summary[SEVERITIES[i]]) || 0; }
		bar.setAttribute('aria-label', L.severityBreakdown + ': ' + total);
		for (var s = 0; s < SEVERITIES.length; s++) {
			var sev = SEVERITIES[s];
			var count = Number(summary[sev]) || 0;
			if (count > 0 && total > 0) {
				var seg = mk('div', 'severity-seg ' + sev);
				seg.style.width = ((count / total) * 100).toFixed(2) + '%';
				seg.title = L.severityNames[sev] + ': ' + count;
				bar.appendChild(seg);
			}
			addLegendItem(legend, sev, count);
		}
		var metrics = report.metrics || {};
		addMetricTile(grid, L.metricLabels.filesScanned, report.filesScanned);
		addMetricTile(grid, L.metricLabels.linesScanned, report.linesScanned);
		addMetricTile(grid, L.metricLabels.totalFindings, (report.findings || []).length);
		var modeKeys = METRIC_KEYS_BY_MODE[report.mode] || [];
		for (var k = 0; k < modeKeys.length; k++) {
			var key = modeKeys[k];
			var value;
			if (key === 'zdrStatus') {
				value = metrics.zdrCompliant === 'yes' ? L.zdrCompliant : L.zdrViolation;
			} else {
				value = metrics[key];
			}
			addMetricTile(grid, metricLabel(key), formatValue(value));
		}
	}
	function addLegendItem(parent, severity, count) {
		var item = mk('span', 'legend-item');
		var dot = mk('span', 'legend-dot');
		dot.style.background = SEVERITY_COLORS[severity];
		item.appendChild(dot);
		item.appendChild(mk('span', '', L.severityNames[severity] + ': ' + count));
		parent.appendChild(item);
	}
	function addMetricTile(parent, label, value) {
		var tile = mk('div', 'metric-tile');
		var labelNode = mk('div', 'metric-label', label);
		labelNode.title = label;
		tile.appendChild(labelNode);
		tile.appendChild(mk('div', 'metric-value', formatValue(value)));
		parent.appendChild(tile);
	}
	function renderLogState() {
		var panel = $('log-panel');
		var rootError = $('root-error');
		if (state.mode !== 'debug') {
			panel.classList.add('hidden');
			return;
		}
		panel.classList.remove('hidden');
		var report = currentReport();
		var root = report && report.metrics ? report.metrics.rootError : null;
		if (report && root && root !== 'none') {
			rootError.textContent = L.rootErrorLabel + ': ' + root;
			rootError.classList.remove('hidden');
		} else {
			rootError.textContent = '';
			rootError.classList.add('hidden');
		}
	}
	function openLocation(finding) {
		post({ type: 'openLocation', filePath: finding.filePath, line: finding.line, column: finding.column });
	}
	function buildChip(parent, severity, label, count) {
		var chip = mk('button', 'filter-chip' + (state.severityFilter === severity ? ' active' : ''), label + ' (' + count + ')');
		chip.type = 'button';
		chip.addEventListener('click', function () {
			state.severityFilter = severity;
			renderFindings();
		});
		parent.appendChild(chip);
	}
	function appendEmptyState(parent, titleText, bodyText) {
		var wrap = mk('div', 'empty-state');
		wrap.appendChild(mk('div', 'empty-title', titleText));
		wrap.appendChild(mk('div', 'empty-body', bodyText));
		parent.appendChild(wrap);
	}
	function createFindingCard(finding) {
		var card = mk('div', 'finding-card sev-' + finding.severity);
		card.tabIndex = 0;
		card.setAttribute('role', 'button');
		card.setAttribute('aria-label', finding.title + ' - ' + L.openInEditor);
		card.addEventListener('click', function () { openLocation(finding); });
		card.addEventListener('keydown', function (event) {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				openLocation(finding);
			}
		});
		var top = mk('div', 'finding-top');
		var titleRow = mk('div', 'finding-title-row');
		titleRow.appendChild(mk('span', 'sev-badge ' + finding.severity, L.severityNames[finding.severity] || finding.severity));
		titleRow.appendChild(mk('span', 'rule-id', finding.ruleId));
		titleRow.appendChild(mk('span', 'finding-title', finding.title));
		top.appendChild(titleRow);
		var location = mk('button', 'finding-location', L.locationLabel + ': ' + finding.filePath + ':' + finding.line + ':' + finding.column);
		location.type = 'button';
		location.addEventListener('click', function (event) { event.stopPropagation(); openLocation(finding); });
		top.appendChild(location);
		card.appendChild(top);
		if (finding.cwe || finding.owasp) {
			var meta = mk('div', 'finding-meta');
			if (finding.cwe) { meta.appendChild(mk('span', 'meta-chip', finding.cwe)); }
			if (finding.owasp) { meta.appendChild(mk('span', 'meta-chip', finding.owasp)); }
			card.appendChild(meta);
		}
		if (finding.snippet) {
			card.appendChild(mk('pre', 'finding-snippet', finding.snippet));
		}
		card.appendChild(mk('p', 'finding-message', finding.message));
		card.appendChild(mk('p', 'finding-remediation', L.remediationLabel + ': ' + finding.remediation));
		var actions = mk('div', 'finding-actions');
		var openButton = mk('button', 'btn', L.openInEditor);
		openButton.type = 'button';
		openButton.addEventListener('click', function (event) { event.stopPropagation(); openLocation(finding); });
		actions.appendChild(openButton);
		card.appendChild(actions);
		return card;
	}
	function renderFindings() {
		var report = currentReport();
		var list = $('findings-list');
		var title = $('findings-title');
		var chips = $('filter-chips');
		clearNode(list);
		clearNode(chips);
		var findings = report ? (report.findings || []) : [];
		var summary = report && report.summary ? report.summary : { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
		title.textContent = L.findingsTitle + ' (' + findings.length + ')';
		buildChip(chips, 'all', L.filterAll, findings.length);
		for (var i = 0; i < SEVERITIES.length; i++) {
			buildChip(chips, SEVERITIES[i], L.severityNames[SEVERITIES[i]], Number(summary[SEVERITIES[i]]) || 0);
		}
		if (!report) {
			appendEmptyState(list, L.emptyNoReportTitle, L.emptyNoReportBody);
			return;
		}
		if (findings.length === 0) {
			appendEmptyState(list, L.emptyNoFindingsTitle, L.emptyNoFindingsBody);
			return;
		}
		var query = state.searchQuery.trim().toLowerCase();
		var filtered = [];
		for (var f = 0; f < findings.length; f++) {
			var finding = findings[f];
			if (state.severityFilter !== 'all' && finding.severity !== state.severityFilter) { continue; }
			if (query.length > 0) {
				var haystack = [finding.title, finding.ruleId, finding.filePath, finding.message, finding.cwe || '', finding.owasp || ''].join(' ').toLowerCase();
				if (haystack.indexOf(query) === -1) { continue; }
			}
			filtered.push(finding);
		}
		if (filtered.length === 0) {
			appendEmptyState(list, L.emptyFilteredTitle, L.emptyFilteredBody);
			return;
		}
		for (var r = 0; r < filtered.length; r++) {
			list.appendChild(createFindingCard(filtered[r]));
		}
	}
	function renderAll() {
		renderTabs();
		renderOverview();
		renderLogState();
		renderFindings();
		renderStatus();
	}
	function runCurrentMode() {
		if (state.busy) { return; }
		state.busy = true;
		state.statusMessage = L.statusAnalyzing;
		state.statusIsError = false;
		renderStatus();
		var errorLog = state.mode === 'debug' ? $('error-log-input').value : undefined;
		post({ type: 'run', mode: state.mode, errorLog: errorLog });
	}
	function requireReport() {
		var report = currentReport();
		if (!report) {
			state.statusMessage = L.statusNoReport;
			state.statusIsError = true;
			renderStatus();
			return false;
		}
		state.statusIsError = false;
		return true;
	}
	function wireEvents() {
		$('run-btn').addEventListener('click', runCurrentMode);
		$('analyze-log-btn').addEventListener('click', function () {
			if (state.mode !== 'debug') { selectMode('debug'); }
			runCurrentMode();
		});
		$('clear-log-btn').addEventListener('click', function () {
			$('error-log-input').value = '';
			$('root-error').classList.add('hidden');
			$('root-error').textContent = '';
		});
		$('clear-diagnostics-btn').addEventListener('click', function () {
			post({ type: 'clearDiagnostics' });
		});
		$('save-brain-btn').addEventListener('click', function () {
			if (requireReport()) { post({ type: 'saveToSecondBrain', mode: state.mode }); }
		});
		$('fix-swarm-btn').addEventListener('click', function () {
			if (requireReport()) { post({ type: 'fixWithSwarm', mode: state.mode }); }
		});
		$('copy-markdown-btn').addEventListener('click', function () {
			if (requireReport()) { post({ type: 'copyMarkdown', mode: state.mode }); }
		});
		$('export-markdown-btn').addEventListener('click', function () {
			if (requireReport()) { post({ type: 'exportMarkdown', mode: state.mode }); }
		});
		$('search-input').addEventListener('input', function (event) {
			state.searchQuery = event.target.value || '';
			renderFindings();
		});
	}
	window.addEventListener('message', function (event) {
		var message = event.data;
		if (!message || typeof message.type !== 'string') { return; }
		if (message.type === 'report' && message.report) {
			state.reports[message.report.mode] = message.report;
			if (message.mode && typeof message.mode === 'string' && L.modeTitles[message.mode]) { state.mode = message.mode; }
			state.busy = false;
			state.statusMessage = L.statusReportLoaded;
			state.statusIsError = false;
			renderAll();
		} else if (message.type === 'status') {
			if (typeof message.message === 'string') { state.statusMessage = message.message; }
			state.busy = !!message.busy;
			state.statusIsError = !!message.isError;
			renderStatus();
		} else if (message.type === 'reports' && message.reports) {
			state.reports = message.reports;
			if (message.mode && L.modeTitles[message.mode]) { state.mode = message.mode; }
			renderAll();
		}
	});
	applyStaticLabels();
	wireEvents();
	renderAll();
	post({ type: 'ready' });
})();
`;

export interface IAnalysisStudioHtmlOptions {
	readonly nonce: string;
	readonly initialMode?: OCodeAnalysisMode;
	readonly initialReports?: Partial<Record<OCodeAnalysisMode, IAnalysisReport>>;
	readonly initialErrorLog?: string;
	readonly isTurkish?: boolean;
}

/**
 * Builds the full self-contained Analysis Studio webview HTML document.
 */
export function buildAnalysisStudioHtml(options: IAnalysisStudioHtmlOptions): string {
	const isTurkish = options.isTurkish ?? isOCodeTurkishLanguage();
	const safeNonce = sanitizeNonce(options.nonce);
	const labels = getAnalysisStudioLabels(isTurkish);
	const payload: IAnalysisStudioInitialPayload = {
		isTurkish,
		modes: OCODE_ANALYSIS_MODES,
		initialMode: options.initialMode ?? 'debug',
		initialReports: options.initialReports ?? {},
		initialErrorLog: options.initialErrorLog ?? '',
		labels,
	};
	const payloadJson = serializeForInlineScript(payload);
	const csp = buildContentSecurityPolicy(safeNonce);
	const lang = isTurkish ? 'tr' : 'en';

	return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(labels.appTitle)}</title>
<style>${STUDIO_CSS}</style>
</head>
<body>
<div class="app">
	<header class="topbar">
		<div class="brand">
			<div>
				<h1 class="brand-title" id="brand-title"></h1>
				<p class="brand-subtitle" id="brand-subtitle"></p>
			</div>
		</div>
		<span class="zdr-badge"><span id="zdr-badge-text"></span></span>
	</header>
	<nav class="mode-tabs" id="mode-tabs" role="tablist" aria-label="${escapeHtml(labels.appTitle)}"></nav>
	<div class="actions-bar">
		<button type="button" class="btn btn-primary" id="run-btn"></button>
		<button type="button" class="btn" id="clear-diagnostics-btn"></button>
		<button type="button" class="btn" id="save-brain-btn"></button>
		<button type="button" class="btn" id="fix-swarm-btn"></button>
		<button type="button" class="btn" id="copy-markdown-btn"></button>
		<button type="button" class="btn" id="export-markdown-btn"></button>
		<div class="status-pill" id="status-pill" role="status" aria-live="polite"><span class="status-spinner" aria-hidden="true"></span><span id="status-text"></span></div>
	</div>
	<main class="content">
		<section class="overview-grid" aria-live="polite">
			<div class="score-card" id="score-card">
				<div class="score-ring-wrap">
					<svg class="score-ring" viewBox="0 0 120 120" aria-hidden="true">
						<circle class="score-ring-track" cx="60" cy="60" r="52"></circle>
						<circle class="score-ring-value" id="score-ring-value" cx="60" cy="60" r="52" stroke-dasharray="326.73" stroke-dashoffset="326.73"></circle>
					</svg>
					<div class="score-center">
						<div class="score-value" id="score-value">--</div>
						<div class="score-grade" id="score-grade">-</div>
					</div>
				</div>
				<div class="score-caption" id="score-caption"></div>
			</div>
			<div class="panel summary-panel">
				<h2 class="panel-title" id="severity-breakdown-title"></h2>
				<div class="severity-bar" id="severity-bar" role="img"></div>
				<div class="severity-legend" id="severity-legend"></div>
				<h2 class="panel-title" id="metrics-title" style="margin-top: 4px;"></h2>
				<div class="metrics-grid" id="metrics-grid"></div>
			</div>
		</section>
		<section class="panel log-panel" id="log-panel">
			<h2 class="panel-title" id="log-panel-title"></h2>
			<textarea class="log-textarea" id="error-log-input" spellcheck="false"></textarea>
			<div class="log-actions">
				<button type="button" class="btn btn-primary" id="analyze-log-btn"></button>
				<button type="button" class="btn" id="clear-log-btn"></button>
				<div class="root-error hidden" id="root-error"></div>
			</div>
		</section>
		<section class="panel findings-panel">
			<div class="findings-header">
				<h2 class="panel-title" id="findings-title" style="margin: 0;"></h2>
				<div class="findings-toolbar">
					<div class="filter-chips" id="filter-chips" role="group"></div>
					<input type="search" class="search-input" id="search-input" spellcheck="false">
				</div>
			</div>
			<div class="findings-list" id="findings-list"></div>
		</section>
	</main>
	<footer class="footer" id="footer-note"></footer>
</div>
<script nonce="${safeNonce}">
const INITIAL = ${payloadJson};
${STUDIO_SCRIPT}
</script>
</body>
</html>
`;
}

const SIDEBAR_SCRIPT = `
(function () {
	'use strict';
	var L = INITIAL.labels;
	var MODES = INITIAL.modes || ['debug', 'tech-debt', 'security', 'architecture'];
	var SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
	var GRADE_COLORS = { A: '#FFFFFF', B: '#E5E5E5', C: '#A3A3A3', D: '#D90000', F: '#FF0000' };
	var vscode = (typeof acquireVsCodeApi === 'function') ? acquireVsCodeApi() : { postMessage: function () { } };
	var latestReport = INITIAL.initialReport || null;
	var busy = false;

	function $(id) { return document.getElementById(id); }
	function clearNode(node) { while (node.firstChild) { node.removeChild(node.firstChild); } }
	function mk(tag, className, text) {
		var node = document.createElement(tag);
		if (className) { node.className = className; }
		if (text !== undefined && text !== null) { node.textContent = String(text); }
		return node;
	}
	function post(message) { vscode.postMessage(message); }
	function setBusy(value) {
		busy = !!value;
		var buttons = document.querySelectorAll('.mode-btn, #clear-diagnostics-btn');
		for (var i = 0; i < buttons.length; i++) { buttons[i].disabled = busy; }
	}
	function renderStatic() {
		$('sidebar-title').textContent = L.title;
		$('sidebar-subtitle').textContent = L.subtitle;
		$('zdr-badge-text').textContent = L.zdrBadge;
		$('quick-actions-label').textContent = L.quickActions;
		$('latest-report-label').textContent = L.latestReport;
		$('open-studio-btn').textContent = L.openStudio;
		$('clear-diagnostics-btn').textContent = L.clearDiagnostics;
		$('sidebar-footer').textContent = L.footer;
		$('status-line').textContent = L.statusReady;
		var list = $('mode-list');
		clearNode(list);
		for (var i = 0; i < MODES.length; i++) {
			var mode = MODES[i];
			var btn = mk('button', 'mode-btn');
			btn.type = 'button';
			btn.setAttribute('data-mode', mode);
			btn.appendChild(mk('span', 'mode-name', L.modeTitles[mode]));
			btn.appendChild(mk('span', 'mode-desc', L.modeDescriptions[mode]));
			btn.addEventListener('click', (function (selectedMode) {
				return function () { if (!busy) { post({ type: 'run', mode: selectedMode }); } };
			})(mode));
			list.appendChild(btn);
		}
	}
	function renderReport() {
		var container = $('report-container');
		clearNode(container);
		if (!latestReport) {
			container.appendChild(mk('div', 'empty-note', L.noReport));
			return;
		}
		var card = mk('div', 'report-card');
		card.tabIndex = 0;
		card.setAttribute('role', 'button');
		card.addEventListener('click', function () { post({ type: 'openStudio' }); });
		card.addEventListener('keydown', function (event) {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				post({ type: 'openStudio' });
			}
		});
		var head = mk('div', 'report-head');
		head.appendChild(mk('span', 'report-mode', L.modeTitles[latestReport.mode] || latestReport.mode));
		var scoreWrap = mk('span');
		scoreWrap.appendChild(mk('span', 'report-score', String(latestReport.score)));
		var grade = mk('span', 'report-grade', latestReport.grade);
		grade.style.color = GRADE_COLORS[latestReport.grade] || '#D90000';
		scoreWrap.appendChild(grade);
		head.appendChild(scoreWrap);
		card.appendChild(head);
		var counts = mk('div', 'report-counts');
		var summary = latestReport.summary || {};
		for (var i = 0; i < SEVERITIES.length; i++) {
			var sev = SEVERITIES[i];
			var count = Number(summary[sev]) || 0;
			if (count > 0) { counts.appendChild(mk('span', 'count-chip ' + sev, sev.toUpperCase() + ' ' + count)); }
		}
		if (!counts.firstChild) { counts.appendChild(mk('span', 'count-chip', '0')); }
		card.appendChild(counts);
		container.appendChild(card);
	}
	function wireEvents() {
		$('open-studio-btn').addEventListener('click', function () { post({ type: 'openStudio' }); });
		$('clear-diagnostics-btn').addEventListener('click', function () { post({ type: 'clearDiagnostics' }); });
		window.addEventListener('message', function (event) {
			var message = event.data;
			if (!message || typeof message.type !== 'string') { return; }
			if (message.type === 'sidebarState') {
				if (message.report) { latestReport = message.report; }
				if (typeof message.busy === 'boolean') { setBusy(message.busy); }
				renderReport();
				if (typeof message.status === 'string') { $('status-line').textContent = message.status; }
			} else if (message.type === 'status') {
				if (typeof message.message === 'string') { $('status-line').textContent = message.message; }
				if (typeof message.busy === 'boolean') { setBusy(message.busy); }
			}
		});
	}
	renderStatic();
	renderReport();
	wireEvents();
	post({ type: 'ready' });
})();
`;

export interface IAnalysisSidebarHtmlOptions {
	readonly nonce: string;
	readonly initialReport?: IAnalysisReport;
	readonly isTurkish?: boolean;
}

/**
 * Builds the compact Activity Bar sidebar webview HTML document with quick run
 * buttons for all four analysis modes.
 */
export function buildAnalysisSidebarHtml(options: IAnalysisSidebarHtmlOptions): string {
	const isTurkish = options.isTurkish ?? isOCodeTurkishLanguage();
	const safeNonce = sanitizeNonce(options.nonce);
	const labels = getAnalysisSidebarLabels(isTurkish);
	const payload: IAnalysisSidebarInitialPayload = {
		isTurkish,
		modes: OCODE_ANALYSIS_MODES,
		...(options.initialReport ? { initialReport: options.initialReport } : {}),
		labels,
	};
	const payloadJson = serializeForInlineScript(payload);
	const csp = buildContentSecurityPolicy(safeNonce);
	const lang = isTurkish ? 'tr' : 'en';

	return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(labels.title)}</title>
<style>${SIDEBAR_CSS}</style>
</head>
<body>
<div class="sidebar">
	<div class="sidebar-header">
		<div>
			<h1 class="sidebar-title" id="sidebar-title"></h1>
			<div class="sidebar-subtitle" id="sidebar-subtitle"></div>
		</div>
		<span class="zdr-badge"><span id="zdr-badge-text"></span></span>
	</div>
	<div class="section-label" id="quick-actions-label"></div>
	<div class="mode-list" id="mode-list"></div>
	<div class="btn-row">
		<button type="button" class="btn btn-primary" id="open-studio-btn"></button>
		<button type="button" class="btn" id="clear-diagnostics-btn"></button>
	</div>
	<div class="section-label" id="latest-report-label"></div>
	<div id="report-container"></div>
	<div class="status-line" id="status-line" role="status" aria-live="polite"></div>
	<div class="sidebar-footer" id="sidebar-footer"></div>
</div>
<script nonce="${safeNonce}">
const INITIAL = ${payloadJson};
${SIDEBAR_SCRIPT}
</script>
</body>
</html>
`;
}
