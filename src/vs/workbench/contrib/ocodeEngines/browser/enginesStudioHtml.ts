/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code - Embedded Creative & Office Engines Studio HTML renderer.
 *
 * Pure module (no workbench imports) generating:
 *  1. The Activity Bar sidebar launcher webview (live runtime badges + 1-click open).
 *  2. The full-screen interactive O Code Creative & Office Engines Studio webview
 *     with four live tabs: Godot Engine Core, Blender 3D Core, Motion Video Core,
 *     and LibreOffice Document Core (Writer, Calc & Impress).
 *
 * Design rules: pure O Code logo palette (pitch black `#000000` viewports,
 * `#0A0A0A` / `#111111` panels, `#1F1F1F` / `#2A2A2A` borders, `#FFFFFF` /
 * `#E5E5E5` text, `#FF0000` crimson accents; zero blue or purple), Title Case
 * UI labels, English + Turkish, zero external CDN scripts or telemetry.
 */

import {
	IGodotProjectBundle,
	ILibreOfficeOfficeBundle,
	IMotionComposition,
} from '../../../../platform/ocode/common/ocodeEnginesTypes.js';
import {
	createCone,
	createCube,
	createCylinder,
	createOCode3DLogoParts,
	createOCodeLogoScene,
	createTerrainGrid,
	createTorus,
	createUvSphere,
	exportSceneToBlenderPython,
	getOCodeLogoGrid,
} from '../common/blenderCore.js';
import { scaffoldGodotProject } from '../common/godotCore.js';
import {
	generateOfficeFromPrompt,
	getDefaultPresentation,
	getDefaultSpreadsheet,
	getDefaultWriterDocument,
	serializeCsv,
	serializeFodp,
	serializeFods,
	serializeFodt,
	serializeWriterMarkdown,
} from '../common/libreofficeCore.js';
import { getMotionPresets } from '../common/motionCore.js';

export function isTurkishLanguage(language: string): boolean {
	return (language ?? '').toLowerCase().startsWith('tr');
}

const EN = {
	// Core
	appTitle: 'O Code Creative & Office Engines Studio',
	appSubtitle: 'Local Embedded Runtimes · Zero Data Retention',
	tabGodot: 'Godot Engine Core',
	tabBlender: 'Blender 3D Core',
	tabMotion: 'Motion Video Core',
	tabLibreoffice: 'LibreOffice Document Core',
	detectRuntimes: 'Detect Runtimes',
	detecting: 'Detecting...',
	runtimeEmbedded: 'Embedded',
	runtimeSystem: 'System',
	runtimeMissing: 'Not Installed',
	runtimeViewportOnly: 'Viewport',
	runtimeViewportReady: 'Ready',
	runtimeOfficeReady: 'ODF Ready',
	runtimeDetected: 'Runtimes detected.',
	runtimeDetectFailed: 'Runtime detection unavailable.',
	installing: 'Installing...',
	installGodot: 'Install Embedded Godot 4',
	installBlender: 'Install Blender',
	installFfmpeg: 'Install FFmpeg',
	installLibreoffice: 'Install LibreOffice',
	consoleTitle: 'Engine Console',
	clear: 'Clear',
	zdrNote: '100% Local · Zero Telemetry',
	workspaceError: 'Open a folder or workspace first to write files.',
	filesWritten: 'Wrote {0} files to {1}',
	engineFailed: 'Engine failed: {0}',
	engineCompleted: 'Completed in {0} ms (exit {1})',
	noConsoleOutput: 'No engine output yet. Actions appear here.',
	selectedLabel: 'Selected',
	installStarted: 'Downloading portable runtime into ~/.o-code/engines/ ... This can take a few minutes.',
	installDone: 'Runtime installed: {0}',
	installFailed: 'Install failed: {0}',
	openStudio: 'Open Full Studio',
	openGodot: 'Open Godot Core',
	openBlender: 'Open Blender Core',
	openMotion: 'Open Motion Core',
	openLibreoffice: 'Open LibreOffice Core',
	secondsSuffix: 's',

	// Godot
	godotTemplatesTitle: 'Project Templates',
	templatePlatformer: '2D Platformer',
	templateArena: '3D Arena',
	templateTopdown: 'Topdown RPG',
	templateAi: 'AI Sandbox',
	projectName: 'Project Name',
	applyTemplate: 'Apply Template',
	godotPromptTitle: 'Prompt to Scene',
	godotPromptPlaceholder: 'Describe a scene, e.g. 3D arena with 6 enemies, 8 coins and 3 platforms',
	generateFromPrompt: 'Generate from Prompt',
	generating: 'Generating...',
	sceneTree: 'Scene Tree',
	inspector: 'Inspector',
	nodeName: 'Node',
	position: 'Position',
	rotation: 'Rotation (Degrees)',
	scale: 'Scale',
	color: 'Color',
	gameSettings: 'Game Settings',
	speed: 'Speed',
	gravity: 'Gravity',
	jumpVelocity: 'Jump Velocity',
	generatedFiles: 'Generated Files',
	play: 'Play',
	pause: 'Pause',
	reset: 'Reset',
	stop: 'Stop',
	state: 'State',
	template: 'Template',
	score: 'Score',
	stateRunning: 'Running',
	statePaused: 'Paused',
	writeProject: 'Write Project to Workspace',
	runHeadless: 'Run Headless Godot Core',
	controls2d: 'A / D Move · Space Jump · Click Viewport to Focus',
	controls3d: 'WASD Move · Space Jump · Click Viewport to Focus',
	controlsTopdown: 'WASD Move · Explore the Village · Click Viewport to Focus',
	selectNodeHint: 'Select a node in the Scene Tree.',
	writingProject: 'Writing Godot Project...',
	runningHeadless: 'Running Headless Godot Core...',
	projectWritten: 'Godot project written to workspace: {0}',
	headlessDone: 'Godot Core finished with exit code {0}',
	overlayGame: 'Live Game Viewport · Embedded Runtime',

	// Blender
	addPrimitive: 'Add Primitive',
	primCube: 'Cube',
	primSphere: 'Sphere',
	primTorus: 'Torus',
	primCylinder: 'Cylinder',
	primCone: 'Cone',
	primTerrain: 'Terrain',
	primLogo: 'O Code 3D Logo',
	blenderPromptTitle: 'Prompt to 3D Scene',
	blenderPromptPlaceholder: 'Describe a 3D scene, e.g. low poly terrain with 5 rocks and red sun',
	sceneObjects: 'Scene Objects',
	transformMaterial: 'Transform & Material',
	material: 'Material',
	baseColor: 'Base Color',
	metallic: 'Metallic',
	roughness: 'Roughness',
	duplicate: 'Duplicate',
	delete: 'Delete',
	resetView: 'Reset View',
	frontView: 'Front',
	topView: 'Top',
	wireframe: 'Wireframe',
	autoRotate: 'Auto-Rotate',
	exportObj: 'Export .OBJ',
	exportStl: 'Export .STL',
	exportPy: 'Export .PY',
	renderBlender: 'Render Blender',
	pythonScriptTitle: 'Python bpy Script',
	overlayOrbit: 'Drag to Orbit · Wheel to Zoom · Right-Drag to Pan',
	objectsLabel: 'Objects',
	verticesLabel: 'Vertices',
	facesLabel: 'Faces',
	selectObjectHint: 'Select an object in the Scene Objects list.',
	logoCloud: 'O Code Cloud',
	logoEmblem: 'O Code V Emblem',
	blenderGenerating: 'Generating 3D Scene...',
	blenderRendered: 'Blender render saved: {0}',
	blenderExporting: 'Exporting 3D Scene...',

	// Motion
	compositionsTitle: 'Compositions',
	presetLaunch: 'O Code Launch Reel',
	presetWalkthrough: 'AI Code Walkthrough',
	presetShorts: 'Vertical Shorts Kinetic Promo',
	motionPromptTitle: 'Prompt to Motion',
	motionPromptPlaceholder: 'Describe a video, e.g. vertical 6s promo with title SHIP FASTER',
	exportTitle: 'Export',
	exportWebm: 'Export .WebM',
	exportJson: 'Export .JSON',
	renderMp4: 'Render .MP4',
	layersTitle: 'Layers',
	keyframeTimeline: 'Keyframe Timeline',
	compositionInspector: 'Composition Inspector',
	layerInspector: 'Layer Inspector',
	keyframeInspector: 'Keyframe Inspector',
	compName: 'Name',
	widthLabel: 'Width',
	heightLabel: 'Height',
	fpsLabel: 'FPS',
	durationLabel: 'Frames',
	backgroundLabel: 'Background',
	startFrame: 'Start',
	endFrame: 'End',
	opacityLabel: 'Opacity',
	textLabel: 'Text',
	fontSizeLabel: 'Font Size',
	letterSpacingLabel: 'Spacing',
	particlesLabel: 'Particles',
	cornerRadiusLabel: 'Radius',
	strokeWidthLabel: 'Stroke',
	typewriterLabel: 'Typewriter',
	accentColorLabel: 'Accent',
	addKeyframe: 'Add Keyframe',
	propertyLabel: 'Property',
	easingLabel: 'Easing',
	loop: 'Loop',
	recording: 'Recording',
	recordingFrame: 'Recording Frame {0} / {1}',
	cancel: 'Cancel',
	recordingDone: 'Video saved to {0}',
	recordingCancelled: 'Recording cancelled.',
	recordingFailed: 'Video recording is not available in this webview.',
	recordingStarted: 'Rendering frames in real time...',
	mp4Started: 'Encoding .MP4 with FFmpeg Core...',
	mp4Done: 'MP4 saved to {0}',
	jsonSaved: 'Motion JSON saved to {0}',
	motionGenerating: 'Generating Motion Composition...',
	noKeyframes: 'No keyframes on this layer yet.',
	compBadge: 'Composition',
	resolutionLabel: 'Resolution',
	frameLabel: 'Frame',
	mp4NeedsWebm: 'Rendering .WebM first, then encoding .MP4 via FFmpeg Core...',
	ffmpegMissing: 'FFmpeg is not installed. Click Install Embedded FFmpeg first.',
	generatedComposition: 'Prompt composition loaded.',
	recordingTip: 'Keep this tab visible while recording.',
	keyframesBadge: 'Keyframes',

	// LibreOffice Document Core
	officeModesTitle: 'Document Mode',
	officeModeLabel: 'Mode',
	officeModeWriter: 'Writer',
	officeModeCalc: 'Calc',
	officeModeImpress: 'Impress',
	officeTemplatesTitle: 'Quick Templates',
	officeTemplateLaunchSpec: 'Launch Spec',
	officeTemplateBudgetRoi: 'Budget & ROI',
	officeTemplateLaunchDeck: 'Launch Deck',
	officeTemplateMeetingBrief: 'Meeting Brief',
	officePromptTitle: 'AI Office Prompt',
	officePromptPlaceholder: 'Describe a document, budget or deck, e.g. Q1 launch budget with 250000 revenue',
	officeGenerate: 'Generate Office Document',
	officeOutlineTitle: 'Document Outline',
	officeSlideFilmstrip: 'Slides',
	officeFormulaSummary: 'Formulas',
	officeWordCount: 'Words',
	officeSectionCount: 'Sections',
	officeFormulaCount: 'Formulas',
	officeErrorCount: 'Errors',
	officeRowsLabel: 'Rows',
	officeCellLabel: 'Cell',
	officeFormulaBarLabel: 'Formula Bar',
	officeSlideCounter: 'Slide {0} / {1}',
	officePrevSlide: 'Previous',
	officeNextSlide: 'Next',
	officeSpeakerNotes: 'Footer & Notes',
	officeInspectorWriter: 'Document Inspector',
	officeInspectorCalc: 'Cell Inspector',
	officeInspectorImpress: 'Slide Inspector',
	officeDocTitle: 'Title',
	officeDocSubtitle: 'Subtitle',
	officeDocAuthor: 'Author',
	officeDocDate: 'Date',
	officeSectionHeading: 'Heading',
	officeSectionParagraphs: 'Paragraphs',
	officeSectionBullets: 'Bullets',
	officeSectionCallout: 'Callout',
	officeMetricsTitle: 'Summary Metrics',
	officeCellRaw: 'Raw Value / Formula',
	officeCellFormat: 'Number Format',
	officeCellBold: 'Bold',
	officeCellEvaluated: 'Evaluated Value',
	officeCellError: 'Error',
	officeFormatText: 'Text',
	officeFormatNumber: 'Number',
	officeFormatCurrency: 'Currency',
	officeFormatPercent: 'Percent',
	officeSlideTitle: 'Slide Title',
	officeSlideSubtitle: 'Slide Subtitle',
	officeSlideLayout: 'Layout',
	officeSlideBullets: 'Bullets',
	officeSlideFooter: 'Footer',
	officeLayoutTitle: 'Title',
	officeLayoutMetrics: 'Metrics',
	officeLayoutTwoColumn: 'Two-Column',
	officeLayoutRoadmap: 'Roadmap',
	officeLayoutClosing: 'Closing',
	officeAddSlide: 'Add Slide',
	officeDeleteSlide: 'Delete Slide',
	officeDeleteLastSlide: 'At least one slide is required.',
	officeActionsTitle: 'Workspace & Headless LibreOffice',
	officeWriteDocument: 'Write OpenDocument',
	officeConvertPdf: 'Convert to PDF',
	officeConvertDocx: 'Convert to DOCX',
	officeConvertXlsx: 'Convert to XLSX',
	officeConvertPptx: 'Convert to PPTX',
	officeWriting: 'Writing OpenDocument bundle...',
	officeConverting: 'Converting with headless LibreOffice Core...',
	officeGenerated: 'Office document generated: {0}',
	officeConverted: 'Converted document saved: {0}',
	officeBundleWritten: 'Office files written to workspace: {0}',
	officeLibreOfficeMissing: 'LibreOffice is not installed. Click Install Embedded LibreOffice or configure ocode.engines.libreofficePath.',
	officeSlideAdded: 'Slide added.',
	officeSlideDeleted: 'Slide deleted.',
	officeTemplateLoaded: 'Template loaded: {0}',
	officeReadOnlyPreview: 'Click any cell to inspect or edit its formula.',
	officeSlideDefaultTitle: 'New Slide',
	officeSlideDefaultSubtitle: 'Generated with O Code LibreOffice Core',
	officeSlideDefaultBullet: 'Key Launch Point',
	officeSummaryMetricsTitle: 'Summary Metrics',
	officeValueLabel: 'Value',
	officeMetricLabel: 'Metric',

	// Sidebar launcher
	sidebarTitle: 'O Code Engines',
	sidebarSubtitle: 'Local Embedded Creative & Office Runtimes · Zero Data Retention',
	launcherGodotDesc: '2D / 3D game viewport, .tscn scenes, GDScript 4 and headless Godot 4 runtime.',
	launcherBlenderDesc: 'Procedural 3D orbit viewport, O Code 3D logo mesh, OBJ / STL / bpy export.',
	launcherMotionDesc: '60 FPS kinetic motion preview, keyframe timeline, WebM / MP4 video export.',
	launcherLibreofficeDesc: 'Writer documents, Calc live spreadsheets, Impress 16:9 slides, OpenDocument, PDF, DOCX, XLSX and PPTX export.',
	launcherReady: 'Built-In Viewport Ready',
	launcherDetect: 'Detect Runtimes',
	launcherZdr: '100% Local · ~/.o-code/engines · Zero Telemetry',
} as const;

type StudioStringKey = keyof typeof EN;

const TR: Record<StudioStringKey, string> = {
	// Core
	appTitle: 'O Code Yaratıcı ve Ofis Çekirdekleri Stüdyosu',
	appSubtitle: 'Yerel Gömülü Çalışma Zamanları · Sıfır Veri Saklama',
	tabGodot: 'Godot Oyun Çekirdeği',
	tabBlender: 'Blender 3B Çekirdeği',
	tabMotion: 'Motion Devinim Çekirdeği',
	tabLibreoffice: 'LibreOffice Belge Çekirdeği',
	detectRuntimes: 'Çalışma Zamanlarını Algıla',
	detecting: 'Algılanıyor...',
	runtimeEmbedded: 'Gömülü',
	runtimeSystem: 'Sistem',
	runtimeMissing: 'Kurulu Değil',
	runtimeViewportOnly: 'Görünüm',
	runtimeViewportReady: 'Hazır',
	runtimeOfficeReady: 'ODF Hazır',
	runtimeDetected: 'Çalışma zamanları algılandı.',
	runtimeDetectFailed: 'Çalışma zamanı algılama kullanılamıyor.',
	installing: 'Kuruluyor...',
	installGodot: 'Gömülü Godot 4 Kur',
	installBlender: 'Blender Kur',
	installFfmpeg: 'FFmpeg Kur',
	installLibreoffice: 'Gömülü LibreOffice Kur',
	consoleTitle: 'Çekirdek Konsolu',
	clear: 'Temizle',
	zdrNote: '%100 Yerel · Sıfır Telemetri',
	workspaceError: 'Dosya yazmak için önce bir klasör veya çalışma alanı açın.',
	filesWritten: '{1} konumuna {0} dosya yazıldı',
	engineFailed: 'Çekirdek başarısız: {0}',
	engineCompleted: '{0} ms içinde tamamlandı (çıkış {1})',
	noConsoleOutput: 'Henüz çekirdek çıktısı yok. İşlemler burada görünür.',
	selectedLabel: 'Seçili',
	installStarted: 'Taşınabilir çalışma zamanı ~/.o-code/engines/ konumuna indiriliyor... Bu birkaç dakika sürebilir.',
	installDone: 'Çalışma zamanı kuruldu: {0}',
	installFailed: 'Kurulum başarısız: {0}',
	openStudio: 'Tam Stüdyoyu Aç',
	openGodot: 'Godot Çekirdeğini Aç',
	openBlender: 'Blender Çekirdeğini Aç',
	openMotion: 'Motion Çekirdeğini Aç',
	openLibreoffice: 'LibreOffice Çekirdeğini Aç',
	secondsSuffix: 'sn',

	// Godot
	godotTemplatesTitle: 'Proje Şablonları',
	templatePlatformer: '2B Platform',
	templateArena: '3B Arena',
	templateTopdown: 'Üstten RPG',
	templateAi: 'Yapay Zeka Kum Havuzu',
	projectName: 'Proje Adı',
	applyTemplate: 'Şablonu Uygula',
	godotPromptTitle: 'İstemden Sahneye',
	godotPromptPlaceholder: 'Bir sahne tanımlayın, ör. 6 düşmanlı, 8 altınlı ve 3 platformlu 3B arena',
	generateFromPrompt: 'İstemden Üret',
	generating: 'Üretiliyor...',
	sceneTree: 'Sahne Ağacı',
	inspector: 'Denetçi',
	nodeName: 'Düğüm',
	position: 'Konum',
	rotation: 'Dönüş (Derece)',
	scale: 'Ölçek',
	color: 'Renk',
	gameSettings: 'Oyun Ayarları',
	speed: 'Hız',
	gravity: 'Yer Çekimi',
	jumpVelocity: 'Zıplama Hızı',
	generatedFiles: 'Üretilen Dosyalar',
	play: 'Oynat',
	pause: 'Duraklat',
	reset: 'Sıfırla',
	stop: 'Durdur',
	state: 'Durum',
	template: 'Şablon',
	score: 'Puan',
	stateRunning: 'Çalışıyor',
	statePaused: 'Duraklatıldı',
	writeProject: 'Projeyi Çalışma Alanına Yaz',
	runHeadless: 'Godot Çekirdeğini Başsız Çalıştır',
	controls2d: 'A / D Hareket · Boşluk Zıpla · Odak İçin Görünüme Tıkla',
	controls3d: 'WASD Hareket · Boşluk Zıpla · Odak İçin Görünüme Tıkla',
	controlsTopdown: 'WASD Hareket · Köyü Keşfet · Odak İçin Görünüme Tıkla',
	selectNodeHint: 'Sahne Ağacından bir düğüm seçin.',
	writingProject: 'Godot Projesi Yazılıyor...',
	runningHeadless: 'Godot Çekirdeği Başsız Çalıştırılıyor...',
	projectWritten: 'Godot projesi çalışma alanına yazıldı: {0}',
	headlessDone: 'Godot Çekirdeği {0} çıkış koduyla tamamlandı',
	overlayGame: 'Canlı Oyun Görünümü · Gömülü Çalışma Zamanı',

	// Blender
	addPrimitive: 'İlkel Ekle',
	primCube: 'Küp',
	primSphere: 'Küre',
	primTorus: 'Halka',
	primCylinder: 'Silindir',
	primCone: 'Koni',
	primTerrain: 'Arazi',
	primLogo: 'O Code 3B Logosu',
	blenderPromptTitle: 'İstemden 3B Sahneye',
	blenderPromptPlaceholder: 'Bir 3B sahne tanımlayın, ör. 5 kayalı ve kırmızı güneşli düşük poligon arazi',
	sceneObjects: 'Sahne Nesneleri',
	transformMaterial: 'Dönüşüm ve Malzeme',
	material: 'Malzeme',
	baseColor: 'Temel Renk',
	metallic: 'Metalik',
	roughness: 'Pürüzlülük',
	duplicate: 'Çoğalt',
	delete: 'Sil',
	resetView: 'Görünümü Sıfırla',
	frontView: 'Ön',
	topView: 'Üst',
	wireframe: 'Tel Kafes',
	autoRotate: 'Otomatik Döndür',
	exportObj: '.OBJ Aktar',
	exportStl: '.STL Aktar',
	exportPy: '.PY Aktar',
	renderBlender: 'Blender Oluştur',
	pythonScriptTitle: 'Python bpy Betiği',
	overlayOrbit: 'Yörünge için Sürükle · Yakınlaştırma için Tekerlek · Kaydırma için Sağ Sürükle',
	objectsLabel: 'Nesneler',
	verticesLabel: 'Köşeler',
	facesLabel: 'Yüzler',
	selectObjectHint: 'Sahne Nesneleri listesinden bir nesne seçin.',
	logoCloud: 'O Code Bulutu',
	logoEmblem: 'O Code V Amblemi',
	blenderGenerating: '3B Sahne Üretiliyor...',
	blenderRendered: 'Blender çıktısı kaydedildi: {0}',
	blenderExporting: '3B Sahne Dışa Aktarılıyor...',

	// Motion
	compositionsTitle: 'Bileşimler',
	presetLaunch: 'O Code Lansman Filmi',
	presetWalkthrough: 'Yapay Zeka Kod Turu',
	presetShorts: 'Dikey Shorts Kinetik Tanıtım',
	motionPromptTitle: 'İstemden Devinime',
	motionPromptPlaceholder: 'Bir video tanımlayın, ör. HIZLI GELİŞTİR başlıklı dikey 6 sn tanıtım',
	exportTitle: 'Dışa Aktar',
	exportWebm: '.WebM Aktar',
	exportJson: '.JSON Aktar',
	renderMp4: '.MP4 Oluştur',
	layersTitle: 'Katmanlar',
	keyframeTimeline: 'Anahtar Kare Zaman Çizelgesi',
	compositionInspector: 'Bileşim Denetçisi',
	layerInspector: 'Katman Denetçisi',
	keyframeInspector: 'Anahtar Kare Denetçisi',
	compName: 'Ad',
	widthLabel: 'Genişlik',
	heightLabel: 'Yükseklik',
	fpsLabel: 'FPS',
	durationLabel: 'Kare',
	backgroundLabel: 'Arka Plan',
	startFrame: 'Başlangıç',
	endFrame: 'Bitiş',
	opacityLabel: 'Opaklık',
	textLabel: 'Metin',
	fontSizeLabel: 'Yazı Boyutu',
	letterSpacingLabel: 'Aralık',
	particlesLabel: 'Parçacıklar',
	cornerRadiusLabel: 'Yarıçap',
	strokeWidthLabel: 'Çizgi',
	typewriterLabel: 'Daktilo',
	accentColorLabel: 'Vurgu',
	addKeyframe: 'Anahtar Kare Ekle',
	propertyLabel: 'Özellik',
	easingLabel: 'Yumuşatma',
	loop: 'Döngü',
	recording: 'Kaydediliyor',
	recordingFrame: 'Kare Kaydediliyor {0} / {1}',
	cancel: 'İptal',
	recordingDone: 'Video {0} konumuna kaydedildi',
	recordingCancelled: 'Kayıt iptal edildi.',
	recordingFailed: 'Bu web görünümünde video kaydı kullanılamıyor.',
	recordingStarted: 'Kareler gerçek zamanlı oluşturuluyor...',
	mp4Started: '.MP4 FFmpeg Çekirdeği ile kodlanıyor...',
	mp4Done: 'MP4 {0} konumuna kaydedildi',
	jsonSaved: 'Motion JSON {0} konumuna kaydedildi',
	motionGenerating: 'Devinim Bileşimi Üretiliyor...',
	noKeyframes: 'Bu katmanda henüz anahtar kare yok.',
	compBadge: 'Bileşim',
	resolutionLabel: 'Çözünürlük',
	frameLabel: 'Kare',
	mp4NeedsWebm: 'Önce .WebM oluşturuluyor, ardından FFmpeg Çekirdeği ile .MP4 kodlanıyor...',
	ffmpegMissing: 'FFmpeg kurulu değil. Önce Gömülü FFmpeg Kur düğmesine tıklayın.',
	generatedComposition: 'İstem bileşimi yüklendi.',
	recordingTip: 'Kayıt sırasında bu sekmeyi görünür tutun.',
	keyframesBadge: 'Anahtar Kare',

	// LibreOffice Document Core
	officeModesTitle: 'Belge Kipi',
	officeModeLabel: 'Kip',
	officeModeWriter: 'Yazıcı',
	officeModeCalc: 'Hesap Tablosu',
	officeModeImpress: 'Sunum',
	officeTemplatesTitle: 'Hızlı Şablonlar',
	officeTemplateLaunchSpec: 'Lansman Belirtimi',
	officeTemplateBudgetRoi: 'Bütçe ve Yatırım Getirisi',
	officeTemplateLaunchDeck: 'Lansman Sunumu',
	officeTemplateMeetingBrief: 'Toplantı Özeti',
	officePromptTitle: 'Yapay Zekâ Ofis İstemi',
	officePromptPlaceholder: 'Bir belge, bütçe veya sunum tanımlayın, ör. 250000 gelirli 1. çeyrek lansman bütçesi',
	officeGenerate: 'Ofis Belgesi Üret',
	officeOutlineTitle: 'Belge Anahattı',
	officeSlideFilmstrip: 'Slaytlar',
	officeFormulaSummary: 'Formüller',
	officeWordCount: 'Sözcük',
	officeSectionCount: 'Bölüm',
	officeFormulaCount: 'Formül',
	officeErrorCount: 'Hata',
	officeRowsLabel: 'Satır',
	officeCellLabel: 'Hücre',
	officeFormulaBarLabel: 'Formül Çubuğu',
	officeSlideCounter: 'Slayt {0} / {1}',
	officePrevSlide: 'Önceki',
	officeNextSlide: 'Sonraki',
	officeSpeakerNotes: 'Alt Bilgi ve Notlar',
	officeInspectorWriter: 'Belge Denetçisi',
	officeInspectorCalc: 'Hücre Denetçisi',
	officeInspectorImpress: 'Slayt Denetçisi',
	officeDocTitle: 'Başlık',
	officeDocSubtitle: 'Alt Başlık',
	officeDocAuthor: 'Yazar',
	officeDocDate: 'Tarih',
	officeSectionHeading: 'Başlık',
	officeSectionParagraphs: 'Paragraflar',
	officeSectionBullets: 'Maddeler',
	officeSectionCallout: 'Vurgu Notu',
	officeMetricsTitle: 'Özet Ölçütler',
	officeCellRaw: 'Ham Değer / Formül',
	officeCellFormat: 'Sayı Biçimi',
	officeCellBold: 'Kalın',
	officeCellEvaluated: 'Hesaplanan Değer',
	officeCellError: 'Hata',
	officeFormatText: 'Metin',
	officeFormatNumber: 'Sayı',
	officeFormatCurrency: 'Para Birimi',
	officeFormatPercent: 'Yüzde',
	officeSlideTitle: 'Slayt Başlığı',
	officeSlideSubtitle: 'Slayt Alt Başlığı',
	officeSlideLayout: 'Yerleşim',
	officeSlideBullets: 'Maddeler',
	officeSlideFooter: 'Alt Bilgi',
	officeLayoutTitle: 'Başlık',
	officeLayoutMetrics: 'Ölçütler',
	officeLayoutTwoColumn: 'İki Sütun',
	officeLayoutRoadmap: 'Yol Haritası',
	officeLayoutClosing: 'Kapanış',
	officeAddSlide: 'Slayt Ekle',
	officeDeleteSlide: 'Slaytı Sil',
	officeDeleteLastSlide: 'En az bir slayt gerekli.',
	officeActionsTitle: 'Çalışma Alanı ve Başsız LibreOffice',
	officeWriteDocument: 'OpenDocument Belgesi Yaz',
	officeConvertPdf: 'PDF\'e Dönüştür',
	officeConvertDocx: 'DOCX\'e Dönüştür',
	officeConvertXlsx: 'XLSX\'e Dönüştür',
	officeConvertPptx: 'PPTX\'e Dönüştür',
	officeWriting: 'OpenDocument paketi yazılıyor...',
	officeConverting: 'Başsız LibreOffice Çekirdeği ile dönüştürülüyor...',
	officeGenerated: 'Ofis belgesi üretildi: {0}',
	officeConverted: 'Dönüştürülen belge kaydedildi: {0}',
	officeBundleWritten: 'Ofis kütükleri çalışma alanına yazıldı: {0}',
	officeLibreOfficeMissing: 'LibreOffice kurulu değil. Gömülü LibreOffice Kur düğmesine tıklayın veya ocode.engines.libreofficePath ayarını yapılandırın.',
	officeSlideAdded: 'Slayt eklendi.',
	officeSlideDeleted: 'Slayt silindi.',
	officeTemplateLoaded: 'Şablon yüklendi: {0}',
	officeReadOnlyPreview: 'Formülünü incelemek veya düzenlemek için herhangi bir hücreye tıklayın.',
	officeSlideDefaultTitle: 'Yeni Slayt',
	officeSlideDefaultSubtitle: 'O Code LibreOffice Belge Çekirdeği ile Oluşturuldu',
	officeSlideDefaultBullet: 'Temel Lansman Noktası',
	officeSummaryMetricsTitle: 'Özet Ölçütler',
	officeValueLabel: 'Değer',
	officeMetricLabel: 'Ölçüt',

	// Sidebar launcher
	sidebarTitle: 'O Code Çekirdekleri',
	sidebarSubtitle: 'Yerel Gömülü Yaratıcı ve Ofis Çalışma Zamanları · Sıfır Veri Saklama',
	launcherGodotDesc: '2B / 3B oyun görünümü, .tscn sahneleri, GDScript 4 ve başsız Godot 4 çalışma zamanı.',
	launcherBlenderDesc: 'Prosedürel 3B yörünge görünümü, O Code 3B logo ağı, OBJ / STL / bpy dışa aktarımı.',
	launcherMotionDesc: '60 FPS kinetik devinim önizlemesi, anahtar kare zaman çizelgesi, WebM / MP4 video dışa aktarımı.',
	launcherLibreofficeDesc: 'Yazıcı belgeleri, Calc canlı hesap tabloları, Impress 16:9 sunumları, OpenDocument, PDF, DOCX, XLSX ve PPTX dışa aktarımı.',
	launcherReady: 'Yerleşik Görünüm Hazır',
	launcherDetect: 'Çalışma Zamanlarını Algıla',
	launcherZdr: '%100 Yerel · ~/.o-code/engines · Sıfır Telemetri',
};

function getStrings(language: string): Record<StudioStringKey, string> {
	return isTurkishLanguage(language) ? TR : EN;
}

function jsonForScriptTag(value: unknown): string {
	return JSON.stringify(value)
		.replace(/</g, '\\u003c')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');
}

function htmlEscape(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

//#endregion

//#region Sidebar launcher webview

const LAUNCHER_CSS = `
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#000000;color:#FFFFFF;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:13px}
body{padding:14px 12px 18px}
.brand{display:flex;align-items:center;gap:10px;padding-bottom:12px;border-bottom:1px solid #1F1F1F;margin-bottom:12px;min-width:0}
.brand > div{min-width:0}
.brand-title{font-size:14px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;overflow-wrap:anywhere}
.brand-sub{font-size:11px;color:#9A9A9A;margin-top:2px;line-height:1.35}
.cards{display:flex;flex-direction:column;gap:10px}
.card{background:#0A0A0A;border:1px solid #1F1F1F;border-radius:8px;padding:12px;position:relative;overflow:hidden}
.card:before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;background:#2A2A2A}
.card.available:before{background:#FF0000}
.card-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 8px;margin-bottom:6px;min-width:0}
.card-title{font-weight:700;font-size:13px;letter-spacing:.2px;min-width:0}
.badge{font-size:10px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;padding:2px 6px;border-radius:3px;border:1px solid #2A2A2A;color:#E5E5E5;background:#111111;white-space:nowrap;display:inline-flex;align-items:center;gap:5px}
.badge .dot{width:6px;height:6px;border-radius:50%;background:#FF0000;display:inline-block}
.badge.ok .dot{background:#FFFFFF}
.badge.ok{color:#FFFFFF;border-color:#2A2A2A}
.card-desc{font-size:11.5px;color:#9A9A9A;line-height:1.45;margin-bottom:10px}
.open-btn{width:100%;border:1px solid #FF0000;background:#FF0000;color:#000000;font-weight:800;font-size:12px;letter-spacing:.3px;padding:7px 10px;border-radius:4px;cursor:pointer;display:flex;align-items:center;justify-content:space-between}
.open-btn:hover{background:#FFFFFF;border-color:#FFFFFF}
.open-btn .arrow{font-weight:700}
.open-btn.ghost{background:#0A0A0A;color:#FFFFFF}
.open-btn.ghost:hover{background:#111111;border-color:#FFFFFF}
.footer{margin-top:14px;display:flex;flex-direction:column;gap:8px}
.zdr{font-size:10.5px;color:#8A8A8A;display:flex;align-items:center;gap:6px;min-width:0}
.zdr:before{content:"";width:5px;height:5px;background:#FF0000;border-radius:50%;display:inline-block;flex:none}
.zdr span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.modal-hint{font-size:11px;color:#9A9A9A;text-align:center;margin-top:4px}
`;

const LAUNCHER_JS = String.raw`
(function(){
const DATA = JSON.parse(document.getElementById('ocode-launcher-data').textContent);
const I18N = DATA.strings;
const vscode = acquireVsCodeApi();
const post = function(message){ vscode.postMessage(message); };
const cards = ['godot','blender','motion','libreoffice'];
let runtimes = { godot: null, blender: null, ffmpeg: null, libreoffice: null };

function T(key){ return I18N[key] || key; }
function fmt(tpl){ var args = Array.prototype.slice.call(arguments, 1); return String(tpl).replace(/\{(\d+)\}/g, function(m, i){ return args[Number(i)] !== undefined ? String(args[Number(i)]) : ''; }); }

function renderPills(){
  var eng = runtimes.godot;
  var bl = runtimes.blender;
  var ff = runtimes.ffmpeg;
  var lo = runtimes.libreoffice;
  var labels = {
    godot: eng && eng.available ? ((eng.source === 'embedded' ? T('runtimeEmbedded') : T('runtimeSystem')) + (eng.version ? ' ' + eng.version : '')) : T('launcherReady'),
    blender: bl && bl.available ? ((bl.source === 'embedded' ? T('runtimeEmbedded') : T('runtimeSystem')) + (bl.version ? ' ' + bl.version : '')) : T('launcherReady'),
    motion: ff && ff.available ? ((ff.source === 'embedded' ? T('runtimeEmbedded') : T('runtimeSystem')) + (ff.version ? ' ' + ff.version : '')) : T('launcherReady'),
    libreoffice: lo && lo.available ? ((lo.source === 'embedded' ? T('runtimeEmbedded') : T('runtimeSystem')) + (lo.version ? ' ' + lo.version : '')) : T('launcherReady')
  };
  var isAvail = { godot: !!(eng && eng.available), blender: !!(bl && bl.available), motion: true, libreoffice: true };
  cards.forEach(function(card){
    var badge = document.getElementById('badge-' + card);
    var box = document.getElementById('card-' + card);
    if(badge){ badge.textContent = ''; var dot = document.createElement('span'); dot.className = 'dot'; badge.appendChild(dot); badge.appendChild(document.createTextNode(labels[card])); badge.classList.toggle('ok', !isAvail[card]); }
    if(box){ box.classList.toggle('available', !!isAvail[card]); }
  });
}

window.addEventListener('message', function(event){
  var msg = event.data;
  if(!msg || typeof msg !== 'object') return;
  if(msg.type === 'runtimes'){
    (msg.runtimes || []).forEach(function(rt){ if(rt && rt.kind) runtimes[rt.kind] = rt; });
    renderPills();
  }
});

document.querySelectorAll('[data-open]').forEach(function(btn){
  btn.addEventListener('click', function(){
    var tab = btn.getAttribute('data-open');
    post({ type: 'openTab', tab: tab });
  });
});
var detectBtn = document.getElementById('btnLauncherDetect');
if(detectBtn){ detectBtn.addEventListener('click', function(){ post({ type: 'detectRuntimes' }); }); }

renderPills();
post({ type: 'ready' });
})();
`;

/** Renders the Activity Bar sidebar launcher webview HTML. */
export function renderEnginesLauncherHtml(language: string): string {
	const S = getStrings(language);
	const lang = isTurkishLanguage(language) ? 'tr' : 'en';
	const cards: Array<{ id: 'godot' | 'blender' | 'motion' | 'libreoffice'; title: string; desc: string; openLabel: string }> = [
		{ id: 'godot', title: S.tabGodot, desc: S.launcherGodotDesc, openLabel: S.openGodot },
		{ id: 'blender', title: S.tabBlender, desc: S.launcherBlenderDesc, openLabel: S.openBlender },
		{ id: 'motion', title: S.tabMotion, desc: S.launcherMotionDesc, openLabel: S.openMotion },
		{ id: 'libreoffice', title: S.tabLibreoffice, desc: S.launcherLibreofficeDesc, openLabel: S.openLibreoffice },
	];
	const cardHtml = cards.map(card => `
		<div class="card" id="card-${card.id}">
			<div class="card-head">
				<span class="card-title">${htmlEscape(card.title)}</span>
				<span class="badge" id="badge-${card.id}"><span class="dot"></span>${htmlEscape(S.launcherReady)}</span>
			</div>
			<div class="card-desc">${htmlEscape(card.desc)}</div>
			<button class="open-btn" data-open="${card.id}"><span>${htmlEscape(card.openLabel)}</span><span class="arrow">&#9654;</span></button>
		</div>`).join('');

	const dataJson = jsonForScriptTag({
		lang,
		strings: S,
	});

	return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none';">
<style>${LAUNCHER_CSS}</style>
</head>
<body>
	<div class="brand">
		<div>
			<div class="brand-title">${htmlEscape(S.sidebarTitle)}</div>
			<div class="brand-sub">${htmlEscape(S.sidebarSubtitle)}</div>
		</div>
	</div>
	<div class="cards">${cardHtml}</div>
	<div class="footer">
		<button class="open-btn ghost" id="btnLauncherDetect"><span>${htmlEscape(S.launcherDetect)}</span><span class="arrow">&#8635;</span></button>
		<div class="zdr"><span title="${htmlEscape(S.launcherZdr)}">${htmlEscape(S.launcherZdr)}</span></div>
	</div>
	<script id="ocode-launcher-data" type="application/json">${dataJson}</script>
	<script>${LAUNCHER_JS}</script>
</body>
</html>`;
}

//#endregion

//#region Studio webview CSS & markup

const STUDIO_CSS = `
*{box-sizing:border-box}
html,body{margin:0;padding:0;height:100%;background:#000000;color:#FFFFFF;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:12.5px;overflow:hidden}
:root{--bg:#000000;--panel:#0A0A0A;--panel-2:#111111;--border:#1F1F1F;--border-2:#2A2A2A;--text:#FFFFFF;--text-dim:#E5E5E5;--muted:#8A8A8A;--accent:#FF0000;--mono:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace}
button,input,select,textarea{font-family:inherit;font-size:12px;color:var(--text-dim)}
::-webkit-scrollbar{width:9px;height:9px}
::-webkit-scrollbar-track{background:#050505}
::-webkit-scrollbar-thumb{background:#2A2A2A;border-radius:4px}
::-webkit-scrollbar-thumb:hover{background:#555555}
#app{display:flex;flex-direction:column;height:100vh}
.topbar{display:flex;flex-direction:column;align-items:stretch;gap:0;padding:0;background:#0A0A0A;border-bottom:1px solid var(--border);flex:none}
.topbar-row-1{display:flex;align-items:center;justify-content:space-between;gap:8px 12px;padding:6px 12px;border-bottom:1px solid var(--border);min-width:0;flex:none}
.topbar-row-2{display:flex;align-items:center;padding:0 10px;background:#080808;min-width:0;flex:none}
.brand{display:flex;align-items:center;gap:10px;flex:1 1 auto;min-width:0}
.brand > div{min-width:0}
.brand-title{font-size:13px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.brand-sub{font-size:10px;color:var(--muted);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tabs{display:flex;align-items:center;gap:4px;flex:1;justify-content:flex-start;min-width:0;overflow-x:auto}
.tab-btn{background:transparent;border:none;border-bottom:2px solid transparent;color:var(--muted);font-weight:700;font-size:12.5px;letter-spacing:.2px;padding:9px 14px;border-radius:5px 5px 0 0;cursor:pointer;white-space:nowrap}
.tab-btn:hover{color:var(--text);background:#111111}
.tab-btn.active{color:var(--text);border-bottom-color:var(--accent);background:#111111}
.runtime-strip{display:flex;align-items:center;gap:5px;flex:0 1 auto;min-width:0;margin-left:auto}
.runtime-pill{display:flex;align-items:center;gap:5px;background:#050505;border:1px solid var(--border);border-radius:20px;padding:3px 8px;font-size:10px;white-space:nowrap}
.runtime-pill .pill-dot{width:6px;height:6px;border-radius:50%;background:var(--accent);display:inline-block;flex:none}
.runtime-pill.available .pill-dot{background:#FFFFFF}
.runtime-pill .pill-name{font-weight:700;color:var(--text)}
.runtime-pill .pill-state{color:var(--muted)}
.btn{appearance:none;border:1px solid var(--border-2);background:var(--panel-2);color:var(--text);border-radius:5px;padding:7px 12px;font-size:12px;font-weight:700;letter-spacing:.2px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:background .12s,border-color .12s;white-space:nowrap}
.btn:hover{background:#1A1A1A;border-color:#555555}
.btn:active{background:#222222}
.btn:disabled{opacity:.45;cursor:default}
.btn-primary{background:var(--accent);border-color:var(--accent);color:#000000}
.btn-primary:hover{background:#FFFFFF;border-color:#FFFFFF}
.btn-secondary{background:#111111;border-color:#2A2A2A}
.btn-danger{border-color:var(--accent);color:var(--accent);background:#0A0A0A}
.btn-danger:hover{background:var(--accent);color:#000000}
.btn-ghost{background:transparent;border-color:var(--border)}
.btn-sm{padding:5px 9px;font-size:11.5px}
.btn.active-toggle{border-color:var(--accent);color:#FFFFFF;background:#1A0000}
.link-btn{background:none;border:none;color:var(--muted);font-size:11px;cursor:pointer;padding:2px 4px;text-decoration:underline}
.link-btn:hover{color:#FFFFFF}
main{flex:1;min-height:0;position:relative}
.tab-panel{display:none;height:100%;min-height:0}
.tab-panel.active{display:block}
.engines-grid{display:grid;grid-template-columns:284px minmax(0,1fr) 316px;height:100%;min-height:0}
@media (max-width:1280px){.engines-grid{grid-template-columns:284px minmax(0,1fr) 284px}}
@media (max-width:1180px){.engines-grid{grid-template-columns:240px minmax(0,1fr) 284px}}
.side-panel{background:#0A0A0A;border-right:1px solid var(--border);overflow-y:auto;overflow-x:hidden;display:flex;flex-direction:column;min-height:0;padding-bottom:8px}
.side-panel.right{border-right:none;border-left:1px solid var(--border)}
.section{padding:12px 12px 10px;border-bottom:1px solid var(--border);display:flex;flex-direction:column;gap:8px;min-width:0}
.section.grow{flex:1 0 auto;min-height:0}
.section-title,.panel-head{font-size:10.5px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;color:#BDBDBD;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:nowrap;min-width:0}
.panel-head{align-items:center;font-size:10px;letter-spacing:.8px}
.panel-head .section-title-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.count-chip{font-size:9.5px;font-weight:800;letter-spacing:.5px;padding:1px 6px;border-radius:3px;background:#111111;border:1px solid var(--border-2);color:#E5E5E5;text-transform:uppercase;white-space:nowrap;flex-shrink:0}
.count-chip.accent{border-color:var(--accent);color:var(--accent)}
.input{width:100%;background:#050505;border:1px solid var(--border-2);border-radius:4px;padding:6px 8px;color:#FFFFFF;outline:none;font-size:12px}
.input:focus{border-color:var(--accent)}
.input[readonly]{color:#BDBDBD;background:#080808}
.input-sm{padding:4px 6px;font-size:11.5px}
.num{width:100%;min-width:0;text-align:right;font-family:var(--mono)}
.textarea{resize:vertical;min-height:54px;line-height:1.45;font-family:inherit}
select.input{appearance:none;background-image:linear-gradient(45deg,transparent 50%,#888888 50%),linear-gradient(135deg,#888888 50%,transparent 50%);background-position:calc(100% - 12px) 50%,calc(100% - 8px) 50%;background-size:4px 4px,4px 4px;background-repeat:no-repeat;padding-right:22px}
.field-row{display:flex;align-items:center;gap:6px}
.field-row.col{flex-direction:column;align-items:stretch;gap:4px}
.field-label{font-size:11px;color:var(--muted);min-width:82px;flex:none}
.field-row .input{flex:1;min-width:0}
.field-group-title{font-size:9.5px;font-weight:700;letter-spacing:.8px;text-transform:uppercase;color:#777777;margin-top:2px}
.vec-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto minmax(0,1fr);gap:4px 5px;align-items:center}
.vec-row label{font-size:10px;color:var(--muted);font-weight:700}
.color-input{width:30px;height:24px;padding:0;border:1px solid var(--border-2);background:#050505;border-radius:3px;cursor:pointer;flex:none}
.range{flex:1;accent-color:var(--accent);height:3px;cursor:pointer}
.checkbox{accent-color:var(--accent);width:14px;height:14px;cursor:pointer}
.btn-row{display:flex;gap:6px}
.btn-row .btn{flex:1}
.zdr-note{font-size:10px;color:#777777;padding:9px 12px;display:flex;align-items:center;gap:6px;margin-top:auto;flex:none;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zdr-note:before{content:"";width:5px;height:5px;border-radius:50%;background:var(--accent);display:inline-block;flex:none}
.zdr-note .zdr-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.center-column{display:flex;flex-direction:column;min-width:0;min-height:0;background:#000000}
.viewport-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 10px;background:#0A0A0A;border-bottom:1px solid var(--border);flex:none;flex-wrap:wrap}
.toolbar-group{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.hud-inline{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.hud-chip{font-size:10.5px;background:#050505;border:1px solid var(--border);border-radius:3px;padding:3px 7px;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;max-width:100%;min-width:0}
.hud-chip .muted{color:var(--muted);margin-right:0;flex:none}
.hud-chip b{color:#FFFFFF;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hud-chip.title-chip{max-width:min(360px,100%)}
.viewport-wrap{position:relative;flex:1;min-height:0;background:#000000;overflow:hidden;outline:none}
.viewport-wrap canvas{display:block;width:100%;height:100%;background:#000000;object-fit:contain}
.viewport-dock{display:flex;align-items:center;gap:8px;padding:5px 10px;background:#070707;border-bottom:1px solid var(--border);font-size:10.5px;color:#BDBDBD;flex:none;min-width:0}
.viewport-dock .dock-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.viewport-status-bar{display:flex;align-items:center;gap:8px;padding:5px 10px;background:#070707;border-top:1px solid var(--border);font-size:10.5px;color:#BDBDBD;flex:none;min-width:0;overflow:hidden}
.viewport-status-bar span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.viewport-status-bar + .action-bar{border-top:none}
.flash-layer{position:absolute;inset:0;pointer-events:none;background:#FF0000;opacity:0;z-index:2}
.action-bar{display:flex;align-items:center;gap:6px;padding:7px 10px;background:#0A0A0A;border-top:1px solid var(--border);border-bottom:1px solid var(--border);flex:none;flex-wrap:wrap;min-width:0}
.action-bar .btn{padding:6px 10px;font-size:11.5px;letter-spacing:.1px}
.action-bar.single-row{flex-wrap:nowrap}
.action-bar.single-row .btn{min-width:0}
.console-panel{flex:none;background:#050505;display:flex;flex-direction:column;max-height:134px}
.console-head{display:flex;align-items:center;justify-content:space-between;padding:5px 10px;border-bottom:1px solid var(--border);background:#0A0A0A}
.console-output{margin:0;padding:8px 10px;font-family:var(--mono);font-size:11px;line-height:1.5;color:#CFCFCF;overflow:auto;white-space:pre-wrap;word-break:break-word;min-height:42px;max-height:96px;flex:1}
.tree-list,.object-list,.preset-list,.office-outline-list{display:flex;flex-direction:column;gap:3px;overflow-y:auto;overflow-x:hidden;min-height:0}
#godotTree{min-height:150px}
#blenderObjectList{min-height:110px}
#motionLayerList{min-height:150px}
#officeOutlineList{min-height:110px}
.tree-row{display:flex;align-items:center;gap:8px;padding:5px 6px;border-radius:4px;cursor:pointer;font-size:11.5px;border:1px solid transparent;min-width:0}
.tree-row:hover{background:#111111}
.tree-row.selected{background:#1A0000;border-color:var(--accent)}
.tree-row .tree-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;color:#FFFFFF}
.tree-row .tree-type{flex:0 0 auto;font-size:10px;opacity:.65;white-space:nowrap;font-family:var(--mono);color:var(--muted);margin-left:auto}
.file-tabs{display:flex;flex-wrap:wrap;gap:3px}
.file-tab{background:#050505;border:1px solid var(--border);border-radius:3px;padding:3px 6px;font-size:10px;color:#BDBDBD;cursor:pointer;font-family:var(--mono)}
.file-tab:hover{color:#FFFFFF}
.file-tab.active{border-color:var(--accent);color:#FF0000;background:#120000}
.code-view{margin:0;background:#050505;border:1px solid var(--border);border-radius:4px;padding:8px;font-family:var(--mono);font-size:10.5px;line-height:1.55;color:#CFCFCF;overflow:auto;white-space:pre;min-height:120px;flex:1;tab-size:2}
.python-view{min-height:200px;max-height:340px;font-size:10px;white-space:pre}
.empty-hint{font-size:11px;color:#777777;padding:6px 0;line-height:1.45}
#godotInspector,#blenderInspector{flex-direction:column;gap:8px}
#motionLayerInspector{display:flex;flex-direction:column;gap:6px}
.primitive-grid{display:grid;grid-template-columns:1fr 1fr;gap:5px}
.prim-btn{background:#050505;border:1px solid var(--border-2);border-radius:4px;color:#E5E5E5;padding:7px 6px;font-size:11.5px;font-weight:600;cursor:pointer;text-align:center}
.prim-btn:hover{border-color:var(--accent);color:#FFFFFF;background:#120000}
.prim-btn.wide{grid-column:1 / span 2;border-color:#3A1010;color:#FF5555}
.object-row{display:flex;align-items:center;gap:8px;padding:5px 6px;border:1px solid transparent;border-radius:4px;cursor:pointer;font-size:11.5px;min-width:0}
.object-row:hover{background:#111111}
.object-row.selected{background:#1A0000;border-color:var(--accent)}
.object-row .obj-dot{width:7px;height:7px;border-radius:1px;background:#FFFFFF;flex:none}
.object-row .obj-info{display:flex;flex-direction:column;gap:1px;flex:1 1 auto;min-width:0}
.object-row .obj-name{font-weight:600;color:#FFFFFF;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.object-row .obj-kind{font-size:9px;color:var(--muted);font-family:var(--mono);text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.object-row .obj-actions{display:flex;align-items:center;gap:2px;flex:none}
.object-row .mini-btn{background:transparent;border:1px solid transparent;color:#777777;cursor:pointer;font-size:10px;padding:1px 4px;border-radius:3px;flex:none}
.object-row .mini-btn:hover{color:#FFFFFF;border-color:#2A2A2A;background:#111111}
.object-row .mini-btn.danger:hover{color:#FF0000;border-color:#FF0000}
.export-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.export-grid .btn{width:100%;padding:6px 4px;font-size:11px;letter-spacing:0;min-width:0}
.preset-item{background:#050505;border:1px solid var(--border);border-radius:6px;padding:8px 9px;cursor:pointer;display:flex;flex-direction:column;gap:3px}
.preset-item:hover{border-color:#555555}
.preset-item.active{border-color:var(--accent);background:#120000}
.preset-title{font-weight:700;font-size:11.5px;color:#FFFFFF}
.preset-meta{font-size:10px;color:var(--muted);font-family:var(--mono)}
#toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%) translateY(20px);background:#111111;border:1px solid var(--accent);color:#FFFFFF;padding:9px 14px;border-radius:6px;font-size:12px;font-weight:600;opacity:0;pointer-events:none;transition:opacity .18s,transform .18s;z-index:50;max-width:70vw;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,.6)}
#toast.show{opacity:1;transform:translateX(-50%) translateY(0)}
#toast.error{border-color:#FF0000;background:#1A0000}
#toast.ok{border-color:#FFFFFF}
.motion-center{background:#000000}
.motion-stage{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:#000000;position:relative;padding:10px;overflow:hidden}
.motion-canvas-frame{position:relative;display:flex;align-items:center;justify-content:center;max-width:100%;max-height:100%;border:1px solid #1F1F1F;box-shadow:0 0 36px rgba(255,0,0,.08)}
#motionCanvas{display:block;background:#000000}
.recording-overlay{position:absolute;inset:0;background:rgba(0,0,0,.84);display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;z-index:6}
.recording-overlay.show{display:flex}
.rec-dot{width:12px;height:12px;border-radius:50%;background:#FF0000;animation:recpulse 1s infinite}
@keyframes recpulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.8)}}
#motionRecordText{font-weight:800;font-size:13px;letter-spacing:.5px}
.rec-bar{width:min(360px,60vw);height:4px;background:#1F1F1F;border-radius:2px;overflow:hidden}
#motionRecordBar{height:100%;width:0;background:#FF0000}
.transport-bar{display:flex;align-items:center;gap:10px;padding:7px 10px;background:#0A0A0A;border-top:1px solid var(--border);flex:none}
.scrub{flex:1;min-width:80px}
.timeline-wrap{display:flex;height:216px;flex:none;background:#070707;border-top:1px solid var(--border)}
.timeline-headers{width:200px;flex:none;border-right:1px solid var(--border);display:flex;flex-direction:column;background:#0A0A0A;overflow:hidden}
.timeline-header-title{height:26px;display:flex;align-items:center;padding:0 9px;font-size:9px;font-weight:800;letter-spacing:.7px;text-transform:uppercase;color:#BDBDBD;border-bottom:1px solid var(--border);flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.timeline-names{flex:1;overflow-y:auto;overflow-x:hidden}
.timeline-name-row{height:26px;display:flex;align-items:center;gap:6px;padding:0 9px;border-bottom:1px solid #111111;font-size:11px;color:#CFCFCF;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.timeline-name-row:hover{background:#111111}
.timeline-name-row.selected{background:#1A0000;color:#FFFFFF;border-left:2px solid var(--accent)}
.timeline-tracks{flex:1;min-width:0;position:relative;display:flex;flex-direction:column;overflow:hidden}
.timeline-ruler{height:26px;position:relative;border-bottom:1px solid var(--border);background:#0A0A0A;flex:none;cursor:pointer}
.ruler-tick{position:absolute;top:10px;height:15px;border-left:1px solid #1F1F1F;font-size:8.5px;color:#777777;padding-left:3px;line-height:15px;font-family:var(--mono);pointer-events:none;white-space:nowrap;z-index:6}
.ruler-tick.first{left:5px;border-left:none;padding-left:0}
.ruler-tick.last{left:auto;right:6px;border-left:none;padding-left:0}
.timeline-rows{flex:1;position:relative;overflow-y:auto;overflow-x:hidden}
.timeline-row{height:26px;position:relative;border-bottom:1px solid #111111}
.timeline-bar{position:absolute;top:6px;height:14px;background:#161616;border:1px solid #2A2A2A;border-radius:3px;cursor:pointer;overflow:hidden}
.timeline-bar.selected{background:#2A0000;border-color:var(--accent)}
.timeline-keyframe{position:absolute;top:8px;width:8px;height:8px;background:#FFFFFF;transform:rotate(45deg);border:1px solid #000000;pointer-events:none;z-index:2}
.timeline-keyframe.selected{background:#FF0000}
.timeline-playhead{position:absolute;top:0;bottom:0;width:2px;background:#FF0000;left:0;pointer-events:none;z-index:4}
.playhead-handle{position:absolute;top:0;left:-3px;width:6px;height:8px;background:#FF0000;clip-path:polygon(0 0,100% 0,50% 100%)}
.keyframe-list{display:flex;flex-direction:column;gap:5px;max-height:220px;overflow-y:auto}
.kf-track{border:1px solid var(--border);border-radius:4px;background:#050505;padding:5px 6px;display:flex;flex-direction:column;gap:4px}
.kf-track-title{font-size:9.5px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:#BDBDBD;display:flex;justify-content:space-between}
.kf-chips{display:flex;flex-wrap:wrap;gap:3px}
.kf-chip{display:inline-flex;align-items:center;gap:4px;background:#111111;border:1px solid #2A2A2A;border-radius:3px;padding:2px 5px;font-size:9.5px;font-family:var(--mono);color:#E5E5E5;cursor:pointer}
.kf-chip:hover{border-color:var(--accent)}
.kf-chip .kf-remove{color:#777777;margin-left:2px;font-weight:700}
.kf-chip .kf-remove:hover{color:#FF0000}
.keyframe-add{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:4px}
.keyframe-add .btn{grid-column:1 / span 2}
.office-mode-switch{display:flex;align-items:stretch;gap:4px;background:#050505;border:1px solid var(--border);border-radius:6px;padding:3px;min-width:0}
.office-mode-btn{flex:1 1 auto;min-width:0;background:transparent;border:1px solid transparent;border-radius:4px;color:#BDBDBD;font-size:11px;font-weight:700;letter-spacing:.2px;padding:6px 6px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.office-mode-btn:hover{color:#FFFFFF;background:#111111}
.office-mode-btn.active{background:var(--accent);border-color:var(--accent);color:#000000}
@media (max-width:1180px){.office-mode-btn{font-size:10px;padding:6px 4px}}
.office-template-list{display:flex;flex-direction:column;gap:4px}
.office-template-btn{background:#050505;border:1px solid var(--border);border-radius:5px;color:#E5E5E5;font-size:11.5px;font-weight:700;letter-spacing:.2px;padding:7px 9px;cursor:pointer;text-align:left;display:flex;align-items:center;justify-content:space-between;gap:6px}
.office-template-btn:hover{border-color:var(--accent);background:#120000;color:#FFFFFF}
.office-template-btn:after{content:"\\25B8";color:var(--accent);font-size:10px}
.office-outline-list{display:flex;flex-direction:column;gap:3px;overflow-y:auto;overflow-x:hidden;min-height:0}
.office-outline-row{display:flex;align-items:center;gap:6px;padding:5px 7px;border:1px solid transparent;border-radius:4px;cursor:pointer;font-size:11.5px;color:#E5E5E5;min-width:0}
.office-outline-row:hover{background:#111111}
.office-outline-row.selected{background:#1A0000;border-color:var(--accent);color:#FFFFFF}
.office-outline-row .oo-index{font-family:var(--mono);font-size:10px;color:var(--accent);font-weight:800;flex:none;min-width:16px}
.office-outline-row .oo-label{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
.office-outline-row .oo-meta{font-family:var(--mono);font-size:9.5px;color:var(--muted);flex:none;white-space:nowrap}
.office-outline-row.slide-row .oo-thumb{width:52px;height:29px;border:1px solid #2A2A2A;background:#000000;border-radius:2px;position:relative;flex:none;overflow:hidden}
.office-outline-row.slide-row.selected .oo-thumb{border-color:var(--accent)}
.office-outline-row.slide-row .oo-thumb-bar{position:absolute;left:4px;top:4px;width:12px;height:2px;background:var(--accent)}
.office-outline-row.slide-row .oo-thumb-title{position:absolute;left:4px;top:9px;right:4px;font-size:6px;line-height:1.1;color:#FFFFFF;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:700}
.office-center{background:#000000}
.office-stage{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;background:#000000;padding:12px 14px 20px}
.office-writer-view,.office-calc-view,.office-impress-view{display:none;flex:1;min-height:0;width:100%}
.office-writer-view.active,.office-calc-view.active,.office-impress-view.active{display:flex;flex-direction:column}
.office-paper,.office-doc-preview{background:#0A0A0A;border:1px solid var(--border);border-radius:8px;padding:24px 28px 32px;max-width:860px;width:100%;margin:0 auto;box-shadow:0 14px 40px rgba(0,0,0,.55);min-height:100%}
.office-doc-preview{padding-bottom:24px}
.office-paper-accent{width:44px;height:4px;background:var(--accent);margin-bottom:14px}
.office-doc-h1{font-size:25px;line-height:1.18;margin:0 0 6px;color:#FFFFFF;font-weight:800;letter-spacing:-.2px}
.office-doc-subtitle{font-size:13.5px;color:#A3A3A3;margin:0 0 8px;line-height:1.4}
.office-doc-meta{font-size:10.5px;color:#777777;font-family:var(--mono);letter-spacing:.2px;padding-bottom:16px;border-bottom:1px solid var(--border);margin-bottom:16px}
.office-doc-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(122px,1fr));gap:8px;margin-bottom:18px}
.office-doc-metric{background:#111111;border:1px solid var(--border-2);border-radius:6px;padding:9px 11px}
.office-doc-metric .m-label{font-size:9px;font-weight:800;letter-spacing:.9px;text-transform:uppercase;color:#A3A3A3;margin-bottom:4px}
.office-doc-metric .m-value{font-size:16px;font-weight:800;color:#FFFFFF}
.office-doc-section{padding:2px 10px 6px;margin:0 -10px 8px;border-left:2px solid transparent;border-radius:4px;cursor:pointer}
.office-doc-section:hover{background:#0F0F0F}
.office-doc-section.selected{border-left-color:var(--accent);background:#100A0A}
.office-doc-section h2{font-size:15px;color:var(--accent);margin:14px 0 7px;font-weight:800;letter-spacing:.1px}
.office-doc-section p{font-size:12.5px;line-height:1.62;color:#E5E5E5;margin:0 0 8px}
.office-doc-section ul{margin:4px 0 10px;padding-left:18px}
.office-doc-section li{font-size:12.5px;line-height:1.58;color:#E5E5E5;margin-bottom:4px}
.office-doc-callout{border-left:3px solid var(--accent);background:#111111;padding:8px 11px;font-size:12px;font-style:italic;color:#FFFFFF;margin:8px 0 6px;border-radius:0 4px 4px 0}
.office-fx-bar{display:flex;align-items:center;gap:8px;padding:7px 10px;background:#0A0A0A;border:1px solid var(--border);border-radius:6px 6px 0 0;flex:none}
.office-cell-badge{font-family:var(--mono);font-size:11px;font-weight:800;color:#FFFFFF;background:#1A0000;border:1px solid var(--accent);border-radius:4px;padding:4px 8px;min-width:44px;text-align:center}
.office-fx-label{font-family:var(--mono);font-style:italic;font-weight:800;color:var(--accent);font-size:12px;flex:none}
.office-fx-input{flex:1;min-width:0;font-family:var(--mono);font-size:12px;padding:5px 8px}
.office-fx-eval{font-family:var(--mono);font-size:11px;color:#A3A3A3;max-width:250px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:none}
.office-fx-eval.error{color:#FF5555;font-weight:700}
.office-grid-wrap{flex:1;min-height:0;overflow:auto;border:1px solid var(--border);border-top:none;background:#050505}
.office-sheet{border-collapse:collapse;width:100%;min-width:0;table-layout:fixed}
.office-sheet th{background:#111111;color:#A3A3A3;font-size:9.5px;font-weight:800;letter-spacing:.7px;text-transform:uppercase;padding:5px 6px;border:1px solid #1F1F1F;width:34px;text-align:center;position:sticky;top:0;z-index:2}
.office-sheet th.corner{background:#0A0A0A}
.office-sheet td{border:1px solid #1F1F1F;padding:0;height:28px}
.office-cell{padding:4px 5px;font-size:12px;color:#E5E5E5;font-family:var(--mono);cursor:cell;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px}
.office-cell:hover{background:#111111}
.office-cell.header{background:#111111;color:#FFFFFF;font-weight:800;font-family:inherit;font-size:11px;letter-spacing:.2px}
.office-cell.row-label{color:#FFFFFF;font-weight:600;font-family:inherit;font-size:10px}
.office-cell.formula{color:#FFFFFF}
.office-cell.selected{outline:2px solid var(--accent);outline-offset:-2px;background:#1A0000;position:relative;z-index:1}
.office-cell.bold{background:#1A0000;color:#FFFFFF;font-weight:800;border-top:1px solid var(--accent);border-bottom:1px solid var(--accent)}
.office-cell.bold.selected{background:#2A0000}
.office-cell.error{color:#FF5555;font-weight:700}
.office-cell .cell-num{display:block;text-align:right}
.office-kpi-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:10px 0 0;flex:none}
.office-kpi{background:#0A0A0A;border:1px solid var(--border);border-radius:6px;padding:8px;min-width:0}
.office-kpi.accent{border-color:var(--accent);background:#120000}
.office-kpi .k-label{font-size:9px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:#A3A3A3;margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.office-kpi .k-value{font-size:16px;font-weight:800;color:#FFFFFF;font-family:var(--mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.office-kpi.accent .k-value{color:var(--accent)}
.office-impress-view{align-items:center;justify-content:center}
.office-slide-shell{display:flex;flex-direction:column;align-items:center;gap:10px;width:100%;max-width:960px;margin:auto}
.office-slide{position:relative;width:100%;aspect-ratio:16 / 9;background:#000000;border:1px solid #2A2A2A;border-radius:6px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.7),0 0 36px rgba(255,0,0,.07);padding:5.5% 6% 5%;display:flex;flex-direction:column}
.office-slide-accent{width:54px;height:4px;background:var(--accent);margin-bottom:18px;flex:none}
.office-slide-title{font-size:30px;font-weight:800;color:#FFFFFF;line-height:1.15;letter-spacing:-.3px;margin-bottom:8px;flex:none}
.office-slide-subtitle{font-size:14px;color:#A3A3A3;line-height:1.4;margin-bottom:16px;flex:none}
.office-slide-body{flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;overflow:hidden}
.office-slide-bullets{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:8px}
.office-slide-bullets li{font-size:15px;line-height:1.42;color:#E5E5E5}
.office-slide-bullets li b{color:#FFFFFF}
.office-slide-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.office-slide-metric{background:#111111;border:1px solid #2A2A2A;border-top:3px solid var(--accent);border-radius:5px;padding:14px 14px 12px;display:flex;flex-direction:column;gap:7px;min-width:0}
.office-slide-metric .sm-value{font-size:24px;font-weight:800;color:var(--accent);line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.office-slide-metric .sm-label{font-size:10px;font-weight:700;letter-spacing:.7px;text-transform:uppercase;color:#A3A3A3}
.office-slide-columns{display:grid;grid-template-columns:1fr 1px 1fr;gap:20px;flex:1;min-height:0}
.office-slide-columns .col-divider{background:#2A2A2A}
.office-slide-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.office-slide-steps.two-rows{grid-template-columns:repeat(4,minmax(0,1fr))}
.office-slide-step{background:#111111;border:1px solid #2A2A2A;border-top:3px solid var(--accent);border-radius:5px;padding:12px 12px;display:flex;flex-direction:column;gap:8px;min-width:0}
.office-slide-step .ss-num{font-size:22px;font-weight:800;color:var(--accent);line-height:1}
.office-slide-step .ss-text{font-size:12px;line-height:1.4;color:#E5E5E5}
.office-slide.layout-closing .office-slide-accent{margin:0 auto 20px;width:54px}
.office-slide.layout-closing .office-slide-title,.office-slide.layout-closing .office-slide-subtitle{text-align:center}
.office-slide.layout-closing .office-slide-body{align-items:center;text-align:center}
.office-slide.layout-title .office-slide-accent{margin-bottom:28px;width:64px}
.office-slide.layout-title .office-slide-title{font-size:44px}
.office-slide.layout-title .office-slide-subtitle{font-size:17px;margin-bottom:22px}
.office-slide-footer{position:absolute;left:6%;right:6%;bottom:3.6%;display:flex;justify-content:space-between;align-items:center;font-size:10px;color:#777777;font-family:var(--mono);letter-spacing:.2px;pointer-events:none}
.office-slide-nav{display:flex;align-items:center;gap:12px;flex:none}
.office-slide-counter{font-family:var(--mono);font-size:11.5px;color:#E5E5E5;min-width:90px;text-align:center}
.office-file-chips{display:flex;flex-wrap:wrap;gap:4px}
.office-file-chip{font-family:var(--mono);font-size:10px;color:#CFCFCF;background:#050505;border:1px solid var(--border);border-radius:3px;padding:3px 6px}
.office-mono{font-family:var(--mono)}
#officeInspectorWriter,#officeInspectorCalc,#officeInspectorImpress{flex-direction:column;gap:7px}
.office-sheet-input{width:100%;border:none;background:transparent;color:inherit;font:inherit;outline:none;padding:0}
@media (max-height:760px){
#panel-godot .side-panel:not(.right) .section,#panel-motion .side-panel:not(.right) .section,#panel-libreoffice .side-panel:not(.right) .section{padding:10px 12px 8px;gap:6px}
#panel-godot .side-panel:not(.right) .section.grow,#panel-motion .side-panel:not(.right) .section.grow,#panel-libreoffice .side-panel:not(.right) .section.grow{flex:1 1 0;min-height:120px}
#panel-godot .side-panel:not(.right) .section.grow>.tree-list,#panel-motion .side-panel:not(.right) .section.grow>.object-list,#panel-libreoffice .side-panel:not(.right) .section.grow>.office-outline-list{flex:1 1 0;min-height:0}
#motionLayerList{min-height:96px}
#motionPrompt{min-height:44px;height:52px}
#panel-motion .preset-item{padding:5px 8px}
}
`;

//#endregion

//#region Studio webview markup

function buildStudioMarkup(S: Record<StudioStringKey, string>): string {
	const e = htmlEscape;
	return `
	<header class="topbar">
		<div class="topbar-row-1">
			<div class="brand">
				<div>
					<div class="brand-title">${e(S.appTitle)}</div>
					<div class="brand-sub">${e(S.appSubtitle)}</div>
				</div>
			</div>
			<div class="runtime-strip">
				<div class="runtime-pill" id="pill-godot"><span class="pill-dot"></span><span class="pill-name">Godot</span><span class="pill-state">${e(S.runtimeViewportOnly)}</span></div>
				<div class="runtime-pill" id="pill-blender"><span class="pill-dot"></span><span class="pill-name">Blender</span><span class="pill-state">${e(S.runtimeViewportOnly)}</span></div>
				<div class="runtime-pill" id="pill-ffmpeg"><span class="pill-dot"></span><span class="pill-name">FFmpeg</span><span class="pill-state">${e(S.runtimeViewportReady)}</span></div>
				<div class="runtime-pill" id="pill-libreoffice"><span class="pill-dot"></span><span class="pill-name">LibreOffice</span><span class="pill-state">${e(S.runtimeOfficeReady)}</span></div>
				<button class="btn btn-ghost btn-sm" id="btnDetectRuntimes">${e(S.detectRuntimes)}</button>
			</div>
		</div>
		<div class="topbar-row-2">
			<nav class="tabs" role="tablist">
				<button class="tab-btn active" data-tab="godot" role="tab">${e(S.tabGodot)}</button>
				<button class="tab-btn" data-tab="blender" role="tab">${e(S.tabBlender)}</button>
				<button class="tab-btn" data-tab="motion" role="tab">${e(S.tabMotion)}</button>
				<button class="tab-btn" data-tab="libreoffice" role="tab">${e(S.tabLibreoffice)}</button>
			</nav>
		</div>
	</header>
	<main>
		<!-- Godot Engine Core -->
		<section class="tab-panel active" id="panel-godot">
			<div class="engines-grid">
				<aside class="side-panel">
					<div class="section">
						<div class="section-title">${e(S.godotTemplatesTitle)}</div>
						<select id="godotTemplate" class="input">
							<option value="2d-platformer">${e(S.templatePlatformer)}</option>
							<option value="3d-arena">${e(S.templateArena)}</option>
							<option value="topdown-rpg">${e(S.templateTopdown)}</option>
							<option value="ai-sandbox">${e(S.templateAi)}</option>
						</select>
						<input id="godotProjectName" class="input" placeholder="${e(S.projectName)}" />
						<button id="btnGodotApplyTemplate" class="btn btn-secondary">${e(S.applyTemplate)}</button>
					</div>
					<div class="section">
						<div class="section-title">${e(S.godotPromptTitle)}</div>
						<textarea id="godotPrompt" class="input textarea" rows="3" placeholder="${e(S.godotPromptPlaceholder)}"></textarea>
						<button id="btnGodotGenerate" class="btn btn-primary">${e(S.generateFromPrompt)}</button>
					</div>
					<div class="section grow">
						<div class="section-title">${e(S.sceneTree)} <span class="count-chip accent" id="godotNodeCount">0</span></div>
						<div id="godotTree" class="tree-list"></div>
					</div>
					<div class="zdr-note"><span class="zdr-text" title="${e(S.zdrNote)}">${e(S.zdrNote)}</span></div>
				</aside>
				<div class="center-column">
					<div class="viewport-toolbar">
						<div class="toolbar-group">
							<button id="btnGodotPlay" class="btn btn-primary btn-sm">&#9654; ${e(S.play)}</button>
							<button id="btnGodotPause" class="btn btn-secondary btn-sm">&#10074;&#10074; ${e(S.pause)}</button>
							<button id="btnGodotReset" class="btn btn-secondary btn-sm">&#8635; ${e(S.reset)}</button>
						</div>
						<div class="hud-inline">
							<span class="hud-chip"><span class="muted">${e(S.template)}</span><b id="godotTemplateBadge">${e(S.templatePlatformer)}</b></span>
							<span class="hud-chip"><span class="muted">${e(S.score)}</span><b id="godotScore">0 / 5</b></span>
							<span class="hud-chip"><span class="muted">${e(S.state)}</span><b id="godotRunState">${e(S.statePaused)}</b></span>
						</div>
					</div>
					<div class="viewport-dock"><span class="dock-text" id="godotOverlayHint">${e(S.overlayGame)}</span></div>
					<div class="viewport-wrap" id="godotViewportWrap" tabindex="0">
						<canvas id="godotCanvas" width="960" height="540"></canvas>
						<div class="flash-layer" id="godotFlash"></div>
					</div>
					<div class="viewport-status-bar"><span id="godotControlsHint">${e(S.controls2d)}</span></div>
					<div class="action-bar">
						<button id="btnGodotWrite" class="btn btn-primary">${e(S.writeProject)}</button>
						<button id="btnGodotHeadless" class="btn btn-secondary">${e(S.runHeadless)}</button>
						<button id="btnGodotInstall" class="btn btn-secondary">${e(S.installGodot)}</button>
					</div>
					<div class="console-panel">
						<div class="console-head"><span class="section-title">${e(S.consoleTitle)}</span><button id="btnGodotClearConsole" class="link-btn">${e(S.clear)}</button></div>
						<pre id="godotConsole" class="console-output">${e(S.noConsoleOutput)}</pre>
					</div>
				</div>
				<aside class="side-panel right">
					<div class="section">
						<div class="section-title">${e(S.inspector)} <span class="count-chip accent" id="godotSelectedType">-</span></div>
						<div id="godotInspectorEmpty" class="empty-hint">${e(S.selectNodeHint)}</div>
						<div id="godotInspector" style="display:none">
							<div class="field-row"><span class="field-label">${e(S.nodeName)}</span><input id="godotNodeName" class="input input-sm" readonly /></div>
							<div class="field-group-title">${e(S.position)}</div>
							<div class="vec-row"><label>X</label><input id="godotPosX" class="input input-sm num" type="number" step="1" /><label>Y</label><input id="godotPosY" class="input input-sm num" type="number" step="1" /><label>Z</label><input id="godotPosZ" class="input input-sm num" type="number" step="1" /></div>
							<div class="field-group-title">${e(S.rotation)}</div>
							<div class="vec-row"><label>X</label><input id="godotRotX" class="input input-sm num" type="number" step="1" /><label>Y</label><input id="godotRotY" class="input input-sm num" type="number" step="1" /><label>Z</label><input id="godotRotZ" class="input input-sm num" type="number" step="1" /></div>
							<div class="field-group-title">${e(S.scale)}</div>
							<div class="vec-row"><label>X</label><input id="godotSclX" class="input input-sm num" type="number" step="0.1" /><label>Y</label><input id="godotSclY" class="input input-sm num" type="number" step="0.1" /><label>Z</label><input id="godotSclZ" class="input input-sm num" type="number" step="0.1" /></div>
							<div class="field-row" id="godotColorRow"><span class="field-label">${e(S.color)}</span><input id="godotColor" type="color" class="color-input" /><span id="godotColorHex" class="mono" style="color:#8A8A8A">#FFFFFF</span></div>
						</div>
					</div>
					<div class="section">
						<div class="section-title">${e(S.gameSettings)}</div>
						<div class="field-row"><span class="field-label">${e(S.speed)}</span><input id="godotSpeed" class="input input-sm num" type="number" step="10" /></div>
						<div class="field-row"><span class="field-label">${e(S.gravity)}</span><input id="godotGravity" class="input input-sm num" type="number" step="0.5" /></div>
						<div class="field-row"><span class="field-label">${e(S.jumpVelocity)}</span><input id="godotJump" class="input input-sm num" type="number" step="0.5" /></div>
					</div>
					<div class="section grow">
						<div class="section-title">${e(S.generatedFiles)}</div>
						<div id="godotFileTabs" class="file-tabs"></div>
						<pre id="godotCodeView" class="code-view"></pre>
					</div>
				</aside>
			</div>
		</section>

		<!-- Blender 3D Core -->
		<section class="tab-panel" id="panel-blender">
			<div class="engines-grid">
				<aside class="side-panel">
					<div class="section">
						<div class="section-title">${e(S.addPrimitive)}</div>
						<div class="primitive-grid">
							<button class="prim-btn" data-prim="cube">${e(S.primCube)}</button>
							<button class="prim-btn" data-prim="sphere">${e(S.primSphere)}</button>
							<button class="prim-btn" data-prim="torus">${e(S.primTorus)}</button>
							<button class="prim-btn" data-prim="cylinder">${e(S.primCylinder)}</button>
							<button class="prim-btn" data-prim="cone">${e(S.primCone)}</button>
							<button class="prim-btn" data-prim="terrain">${e(S.primTerrain)}</button>
							<button class="prim-btn wide" data-prim="ocode-logo">${e(S.primLogo)}</button>
						</div>
					</div>
					<div class="section">
						<div class="section-title">${e(S.blenderPromptTitle)}</div>
						<textarea id="blenderPrompt" class="input textarea" rows="3" placeholder="${e(S.blenderPromptPlaceholder)}"></textarea>
						<button id="btnBlenderGenerate" class="btn btn-primary">${e(S.generateFromPrompt)}</button>
					</div>
					<div class="section grow">
						<div class="section-title">${e(S.sceneObjects)} <span class="count-chip accent" id="blenderObjectCount">0</span></div>
						<div id="blenderObjectList" class="object-list"></div>
					</div>
					<div class="zdr-note"><span class="zdr-text" title="${e(S.zdrNote)}">${e(S.zdrNote)}</span></div>
				</aside>
				<div class="center-column">
					<div class="viewport-toolbar">
						<div class="toolbar-group">
							<button id="btnBlenderResetView" class="btn btn-secondary btn-sm">${e(S.resetView)}</button>
							<button id="btnBlenderFront" class="btn btn-secondary btn-sm">${e(S.frontView)}</button>
							<button id="btnBlenderTop" class="btn btn-secondary btn-sm">${e(S.topView)}</button>
							<button id="btnBlenderWireframe" class="btn btn-secondary btn-sm">${e(S.wireframe)}</button>
							<button id="btnBlenderAutoRotate" class="btn btn-secondary btn-sm active-toggle">${e(S.autoRotate)}</button>
						</div>
						<div class="hud-inline">
							<span class="hud-chip"><span class="muted">${e(S.objectsLabel)}</span><b id="blenderStatObjects">2</b></span>
							<span class="hud-chip"><span class="muted">${e(S.verticesLabel)}</span><b id="blenderStatVerts">0</b></span>
							<span class="hud-chip"><span class="muted">${e(S.facesLabel)}</span><b id="blenderStatFaces">0</b></span>
						</div>
					</div>
					<div class="viewport-dock"><span class="dock-text">${e(S.overlayOrbit)}</span></div>
					<div class="viewport-wrap" id="blenderViewportWrap">
						<canvas id="blenderCanvas"></canvas>
					</div>
					<div class="viewport-status-bar"><span id="blenderSelectedOverlay">${e(S.selectedLabel)}: ${e(S.logoCloud)}</span></div>
					<div class="action-bar single-row">
						<button id="btnBlenderExportObj" class="btn btn-secondary">${e(S.exportObj)}</button>
						<button id="btnBlenderExportStl" class="btn btn-secondary">${e(S.exportStl)}</button>
						<button id="btnBlenderExportPy" class="btn btn-secondary">${e(S.exportPy)}</button>
						<button id="btnBlenderRender" class="btn btn-primary">${e(S.renderBlender)}</button>
						<button id="btnBlenderInstall" class="btn btn-secondary">${e(S.installBlender)}</button>
					</div>
					<div class="console-panel">
						<div class="console-head"><span class="section-title">${e(S.consoleTitle)}</span><button id="btnBlenderClearConsole" class="link-btn">${e(S.clear)}</button></div>
						<pre id="blenderConsole" class="console-output">${e(S.noConsoleOutput)}</pre>
					</div>
				</div>
				<aside class="side-panel right">
					<div class="section">
						<div class="section-title panel-head"><span class="section-title-label">${e(S.transformMaterial)}</span> <span class="count-chip accent" id="blenderSelectedKind">-</span></div>
						<div id="blenderInspectorEmpty" class="empty-hint">${e(S.selectObjectHint)}</div>
						<div id="blenderInspector" style="display:none">
							<div class="field-row"><span class="field-label">${e(S.nodeName)}</span><input id="blenderObjName" class="input input-sm" readonly /></div>
							<div class="field-group-title">${e(S.position)}</div>
							<div class="vec-row"><label>X</label><input id="blenderPosX" class="input input-sm num" type="number" step="0.1" /><label>Y</label><input id="blenderPosY" class="input input-sm num" type="number" step="0.1" /><label>Z</label><input id="blenderPosZ" class="input input-sm num" type="number" step="0.1" /></div>
							<div class="field-group-title">${e(S.rotation)}</div>
							<div class="vec-row"><label>X</label><input id="blenderRotX" class="input input-sm num" type="number" step="1" /><label>Y</label><input id="blenderRotY" class="input input-sm num" type="number" step="1" /><label>Z</label><input id="blenderRotZ" class="input input-sm num" type="number" step="1" /></div>
							<div class="field-group-title">${e(S.scale)}</div>
							<div class="vec-row"><label>X</label><input id="blenderSclX" class="input input-sm num" type="number" step="0.1" /><label>Y</label><input id="blenderSclY" class="input input-sm num" type="number" step="0.1" /><label>Z</label><input id="blenderSclZ" class="input input-sm num" type="number" step="0.1" /></div>
							<div class="field-row"><span class="field-label">${e(S.material)}</span><select id="blenderMaterial" class="input input-sm"></select></div>
							<div class="field-row"><span class="field-label">${e(S.baseColor)}</span><input id="blenderMatColor" type="color" class="color-input" /><span id="blenderMatColorHex" style="color:#8A8A8A;font-family:var(--mono);font-size:10px">#FFFFFF</span></div>
							<div class="field-row"><span class="field-label">${e(S.metallic)}</span><input id="blenderMatMetallic" type="range" min="0" max="1" step="0.05" class="range" /><span id="blenderMatMetallicVal" style="color:#8A8A8A;font-family:var(--mono);font-size:10px">0.1</span></div>
							<div class="field-row"><span class="field-label">${e(S.roughness)}</span><input id="blenderMatRoughness" type="range" min="0" max="1" step="0.05" class="range" /><span id="blenderMatRoughnessVal" style="color:#8A8A8A;font-family:var(--mono);font-size:10px">0.35</span></div>
							<div class="btn-row"><button id="btnBlenderDuplicate" class="btn btn-secondary btn-sm">${e(S.duplicate)}</button><button id="btnBlenderDelete" class="btn btn-danger btn-sm">${e(S.delete)}</button></div>
						</div>
					</div>
					<div class="section grow">
						<div class="section-title">${e(S.pythonScriptTitle)} <span class="count-chip">bpy</span></div>
						<pre id="blenderPython" class="code-view python-view"></pre>
					</div>
				</aside>
			</div>
		</section>

		<!-- Motion Video Core -->
		<section class="tab-panel" id="panel-motion">
			<div class="engines-grid">
				<aside class="side-panel">
					<div class="section">
						<div class="section-title">${e(S.compositionsTitle)}</div>
						<div id="motionPresetList" class="preset-list"></div>
					</div>
					<div class="section">
						<div class="section-title">${e(S.motionPromptTitle)}</div>
						<textarea id="motionPrompt" class="input textarea" rows="3" placeholder="${e(S.motionPromptPlaceholder)}"></textarea>
						<button id="btnMotionGenerate" class="btn btn-primary">${e(S.generateFromPrompt)}</button>
					</div>
					<div class="section">
						<div class="section-title">${e(S.exportTitle)}</div>
						<div class="export-grid">
							<button id="btnMotionExportWebm" class="btn btn-primary">${e(S.exportWebm)}</button>
							<button id="btnMotionExportJson" class="btn btn-secondary">${e(S.exportJson)}</button>
							<button id="btnMotionRenderMp4" class="btn btn-secondary">${e(S.renderMp4)}</button>
							<button id="btnMotionInstallFfmpeg" class="btn btn-secondary">${e(S.installFfmpeg)}</button>
						</div>
					</div>
					<div class="section grow">
						<div class="section-title">${e(S.layersTitle)} <span class="count-chip accent" id="motionLayerCount">0</span></div>
						<div id="motionLayerList" class="object-list"></div>
					</div>
					<div class="zdr-note"><span class="zdr-text" title="${e(S.zdrNote)}">${e(S.zdrNote)}</span></div>
				</aside>
				<div class="center-column motion-center">
					<div class="viewport-toolbar">
						<div class="toolbar-group">
							<button id="btnMotionPlay" class="btn btn-primary btn-sm">&#9654; ${e(S.play)}</button>
							<button id="btnMotionStop" class="btn btn-secondary btn-sm">&#9632; ${e(S.stop)}</button>
							<button id="btnMotionLoop" class="btn btn-secondary btn-sm active-toggle">${e(S.loop)}</button>
						</div>
						<div class="hud-inline">
							<span class="hud-chip"><span class="muted">${e(S.compBadge)}</span><b id="motionCompBadge">${e(S.presetLaunch)}</b></span>
							<span class="hud-chip"><span class="muted">${e(S.resolutionLabel)}</span><b id="motionResBadge">1280 x 720</b></span>
							<span class="hud-chip"><span class="muted">${e(S.frameLabel)}</span><b id="motionFrameBadge">0 / 150</b></span>
						</div>
					</div>
					<div class="motion-stage">
						<div class="motion-canvas-frame" id="motionCanvasFrame">
							<canvas id="motionCanvas" width="1280" height="720"></canvas>
						</div>
						<div class="recording-overlay" id="motionRecordOverlay">
							<div class="rec-dot"></div>
							<div id="motionRecordText">${e(S.recording)}</div>
							<div class="rec-bar"><div id="motionRecordBar"></div></div>
							<button id="btnMotionRecordCancel" class="btn btn-secondary btn-sm">${e(S.cancel)}</button>
						</div>
					</div>
					<div class="transport-bar">
						<button id="btnMotionTransportPlay" class="btn btn-primary btn-sm">&#9654;</button>
						<input id="motionScrub" class="range scrub" type="range" min="0" max="150" step="1" value="0" />
						<span id="motionTimeLabel" style="font-family:var(--mono);font-size:11px;color:#E5E5E5;white-space:nowrap">0:00.00 / 0:05.00</span>
					</div>
					<div class="timeline-wrap">
						<div class="timeline-headers">
							<div class="timeline-header-title">${e(S.keyframeTimeline)}</div>
							<div id="motionTimelineNames" class="timeline-names"></div>
						</div>
						<div class="timeline-tracks" id="motionTimelineTracks">
							<div class="timeline-ruler" id="motionTimelineRuler"></div>
							<div id="motionTimelineRows" class="timeline-rows"></div>
							<div id="motionPlayhead" class="timeline-playhead"><div class="playhead-handle"></div></div>
						</div>
					</div>
				</div>
				<aside class="side-panel right">
					<div class="section">
						<div class="section-title">${e(S.compositionInspector)}</div>
						<div class="field-row"><span class="field-label">${e(S.compName)}</span><input id="motionCompName" class="input input-sm" /></div>
						<div class="vec-row"><label>W</label><input id="motionCompWidth" class="input input-sm num" type="number" min="64" step="1" /><label>H</label><input id="motionCompHeight" class="input input-sm num" type="number" min="64" step="1" /></div>
						<div class="vec-row"><label>${e(S.fpsLabel)}</label><input id="motionCompFps" class="input input-sm num" type="number" min="1" max="60" step="1" /><label>${e(S.durationLabel)}</label><input id="motionCompDuration" class="input input-sm num" type="number" min="1" step="1" /></div>
						<div class="field-row"><span class="field-label">${e(S.backgroundLabel)}</span><input id="motionCompBg" type="color" class="color-input" /><span id="motionCompBgHex" style="color:#8A8A8A;font-family:var(--mono);font-size:10px">#000000</span></div>
					</div>
					<div class="section">
						<div class="section-title">${e(S.layerInspector)} <span class="count-chip accent" id="motionSelectedLayerType">-</span></div>
						<div class="field-row"><span class="field-label">${e(S.nodeName)}</span><input id="motionLayerName" class="input input-sm" readonly /></div>
						<div class="vec-row"><label>${e(S.startFrame)}</label><input id="motionLayerStart" class="input input-sm num" type="number" step="1" /><label>${e(S.endFrame)}</label><input id="motionLayerEnd" class="input input-sm num" type="number" step="1" /></div>
						<div class="vec-row"><label>X</label><input id="motionLayerX" class="input input-sm num" type="number" step="1" /><label>Y</label><input id="motionLayerY" class="input input-sm num" type="number" step="1" /></div>
						<div class="vec-row"><label>${e(S.scale)}</label><input id="motionLayerScale" class="input input-sm num" type="number" step="0.05" /><label>${e(S.rotation)}</label><input id="motionLayerRotation" class="input input-sm num" type="number" step="1" /></div>
						<div class="vec-row"><label>${e(S.opacityLabel)}</label><input id="motionLayerOpacity" class="input input-sm num" type="number" min="0" max="1" step="0.05" /><label>${e(S.fontSizeLabel)}</label><input id="motionLayerFontSize" class="input input-sm num" type="number" step="1" /></div>
						<div class="vec-row"><label>${e(S.widthLabel)}</label><input id="motionLayerWidth" class="input input-sm num" type="number" step="1" /><label>${e(S.heightLabel)}</label><input id="motionLayerHeight" class="input input-sm num" type="number" step="1" /></div>
						<div class="vec-row"><label>${e(S.letterSpacingLabel)}</label><input id="motionLayerLetterSpacing" class="input input-sm num" type="number" step="0.5" /><label>${e(S.particlesLabel)}</label><input id="motionLayerParticles" class="input input-sm num" type="number" min="0" max="200" step="1" /></div>
						<div class="vec-row"><label>${e(S.cornerRadiusLabel)}</label><input id="motionLayerCornerRadius" class="input input-sm num" type="number" min="0" step="1" /><label>${e(S.strokeWidthLabel)}</label><input id="motionLayerStrokeWidth" class="input input-sm num" type="number" min="0" step="0.5" /></div>
						<div class="field-row"><span class="field-label">${e(S.color)} / ${e(S.accentColorLabel)}</span><input id="motionLayerColor" type="color" class="color-input" /><input id="motionLayerAccent" type="color" class="color-input" /></div>
						<div class="field-row col"><span class="field-label">${e(S.textLabel)}</span><textarea id="motionLayerText" class="input textarea" rows="3"></textarea></div>
						<div class="field-row"><span class="field-label">${e(S.typewriterLabel)}</span><input id="motionLayerTypewriter" type="checkbox" class="checkbox" /></div>
					</div>
					<div class="section grow">
						<div class="section-title">${e(S.keyframeInspector)} <span class="count-chip accent" id="motionKeyframeCount">0</span></div>
						<div id="motionKeyframeList" class="keyframe-list"></div>
						<div class="keyframe-add">
							<select id="motionKeyframeProperty" class="input input-sm">
								<option value="x">X</option>
								<option value="y">Y</option>
								<option value="scale">${e(S.scale)}</option>
								<option value="rotation">${e(S.rotation)}</option>
								<option value="opacity">${e(S.opacityLabel)}</option>
								<option value="progress">Progress</option>
							</select>
							<select id="motionKeyframeEasing" class="input input-sm">
								<option value="linear">Linear</option>
								<option value="easeInCubic">Ease In Cubic</option>
								<option value="easeOutCubic">Ease Out Cubic</option>
								<option value="easeInOutCubic" selected>Ease In Out Cubic</option>
								<option value="easeOutExpo">Ease Out Expo</option>
								<option value="easeOutBack">Ease Out Back</option>
								<option value="spring">Spring</option>
							</select>
							<button id="btnMotionAddKeyframe" class="btn btn-primary btn-sm">${e(S.addKeyframe)}</button>
						</div>
					</div>
				</aside>
			</div>
		</section>

		<!-- LibreOffice Document Core -->
		<section class="tab-panel" id="panel-libreoffice">
			<div class="engines-grid">
				<aside class="side-panel">
					<div class="section">
						<div class="section-title">${e(S.officeModesTitle)}</div>
						<div class="office-mode-switch" id="officeModeSwitch">
							<button class="office-mode-btn active" data-office-mode="writer">${e(S.officeModeWriter)}</button>
							<button class="office-mode-btn" data-office-mode="calc">${e(S.officeModeCalc)}</button>
							<button class="office-mode-btn" data-office-mode="impress">${e(S.officeModeImpress)}</button>
						</div>
					</div>
					<div class="section">
						<div class="section-title">${e(S.officeTemplatesTitle)}</div>
						<div class="office-template-list" id="officeTemplateList">
							<button class="office-template-btn" data-office-template="launchSpec">${e(S.officeTemplateLaunchSpec)}</button>
							<button class="office-template-btn" data-office-template="budgetRoi">${e(S.officeTemplateBudgetRoi)}</button>
							<button class="office-template-btn" data-office-template="launchDeck">${e(S.officeTemplateLaunchDeck)}</button>
							<button class="office-template-btn" data-office-template="meetingBrief">${e(S.officeTemplateMeetingBrief)}</button>
						</div>
					</div>
					<div class="section">
						<div class="section-title">${e(S.officePromptTitle)}</div>
						<textarea id="officePrompt" class="input textarea" rows="3" placeholder="${e(S.officePromptPlaceholder)}"></textarea>
						<button id="btnOfficeGenerate" class="btn btn-primary">${e(S.officeGenerate)}</button>
					</div>
					<div class="section grow">
						<div class="section-title"><span id="officeOutlineTitle">${e(S.officeOutlineTitle)}</span> <span class="count-chip accent" id="officeOutlineCount">0</span></div>
						<div id="officeOutlineList" class="office-outline-list"></div>
					</div>
					<div class="zdr-note"><span class="zdr-text" title="${e(S.zdrNote)}">${e(S.zdrNote)}</span></div>
				</aside>
				<div class="center-column office-center">
					<div class="viewport-toolbar">
						<div class="toolbar-group">
							<span class="hud-chip"><span class="muted">${e(S.officeModeLabel)}</span><b id="officeModeBadge">${e(S.officeModeWriter)}</b></span>
							<span class="hud-chip title-chip"><span class="muted">${e(S.officeDocTitle)}</span><b id="officeTitleBadge">-</b></span>
						</div>
						<div class="hud-inline" id="officeStats"></div>
					</div>
					<div class="office-stage" id="officeStage">
						<div class="office-writer-view active" id="officeWriterView">
							<div class="office-paper office-doc-preview" id="officeWriterPaper"></div>
						</div>
						<div class="office-calc-view" id="officeCalcView">
							<div class="office-fx-bar">
								<span class="office-cell-badge" id="officeCellBadge">B2</span>
								<span class="office-fx-label">fx</span>
								<input id="officeFxInput" class="input office-fx-input" spellcheck="false" autocomplete="off" />
								<span class="office-fx-eval" id="officeFxEval"></span>
							</div>
							<div class="office-grid-wrap">
								<table class="office-sheet" id="officeSheetTable"></table>
							</div>
							<div class="office-kpi-strip" id="officeCalcKpis"></div>
						</div>
						<div class="office-impress-view" id="officeImpressView">
							<div class="office-slide-shell">
								<div class="office-slide" id="officeSlideCanvas"></div>
								<div class="office-slide-nav">
									<button id="btnOfficePrevSlide" class="btn btn-secondary btn-sm">&#9664; ${e(S.officePrevSlide)}</button>
									<span class="office-slide-counter" id="officeSlideCounter">1 / 1</span>
									<button id="btnOfficeNextSlide" class="btn btn-secondary btn-sm">${e(S.officeNextSlide)} &#9654;</button>
								</div>
							</div>
						</div>
					</div>
					<div class="action-bar">
						<button id="btnOfficeWrite" class="btn btn-primary">${e(S.officeWriteDocument)}</button>
						<button id="btnOfficeConvertPdf" class="btn btn-secondary">${e(S.officeConvertPdf)}</button>
						<button id="btnOfficeConvertNative" class="btn btn-secondary">${e(S.officeConvertDocx)}</button>
						<button id="btnOfficeInstall" class="btn btn-secondary">${e(S.installLibreoffice)}</button>
					</div>
					<div class="console-panel">
						<div class="console-head"><span class="section-title">${e(S.consoleTitle)}</span><button id="btnOfficeClearConsole" class="link-btn">${e(S.clear)}</button></div>
						<pre id="officeConsole" class="console-output">${e(S.noConsoleOutput)}</pre>
					</div>
				</div>
				<aside class="side-panel right">
					<div class="section" id="officeInspectorWriter">
						<div class="section-title">${e(S.officeInspectorWriter)} <span class="count-chip accent" id="officeWriterSectionBadge">1</span></div>
						<div class="field-row"><span class="field-label">${e(S.officeDocTitle)}</span><input id="officeDocTitleInput" class="input input-sm" /></div>
						<div class="field-row"><span class="field-label">${e(S.officeDocSubtitle)}</span><input id="officeDocSubtitleInput" class="input input-sm" /></div>
						<div class="field-row"><span class="field-label">${e(S.officeDocAuthor)}</span><input id="officeDocAuthorInput" class="input input-sm" /></div>
						<div class="field-row"><span class="field-label">${e(S.officeDocDate)}</span><input id="officeDocDateInput" class="input input-sm" /></div>
						<div class="field-group-title">${e(S.officeSectionHeading)}</div>
						<select id="officeSectionSelect" class="input input-sm"></select>
						<input id="officeSectionHeadingInput" class="input input-sm" />
						<div class="field-row col"><span class="field-label">${e(S.officeSectionParagraphs)}</span><textarea id="officeSectionParagraphsInput" class="input textarea" rows="3"></textarea></div>
						<div class="field-row col"><span class="field-label">${e(S.officeSectionBullets)}</span><textarea id="officeSectionBulletsInput" class="input textarea" rows="3"></textarea></div>
						<div class="field-row col"><span class="field-label">${e(S.officeSectionCallout)}</span><textarea id="officeSectionCalloutInput" class="input textarea" rows="2"></textarea></div>
					</div>
					<div class="section" id="officeInspectorCalc" style="display:none">
						<div class="section-title">${e(S.officeInspectorCalc)} <span class="count-chip accent" id="officeSelectedCellBadge">B2</span></div>
						<div class="field-row col"><span class="field-label">${e(S.officeCellRaw)}</span><input id="officeCellRawInput" class="input input-sm office-mono" /></div>
						<div class="field-row col"><span class="field-label">${e(S.officeCellEvaluated)}</span><input id="officeCellEvaluatedInput" class="input input-sm office-mono" readonly /></div>
						<div class="field-row"><span class="field-label">${e(S.officeCellFormat)}</span>
							<select id="officeCellFormatSelect" class="input input-sm">
								<option value="text">${e(S.officeFormatText)}</option>
								<option value="number">${e(S.officeFormatNumber)}</option>
								<option value="currency">${e(S.officeFormatCurrency)}</option>
								<option value="percent">${e(S.officeFormatPercent)}</option>
							</select>
						</div>
						<div class="field-row"><span class="field-label">${e(S.officeCellBold)}</span><input id="officeCellBoldInput" type="checkbox" class="checkbox" /></div>
					</div>
					<div class="section" id="officeInspectorImpress" style="display:none">
						<div class="section-title">${e(S.officeInspectorImpress)} <span class="count-chip accent" id="officeSlideCountBadge">1 / 1</span></div>
						<div class="field-row col"><span class="field-label">${e(S.officeSlideTitle)}</span><input id="officeSlideTitleInput" class="input input-sm" /></div>
						<div class="field-row col"><span class="field-label">${e(S.officeSlideSubtitle)}</span><input id="officeSlideSubtitleInput" class="input input-sm" /></div>
						<div class="field-row"><span class="field-label">${e(S.officeSlideLayout)}</span>
							<select id="officeSlideLayoutSelect" class="input input-sm">
								<option value="title">${e(S.officeLayoutTitle)}</option>
								<option value="metrics">${e(S.officeLayoutMetrics)}</option>
								<option value="two-column">${e(S.officeLayoutTwoColumn)}</option>
								<option value="roadmap">${e(S.officeLayoutRoadmap)}</option>
								<option value="closing">${e(S.officeLayoutClosing)}</option>
							</select>
						</div>
						<div class="field-row col"><span class="field-label">${e(S.officeSlideBullets)}</span><textarea id="officeSlideBulletsInput" class="input textarea" rows="4"></textarea></div>
						<div class="field-row col"><span class="field-label">${e(S.officeSpeakerNotes)}</span><input id="officeSlideFooterInput" class="input input-sm" /></div>
						<div class="btn-row"><button id="btnOfficeAddSlide" class="btn btn-secondary btn-sm">${e(S.officeAddSlide)}</button><button id="btnOfficeDeleteSlide" class="btn btn-danger btn-sm">${e(S.officeDeleteSlide)}</button></div>
					</div>
					<div class="section grow">
						<div class="section-title">${e(S.generatedFiles)}</div>
						<div class="office-file-chips" id="officeFileChips"></div>
					</div>
				</aside>
			</div>
		</section>
	</main>
	<div id="toast"></div>`;
}

//#endregion

//#region Studio data & render

function buildStudioData(language: string): Record<string, unknown> {
	const strings = getStrings(language);
	const isTr = isTurkishLanguage(language);
	const godotBundle: IGodotProjectBundle = scaffoldGodotProject('O Code 2D Platformer', '2d-platformer');
	const logoScene = createOCodeLogoScene();
	const logoParts = createOCode3DLogoParts();
	const motionPresets: IMotionComposition[] = getMotionPresets();

	const writerDoc = getDefaultWriterDocument(isTr);
	const calcSheet = getDefaultSpreadsheet(isTr);
	const deck = getDefaultPresentation(isTr);

	const launchSpecSlug = 'o-code-launch-spec';
	const budgetRoiSlug = 'o-code-budget-roi';
	const launchDeckSlug = 'o-code-launch-deck';
	const meetingBrief = generateOfficeFromPrompt(
		isTr ? 'Toplant\u0131 \u00f6zeti ve eylem maddeleri' : 'Meeting Brief with Action Items and Decisions',
		'writer',
	);
	const launchSpecBundle: ILibreOfficeOfficeBundle = {
		mode: 'writer',
		slug: launchSpecSlug,
		title: writerDoc.title,
		document: writerDoc,
		files: {
			[`${launchSpecSlug}.fodt`]: serializeFodt(writerDoc),
			[`${launchSpecSlug}.md`]: serializeWriterMarkdown(writerDoc),
		},
		primaryFile: `${launchSpecSlug}.fodt`,
		summary: writerDoc.title,
	};
	const budgetRoiBundle: ILibreOfficeOfficeBundle = {
		mode: 'calc',
		slug: budgetRoiSlug,
		title: calcSheet.name,
		spreadsheet: calcSheet,
		files: {
			[`${budgetRoiSlug}.fods`]: serializeFods(calcSheet),
			[`${budgetRoiSlug}.csv`]: serializeCsv(calcSheet),
		},
		primaryFile: `${budgetRoiSlug}.fods`,
		summary: calcSheet.name,
	};
	const launchDeckBundle: ILibreOfficeOfficeBundle = {
		mode: 'impress',
		slug: launchDeckSlug,
		title: deck.title,
		presentation: deck,
		files: {
			[`${launchDeckSlug}.fodp`]: serializeFodp(deck),
		},
		primaryFile: `${launchDeckSlug}.fodp`,
		summary: deck.title,
	};

	return {
		lang: isTr ? 'tr' : 'en',
		logoGrid: getOCodeLogoGrid(),
		strings,
		godot: godotBundle,
		blender: {
			scene: logoScene,
			pythonScript: exportSceneToBlenderPython(logoScene),
			primitives: {
				cube: createCube(1.4),
				sphere: createUvSphere(1, 20, 12),
				cylinder: createCylinder(0.75, 1.8, 20),
				torus: createTorus(1, 0.34, 24, 12),
				cone: createCone(0.85, 1.8, 20),
				terrain: createTerrainGrid(6, 6, 20, 0.9, 7),
				logoCloud: logoParts.cloud,
				logoEmblem: logoParts.emblem,
			},
		},
		motion: {
			presets: motionPresets,
		},
		office: {
			mode: 'writer',
			slug: launchSpecSlug,
			title: writerDoc.title,
			writer: writerDoc,
			calc: calcSheet,
			impress: deck,
			templates: {
				launchSpec: launchSpecBundle,
				budgetRoi: budgetRoiBundle,
				launchDeck: launchDeckBundle,
				meetingBrief,
			},
		},
	};
}

/** Approach 1: the studio app script is assembled from raw chunks below. */
//#region Studio app script

const STUDIO_APP_JS = String.raw`
(function(){
'use strict';
var DATA = JSON.parse(document.getElementById('ocode-engines-data').textContent);
var I18N = DATA.strings || {};
var vscode = acquireVsCodeApi();
function post(message){ vscode.postMessage(message); }
function T(key){ return I18N[key] !== undefined ? I18N[key] : key; }
function fmt(key){
  var args = Array.prototype.slice.call(arguments, 1);
  return String(T(key)).replace(/\{(\d+)\}/g, function(m, i){ return args[Number(i)] !== undefined ? String(args[Number(i)]) : ''; });
}
function $(id){ return document.getElementById(id); }
function clamp(v, lo, hi){ return Math.max(lo, Math.min(hi, v)); }
function quickClone(obj){ return JSON.parse(JSON.stringify(obj)); }
function round1(v){ return Math.round(v * 10) / 10; }
function round3(v){ return Math.round(v * 1000) / 1000; }
function pad2(n){ return n < 10 ? '0' + n : String(n); }
function formatSeconds(sec){
  var m = Math.floor(sec / 60);
  var s = sec - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
}
function hexToRgb01(hex){
  var h = String(hex || '#FFFFFF').replace('#', '');
  if(h.length === 3){ h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2); }
  var num = parseInt(h, 16);
  if(!isFinite(num)) return [1, 1, 1];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}
function rgbToHex(r, g, b){
  var toHex = function(v){ var s = clamp(Math.round(v), 0, 255).toString(16); return s.length < 2 ? '0' + s : s; };
  return ('#' + toHex(r) + toHex(g) + toHex(b)).toUpperCase();
}
function escapeHtml(s){
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function span(color, text){ return '<span style="color:' + color + '">' + text + '</span>'; }
function normalize3(v){ var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
function cross3(a, b){ return [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]]; }
function dot3(a, b){ return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]; }
function sub3(a, b){ return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add3(a, b){ return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function rotateVecDeg(point, deg){
  var rx = (deg[0] || 0) * Math.PI / 180, ry = (deg[1] || 0) * Math.PI / 180, rz = (deg[2] || 0) * Math.PI / 180;
  var x = point[0], y = point[1], z = point[2];
  var cx = Math.cos(rx), sx = Math.sin(rx);
  var y1 = y * cx - z * sx; var z1 = y * sx + z * cx;
  var cy = Math.cos(ry), sy = Math.sin(ry);
  var x2 = x * cy + z1 * sy; var z2 = -x * sy + z1 * cy;
  var cz = Math.cos(rz), sz = Math.sin(rz);
  var x3 = x2 * cz - y1 * sz; var y3 = x2 * sz + y1 * cz;
  return [x3, y3, z2];
}
function buildCamera(eye, target, fovDeg, width, height){
  width = width || 960; height = height || 540;
  var forward = normalize3(sub3(target, eye));
  var right = normalize3(cross3(forward, [0, 1, 0]));
  var up = cross3(right, forward);
  var f = (height / 2) / Math.tan((fovDeg || 50) * Math.PI / 360);
  return { eye: eye, target: target, forward: forward, right: right, up: up, f: f, cx: width / 2, cy: height / 2, width: width, height: height };
}
function projectPoint(cam, p){
  var rel = sub3(p, cam.eye);
  var depth = dot3(rel, cam.forward);
  if(depth <= 0.18) return null;
  return { x: cam.cx + dot3(rel, cam.right) * cam.f / depth, y: cam.cy - dot3(rel, cam.up) * cam.f / depth, depth: depth };
}
function roundRectPath(ctx, x, y, w, h, r){
  r = Math.max(0, Math.min(r || 0, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}
function drawLogoGrid(ctx, grid, ox, oy, cell, gap, alpha){
  var rows = grid.length; var cols = rows ? grid[0].length : 0;
  ctx.save();
  for(var r = 0; r < rows; r++){
    for(var c = 0; c < cols; c++){
      var ch = grid[r].charAt(c);
      if(ch === 'W'){ ctx.fillStyle = '#FFFFFF'; ctx.globalAlpha = alpha === undefined ? 1 : alpha; }
      else if(ch === 'R'){ ctx.fillStyle = '#FF0000'; ctx.globalAlpha = alpha === undefined ? 1 : alpha; }
      else { continue; }
      ctx.fillRect(ox + c * cell + gap, oy + r * cell + gap, Math.max(1, cell - gap * 2), Math.max(1, cell - gap * 2));
    }
  }
  ctx.restore();
}
function propColorToRgb(value, fallback){
  if(Array.isArray(value) && value.length >= 3){
    return [Math.round(clamp(value[0], 0, 1) * 255), Math.round(clamp(value[1], 0, 1) * 255), Math.round(clamp(value[2], 0, 1) * 255)];
  }
  return fallback || [255, 255, 255];
}

var toastTimer = 0;
function toast(message, kind){
  var el = $('toast'); if(!el) return;
  el.textContent = message;
  el.className = 'show' + (kind ? ' ' + kind : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ el.className = ''; }, kind === 'error' ? 5200 : 3600);
}
function consoleLog(id, text){
  var el = $(id); if(!el) return;
  el.textContent = String(text);
  el.scrollTop = el.scrollHeight;
}

/* === GODOT_SECTION_BEGIN === */
var GODOT_TEMPLATE_LABELS = {
  '2d-platformer': 'templatePlatformer',
  '3d-arena': 'templateArena',
  'topdown-rpg': 'templateTopdown',
  'ai-sandbox': 'templateAi'
};
var GODOT_DEFAULT_SETTINGS = {
  '2d-platformer': { speed: 280, gravity: 1200, jumpVelocity: 460 },
  'topdown-rpg': { speed: 250, gravity: 0, jumpVelocity: 0 },
  '3d-arena': { speed: 6.5, gravity: 18, jumpVelocity: 6 },
  'ai-sandbox': { speed: 6, gravity: 18, jumpVelocity: 5.5 }
};
var godotState = {
  bundle: DATA.godot,
  scene: DATA.godot.scene,
  selectedNode: null,
  selectedPath: null,
  treeEntries: [],
  playing: false,
  time: 0,
  keys: {},
  world: null,
  score: 0,
  speed: 280,
  gravity: 1200,
  jump: 460,
  is3D: false,
  template: '2d-platformer',
  fileTab: 'scenes/main.tscn'
};

function godotNodePath(node){
  if(node.parent === undefined || node.parent === '' || node.parent === null) return '.';
  if(node.parent === '.') return node.name;
  return node.parent + '/' + node.name;
}
function buildGodotTree(scene){
  var children = {}; var roots = [];
  (scene.nodes || []).forEach(function(n){
    if(n.parent === undefined || n.parent === '' || n.parent === null){ roots.push(n); }
    else { if(!children[n.parent]) children[n.parent] = []; children[n.parent].push(n); }
  });
  var out = [];
  var walk = function(node, depth, path){
    out.push({ node: node, depth: depth, path: path });
    var key = (node.parent === undefined || node.parent === '' || node.parent === null) ? '.' : path;
    (children[key] || []).forEach(function(child){
      var childPath = path === '.' ? child.name : path + '/' + child.name;
      walk(child, depth + 1, childPath);
    });
  };
  roots.forEach(function(r){ walk(r, 0, '.'); });
  return out;
}
function findGodotShapeSize(scene, node){
  var path = godotNodePath(node);
  var shapeNode = (scene.nodes || []).find(function(n){
    return n.parent === path && (n.type === 'CollisionShape2D' || n.type === 'CollisionShape3D');
  });
  if(!shapeNode || !shapeNode.properties) return null;
  var shapeProp = shapeNode.properties.shape;
  if(!shapeProp || typeof shapeProp.raw !== 'string') return null;
  var m = /SubResource\("([^"]+)"\)/.exec(shapeProp.raw);
  if(!m) return null;
  var sub = (scene.subResources || []).find(function(s){ return s.id === m[1]; });
  if(!sub || !sub.properties) return null;
  var size = sub.properties.size !== undefined ? sub.properties.size : sub.properties.radius;
  if(Array.isArray(size)){
    if(size.length === 2) return [size[0], size[1], 1];
    if(size.length === 3) return [size[0], size[1], size[2]];
  }
  if(typeof size === 'number') return [size * 2, size * 2, size * 2];
  return null;
}
function findGodotColorNode(node){
  if(node.type === 'ColorRect') return node;
  var path = godotNodePath(node);
  var child = (godotState.scene.nodes || []).find(function(n){ return n.parent === path && n.type === 'ColorRect'; });
  return child || null;
}
function updateGodotHud(){
  var w = godotState.world;
  var total = w ? w.coins.length : 0;
  var scoreEl = $('godotScore'); if(scoreEl) scoreEl.textContent = godotState.score + ' / ' + total;
  var stateEl = $('godotRunState'); if(stateEl) stateEl.textContent = godotState.playing ? T('stateRunning') : T('statePaused');
  var badge = $('godotTemplateBadge'); if(badge) badge.textContent = T(GODOT_TEMPLATE_LABELS[godotState.template] || 'templatePlatformer');
  var hint = $('godotControlsHint');
  if(hint){ hint.textContent = godotState.template === 'topdown-rpg' ? T('controlsTopdown') : (godotState.is3D ? T('controls3d') : T('controls2d')); }
  var overlay = $('godotOverlayHint');
  if(overlay){ overlay.textContent = T('overlayGame') + ' · ' + (godotState.is3D ? '3D' : '2D') + ' · ' + godotState.template; }
  var playBtn = $('btnGodotPlay');
  if(playBtn){ playBtn.classList.toggle('btn-primary', !godotState.playing); playBtn.classList.toggle('btn-secondary', godotState.playing); }
}

function buildGodotWorld(){
  var scene = godotState.scene;
  var nodes = scene.nodes || [];
  var root = nodes.find(function(n){ return n.parent === undefined || n.parent === '' || n.parent === null; }) || nodes[0] || null;
  var is3D = root ? /3D$/.test(root.type) : false;
  if(!is3D){ is3D = nodes.some(function(n){ return /3D$/.test(n.type); }); }
  var playerNode = nodes.find(function(n){ return n.type === 'CharacterBody2D' || n.type === 'CharacterBody3D'; }) || null;
  var colliders = [];
  nodes.forEach(function(n){
    if(n.type === 'StaticBody2D' || n.type === 'StaticBody3D'){
      var sz = findGodotShapeSize(scene, n) || (n.type === 'StaticBody2D' ? [120, 24, 1] : [3, 0.5, 3]);
      colliders.push({ node: n, w: sz[0], h: sz[1], d: sz[2], type: n.type });
    }
  });
  var coins = []; var enemies = [];
  nodes.forEach(function(n, idx){
    var nm = (n.name || '').toLowerCase();
    if(nm.indexOf('coin') === 0 || nm.indexOf('target') === 0){ coins.push({ node: n, collected: false, phase: idx * 0.9 }); }
    if(nm.indexOf('enemy') === 0){ enemies.push({ node: n, phase: idx * 1.7, home: (n.position || [0,0,0]).slice(), currentX: n.position ? n.position[0] : 0, currentZ: n.position ? n.position[2] : 0 }); }
  });
  var lights = nodes.filter(function(n){ return n.type === 'PointLight2D' || n.type === 'PointLight3D' || n.type === 'OmniLight3D'; }).map(function(n){ return { node: n }; });
  var aiAgent = nodes.find(function(n){ return n.name === 'AIAgent'; }) || null;
  godotState.is3D = is3D;
  godotState.world = {
    root: root, playerNode: playerNode, colliders: colliders, coins: coins, enemies: enemies,
    lights: lights, aiAgent: aiAgent, player: null, fx: [], hitFlash: 0, hitCooldown: 0,
    topdown: godotState.template === 'topdown-rpg'
  };
  godotState.score = 0;
  godotState.time = 0;
  godotState.keys = {};
  resetGodotPlayer();
  updateGodotHud();
}
function resetGodotPlayer(){
  var w = godotState.world; if(!w || !w.playerNode) return;
  var p = w.playerNode.position || [0, 0, 0];
  w.player = { x: p[0], y: p[1], z: p[2], vx: 0, vy: 0, vz: 0, onGround: false, spawnX: p[0], spawnY: p[1], spawnZ: p[2] };
  w.fx = [];
  w.hitFlash = 0;
}
function respawnGodotPlayer(){
  var w = godotState.world; if(!w || !w.player) return;
  var p = w.player;
  p.x = p.spawnX; p.y = p.spawnY; p.z = p.spawnZ; p.vx = 0; p.vy = 0; p.vz = 0; p.onGround = false;
  w.hitFlash = 0.35;
  w.hitCooldown = 1.1;
}
function hitGodotPlayer(){
  var w = godotState.world; if(!w || !w.player) return;
  if(w.hitCooldown > 0) return;
  respawnGodotPlayer();
}

function loadGodotBundle(bundle, opts){
  if(!bundle || !bundle.scene) return;
  godotState.bundle = bundle;
  godotState.scene = bundle.scene;
  godotState.template = bundle.template || '2d-platformer';
  var def = GODOT_DEFAULT_SETTINGS[godotState.template] || GODOT_DEFAULT_SETTINGS['2d-platformer'];
  var st = bundle.settings || {};
  godotState.speed = st.speed !== undefined ? st.speed : def.speed;
  godotState.gravity = st.gravity !== undefined ? st.gravity : def.gravity;
  godotState.jump = st.jumpVelocity !== undefined ? st.jumpVelocity : def.jumpVelocity;
  godotState.playing = false;
  godotState.selectedNode = null;
  refreshGodotUI();
  if(opts && opts.message){ toast(opts.message, 'ok'); }
}
function refreshGodotUI(){
  var templateSelect = $('godotTemplate');
  if(templateSelect) templateSelect.value = godotState.template;
  var nameInput = $('godotProjectName');
  if(nameInput) nameInput.value = godotState.bundle.projectName || '';
  var speedEl = $('godotSpeed'); if(speedEl) speedEl.value = godotState.speed;
  var gravEl = $('godotGravity'); if(gravEl) gravEl.value = godotState.gravity;
  var jumpEl = $('godotJump'); if(jumpEl) jumpEl.value = godotState.jump;
  buildGodotWorld();
  var entries = buildGodotTree(godotState.scene);
  var playerEntry = entries.find(function(en){ return en.node.type === 'CharacterBody2D' || en.node.type === 'CharacterBody3D'; });
  var initial = playerEntry || entries[0] || null;
  godotState.selectedNode = initial ? initial.node : null;
  godotState.selectedPath = initial ? initial.path : null;
  renderGodotTree();
  populateGodotInspector();
  renderGodotCode();
  updateGodotHud();
  drawGodot();
  consoleLog('godotConsole', godotState.bundle.projectName + ' | ' + godotState.template + ' | ' + (godotState.scene.nodes || []).length + ' nodes | ' + (godotState.is3D ? '3D' : '2D') + '\n' + T('noConsoleOutput'));
}
function renderGodotTree(){
  var container = $('godotTree'); if(!container) return;
  var entries = buildGodotTree(godotState.scene);
  godotState.treeEntries = entries;
  container.innerHTML = '';
  var countEl = $('godotNodeCount'); if(countEl) countEl.textContent = String((godotState.scene.nodes || []).length);
  entries.forEach(function(entry){
    var row = document.createElement('div');
    row.className = 'tree-row' + (entry.node === godotState.selectedNode ? ' selected' : '');
    row.style.paddingLeft = (6 + entry.depth * 10) + 'px';
    var name = document.createElement('span'); name.className = 'tree-name'; name.textContent = entry.node.name;
    var type = document.createElement('span'); type.className = 'tree-type'; type.textContent = entry.node.type;
    row.appendChild(name); row.appendChild(type);
    row.addEventListener('click', function(){ selectGodotNode(entry.node, entry.path); });
    container.appendChild(row);
  });
}
function selectGodotNode(node, path){
  godotState.selectedNode = node;
  godotState.selectedPath = path || godotNodePath(node);
  renderGodotTree();
  populateGodotInspector();
  drawGodot();
}
function populateGodotInspector(){
  var node = godotState.selectedNode;
  var empty = $('godotInspectorEmpty'), insp = $('godotInspector');
  var typeChip = $('godotSelectedType');
  if(!node || (godotState.scene.nodes || []).indexOf(node) === -1){
    if(empty) empty.style.display = 'block';
    if(insp) insp.style.display = 'none';
    if(typeChip) typeChip.textContent = '-';
    return;
  }
  if(empty) empty.style.display = 'none';
  if(insp) insp.style.display = 'flex';
  if(typeChip) typeChip.textContent = node.type;
  $('godotNodeName').value = node.name;
  $('godotPosX').value = round3(node.position[0]);
  $('godotPosY').value = round3(node.position[1]);
  $('godotPosZ').value = round3(node.position[2]);
  $('godotRotX').value = round1(node.rotation[0] * 180 / Math.PI);
  $('godotRotY').value = round1(node.rotation[1] * 180 / Math.PI);
  $('godotRotZ').value = round1(node.rotation[2] * 180 / Math.PI);
  $('godotSclX').value = round3(node.scale[0]);
  $('godotSclY').value = round3(node.scale[1]);
  $('godotSclZ').value = round3(node.scale[2]);
  var colorNode = findGodotColorNode(node);
  var colorRow = $('godotColorRow');
  if(colorNode && colorNode.properties && Array.isArray(colorNode.properties.color)){
    colorRow.style.display = 'flex';
    var c = colorNode.properties.color;
    var hex = rgbToHex(c[0] * 255, c[1] * 255, c[2] * 255);
    $('godotColor').value = hex.toLowerCase();
    $('godotColorHex').textContent = hex;
  } else if(colorRow){
    colorRow.style.display = 'none';
  }
}
function syncGodotWorldFromScene(){
  var w = godotState.world; if(!w || !w.playerNode || !w.player) return;
  if(godotState.selectedNode === w.playerNode){
    var p = w.playerNode.position;
    w.player.x = p[0]; w.player.y = p[1]; w.player.z = p[2];
    w.player.vx = 0; w.player.vy = 0; w.player.vz = 0; w.player.onGround = false;
    w.player.spawnX = p[0]; w.player.spawnY = p[1]; w.player.spawnZ = p[2];
  }
  w.enemies.forEach(function(e){ e.home = e.node.position.slice(); e.currentX = e.home[0]; e.currentZ = e.home[2]; });
}

function highlightCodeLine(line, mode){
  var trimmed = line.trim();
  if(!trimmed) return '';
  if(mode === 'tscn' || mode === 'config'){
    if(trimmed.charAt(0) === ';' || trimmed.charAt(0) === '#') return span('#777777', escapeHtml(line));
    if(trimmed.charAt(0) === '['){
      var sp = line.indexOf(' ');
      if(sp > 0) return span('#FF0000', escapeHtml(line.slice(0, sp))) + span('#BDBDBD', escapeHtml(line.slice(sp)));
      return span('#FF0000', escapeHtml(line));
    }
    var eq = line.indexOf('=');
    if(eq > 0) return span('#9A9A9A', escapeHtml(line.slice(0, eq))) + span('#555555', '=') + span('#FFFFFF', escapeHtml(line.slice(eq + 1)));
    return escapeHtml(line);
  }
  var out = ''; var i = 0; var len = line.length;
  var kw = { extends: 1, func: 1, var: 1, const: 1, if: 1, elif: 1, else: 1, for: 1, while: 1, return: 1, class_name: 1, signal: 1, and: 1, or: 1, not: 1, in: 1, true: 1, false: 1, null: 1, self: 1 };
  while(i < len){
    var ch = line.charAt(i);
    if(ch === '#'){ out += span('#777777', escapeHtml(line.slice(i))); break; }
    if(ch === '"' || ch === "'"){
      var j = i + 1;
      while(j < len && line.charAt(j) !== ch){ if(line.charAt(j) === '\\') j++; j++; }
      out += span('#FFFFFF', escapeHtml(line.slice(i, Math.min(len, j + 1))));
      i = j + 1;
      continue;
    }
    if(/[A-Za-z_@]/.test(ch)){
      var k = i + 1; while(k < len && /[A-Za-z0-9_]/.test(line.charAt(k))) k++;
      var word = line.slice(i, k);
      out += span((kw[word] || ch === '@') ? '#FF0000' : '#E5E5E5', escapeHtml(word));
      i = k;
      continue;
    }
    if(/[0-9]/.test(ch)){
      var n = i + 1; while(n < len && /[0-9.]/.test(line.charAt(n))) n++;
      out += span('#FFFFFF', escapeHtml(line.slice(i, n)));
      i = n;
      continue;
    }
    out += escapeHtml(ch);
    i++;
  }
  return out;
}
function renderGodotCode(){
  var tabsEl = $('godotFileTabs'); if(!tabsEl) return;
  var files = godotState.bundle.files || {};
  var names = Object.keys(files);
  if(names.indexOf(godotState.fileTab) === -1) godotState.fileTab = names[0] || '';
  tabsEl.innerHTML = '';
  names.forEach(function(name){
    var btn = document.createElement('button');
    btn.className = 'file-tab' + (name === godotState.fileTab ? ' active' : '');
    btn.textContent = name;
    btn.title = name;
    btn.addEventListener('click', function(){ godotState.fileTab = name; renderGodotCode(); });
    tabsEl.appendChild(btn);
  });
  var view = $('godotCodeView');
  var content = files[godotState.fileTab] || '';
  var mode = godotState.fileTab.indexOf('.gd') !== -1 ? 'gdscript' : (godotState.fileTab.indexOf('.tscn') !== -1 ? 'tscn' : 'config');
  view.innerHTML = content.split('\n').map(function(line){ return highlightCodeLine(line, mode); }).join('\n');
}

function moveGodot2DAxis(p, w, hw, hh, axis, isTopdown){
  for(var i = 0; i < w.colliders.length; i++){
    var c = w.colliders[i];
    if(c.type !== 'StaticBody2D') continue;
    var cp = c.node.position;
    var minX = cp[0] - c.w / 2, maxX = cp[0] + c.w / 2;
    var minY = cp[1] - c.h / 2, maxY = cp[1] + c.h / 2;
    if(p.x + hw <= minX || p.x - hw >= maxX || p.y + hh <= minY || p.y - hh >= maxY) continue;
    if(axis === 'x'){
      p.x = p.x < cp[0] ? minX - hw : maxX + hw;
      if(!isTopdown) p.vx = 0;
    } else {
      if(p.y < cp[1]){
        p.y = minY - hh;
        if(!isTopdown){ p.vy = 0; p.onGround = true; }
      } else {
        p.y = maxY + hh;
        if(!isTopdown) p.vy = 0;
      }
    }
  }
}
function moveGodot3DHorizontal(p, dx, dz, w){
  var r = 0.42, halfH = 0.85;
  var test = function(axis, delta){
    if(axis === 'x') p.x += delta; else p.z += delta;
    for(var i = 0; i < w.colliders.length; i++){
      var c = w.colliders[i];
      if(c.type !== 'StaticBody3D') continue;
      var cp = c.node.position;
      var minX = cp[0] - c.w / 2, maxX = cp[0] + c.w / 2;
      var minY = cp[1] - c.h / 2, maxY = cp[1] + c.h / 2;
      var minZ = cp[2] - c.d / 2, maxZ = cp[2] + c.d / 2;
      if(p.y + halfH <= minY + 0.05) continue;
      if(p.y - halfH >= maxY - 0.05) continue;
      if(p.x + r > minX && p.x - r < maxX && p.z + r > minZ && p.z - r < maxZ){
        if(axis === 'x') p.x = p.x < cp[0] ? minX - r : maxX + r;
        else p.z = p.z < cp[2] ? minZ - r : maxZ + r;
      }
    }
  };
  test('x', dx);
  test('z', dz);
}
function spawnGodotFx(x, y, z){
  var w = godotState.world; if(!w) return;
  w.fx.push({ x: x, y: y, z: z || 0, age: 0 });
}
function stepGodot(dt){
  var w = godotState.world; if(!w || !w.player) return;
  var p = w.player; var keys = godotState.keys;
  godotState.time += dt;
  if(w.hitFlash > 0) w.hitFlash = Math.max(0, w.hitFlash - dt);
  if(w.hitCooldown > 0) w.hitCooldown = Math.max(0, w.hitCooldown - dt);
  var left = keys.ArrowLeft || keys.KeyA;
  var right = keys.ArrowRight || keys.KeyD;
  var up = keys.ArrowUp || keys.KeyW;
  var down = keys.ArrowDown || keys.KeyS;
  var jumpPressed = keys.Space || keys.ArrowUp || keys.KeyW;

  if(godotState.is3D){
    var dx = (right ? 1 : 0) - (left ? 1 : 0);
    var dz = (down ? 1 : 0) - (up ? 1 : 0);
    var len = Math.hypot(dx, dz);
    if(len > 0){ dx /= len; dz /= len; }
    p.vx = dx * godotState.speed;
    p.vz = dz * godotState.speed;
    p.vy -= godotState.gravity * dt;
    if(jumpPressed && p.onGround){ p.vy = godotState.jump; p.onGround = false; }
    moveGodot3DHorizontal(p, p.vx * dt, p.vz * dt, w);
    p.x = clamp(p.x, -7.7, 7.7);
    p.z = clamp(p.z, -7.7, 7.7);
    var prevY = p.y;
    p.y += p.vy * dt;
    var halfH = 0.9, radius = 0.42;
    p.onGround = false;
    for(var ci = 0; ci < w.colliders.length; ci++){
      var c = w.colliders[ci];
      if(c.type !== 'StaticBody3D') continue;
      var cp = c.node.position;
      var minX = cp[0] - c.w / 2, maxX = cp[0] + c.w / 2;
      var minZ = cp[2] - c.d / 2, maxZ = cp[2] + c.d / 2;
      var minY = cp[1] - c.h / 2, maxY = cp[1] + c.h / 2;
      if(p.x + radius <= minX || p.x - radius >= maxX || p.z + radius <= minZ || p.z - radius >= maxZ) continue;
      if(p.vy <= 0 && prevY - halfH >= maxY - 0.4 && p.y - halfH <= maxY){
        p.y = maxY + halfH; p.vy = 0; p.onGround = true;
      } else if(p.vy > 0 && prevY + halfH <= minY + 0.4 && p.y + halfH >= minY){
        p.y = minY - halfH; p.vy = 0;
      }
    }
    if(p.y < -6){ respawnGodotPlayer(); return; }
  } else if(w.topdown){
    var mdx = (right ? 1 : 0) - (left ? 1 : 0);
    var mdy = (down ? 1 : 0) - (up ? 1 : 0);
    var mlen = Math.hypot(mdx, mdy);
    if(mlen > 0){ mdx /= mlen; mdy /= mlen; }
    p.vx = mdx * godotState.speed; p.vy = mdy * godotState.speed;
    p.x = clamp(p.x + p.vx * dt, 20, 940);
    moveGodot2DAxis(p, w, 14, 16, 'x', true);
    p.y = clamp(p.y + p.vy * dt, 20, 520);
    moveGodot2DAxis(p, w, 14, 16, 'y', true);
  } else {
    p.vx = ((right ? 1 : 0) - (left ? 1 : 0)) * godotState.speed;
    p.vy += godotState.gravity * dt;
    if(jumpPressed && p.onGround){ p.vy = -godotState.jump; p.onGround = false; }
    p.x = clamp(p.x + p.vx * dt, 16, 944);
    moveGodot2DAxis(p, w, 14, 18, 'x', false);
    p.y += p.vy * dt;
    p.onGround = false;
    moveGodot2DAxis(p, w, 14, 18, 'y', false);
    if(p.y > 640){ respawnGodotPlayer(); return; }
  }

  var coinRadius = godotState.is3D ? 0.95 : 30;
  for(var i = 0; i < w.coins.length; i++){
    var coin = w.coins[i];
    if(coin.collected) continue;
    var cn = coin.node.position;
    var d = godotState.is3D ? Math.hypot(p.x - cn[0], p.y - cn[1], p.z - cn[2]) : Math.hypot(p.x - cn[0], p.y - cn[1]);
    if(d < coinRadius){
      coin.collected = true;
      godotState.score++;
      spawnGodotFx(cn[0], cn[1], cn[2] || 0);
      updateGodotHud();
    }
  }
  for(var e = 0; e < w.enemies.length; e++){
    var en = w.enemies[e];
    if(godotState.is3D){
      var ex = en.home[0] + Math.sin(godotState.time * 1.2 + en.phase) * 1.8;
      var ez = en.home[2] + Math.cos(godotState.time * 0.9 + en.phase) * 1.2;
      en.currentX = ex; en.currentZ = ez;
      if(Math.hypot(p.x - ex, p.y - en.home[1], p.z - ez) < 1.15){ hitGodotPlayer(); }
    } else {
      var ex2 = en.home[0] + Math.sin(godotState.time * 1.6 + en.phase) * 58;
      en.currentX = ex2;
      if(Math.hypot(p.x - ex2, p.y - en.home[1]) < 28){ hitGodotPlayer(); }
    }
  }
  for(var fi = w.fx.length - 1; fi >= 0; fi--){
    w.fx[fi].age += dt;
    if(w.fx[fi].age > 0.55) w.fx.splice(fi, 1);
  }
}

function drawGodot2D(ctx){
  var W = 960, H = 540;
  var w = godotState.world; var time = godotState.time;
  ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.04)'; ctx.lineWidth = 1;
  for(var gx = 0; gx <= W; gx += 40){ ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke(); }
  for(var gy = 0; gy <= H; gy += 40){ ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(255,255,255,0.055)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(480, 270, 168, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,0,0,0.15)';
  ctx.beginPath(); ctx.arc(480, 270, 186, 0.35, 2.15); ctx.stroke();
  ctx.restore();
  if(!w) return;
  w.lights.forEach(function(light){
    var lp = light.node.position;
    var col = propColorToRgb(light.node.properties ? light.node.properties.light_color : null, [255, 255, 255]);
    var grad = ctx.createRadialGradient(lp[0], lp[1], 0, lp[0], lp[1], 260);
    grad.addColorStop(0, 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',0.12)');
    grad.addColorStop(1, 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',0)');
    ctx.fillStyle = grad; ctx.fillRect(lp[0] - 260, lp[1] - 260, 520, 520);
  });
  w.colliders.forEach(function(c){
    if(c.type !== 'StaticBody2D') return;
    var cp = c.node.position;
    var x = cp[0] - c.w / 2, y = cp[1] - c.h / 2;
    roundRectPath(ctx, x, y, c.w, c.h, 3);
    ctx.fillStyle = godotNodeColor(c.node, '#141414'); ctx.fill();
    ctx.strokeStyle = '#3A3A3A'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.fillRect(x, y, c.w, 2);
    ctx.fillStyle = '#FF0000'; ctx.fillRect(x, y, Math.min(26, c.w), 3);
    if(c.node === godotState.selectedNode){
      ctx.strokeStyle = '#FF0000'; ctx.lineWidth = 2; ctx.strokeRect(x - 2, y - 2, c.w + 4, c.h + 4);
    }
  });
  w.coins.forEach(function(coin, idx){
    if(coin.collected) return;
    var cn = coin.node.position;
    var cy = cn[1] + Math.sin(time * 3 + coin.phase) * 4;
    ctx.save();
    ctx.translate(cn[0], cy);
    var glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 18);
    glow.addColorStop(0, 'rgba(255,255,255,0.22)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(time * 1.6 + idx);
    ctx.strokeStyle = godotNodeColor(coin.node, '#FFFFFF'); ctx.lineWidth = 2.5; ctx.strokeRect(-7, -7, 14, 14);
    ctx.fillStyle = '#FF0000'; ctx.fillRect(-3, -3, 6, 6);
    ctx.restore();
    if(coin.node === godotState.selectedNode){
      ctx.strokeStyle = '#FF0000'; ctx.lineWidth = 1.5; ctx.strokeRect(cn[0] - 13, cy - 13, 26, 26);
    }
  });
  w.enemies.forEach(function(en, idx){
    var base = en.node.position;
    var ex = en.currentX !== undefined ? en.currentX : base[0];
    var ey = base[1] + Math.sin(time * 4 + en.phase) * 3;
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(Math.PI / 4 + Math.sin(time * 2 + idx) * 0.2);
    ctx.fillStyle = godotNodeColor(en.node, '#FF0000'); ctx.fillRect(-11, -11, 22, 22);
    ctx.fillStyle = '#000000'; ctx.fillRect(-4, -4, 8, 8);
    ctx.restore();
    if(en.node === godotState.selectedNode){
      ctx.strokeStyle = '#FF0000'; ctx.lineWidth = 1.5; ctx.strokeRect(ex - 16, ey - 16, 32, 32);
    }
  });
  var p = w.player;
  if(p){
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y + 21, 17, 5, 0, 0, Math.PI * 2); ctx.fill();
    var tilt = clamp(p.vx / 900, -0.14, 0.14);
    ctx.translate(p.x, p.y); ctx.rotate(tilt);
    ctx.shadowColor = 'rgba(255,255,255,0.35)'; ctx.shadowBlur = 14;
    roundRectPath(ctx, -14, -18, 28, 36, 5);
    ctx.fillStyle = godotNodeColor(w.playerNode, '#FFFFFF'); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#FF0000'; ctx.fillRect(-4, -7, 8, 14);
    ctx.fillStyle = '#000000'; ctx.fillRect(-1.5, -2, 3, 7);
    ctx.restore();
    if(w.playerNode === godotState.selectedNode){
      ctx.strokeStyle = '#FF0000'; ctx.lineWidth = 2; ctx.strokeRect(p.x - 18, p.y - 22, 36, 44);
    }
  }
  w.fx.forEach(function(fx){
    var t = fx.age / 0.55;
    var r = 8 + t * 34;
    ctx.strokeStyle = 'rgba(255,0,0,' + (1 - t).toFixed(3) + ')';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,' + (0.8 * (1 - t)).toFixed(3) + ')';
    ctx.fillRect(fx.x - 2, fx.y - 18 - t * 22, 4, 8);
  });
  if(w.hitFlash > 0){
    ctx.fillStyle = 'rgba(255,0,0,' + (w.hitFlash * 0.35).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
  }
}

function drawGridLine(ctx, cam, a, b, color){
  var pa = projectPoint(cam, a), pb = projectPoint(cam, b);
  if(!pa || !pb) return;
  ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
}
function drawGroundGrid(ctx, cam, extent, step){
  ctx.save(); ctx.lineWidth = 1;
  for(var i = -extent; i <= extent; i += step){
    drawGridLine(ctx, cam, [i, 0.002, -extent], [i, 0.002, extent], i === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.07)');
    drawGridLine(ctx, cam, [-extent, 0.002, i], [extent, 0.002, i], i === 0 ? 'rgba(255,0,0,0.7)' : 'rgba(255,255,255,0.07)');
  }
  ctx.restore();
}
function pushBox(items, cam, center, size, color, rotationDeg, depthBias, selected, brightness){
  var hx = size[0] / 2, hy = size[1] / 2, hz = size[2] / 2;
  var local = [
    [-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz],
    [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]
  ];
  var world = local.map(function(pt){
    var r = rotateVecDeg(pt, rotationDeg || [0, 0, 0]);
    return [r[0] + center[0], r[1] + center[1], r[2] + center[2]];
  });
  var faceDefs = [
    [0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]
  ];
  var rgb = hexToRgb01(color);
  var brightnessValue = brightness === undefined ? 1 : brightness;
  var lightDir = normalize3([0.45, 0.85, 0.5]);
  faceDefs.forEach(function(def){
    var pts = def.map(function(idx){ return world[idx]; });
    var normal = normalize3(cross3(sub3(pts[1], pts[0]), sub3(pts[2], pts[0])));
    var centroid = [0, 0, 0];
    pts.forEach(function(pt){ centroid[0] += pt[0] / 4; centroid[1] += pt[1] / 4; centroid[2] += pt[2] / 4; });
    if(dot3(normal, sub3(centroid, cam.eye)) >= 0) return;
    var projected = [];
    for(var i = 0; i < pts.length; i++){
      var pp = projectPoint(cam, pts[i]);
      if(!pp) return;
      projected.push(pp);
    }
    var lambert = Math.max(0, dot3(normal, lightDir));
    var shade = brightnessValue * (0.34 + 0.66 * lambert) + 0.1 * (normal[1] * 0.5 + 0.5);
    var fill = 'rgb(' + Math.round(clamp(rgb[0] * 255 * shade, 0, 255)) + ',' + Math.round(clamp(rgb[1] * 255 * shade, 0, 255)) + ',' + Math.round(clamp(rgb[2] * 255 * shade, 0, 255)) + ')';
    items.push({
      type: 'face', points: projected, fill: fill, stroke: 'rgba(0,0,0,0.5)',
      depth: dot3(sub3(centroid, cam.eye), cam.forward) + (depthBias || 0), selected: !!selected
    });
  });
}
function drawGodot3D(ctx){
  var W = 960, H = 540;
  var w = godotState.world; var time = godotState.time;
  ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H);
  if(!w || !w.player) return;
  var p = w.player;
  var eye = [p.x * 0.35, 7.0, p.z + 11.2];
  var target = [p.x * 0.35, 0.8, p.z - 1.6];
  var cam = buildCamera(eye, target, 52, W, H);
  var grad = ctx.createRadialGradient(W / 2, H * 0.42, 10, W / 2, H * 0.42, 430);
  grad.addColorStop(0, 'rgba(255,255,255,0.055)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  drawGroundGrid(ctx, cam, 8, 1);
  w.lights.forEach(function(light){
    var lp = light.node.position;
    var col = propColorToRgb(light.node.properties ? light.node.properties.light_color : null, [255, 255, 255]);
    var pt = projectPoint(cam, [lp[0], 0.12, lp[2]]);
    if(!pt) return;
    var rad = Math.max(30, 130 * pt.depth * 0.28);
    rad = clamp(rad, 24, 200);
    var g = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, rad);
    g.addColorStop(0, 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',0.16)');
    g.addColorStop(1, 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2); ctx.fill();
  });
  var items = [];
  w.colliders.forEach(function(c){
    if(c.type !== 'StaticBody3D') return;
    var cp = c.node.position;
    var isDark = c.node.name === 'Floor' || c.node.name.indexOf('Wall') === 0;
    pushBox(items, cam, [cp[0], cp[1], cp[2]], [c.w, c.h, c.d], isDark ? '#2A2A2A' : '#E5E5E5', [0, 0, 0], 0, c.node === godotState.selectedNode, isDark ? 0.62 : 1);
  });
  w.coins.forEach(function(coin, idx){
    if(coin.collected) return;
    var cn = coin.node.position;
    var bob = Math.sin(time * 3.2 + coin.phase) * 0.16;
    var pt = projectPoint(cam, [cn[0], cn[1] + bob, cn[2]]);
    if(!pt) return;
    var sz = Math.max(4, (0.36 * cam.f) / pt.depth);
    items.push({ depth: pt.depth - 0.08, type: 'coin', x: pt.x, y: pt.y, size: sz, spin: time * 2.4 + idx, selected: coin.node === godotState.selectedNode });
  });
  w.enemies.forEach(function(en){
    var ep = en.node.position;
    var ex = en.currentX !== undefined ? en.currentX : ep[0];
    var ez = en.currentZ !== undefined ? en.currentZ : ep[2];
    pushBox(items, cam, [ex, ep[1] + Math.sin(time * 4 + en.phase) * 0.06, ez], [1, 1, 1], '#FF0000', [0, time * 1.4 + en.phase, 0], 0, en.node === godotState.selectedNode, 1);
  });
  if(w.aiAgent){
    var ap = w.aiAgent.position;
    var bob2 = Math.sin(time * 2) * 0.12;
    pushBox(items, cam, [ap[0], ap[1] + bob2, ap[2]], [1.1, 1.1, 1.1], '#FFFFFF', [0, time * 0.8, 0], 0, w.aiAgent === godotState.selectedNode, 1);
    pushBox(items, cam, [ap[0], ap[1] + bob2 + 0.64, ap[2]], [0.5, 0.16, 0.5], '#FF0000', [0, time * 0.8, 0], 0, false, 1);
  }
  pushBox(items, cam, [p.x, p.y, p.z], [0.86, 1.8, 0.86], '#FFFFFF', [0, 0, 0], 0, w.playerNode === godotState.selectedNode, 1);
  pushBox(items, cam, [p.x, p.y + 0.1, p.z + 0.46], [0.34, 0.46, 0.1], '#FF0000', [0, 0, 0.78], 0, false, 1);
  items.sort(function(a, b){ return b.depth - a.depth; });
  items.forEach(function(item){
    if(item.type === 'coin'){
      ctx.save(); ctx.translate(item.x, item.y);
      var glow = ctx.createRadialGradient(0, 0, 0, 0, 0, item.size * 2.2);
      glow.addColorStop(0, 'rgba(255,255,255,0.35)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, item.size * 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.rotate(item.spin);
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = Math.max(1.5, item.size * 0.24);
      ctx.strokeRect(-item.size, -item.size, item.size * 2, item.size * 2);
      ctx.fillStyle = '#FF0000'; ctx.fillRect(-item.size * 0.42, -item.size * 0.42, item.size * 0.84, item.size * 0.84);
      ctx.restore();
      if(item.selected){ ctx.strokeStyle = '#FF0000'; ctx.lineWidth = 1.5; ctx.strokeRect(item.x - item.size * 1.5, item.y - item.size * 1.5, item.size * 3, item.size * 3); }
      return;
    }
    ctx.beginPath();
    item.points.forEach(function(pt, i){ if(i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y); });
    ctx.closePath();
    ctx.fillStyle = item.fill; ctx.fill();
    if(item.stroke){ ctx.strokeStyle = item.stroke; ctx.lineWidth = 1; ctx.stroke(); }
    if(item.selected){ ctx.strokeStyle = '#FF0000'; ctx.lineWidth = 2; ctx.stroke(); }
  });
  w.fx.forEach(function(fx){
    var pt = projectPoint(cam, [fx.x, fx.y, fx.z]);
    if(!pt) return;
    var t = fx.age / 0.55;
    ctx.strokeStyle = 'rgba(255,0,0,' + (1 - t).toFixed(3) + ')';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, 10 + t * 40, 0, Math.PI * 2); ctx.stroke();
  });
  if(w.hitFlash > 0){
    ctx.fillStyle = 'rgba(255,0,0,' + (w.hitFlash * 0.35).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
  }
}
function drawGodot(){
  var canvas = $('godotCanvas'); if(!canvas) return;
  var ctx = canvas.getContext('2d');
  if(godotState.is3D) drawGodot3D(ctx); else drawGodot2D(ctx);
  var flashEl = $('godotFlash');
  if(flashEl) flashEl.style.opacity = godotState.world ? String(clamp(godotState.world.hitFlash * 0.7, 0, 0.32)) : '0';
}
/* === GODOT_SECTION_END === */

/* === BLENDER_SECTION_BEGIN === */
function round2(v){ return Math.round(v * 100) / 100; }
var blenderState = {
  scene: DATA.blender.scene,
  selectedId: (DATA.blender.scene.objects && DATA.blender.scene.objects[0]) ? DATA.blender.scene.objects[0].id : null,
  primitives: DATA.blender.primitives,
  camera: { yaw: 0.56, pitch: 0.33, distance: 13.7, target: [0, 3.35, 0], fov: 40 },
  wireframe: false,
  autoRotate: true,
  dragging: false,
  panMode: false,
  pointerId: null,
  lastX: 0,
  lastY: 0,
  pythonScript: DATA.blender.pythonScript || '',
  pyRequestId: 0,
  pyTimer: 0,
  lastTime: 0
};
function blenderSelected(){
  return (blenderState.scene.objects || []).find(function(obj){ return obj.id === blenderState.selectedId; }) || null;
}
function blenderMaterialFor(obj){
  var mats = blenderState.scene.materials || [];
  if(obj && obj.materialId){
    var found = mats.find(function(m){ return m.name === obj.materialId; });
    if(found) return found;
  }
  return mats[0] || { name: 'default', baseColor: '#FFFFFF', metallic: 0.1, roughness: 0.4 };
}
function blenderEye(){
  var c = blenderState.camera;
  var cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
  return [
    c.target[0] + c.distance * cp * Math.sin(c.yaw),
    c.target[1] + c.distance * sp,
    c.target[2] + c.distance * cp * Math.cos(c.yaw)
  ];
}
function resetBlenderView(){
  var cam = blenderState.scene.camera || { position: [7.5, 5.2, 10.5], target: [0, 0.6, 0], fov: 42 };
  var pos = cam.position || [7.5, 5.2, 10.5];
  var target = cam.target || [0, 0, 0];
  var off = sub3(pos, target);
  var dist = Math.hypot(off[0], off[1], off[2]) || 14;
  blenderState.camera.target = target.slice();
  blenderState.camera.distance = dist;
  blenderState.camera.yaw = Math.atan2(off[0], off[2]);
  blenderState.camera.pitch = Math.asin(clamp(off[1] / dist, -0.99, 0.99));
  blenderState.camera.fov = cam.fov || 42;
}
function polyNormal(pts){
  var nx = 0, ny = 0, nz = 0;
  for(var i = 0; i < pts.length; i++){
    var a = pts[i], b = pts[(i + 1) % pts.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return normalize3([nx, ny, nz]);
}
function blenderWorldVertices(obj){
  var t = obj.transform || { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
  var sc = t.scale || [1, 1, 1];
  var rot = t.rotation || [0, 0, 0];
  var pos = t.position || [0, 0, 0];
  return obj.mesh.vertices.map(function(v){
    var r = rotateVecDeg([v[0] * sc[0], v[1] * sc[1], v[2] * sc[2]], rot);
    return [r[0] + pos[0], r[1] + pos[1], r[2] + pos[2]];
  });
}
function updateBlenderStats(){
  var objects = blenderState.scene.objects || [];
  var verts = 0, faces = 0;
  objects.forEach(function(obj){ verts += obj.mesh.vertices.length; faces += obj.mesh.faces.length; });
  var eo = $('blenderStatObjects'); if(eo) eo.textContent = String(objects.length);
  var ev = $('blenderStatVerts'); if(ev) ev.textContent = String(verts);
  var ef = $('blenderStatFaces'); if(ef) ef.textContent = String(faces);
  var ec = $('blenderObjectCount'); if(ec) ec.textContent = String(objects.length);
  var sel = blenderSelected();
  var ov = $('blenderSelectedOverlay'); if(ov) ov.textContent = T('selectedLabel') + ': ' + (sel ? sel.name : '-');
}
function renderBlenderObjectList(){
  var list = $('blenderObjectList'); if(!list) return;
  list.innerHTML = '';
  var objects = blenderState.scene.objects || [];
  objects.forEach(function(obj){
    var row = document.createElement('div');
    row.className = 'object-row' + (obj.id === blenderState.selectedId ? ' selected' : '');
    var dot = document.createElement('span');
    dot.className = 'obj-dot';
    dot.style.background = blenderMaterialFor(obj).baseColor || '#FFFFFF';
    var info = document.createElement('span');
    info.className = 'obj-info';
    var name = document.createElement('span');
    name.className = 'obj-name';
    name.textContent = obj.name;
    var kind = document.createElement('span');
    kind.className = 'obj-kind';
    kind.textContent = obj.kind;
    info.appendChild(name); info.appendChild(kind);
    var actions = document.createElement('span');
    actions.className = 'obj-actions';
    var vis = document.createElement('button');
    vis.className = 'mini-btn';
    vis.title = obj.visible === false ? 'Show' : 'Hide';
    vis.textContent = obj.visible === false ? '\u25CB' : '\u25CF';
    vis.addEventListener('click', function(ev){
      ev.stopPropagation();
      obj.visible = obj.visible === false;
      renderBlenderObjectList();
      scheduleBlenderPython();
      drawBlenderNow();
    });
    var del = document.createElement('button');
    del.className = 'mini-btn danger';
    del.title = T('delete');
    del.textContent = '\u2715';
    del.addEventListener('click', function(ev){
      ev.stopPropagation();
      deleteBlenderObject(obj.id);
    });
    actions.appendChild(vis); actions.appendChild(del);
    row.appendChild(dot); row.appendChild(info); row.appendChild(actions);
    row.addEventListener('click', function(){ selectBlenderObject(obj.id); });
    list.appendChild(row);
  });
  updateBlenderStats();
}
function selectBlenderObject(id){
  blenderState.selectedId = id;
  renderBlenderObjectList();
  populateBlenderInspector();
  drawBlenderNow();
}
function populateBlenderInspector(){
  var obj = blenderSelected();
  var empty = $('blenderInspectorEmpty'), insp = $('blenderInspector');
  var chip = $('blenderSelectedKind');
  if(!obj){
    if(empty) empty.style.display = 'block';
    if(insp) insp.style.display = 'none';
    if(chip) chip.textContent = '-';
    return;
  }
  if(empty) empty.style.display = 'none';
  if(insp) insp.style.display = 'flex';
  if(chip) chip.textContent = obj.kind;
  var t = obj.transform;
  $('blenderObjName').value = obj.name;
  $('blenderPosX').value = round3(t.position[0]);
  $('blenderPosY').value = round3(t.position[1]);
  $('blenderPosZ').value = round3(t.position[2]);
  $('blenderRotX').value = round1(t.rotation[0]);
  $('blenderRotY').value = round1(t.rotation[1]);
  $('blenderRotZ').value = round1(t.rotation[2]);
  $('blenderSclX').value = round3(t.scale[0]);
  $('blenderSclY').value = round3(t.scale[1]);
  $('blenderSclZ').value = round3(t.scale[2]);
  var matSel = $('blenderMaterial');
  matSel.innerHTML = '';
  (blenderState.scene.materials || []).forEach(function(mat){
    var opt = document.createElement('option');
    opt.value = mat.name;
    opt.textContent = mat.name;
    matSel.appendChild(opt);
  });
  var mat = blenderMaterialFor(obj);
  matSel.value = mat.name;
  var hex = (mat.baseColor || '#FFFFFF').toUpperCase();
  $('blenderMatColor').value = hex.toLowerCase();
  $('blenderMatColorHex').textContent = hex;
  var metallic = mat.metallic !== undefined ? mat.metallic : 0.1;
  var roughness = mat.roughness !== undefined ? mat.roughness : 0.35;
  $('blenderMatMetallic').value = metallic;
  $('blenderMatMetallicVal').textContent = String(round2(metallic));
  $('blenderMatRoughness').value = roughness;
  $('blenderMatRoughnessVal').textContent = String(round2(roughness));
}
function scheduleBlenderPython(){
  blenderState.pyRequestId++;
  var reqId = blenderState.pyRequestId;
  clearTimeout(blenderState.pyTimer);
  blenderState.pyTimer = setTimeout(function(){
    post({ type: 'blenderPython', scene: blenderState.scene, requestId: reqId });
  }, 160);
}
function setBlenderScene(scene, pythonScript, opts){
  if(!scene) return;
  blenderState.scene = scene;
  if(pythonScript !== undefined && pythonScript !== null){
    blenderState.pythonScript = pythonScript;
    blenderState.pyRequestId++;
    clearTimeout(blenderState.pyTimer);
  }
  var py = $('blenderPython'); if(py) py.textContent = blenderState.pythonScript;
  var objects = scene.objects || [];
  blenderState.selectedId = objects[0] ? objects[0].id : null;
  resetBlenderView();
  renderBlenderObjectList();
  populateBlenderInspector();
  drawBlenderNow();
  if(opts && opts.message){ toast(opts.message, 'ok'); }
}
function nextBlenderId(prefix){
  var ids = {};
  (blenderState.scene.objects || []).forEach(function(o){ ids[o.id] = 1; });
  var n = 1;
  while(ids[prefix + '_' + n]) n++;
  return prefix + '_' + n;
}
function uniqueBlenderName(base){
  var names = {};
  (blenderState.scene.objects || []).forEach(function(o){ names[o.name] = 1; });
  if(!names[base]) return base;
  var n = 2;
  while(names[base + ' ' + n]) n++;
  return base + ' ' + n;
}
function addBlenderPrimitive(kind){
  var scene = blenderState.scene;
  if(!scene.objects) scene.objects = [];
  var slot = scene.objects.length;
  var pos = [((slot % 3) - 1) * 2.4, kind === 'ocode-logo' ? 3.35 : (kind === 'terrain' ? 0 : 0.95), Math.floor(slot / 3) * 2.4 - 1.2];
  if(kind === 'ocode-logo'){
    var cloudObj = {
      id: nextBlenderId('obj_ocode_cloud'), name: uniqueBlenderName(T('logoCloud')), kind: 'ocode-logo',
      mesh: quickClone(blenderState.primitives.logoCloud),
      transform: { position: pos.slice(), rotation: [0, 0, 0], scale: [1, 1, 1] }, materialId: 'ocode_white', visible: true
    };
    var emblemObj = {
      id: nextBlenderId('obj_ocode_emblem'), name: uniqueBlenderName(T('logoEmblem')), kind: 'ocode-logo',
      mesh: quickClone(blenderState.primitives.logoEmblem),
      transform: { position: pos.slice(), rotation: [0, 0, 0], scale: [1, 1, 1] }, materialId: 'ocode_crimson', visible: true
    };
    scene.objects.push(cloudObj);
    scene.objects.push(emblemObj);
    blenderState.selectedId = cloudObj.id;
  } else {
    var mesh = blenderState.primitives[kind];
    if(!mesh) return;
    var labelKey = kind === 'cube' ? 'primCube' : kind === 'sphere' ? 'primSphere' : kind === 'torus' ? 'primTorus' : kind === 'cylinder' ? 'primCylinder' : kind === 'cone' ? 'primCone' : 'primTerrain';
    var matId = kind === 'terrain' ? 'ocode_graphite' : kind === 'torus' ? 'ocode_crimson' : kind === 'sphere' ? 'ocode_white' : kind === 'cone' ? 'ocode_crimson' : 'ocode_steel';
    var obj = {
      id: nextBlenderId('obj_' + kind), name: uniqueBlenderName(T(labelKey)), kind: kind,
      mesh: quickClone(mesh),
      transform: { position: pos, rotation: [0, 0, 0], scale: [1, 1, 1] }, materialId: matId, visible: true
    };
    scene.objects.push(obj);
    blenderState.selectedId = obj.id;
  }
  renderBlenderObjectList();
  populateBlenderInspector();
  scheduleBlenderPython();
  drawBlenderNow();
}
function deleteBlenderObject(id){
  var scene = blenderState.scene;
  scene.objects = (scene.objects || []).filter(function(obj){ return obj.id !== id; });
  if(blenderState.selectedId === id){
    blenderState.selectedId = scene.objects[0] ? scene.objects[0].id : null;
  }
  renderBlenderObjectList();
  populateBlenderInspector();
  scheduleBlenderPython();
  drawBlenderNow();
}
function duplicateBlenderObject(id){
  var scene = blenderState.scene;
  var src = (scene.objects || []).find(function(o){ return o.id === id; });
  if(!src) return;
  var clone = quickClone(src);
  clone.id = nextBlenderId('obj_' + (src.kind || 'object'));
  clone.name = uniqueBlenderName(src.name + ' Copy');
  clone.transform.position = [src.transform.position[0] + 0.85, src.transform.position[1], src.transform.position[2] + 0.85];
  scene.objects.push(clone);
  blenderState.selectedId = clone.id;
  renderBlenderObjectList();
  populateBlenderInspector();
  scheduleBlenderPython();
  drawBlenderNow();
}
function blenderExport(format, runAfter){
  toast(T('blenderExporting'));
  post({ type: 'blenderExport', format: format, scene: blenderState.scene, runAfter: runAfter || null });
}
function requestBlenderPrompt(){
  var input = $('blenderPrompt');
  var prompt = input ? input.value.trim() : '';
  if(!prompt){ toast(T('blenderPromptPlaceholder'), 'error'); return; }
  var btn = $('btnBlenderGenerate');
  if(btn){ btn.disabled = true; btn.textContent = T('blenderGenerating'); }
  post({ type: 'blenderPrompt', prompt: prompt });
}
function drawBlenderNow(){
  renderBlender(performance.now());
}
function renderBlender(now){
  var canvas = $('blenderCanvas'); if(!canvas) return;
  var wrap = $('blenderViewportWrap'); if(!wrap) return;
  var cssW = Math.max(1, wrap.clientWidth);
  var cssH = Math.max(1, wrap.clientHeight);
  var dpr = Math.min(2, window.devicePixelRatio || 1);
  var targetW = Math.floor(cssW * dpr);
  var targetH = Math.floor(cssH * dpr);
  if(canvas.width !== targetW || canvas.height !== targetH){ canvas.width = targetW; canvas.height = targetH; }
  var ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  var W = cssW, H = cssH;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);

  var dt = blenderState.lastTime ? Math.min(0.05, Math.max(0, (now - blenderState.lastTime) / 1000)) : 0.016;
  blenderState.lastTime = now;
  if(blenderState.autoRotate && !blenderState.dragging && now > 0){
    blenderState.camera.yaw += dt * 0.16;
  }
  var eye = blenderEye();
  var view = buildCamera(eye, blenderState.camera.target, blenderState.camera.fov, W, H);

  var bgGrad = ctx.createRadialGradient(W / 2, H * 0.46, 10, W / 2, H * 0.46, Math.max(W, H) * 0.62);
  bgGrad.addColorStop(0, 'rgba(255,255,255,0.055)');
  bgGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  drawGroundGrid(ctx, view, 6, 1);
  ctx.save();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(255,0,0,0.78)';
  funcAxis(ctx, view, [-6, 0.004, 0], [6, 0.004, 0]);
  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  funcAxis(ctx, view, [0, 0.004, -6], [0, 0.004, 6]);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  funcAxis(ctx, view, [0, 0, 0], [0, 2.4, 0]);
  ctx.restore();

  var items = [];
  var wireEdges = [];
  var selectedOutline = [];
  var lightDir = normalize3([0.45, 0.85, 0.55]);
  var objects = blenderState.scene.objects || [];
  objects.forEach(function(obj){
    if(obj.visible === false || !obj.mesh || !obj.mesh.faces || !obj.mesh.faces.length) return;
    var mat = blenderMaterialFor(obj);
    var world = blenderWorldVertices(obj);
    var projected = world.map(function(p){ return projectPoint(view, p); });
    var selected = obj.id === blenderState.selectedId;
    if(blenderState.wireframe){
      var seen = {};
      obj.mesh.faces.forEach(function(face){
        for(var i = 0; i < face.length; i++){
          var a = face[i], b = face[(i + 1) % face.length];
          var key = a < b ? a + '_' + b : b + '_' + a;
          if(seen[key]) continue;
          seen[key] = 1;
          var pa = projected[a], pb = projected[b];
          if(!pa || !pb) continue;
          wireEdges.push({ x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, selected: selected, depth: (pa.depth + pb.depth) / 2 });
        }
      });
      return;
    }
    var edgeMap = selected ? {} : null;
    obj.mesh.faces.forEach(function(face, fi){
      var pts = [];
      var valid = true;
      for(var i = 0; i < face.length; i++){
        var p = projected[face[i]];
        if(!p){ valid = false; break; }
        pts.push(p);
      }
      if(!valid) return;
      var wpts = face.map(function(idx){ return world[idx]; });
      var normal = polyNormal(wpts);
      var centroid = [0, 0, 0];
      for(var c = 0; c < wpts.length; c++){
        centroid[0] += wpts[c][0] / wpts.length;
        centroid[1] += wpts[c][1] / wpts.length;
        centroid[2] += wpts[c][2] / wpts.length;
      }
      var visible = dot3(normal, sub3(centroid, eye)) < 0;
      if(edgeMap){
        for(var ei = 0; ei < face.length; ei++){
          var ea = face[ei], eb = face[(ei + 1) % face.length];
          var ekey = ea < eb ? ea + '_' + eb : eb + '_' + ea;
          if(!edgeMap[ekey]) edgeMap[ekey] = { a: ea, b: eb, count: 0, visible: 0 };
          edgeMap[ekey].count++;
          if(visible) edgeMap[ekey].visible++;
        }
      }
      if(!visible) return;
      var faceColor = (obj.mesh.faceColors && obj.mesh.faceColors[fi]) ? obj.mesh.faceColors[fi] : (mat.baseColor || obj.mesh.color || '#FFFFFF');
      var rgb = hexToRgb01(faceColor);
      var lambert = Math.max(0, dot3(normal, lightDir));
      var emissive = !!(mat.emissionStrength && mat.emissionStrength > 0);
      var shade = Math.min(1.28, 0.3 + 0.68 * lambert + 0.1 * (normal[1] * 0.5 + 0.5) + (emissive ? 0.16 : 0));
      var alpha = mat.opacity !== undefined ? clamp(mat.opacity, 0.05, 1) : 1;
      var fill = 'rgba(' + Math.round(clamp(rgb[0] * 255 * shade, 0, 255)) + ',' + Math.round(clamp(rgb[1] * 255 * shade, 0, 255)) + ',' + Math.round(clamp(rgb[2] * 255 * shade, 0, 255)) + ',' + alpha.toFixed(2) + ')';
      items.push({ type: 'face', points: pts, fill: fill, depth: dot3(sub3(centroid, eye), view.forward), selected: false, edge: 'rgba(0,0,0,0.4)' });
    });
    if(edgeMap){
      var edgeKeys = Object.keys(edgeMap);
      var hasBoundary = edgeKeys.some(function(key){ return edgeMap[key].count === 1; });
      edgeKeys.forEach(function(key){
        var edge = edgeMap[key];
        var include = hasBoundary
          ? (edge.count === 1 && edge.visible === 1)
          : (edge.visible > 0 && edge.visible < edge.count);
        if(include){
          var pa = projected[edge.a], pb = projected[edge.b];
          if(pa && pb) selectedOutline.push({ x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y });
        }
      });
    }
  });

  if(blenderState.wireframe){
    wireEdges.sort(function(a, b){ return b.depth - a.depth; });
    ctx.lineWidth = 0.8;
    wireEdges.forEach(function(edge){
      if(edge.selected) return;
      ctx.strokeStyle = 'rgba(255,255,255,0.42)';
      ctx.beginPath(); ctx.moveTo(edge.x1, edge.y1); ctx.lineTo(edge.x2, edge.y2); ctx.stroke();
    });
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#FF0000';
    wireEdges.forEach(function(edge){
      if(!edge.selected) return;
      ctx.beginPath(); ctx.moveTo(edge.x1, edge.y1); ctx.lineTo(edge.x2, edge.y2); ctx.stroke();
    });
  } else {
    items.sort(function(a, b){ return b.depth - a.depth; });
    items.forEach(function(item){
      ctx.beginPath();
      item.points.forEach(function(pt, i){ if(i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y); });
      ctx.closePath();
      ctx.fillStyle = item.fill;
      ctx.fill();
      ctx.strokeStyle = item.edge;
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    ctx.save();
    ctx.strokeStyle = '#FF0000';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    selectedOutline.forEach(function(edge){
      ctx.beginPath(); ctx.moveTo(edge.x1, edge.y1); ctx.lineTo(edge.x2, edge.y2); ctx.stroke();
    });
    ctx.restore();
  }
}
function funcAxis(ctx, cam, a, b){
  var pa = projectPoint(cam, a), pb = projectPoint(cam, b);
  if(!pa || !pb) return;
  ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
}

/* === BLENDER_SECTION_END === */

/* === MOTION_SECTION_BEGIN === */
var MOTION_PRESET_TITLES = {
  'o-code-launch-reel': 'presetLaunch',
  'ai-code-walkthrough': 'presetWalkthrough',
  'vertical-shorts-promo': 'presetShorts'
};
var DEFAULT_MOTION_FONT = '"Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif';
var DEFAULT_MOTION_MONO = '"SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace';
var motionState = {
  comp: null,
  presets: DATA.motion.presets || [],
  selectedLayerId: null,
  frame: 0,
  frameFloat: 0,
  playing: false,
  loop: true,
  dirty: true,
  recording: false,
  recordCancel: false,
  recordForMp4: false,
  recordTag: 'webm',
  recordSlug: 'motion',
  recordMime: 'video/webm',
  recordChunks: [],
  recordRecorder: null,
  recordStart: 0,
  pendingMp4Path: '',
  lastRenderedFrame: -1,
  lastTime: 0,
  layoutKey: ''
};
function motionSelectedLayer(){
  var comp = motionState.comp; if(!comp) return null;
  return (comp.layers || []).find(function(l){ return l.id === motionState.selectedLayerId; }) || (comp.layers && comp.layers[0]) || null;
}
function motionClamp01(v){ if(!isFinite(v)) return 0; return Math.max(0, Math.min(1, v)); }
function motionEaseInCubic(t){ var x = motionClamp01(t); return x * x * x; }
function motionEaseOutCubic(t){ var x = motionClamp01(t); var inv = 1 - x; return 1 - inv * inv * inv; }
function motionEaseInOutCubic(t){ var x = motionClamp01(t); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
function motionEaseOutExpo(t){ var x = motionClamp01(t); return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); }
function motionEaseOutBack(t){ var x = motionClamp01(t); var c1 = 1.70158; var c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }
function motionSpring(t, stiffness, damping, mass){
  if(!isFinite(t) || t <= 0) return 0;
  var k = (isFinite(stiffness) && stiffness > 0) ? stiffness : 170;
  var m = (isFinite(mass) && mass > 0) ? mass : 1;
  var c = (isFinite(damping) && damping >= 0) ? damping : 26;
  var w0 = Math.sqrt(k / m);
  var zeta = c / (2 * Math.sqrt(k * m));
  if(zeta < 1 - 1e-6){
    var wd = w0 * Math.sqrt(1 - zeta * zeta);
    var env = Math.exp(-zeta * w0 * t);
    return 1 - env * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t));
  }
  if(zeta <= 1 + 1e-6){ return 1 - Math.exp(-w0 * t) * (1 + w0 * t); }
  var root = Math.sqrt(zeta * zeta - 1);
  var r1 = -w0 * (zeta - root), r2 = -w0 * (zeta + root);
  if(Math.abs(r2 - r1) < 1e-12) return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  return 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
}
function motionEase(name, t, kf){
  if(name === 'spring') return motionSpring(t, kf && kf.stiffness, kf && kf.damping, kf && kf.mass);
  switch(name){
    case 'easeInCubic': return motionEaseInCubic(t);
    case 'easeOutCubic': return motionEaseOutCubic(t);
    case 'easeInOutCubic': return motionEaseInOutCubic(t);
    case 'easeOutExpo': return motionEaseOutExpo(t);
    case 'easeOutBack': return motionEaseOutBack(t);
    case 'linear':
    default: return motionClamp01(t);
  }
}
function motionTrackValue(track, frame){
  var kfs = (track.keyframes || []).slice().sort(function(a, b){ return a.frame - b.frame; });
  if(!kfs.length) return 0;
  if(kfs.length === 1 || frame <= kfs[0].frame) return kfs[0].value;
  var last = kfs[kfs.length - 1];
  if(frame >= last.frame) return last.value;
  for(var i = 0; i < kfs.length - 1; i++){
    var k0 = kfs[i], k1 = kfs[i + 1];
    if(frame >= k0.frame && frame <= k1.frame){
      var span = k1.frame - k0.frame;
      if(span <= 0) return k1.value;
      var localT = (frame - k0.frame) / span;
      var eased = motionEase(k0.easing || 'linear', localT, k0);
      return k0.value + (k1.value - k0.value) * eased;
    }
  }
  return last.value;
}
function motionEvalLayer(layer, frame){
  var x = layer.x !== undefined ? layer.x : 0;
  var y = layer.y !== undefined ? layer.y : 0;
  var scale = layer.scale !== undefined ? layer.scale : 1;
  var rotation = layer.rotation !== undefined ? layer.rotation : 0;
  var opacity = layer.opacity !== undefined ? layer.opacity : 1;
  var span = Math.max(1, layer.endFrame - layer.startFrame);
  var progress = motionClamp01((frame - layer.startFrame) / span);
  var tracks = layer.tracks || [];
  for(var i = 0; i < tracks.length; i++){
    var tr = tracks[i];
    if(!tr.keyframes || !tr.keyframes.length) continue;
    var val = motionTrackValue(tr, frame);
    if(tr.property === 'x') x = val;
    else if(tr.property === 'y') y = val;
    else if(tr.property === 'scale') scale = val;
    else if(tr.property === 'rotation') rotation = val;
    else if(tr.property === 'opacity') opacity = val;
    else if(tr.property === 'progress') progress = val;
  }
  var inRange = frame >= layer.startFrame && frame <= layer.endFrame;
  return { x: x, y: y, scale: scale, rotation: rotation, opacity: inRange ? motionClamp01(opacity) : 0, progress: motionClamp01(progress) };
}
function mulberry32(seed){
  var a = seed >>> 0;
  return function(){
    a |= 0;
    a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function motionTokenizeLine(line){
  var tokens = []; var i = 0; var len = line.length;
  var kw = { const: 1, let: 1, var: 1, await: 1, async: 1, import: 1, from: 1, export: 1, function: 1, return: 1, if: 1, else: 1, true: 1, false: 1, new: 1, class: 1, extends: 1 };
  while(i < len){
    var ch = line.charAt(i);
    if(ch === '/' && line.charAt(i + 1) === '/'){
      tokens.push({ text: line.slice(i), color: '#777777' });
      break;
    }
    if(ch === '"' || ch === "'" || ch === String.fromCharCode(96)){
      var q = ch; var j = i + 1;
      while(j < len && line.charAt(j) !== q){ if(line.charAt(j) === '\\') j++; j++; }
      tokens.push({ text: line.slice(i, Math.min(len, j + 1)), color: '#FFFFFF' });
      i = j + 1;
      continue;
    }
    if(/[A-Za-z_$]/.test(ch)){
      var k = i + 1; while(k < len && /[A-Za-z0-9_$]/.test(line.charAt(k))) k++;
      var word = line.slice(i, k);
      tokens.push({ text: word, color: kw[word] ? '#FF0000' : '#DADADA' });
      i = k;
      continue;
    }
    if(/[0-9]/.test(ch)){
      var n = i + 1; while(n < len && /[0-9.]/.test(line.charAt(n))) n++;
      tokens.push({ text: line.slice(i, n), color: '#FFFFFF' });
      i = n;
      continue;
    }
    tokens.push({ text: ch, color: '#BDBDBD' });
    i++;
  }
  return tokens;
}
function drawMotionCodeBlock(ctx, layer, st, time){
  var w = layer.width || 700;
  var h = layer.height || 360;
  var fontSize = layer.fontSize || 20;
  var lineHeight = layer.lineHeight || Math.round(fontSize * 1.55);
  var textColor = layer.color || '#E5E5E5';
  roundRectPath(ctx, -w / 2, -h / 2, w, h, 10);
  ctx.fillStyle = '#0A0A0A'; ctx.fill();
  ctx.strokeStyle = '#1F1F1F'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.save();
  roundRectPath(ctx, -w / 2, -h / 2, w, h, 10);
  ctx.clip();
  var code = layer.code || '';
  var lines = code.split('\n');
  var typewriter = layer.typewriter !== false;
  var progress = typewriter ? st.progress : 1;
  var visibleChars = typewriter ? Math.floor(code.length * progress) : code.length;
  var consumed = 0;
  var cursorX = -w / 2 + 62;
  var cursorY = -h / 2 + 34;
  var showCursor = typewriter && visibleChars < code.length;
  ctx.font = fontSize + 'px ' + DEFAULT_MOTION_MONO;
  ctx.textBaseline = 'middle';
  for(var li = 0; li < lines.length; li++){
    var line = lines[li];
    var y = -h / 2 + 28 + li * lineHeight + lineHeight / 2;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#444444';
    ctx.fillText(String(li + 1), -w / 2 + 38, y);
    if(consumed > visibleChars){
      if(consumed - line.length - 1 >= visibleChars) break;
    }
    var remaining = visibleChars - consumed;
    if(remaining < 0) remaining = 0;
    var tokens = motionTokenizeLine(line);
    var x = -w / 2 + 62;
    ctx.textAlign = 'left';
    var drawnInLine = 0;
    for(var ti = 0; ti < tokens.length && remaining > 0; ti++){
      var tok = tokens[ti];
      var part = tok.text.length > remaining ? tok.text.slice(0, remaining) : tok.text;
      ctx.fillStyle = tok.color;
      ctx.fillText(part, x, y);
      x += ctx.measureText(part).width;
      drawnInLine += part.length;
      remaining -= part.length;
    }
    consumed += line.length + 1;
    if(consumed - 1 >= visibleChars){
      cursorX = x; cursorY = y;
      if(visibleChars > 0) showCursor = typewriter && visibleChars < code.length;
      break;
    }
  }
  if(layer.typewriter !== false && (showCursor || Math.floor(time * 2) % 2 === 0)){
    ctx.fillStyle = '#FF0000';
    ctx.fillRect(cursorX + 2, cursorY - fontSize * 0.55, Math.max(6, fontSize * 0.5), fontSize * 1.1);
  }
  ctx.restore();
}
function drawMotionLayer(ctx, layer, st, time){
  var baseAlpha = ctx.globalAlpha;
  if(layer.type === 'text'){
    var fontSize = layer.fontSize || 32;
    var weight = layer.fontWeight || 700;
    var family = layer.fontFamily || DEFAULT_MOTION_FONT;
    var spacing = layer.letterSpacing || 0;
    ctx.font = weight + ' ' + fontSize + 'px ' + family;
    if('letterSpacing' in ctx){ ctx.letterSpacing = spacing + 'px'; }
    var align = layer.textAlign || 'center';
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = layer.color || '#FFFFFF';
    var offsetX = 0;
    if(spacing && 'letterSpacing' in ctx){
      if(align === 'center') offsetX = spacing / 2;
      else if(align === 'right') offsetX = spacing;
    }
    ctx.fillText(layer.text || '', offsetX, 0);
    if('letterSpacing' in ctx){ ctx.letterSpacing = '0px'; }
    return;
  }
  if(layer.type === 'shape'){
    var shape = layer.shape || 'rect';
    var w = layer.width !== undefined ? layer.width : 120;
    var h = layer.height !== undefined ? layer.height : w;
    var color = layer.color || '#FFFFFF';
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if(shape === 'ring'){
      var sw = layer.strokeWidth || 3;
      var r = Math.max(1, w / 2 - sw / 2);
      ctx.lineWidth = sw;
      if(color.toUpperCase() === '#FF0000'){ ctx.shadowColor = '#FF0000'; ctx.shadowBlur = 16; }
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
      ctx.shadowBlur = 0;
    } else if(shape === 'circle'){
      if(color.toUpperCase() === '#FF0000'){ ctx.shadowColor = '#FF0000'; ctx.shadowBlur = 24; }
      ctx.beginPath(); ctx.arc(0, 0, Math.max(1, w / 2), 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    } else if(shape === 'line'){
      var lh = layer.height || layer.strokeWidth || 2;
      if(color.toUpperCase() === '#FF0000'){ ctx.shadowColor = '#FF0000'; ctx.shadowBlur = 14; }
      ctx.fillRect(-w / 2, -lh / 2, w, lh);
      ctx.shadowBlur = 0;
    } else if(shape === 'triangle'){
      ctx.beginPath();
      ctx.moveTo(0, -h / 2);
      ctx.lineTo(w / 2, h / 2);
      ctx.lineTo(-w / 2, h / 2);
      ctx.closePath();
      ctx.fill();
    } else {
      var radius = layer.cornerRadius || 0;
      roundRectPath(ctx, -w / 2, -h / 2, w, h, radius);
      ctx.fill();
    }
    return;
  }
  if(layer.type === 'ocode-logo'){
    var grid = DATA.logoGrid || [];
    var rows = grid.length;
    var cols = rows ? grid[0].length : 0;
    // Auto-scale the cell pitch so the logo keeps a crisp ~300px width in
    // composition space regardless of grid resolution (88x60 official grid).
    var cell = Math.max(1.5, Math.min(13, 300 / Math.max(cols, 1)));
    var gap = cell >= 6 ? Math.max(0.3, Math.min(0.8, cell * 0.16)) : Math.max(0.12, cell * 0.06);
    var ox = -(cols * cell) / 2;
    var oy = -(rows * cell) / 2;
    var glow = ctx.createRadialGradient(0, 0, 10, 0, 0, cols * cell * 0.62);
    glow.addColorStop(0, 'rgba(255,255,255,0.13)');
    glow.addColorStop(0.55, 'rgba(255,0,0,0.07)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, cols * cell * 0.62, 0, Math.PI * 2); ctx.fill();
    for(var r = 0; r < rows; r++){
      for(var c = 0; c < cols; c++){
        var ch = grid[r].charAt(c);
        var px = ox + c * cell + gap;
        var py = oy + r * cell + gap;
        var sz = Math.max(0.6, cell - gap * 2);
        if(ch === 'W'){
          ctx.globalAlpha = baseAlpha;
          ctx.fillStyle = layer.color || '#FFFFFF';
          ctx.fillRect(px, py, sz, sz);
        } else if(ch === 'R'){
          var pulse = 0.88 + 0.12 * Math.sin(time * 6 + r * 0.55 + c * 0.35);
          ctx.globalAlpha = baseAlpha * pulse;
          ctx.fillStyle = layer.accentColor || '#FF0000';
          ctx.shadowColor = '#FF0000';
          ctx.shadowBlur = Math.min(14, Math.max(2, cell * 1.2));
          ctx.fillRect(px, py, sz, sz);
          ctx.shadowBlur = 0;
        }
      }
    }
    ctx.globalAlpha = baseAlpha;
    return;
  }
  if(layer.type === 'code-block'){
    drawMotionCodeBlock(ctx, layer, st, time);
    return;
  }
  if(layer.type === 'particles'){
    var count = layer.particleCount !== undefined ? layer.particleCount : 48;
    var rng = mulberry32(layer.seed || 2025);
    var p = st.progress;
    var mainColor = layer.color || '#FFFFFF';
    var accent = layer.accentColor || '#FF0000';
    for(var i = 0; i < count; i++){
      var angle = rng() * Math.PI * 2;
      var radius = 46 + rng() * 240;
      var size = 1.4 + rng() * 3.4;
      var speed = 0.55 + rng() * 0.45;
      var phase = rng() * Math.PI * 2;
      var isAccent = rng() < 0.24;
      var alphaBase = 0.32 + 0.68 * rng();
      var dist = radius * (0.12 + 0.88 * motionEaseOutCubic(p)) * speed;
      var x = Math.cos(angle) * dist;
      var y = Math.sin(angle) * dist * 0.72 + Math.sin(time * 2.6 + phase) * 4.5;
      ctx.globalAlpha = baseAlpha * alphaBase * (1 - p * 0.42);
      ctx.fillStyle = isAccent ? accent : mainColor;
      if(isAccent){ ctx.shadowColor = '#FF0000'; ctx.shadowBlur = 10; }
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
      if(isAccent){ ctx.shadowBlur = 0; }
    }
    ctx.globalAlpha = baseAlpha;
    return;
  }
  if(layer.type === 'progress-bar'){
    var bw = layer.width || 420;
    var bh = Math.max(2, layer.height || 4);
    roundRectPath(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2);
    ctx.fillStyle = '#1F1F1F'; ctx.fill();
    var fillW = bw * st.progress;
    if(fillW > 0.5){
      roundRectPath(ctx, -bw / 2, -bh / 2, Math.max(bh, fillW), bh, bh / 2);
      ctx.fillStyle = layer.color || '#FF0000'; ctx.fill();
      var hx = -bw / 2 + fillW;
      ctx.shadowColor = '#FF0000'; ctx.shadowBlur = 12;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(hx, 0, Math.max(2, bh * 1.3), 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
    return;
  }
}
function layoutMotionCanvas(){
  var comp = motionState.comp; var canvas = $('motionCanvas');
  if(!comp || !canvas) return;
  var stage = canvas.closest ? canvas.closest('.motion-stage') : null;
  if(!stage) return;
  var availW = Math.max(40, stage.clientWidth - 22);
  var availH = Math.max(40, stage.clientHeight - 22);
  var key = availW + 'x' + availH + ':' + comp.width + 'x' + comp.height;
  if(motionState.layoutKey === key) return;
  motionState.layoutKey = key;
  var scale = Math.min(availW / comp.width, availH / comp.height);
  if(!isFinite(scale) || scale <= 0) scale = 1;
  canvas.style.width = Math.round(comp.width * scale) + 'px';
  canvas.style.height = Math.round(comp.height * scale) + 'px';
}
function renderMotionFrame(frame){
  var comp = motionState.comp;
  var canvas = $('motionCanvas');
  if(!comp || !canvas) return;
  if(canvas.width !== comp.width || canvas.height !== comp.height){ canvas.width = comp.width; canvas.height = comp.height; }
  layoutMotionCanvas();
  var ctx = canvas.getContext('2d');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = comp.backgroundColor || '#000000';
  ctx.fillRect(0, 0, comp.width, comp.height);
  var time = frame / Math.max(1, comp.fps);
  var layers = comp.layers || [];
  for(var i = 0; i < layers.length; i++){
    var layer = layers[i];
    var st = motionEvalLayer(layer, frame);
    if(st.opacity <= 0.001) continue;
    ctx.save();
    ctx.globalAlpha = st.opacity;
    ctx.translate(st.x, st.y);
    ctx.rotate((st.rotation || 0) * Math.PI / 180);
    ctx.scale(st.scale, st.scale);
    drawMotionLayer(ctx, layer, st, time);
    ctx.restore();
  }
  ctx.restore();
  motionState.lastRenderedFrame = frame;
}

function motionSlug(){
  var comp = motionState.comp || {};
  var base = String(comp.id || comp.name || 'motion').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return base || 'motion';
}
function renderMotionPresetList(){
  var container = $('motionPresetList'); if(!container) return;
  container.innerHTML = '';
  var comp = motionState.comp;
  var presets = motionState.presets || [];
  var matched = presets.some(function(p){ return p.id === comp.id; });
  var makeItem = function(compItem, title, isActive, metaText){
    var div = document.createElement('div');
    div.className = 'preset-item' + (isActive ? ' active' : '');
    var t = document.createElement('div'); t.className = 'preset-title'; t.textContent = title;
    var m = document.createElement('div'); m.className = 'preset-meta'; m.textContent = metaText;
    div.appendChild(t); div.appendChild(m);
    div.addEventListener('click', function(){
      if(motionState.recording) return;
      setMotionComposition(quickClone(compItem));
    });
    container.appendChild(div);
  };
  if(!matched && comp){
    makeItem(comp, comp.name || 'Prompt Composition', true, comp.width + 'x' + comp.height + ' \u00b7 ' + comp.fps + ' FPS \u00b7 ' + comp.durationFrames + 'f');
  }
  presets.forEach(function(preset){
    var title = MOTION_PRESET_TITLES[preset.id] ? T(MOTION_PRESET_TITLES[preset.id]) : preset.name;
    makeItem(preset, title, preset.id === comp.id, preset.width + 'x' + preset.height + ' \u00b7 ' + preset.fps + ' FPS \u00b7 ' + preset.durationFrames + 'f');
  });
}
function renderMotionLayerList(){
  var list = $('motionLayerList'); if(!list) return;
  list.innerHTML = '';
  var comp = motionState.comp;
  var layers = comp ? (comp.layers || []) : [];
  var countEl = $('motionLayerCount'); if(countEl) countEl.textContent = String(layers.length);
  layers.forEach(function(layer){
    var row = document.createElement('div');
    row.className = 'object-row' + (layer.id === motionState.selectedLayerId ? ' selected' : '');
    var dot = document.createElement('span');
    dot.className = 'obj-dot';
    dot.style.background = layer.type === 'ocode-logo' ? '#FF0000' : (layer.type === 'progress-bar' || layer.type === 'shape' ? '#FF0000' : '#FFFFFF');
    var info = document.createElement('span');
    info.className = 'obj-info';
    var name = document.createElement('span');
    name.className = 'obj-name';
    name.textContent = layer.name || layer.id;
    var kind = document.createElement('span');
    kind.className = 'obj-kind';
    kind.textContent = layer.type;
    info.appendChild(name); info.appendChild(kind);
    row.appendChild(dot); row.appendChild(info);
    row.addEventListener('click', function(){ selectMotionLayer(layer.id); });
    list.appendChild(row);
  });
}
function selectMotionLayer(id){
  motionState.selectedLayerId = id;
  renderMotionLayerList();
  renderMotionTimeline();
  populateMotionLayerInspector();
  renderMotionKeyframes();
  renderMotionFrame(motionState.frame);
  motionState.dirty = false;
}
function updateMotionPlayhead(){
  var comp = motionState.comp; if(!comp) return;
  var total = Math.max(1, comp.durationFrames);
  var frame = clamp(motionState.frame, 0, comp.durationFrames);
  var pct = (frame / total) * 100;
  var playhead = $('motionPlayhead'); if(playhead) playhead.style.left = pct.toFixed(3) + '%';
  var scrub = $('motionScrub'); if(scrub){ scrub.max = String(total); scrub.value = String(Math.round(frame)); }
  var frameBadge = $('motionFrameBadge'); if(frameBadge) frameBadge.textContent = Math.round(frame) + ' / ' + total;
  var timeLabel = $('motionTimeLabel');
  if(timeLabel) timeLabel.textContent = formatSeconds(frame / Math.max(1, comp.fps)) + ' / ' + formatSeconds(total / Math.max(1, comp.fps));
  var resBadge = $('motionResBadge'); if(resBadge) resBadge.textContent = comp.width + ' x ' + comp.height;
  var compBadge = $('motionCompBadge'); if(compBadge) compBadge.textContent = comp.name || '';
}
function updateMotionTransportButtons(){
  var playing = motionState.playing;
  var text = playing ? '\u275A\u275A ' + T('pause') : '\u25B6 ' + T('play');
  var playBtn = $('btnMotionPlay'); if(playBtn) playBtn.textContent = text;
  var tPlay = $('btnMotionTransportPlay'); if(tPlay) tPlay.textContent = playing ? '\u275A\u275A' : '\u25B6';
  var loopBtn = $('btnMotionLoop'); if(loopBtn) loopBtn.classList.toggle('active-toggle', motionState.loop);
}
function motionRulerTicks(total){
  var nice = [5, 10, 15, 20, 30, 60, 120, 300, 600, 900];
  var step = nice[nice.length - 1];
  for(var i = 0; i < nice.length; i++){
    if(Math.ceil(total / nice[i]) <= 6){ step = nice[i]; break; }
  }
  var ticks = [0];
  for(var t = step; t < total; t += step){
    if((total - t) / Math.max(1, total) >= 0.12){ ticks.push(t); }
  }
  if(total > 0) ticks.push(total);
  return ticks;
}
function renderMotionTimeline(){
  var comp = motionState.comp; if(!comp) return;
  var total = Math.max(1, comp.durationFrames);
  var layers = comp.layers || [];
  var namesEl = $('motionTimelineNames'); if(!namesEl) return;
  var rowsEl = $('motionTimelineRows');
  var rulerEl = $('motionTimelineRuler');
  namesEl.innerHTML = ''; rowsEl.innerHTML = ''; rulerEl.innerHTML = '';
  var ticks = motionRulerTicks(total);
  ticks.forEach(function(t, idx){
    var tick = document.createElement('div');
    var isFirst = idx === 0;
    var isLast = idx === ticks.length - 1;
    tick.className = 'ruler-tick' + (isFirst ? ' first' : '') + (isLast ? ' last' : '');
    if(!isFirst && !isLast){ tick.style.left = ((t / total) * 100).toFixed(3) + '%'; }
    tick.textContent = t + 'f';
    rulerEl.appendChild(tick);
  });
  layers.forEach(function(layer){
    var nameRow = document.createElement('div');
    nameRow.className = 'timeline-name-row' + (layer.id === motionState.selectedLayerId ? ' selected' : '');
    nameRow.textContent = layer.name || layer.id;
    nameRow.addEventListener('click', function(){ selectMotionLayer(layer.id); });
    namesEl.appendChild(nameRow);

    var row = document.createElement('div');
    row.className = 'timeline-row';
    var bar = document.createElement('div');
    bar.className = 'timeline-bar' + (layer.id === motionState.selectedLayerId ? ' selected' : '');
    bar.style.left = clamp((layer.startFrame / total) * 100, 0, 100) + '%';
    bar.style.width = Math.max(1, ((layer.endFrame - layer.startFrame) / total) * 100) + '%';
    bar.title = layer.name || layer.id;
    bar.addEventListener('click', function(ev){ ev.stopPropagation(); selectMotionLayer(layer.id); });
    row.appendChild(bar);
    var framesSeen = {};
    (layer.tracks || []).forEach(function(track){
      (track.keyframes || []).forEach(function(kf){
        var key = String(kf.frame);
        if(framesSeen[key]) return;
        framesSeen[key] = 1;
        var diamond = document.createElement('div');
        diamond.className = 'timeline-keyframe' + (layer.id === motionState.selectedLayerId ? ' selected' : '');
        diamond.style.left = 'calc(' + ((kf.frame / total) * 100).toFixed(3) + '% - 4px)';
        row.appendChild(diamond);
      });
    });
    rowsEl.appendChild(row);
  });
  updateMotionPlayhead();
}
function populateMotionCompInspector(){
  var comp = motionState.comp; if(!comp) return;
  var nameEl = $('motionCompName'); if(nameEl) nameEl.value = comp.name || '';
  var wEl = $('motionCompWidth'); if(wEl) wEl.value = comp.width;
  var hEl = $('motionCompHeight'); if(hEl) hEl.value = comp.height;
  var fpsEl = $('motionCompFps'); if(fpsEl) fpsEl.value = comp.fps;
  var durEl = $('motionCompDuration'); if(durEl) durEl.value = comp.durationFrames;
  var bgEl = $('motionCompBg'); if(bgEl) bgEl.value = (comp.backgroundColor || '#000000').toLowerCase();
  var bgHex = $('motionCompBgHex'); if(bgHex) bgHex.textContent = (comp.backgroundColor || '#000000').toUpperCase();
}
function setInputVal(id, value){
  var el = $(id); if(!el) return;
  el.value = value === undefined || value === null ? '' : String(value);
}
function populateMotionLayerInspector(){
  var layer = motionSelectedLayer();
  var chip = $('motionSelectedLayerType');
  if(!layer){ if(chip) chip.textContent = '-'; return; }
  if(chip) chip.textContent = layer.type;
  setInputVal('motionLayerName', layer.name || layer.id);
  setInputVal('motionLayerStart', layer.startFrame);
  setInputVal('motionLayerEnd', layer.endFrame);
  setInputVal('motionLayerX', round1(layer.x !== undefined ? layer.x : 0));
  setInputVal('motionLayerY', round1(layer.y !== undefined ? layer.y : 0));
  setInputVal('motionLayerScale', layer.scale !== undefined ? layer.scale : 1);
  setInputVal('motionLayerRotation', round1(layer.rotation !== undefined ? layer.rotation : 0));
  setInputVal('motionLayerOpacity', layer.opacity !== undefined ? layer.opacity : 1);
  setInputVal('motionLayerFontSize', layer.fontSize);
  setInputVal('motionLayerWidth', layer.width);
  setInputVal('motionLayerHeight', layer.height);
  setInputVal('motionLayerLetterSpacing', layer.letterSpacing);
  setInputVal('motionLayerParticles', layer.particleCount);
  setInputVal('motionLayerCornerRadius', layer.cornerRadius);
  setInputVal('motionLayerStrokeWidth', layer.strokeWidth);
  var colorEl = $('motionLayerColor'); if(colorEl) colorEl.value = (layer.color || '#FFFFFF').toLowerCase();
  var accentEl = $('motionLayerAccent'); if(accentEl) accentEl.value = (layer.accentColor || '#FF0000').toLowerCase();
  var textEl = $('motionLayerText'); if(textEl) textEl.value = layer.text !== undefined ? layer.text : (layer.code || '');
  var twEl = $('motionLayerTypewriter'); if(twEl) twEl.checked = layer.typewriter !== false;
}
function renderMotionKeyframes(){
  var container = $('motionKeyframeList'); if(!container) return;
  var layer = motionSelectedLayer();
  container.innerHTML = '';
  var chip = $('motionKeyframeCount');
  var totalKf = 0;
  var tracks = (layer && layer.tracks) ? layer.tracks : [];
  tracks.forEach(function(tr){ totalKf += (tr.keyframes || []).length; });
  if(chip) chip.textContent = String(totalKf);
  if(!layer || !tracks.length){
    var empty = document.createElement('div');
    empty.className = 'empty-hint';
    empty.textContent = T('noKeyframes');
    container.appendChild(empty);
    return;
  }
  tracks.forEach(function(track){
    var box = document.createElement('div');
    box.className = 'kf-track';
    var title = document.createElement('div');
    title.className = 'kf-track-title';
    var prop = document.createElement('span'); prop.textContent = track.property;
    var easingLabel = document.createElement('span');
    easingLabel.style.color = '#777777';
    easingLabel.textContent = (track.keyframes && track.keyframes[0] && track.keyframes[0].easing) ? track.keyframes[0].easing : 'linear';
    title.appendChild(prop); title.appendChild(easingLabel);
    var chips = document.createElement('div');
    chips.className = 'kf-chips';
    (track.keyframes || []).forEach(function(kf){
      var chipEl = document.createElement('span');
      chipEl.className = 'kf-chip';
      var text = document.createElement('span');
      text.textContent = kf.frame + ': ' + round2(kf.value);
      var remove = document.createElement('span');
      remove.className = 'kf-remove';
      remove.textContent = '\u00D7';
      remove.title = T('delete');
      remove.addEventListener('click', function(ev){
        ev.stopPropagation();
        track.keyframes = track.keyframes.filter(function(k){ return k !== kf; });
        if(!track.keyframes.length){ layer.tracks = layer.tracks.filter(function(t){ return t !== track; }); }
        renderMotionKeyframes(); renderMotionTimeline(); motionState.lastRenderedFrame = -1; renderMotionFrame(motionState.frame);
      });
      chipEl.appendChild(text); chipEl.appendChild(remove);
      chipEl.addEventListener('click', function(){
        motionState.playing = false;
        motionState.frame = kf.frame; motionState.frameFloat = kf.frame;
        motionState.lastRenderedFrame = -1;
        updateMotionTransportButtons();
        updateMotionPlayhead();
        renderMotionFrame(kf.frame);
      });
      chips.appendChild(chipEl);
    });
    box.appendChild(title); box.appendChild(chips);
    container.appendChild(box);
  });
}
function addMotionKeyframe(){
  var layer = motionSelectedLayer(); if(!layer) return;
  var propEl = $('motionKeyframeProperty'), easeEl = $('motionKeyframeEasing');
  var prop = propEl ? propEl.value : 'opacity';
  var easing = easeEl ? easeEl.value : 'easeInOutCubic';
  var frame = Math.round(motionState.frame);
  var current = motionEvalLayer(layer, frame);
  var value = current[prop];
  if(!layer.tracks) layer.tracks = [];
  var track = layer.tracks.find(function(t){ return t.property === prop; });
  if(!track){ track = { property: prop, keyframes: [] }; layer.tracks.push(track); }
  track.keyframes = (track.keyframes || []).filter(function(k){ return k.frame !== frame; });
  track.keyframes.push({ frame: frame, value: round3(value), easing: easing });
  track.keyframes.sort(function(a, b){ return a.frame - b.frame; });
  renderMotionKeyframes();
  renderMotionTimeline();
  motionState.lastRenderedFrame = -1;
  renderMotionFrame(motionState.frame);
}
function setMotionComposition(comp, opts){
  if(!comp) return;
  motionState.comp = comp;
  motionState.frame = 0;
  motionState.frameFloat = 0;
  motionState.playing = false;
  motionState.lastRenderedFrame = -1;
  motionState.selectedLayerId = comp.layers && comp.layers[0] ? comp.layers[0].id : null;
  refreshMotionUI();
  if(opts && opts.message) toast(opts.message, 'ok');
}
function refreshMotionUI(){
  populateMotionCompInspector();
  renderMotionPresetList();
  renderMotionLayerList();
  renderMotionTimeline();
  populateMotionLayerInspector();
  renderMotionKeyframes();
  updateMotionTransportButtons();
  updateMotionPlayhead();
  renderMotionFrame(motionState.frame);
  motionState.dirty = false;
}
function toggleMotionPlay(){
  if(motionState.recording) return;
  var comp = motionState.comp; if(!comp) return;
  if(!motionState.playing && motionState.frame >= comp.durationFrames){
    motionState.frame = 0; motionState.frameFloat = 0; motionState.lastRenderedFrame = -1;
  }
  motionState.playing = !motionState.playing;
  motionState.lastTime = 0;
  updateMotionTransportButtons();
}
function stopMotionPlayback(){
  if(motionState.recording) return;
  motionState.playing = false;
  motionState.frame = 0;
  motionState.frameFloat = 0;
  motionState.lastRenderedFrame = -1;
  updateMotionTransportButtons();
  updateMotionPlayhead();
  renderMotionFrame(0);
}
function tickMotion(now){
  if(activeTab !== 'motion') return;
  var comp = motionState.comp; if(!comp) return;
  if(motionState.recording){
    var elapsed = (now - motionState.recordStart) / 1000;
    var totalSec = comp.durationFrames / Math.max(1, comp.fps);
    var f = Math.min(comp.durationFrames, Math.floor(elapsed * comp.fps));
    if(f !== motionState.frame || motionState.lastRenderedFrame !== f){
      motionState.frame = f;
      motionState.frameFloat = f;
      renderMotionFrame(f);
      updateMotionPlayhead();
    }
    var pct = clamp(elapsed / Math.max(0.01, totalSec), 0, 1);
    var rt = $('motionRecordText');
    if(rt) rt.textContent = fmt('recordingFrame', f, comp.durationFrames);
    var rb = $('motionRecordBar');
    if(rb) rb.style.width = (pct * 100).toFixed(1) + '%';
    if(elapsed >= totalSec + 0.09){ finishMotionRecording(); }
    return;
  }
  if(motionState.playing){
    var dt = motionState.lastTime ? Math.min(0.1, Math.max(0, (now - motionState.lastTime) / 1000)) : 0.016;
    motionState.lastTime = now;
    motionState.frameFloat += dt * comp.fps;
    if(motionState.frameFloat >= comp.durationFrames){
      if(motionState.loop){
        motionState.frameFloat = motionState.frameFloat % comp.durationFrames;
      } else {
        motionState.frameFloat = comp.durationFrames;
        motionState.playing = false;
        updateMotionTransportButtons();
      }
    }
    var nf = Math.floor(motionState.frameFloat);
    motionState.frame = nf;
    if(nf !== motionState.lastRenderedFrame){
      renderMotionFrame(nf);
      updateMotionPlayhead();
    } else if(!motionState.loop){
      updateMotionPlayhead();
    }
  } else {
    motionState.lastTime = now;
    if(motionState.dirty){
      motionState.dirty = false;
      renderMotionFrame(motionState.frame);
      updateMotionPlayhead();
    }
  }
}
function setMotionButtonsDisabled(disabled){
  ['btnMotionExportWebm', 'btnMotionExportJson', 'btnMotionRenderMp4', 'btnMotionPlay', 'btnMotionTransportPlay', 'btnMotionStop'].forEach(function(id){
    var el = $(id); if(el) el.disabled = disabled;
  });
}
function startMotionRecording(forMp4){
  if(motionState.recording) return;
  var canvas = $('motionCanvas');
  if(!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined'){
    toast(T('recordingFailed'), 'error');
    return;
  }
  var comp = motionState.comp;
  if(canvas.width !== comp.width || canvas.height !== comp.height){ canvas.width = comp.width; canvas.height = comp.height; }
  motionState.playing = false;
  motionState.frame = 0; motionState.frameFloat = 0; motionState.lastRenderedFrame = -1;
  renderMotionFrame(0);
  var mime = '';
  var candidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  for(var i = 0; i < candidates.length; i++){
    if(MediaRecorder.isTypeSupported(candidates[i])){ mime = candidates[i]; break; }
  }
  var stream;
  try { stream = canvas.captureStream(comp.fps); }
  catch(err){ toast(T('recordingFailed'), 'error'); return; }
  var recorder;
  try { recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8000000 } : undefined); }
  catch(err2){
    try { recorder = new MediaRecorder(stream); }
    catch(err3){ toast(T('recordingFailed'), 'error'); return; }
  }
  motionState.recording = true;
  motionState.recordCancel = false;
  motionState.recordForMp4 = !!forMp4;
  motionState.recordTag = forMp4 ? 'webm-for-mp4' : 'webm';
  motionState.recordSlug = motionSlug();
  motionState.recordMime = recorder.mimeType || mime || 'video/webm';
  motionState.recordChunks = [];
  motionState.recordRecorder = recorder;
  recorder.ondataavailable = function(ev){ if(ev.data && ev.data.size > 0) motionState.recordChunks.push(ev.data); };
  recorder.onstop = function(){ onMotionRecorderStopped(); };
  try { recorder.start(200); }
  catch(err4){ motionState.recording = false; toast(T('recordingFailed'), 'error'); return; }
  motionState.recordStart = performance.now();
  var overlay = $('motionRecordOverlay'); if(overlay) overlay.classList.add('show');
  setMotionButtonsDisabled(true);
  updateMotionTransportButtons();
  toast(forMp4 ? T('mp4NeedsWebm') : T('recordingStarted'));
}
function onMotionRecorderStopped(){
  motionState.recording = false;
  var overlay = $('motionRecordOverlay'); if(overlay) overlay.classList.remove('show');
  setMotionButtonsDisabled(false);
  updateMotionTransportButtons();
  updateMotionPlayhead();
  if(motionState.recordCancel){
    motionState.recordChunks = [];
    toast(T('recordingCancelled'));
    return;
  }
  var chunks = motionState.recordChunks || [];
  motionState.recordChunks = [];
  var blob = new Blob(chunks, { type: motionState.recordMime || 'video/webm' });
  if(!blob.size){ toast(T('recordingFailed'), 'error'); return; }
  var tag = motionState.recordTag;
  var slug = motionState.recordSlug;
  var reader = new FileReader();
  reader.onload = function(){
    var dataUrl = String(reader.result || '');
    var comma = dataUrl.indexOf(',');
    var base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
    post({ type: 'writeBinary', path: 'exports/' + slug + '.webm', base64: base64, tag: tag, slug: slug });
  };
  reader.onerror = function(){ toast(T('recordingFailed'), 'error'); };
  reader.readAsDataURL(blob);
}
function finishMotionRecording(){
  var rec = motionState.recordRecorder;
  if(!rec) return;
  try { rec.stop(); } catch(err){}
}
function cancelMotionRecording(){
  if(!motionState.recording) return;
  motionState.recordCancel = true;
  var rec = motionState.recordRecorder;
  if(rec){ try { rec.stop(); } catch(err){} }
}
function exportMotionJson(){
  if(motionState.recording) return;
  var comp = motionState.comp;
  var path = 'exports/' + motionSlug() + '.motion.json';
  post({ type: 'writeText', path: path, content: JSON.stringify(comp, null, 2) + '\n', tag: 'motion-json', slug: motionSlug() });
}
function renderMotionMp4(){
  if(motionState.recording) return;
  if(!runtimes.ffmpeg || !runtimes.ffmpeg.available){
    toast(T('ffmpegMissing'), 'error');
    return;
  }
  motionState.pendingMp4Path = 'exports/' + motionSlug() + '.mp4';
  startMotionRecording(true);
}
function requestMotionPrompt(){
  var input = $('motionPrompt');
  var prompt = input ? input.value.trim() : '';
  if(!prompt){ toast(T('motionPromptPlaceholder'), 'error'); return; }
  var btn = $('btnMotionGenerate');
  if(btn){ btn.disabled = true; btn.textContent = T('motionGenerating'); }
  post({ type: 'motionPrompt', prompt: prompt });
}
function bindMotionTimelineScrub(){
  var tracks = $('motionTimelineTracks'); if(!tracks) return;
  var scrubbing = false;
  var setFromEvent = function(ev){
    if(motionState.recording) return;
    var rect = tracks.getBoundingClientRect();
    var ratio = clamp((ev.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    var frame = Math.round(ratio * motionState.comp.durationFrames);
    motionState.playing = false;
    motionState.frame = frame; motionState.frameFloat = frame;
    motionState.lastRenderedFrame = -1;
    updateMotionTransportButtons();
    updateMotionPlayhead();
    renderMotionFrame(frame);
  };
  tracks.addEventListener('pointerdown', function(ev){
    if(ev.target && ev.target.closest && ev.target.closest('.timeline-bar')) return;
    if(motionState.recording) return;
    scrubbing = true;
    try { tracks.setPointerCapture(ev.pointerId); } catch(err){}
    setFromEvent(ev);
    ev.preventDefault();
  });
  tracks.addEventListener('pointermove', function(ev){ if(scrubbing) setFromEvent(ev); });
  var end = function(){ scrubbing = false; };
  tracks.addEventListener('pointerup', end);
  tracks.addEventListener('pointercancel', end);
  var rowsEl = $('motionTimelineRows'), namesEl = $('motionTimelineNames');
  if(rowsEl && namesEl){
    rowsEl.addEventListener('scroll', function(){ namesEl.scrollTop = rowsEl.scrollTop; });
  }
}
function bindMotionInspector(){
  var numBind = function(id, prop, fallback){
    var el = $(id); if(!el) return;
    el.addEventListener('input', function(){
      var layer = motionSelectedLayer(); if(!layer) return;
      var v = parseFloat(el.value);
      if(!isFinite(v)){
        if(el.value === ''){ delete layer[prop]; motionState.lastRenderedFrame = -1; renderMotionFrame(motionState.frame); }
        return;
      }
      layer[prop] = v;
      if(prop === 'startFrame'){ layer.endFrame = Math.max(layer.endFrame, v); renderMotionTimeline(); }
      if(prop === 'endFrame'){ layer.startFrame = Math.min(layer.startFrame, v); renderMotionTimeline(); }
      if(prop === 'startFrame' || prop === 'endFrame'){ renderMotionKeyframes(); }
      motionState.lastRenderedFrame = -1;
      renderMotionFrame(motionState.frame);
    });
  };
  numBind('motionLayerStart', 'startFrame');
  numBind('motionLayerEnd', 'endFrame');
  numBind('motionLayerX', 'x');
  numBind('motionLayerY', 'y');
  numBind('motionLayerScale', 'scale');
  numBind('motionLayerRotation', 'rotation');
  numBind('motionLayerOpacity', 'opacity');
  numBind('motionLayerFontSize', 'fontSize');
  numBind('motionLayerWidth', 'width');
  numBind('motionLayerHeight', 'height');
  numBind('motionLayerLetterSpacing', 'letterSpacing');
  numBind('motionLayerParticles', 'particleCount');
  numBind('motionLayerCornerRadius', 'cornerRadius');
  numBind('motionLayerStrokeWidth', 'strokeWidth');

  var colorEl = $('motionLayerColor');
  if(colorEl) colorEl.addEventListener('input', function(){
    var layer = motionSelectedLayer(); if(!layer) return;
    layer.color = colorEl.value.toUpperCase();
    motionState.lastRenderedFrame = -1; renderMotionFrame(motionState.frame);
  });
  var accentEl = $('motionLayerAccent');
  if(accentEl) accentEl.addEventListener('input', function(){
    var layer = motionSelectedLayer(); if(!layer) return;
    layer.accentColor = accentEl.value.toUpperCase();
    motionState.lastRenderedFrame = -1; renderMotionFrame(motionState.frame);
  });
  var textEl = $('motionLayerText');
  if(textEl) textEl.addEventListener('input', function(){
    var layer = motionSelectedLayer(); if(!layer) return;
    if(layer.type === 'code-block'){ layer.code = textEl.value; }
    else { layer.text = textEl.value; }
    motionState.lastRenderedFrame = -1; renderMotionFrame(motionState.frame);
  });
  var twEl = $('motionLayerTypewriter');
  if(twEl) twEl.addEventListener('change', function(){
    var layer = motionSelectedLayer(); if(!layer) return;
    layer.typewriter = twEl.checked;
    motionState.lastRenderedFrame = -1; renderMotionFrame(motionState.frame);
  });

  var compName = $('motionCompName');
  if(compName) compName.addEventListener('change', function(){
    motionState.comp.name = compName.value;
    renderMotionPresetList(); updateMotionPlayhead();
  });
  var compWidth = $('motionCompWidth');
  if(compWidth) compWidth.addEventListener('change', function(){
    motionState.comp.width = clamp(parseInt(compWidth.value, 10) || 1280, 64, 4096);
    compWidth.value = motionState.comp.width;
    motionState.lastRenderedFrame = -1; renderMotionFrame(motionState.frame); updateMotionPlayhead();
  });
  var compHeight = $('motionCompHeight');
  if(compHeight) compHeight.addEventListener('change', function(){
    motionState.comp.height = clamp(parseInt(compHeight.value, 10) || 720, 64, 4096);
    compHeight.value = motionState.comp.height;
    motionState.lastRenderedFrame = -1; renderMotionFrame(motionState.frame); updateMotionPlayhead();
  });
  var compFps = $('motionCompFps');
  if(compFps) compFps.addEventListener('change', function(){
    motionState.comp.fps = clamp(parseInt(compFps.value, 10) || 30, 1, 60);
    compFps.value = motionState.comp.fps;
    updateMotionPlayhead();
  });
  var compDur = $('motionCompDuration');
  if(compDur) compDur.addEventListener('change', function(){
    motionState.comp.durationFrames = clamp(parseInt(compDur.value, 10) || 150, 1, 3600);
    compDur.value = motionState.comp.durationFrames;
    motionState.frame = clamp(motionState.frame, 0, motionState.comp.durationFrames);
    renderMotionTimeline(); updateMotionPlayhead(); renderMotionFrame(motionState.frame);
  });
  var compBg = $('motionCompBg');
  if(compBg) compBg.addEventListener('input', function(){
    motionState.comp.backgroundColor = compBg.value.toUpperCase();
    var bgHex = $('motionCompBgHex'); if(bgHex) bgHex.textContent = motionState.comp.backgroundColor;
    motionState.lastRenderedFrame = -1; renderMotionFrame(motionState.frame);
  });
}
/* === MOTION_SECTION_END === */

/* === LIBREOFFICE_SECTION_BEGIN === */
var OFFICE_MODE_LABEL_KEYS = { writer: 'officeModeWriter', calc: 'officeModeCalc', impress: 'officeModeImpress' };
var OFFICE_NATIVE_LABEL_KEYS = { writer: 'officeConvertDocx', calc: 'officeConvertXlsx', impress: 'officeConvertPptx' };
var OFFICE_NATIVE_FORMATS = { writer: 'docx', calc: 'xlsx', impress: 'pptx' };
var officeState = {
  mode: (DATA.office && DATA.office.mode) || 'writer',
  slug: (DATA.office && DATA.office.slug) || 'o-code-launch-spec',
  title: (DATA.office && DATA.office.title) || 'O Code Office Document',
  writer: quickClone(DATA.office && DATA.office.writer ? DATA.office.writer : { title: 'O Code', subtitle: '', author: 'O Code', date: '', sections: [] }),
  spreadsheet: quickClone(DATA.office && DATA.office.calc ? DATA.office.calc : { name: 'Sheet', columns: ['A', 'B', 'C', 'D', 'E'], rows: 6, cells: {} }),
  presentation: quickClone(DATA.office && DATA.office.impress ? DATA.office.impress : { title: 'Presentation', author: 'O Code', aspectRatio: '16:9', slides: [] }),
  templates: (DATA.office && DATA.office.templates) || {},
  selectedCell: 'B2',
  selectedSection: 0,
  activeSlide: 0,
  calcEvaluation: null
};

function officeAttr(value){
  return String(value === undefined || value === null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function officeRefParts(ref){
  var m = /^([A-Za-z]{1,3})([1-9][0-9]{0,5})$/.exec(String(ref || '').trim());
  if(!m) return null;
  var letters = m[1].toUpperCase(), col = 0;
  for(var i = 0; i < letters.length; i++) col = col * 26 + (letters.charCodeAt(i) - 64);
  return { col: col - 1, row: parseInt(m[2], 10), letters: letters };
}
function officeColLetters(index){
  var remaining = index >= 0 ? index : 0, letters = '';
  while(true){
    letters = String.fromCharCode(65 + (remaining % 26)) + letters;
    remaining = Math.floor(remaining / 26) - 1;
    if(remaining < 0) break;
  }
  return letters;
}
function officeGroupDigits(digits){
  var out = '', count = 0;
  for(var i = digits.length - 1; i >= 0; i--){
    out = digits.charAt(i) + out;
    count++;
    if(count === 3 && i > 0){ out = ',' + out; count = 0; }
  }
  return out;
}
function officeFormatNumber(value, maxDecimals){
  if(!isFinite(value)) return '#ERROR!';
  var decimals = maxDecimals === undefined ? 2 : maxDecimals;
  var neg = value < 0, abs = Math.abs(value), factor = Math.pow(10, decimals);
  var rounded = Math.round(abs * factor + 1e-9) / factor;
  var fixed = rounded.toFixed(decimals);
  var dot = fixed.indexOf('.');
  var intPart = dot >= 0 ? fixed.slice(0, dot) : fixed;
  var frac = dot >= 0 ? fixed.slice(dot + 1).replace(/0+$/, '') : '';
  var grouped = officeGroupDigits(intPart);
  var body = frac ? grouped + '.' + frac : grouped;
  return (neg && rounded !== 0 ? '-' : '') + body;
}
function officeTokenize(input){
  var tokens = [], i = 0;
  while(i < input.length){
    var ch = input.charAt(i);
    if(ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n'){ i++; continue; }
    if(ch === '"'){
      var text = ''; i++; var closed = false;
      while(i < input.length){
        var c = input.charAt(i);
        if(c === '"'){
          if(input.charAt(i + 1) === '"'){ text += '"'; i += 2; continue; }
          i++; closed = true; break;
        }
        text += c; i++;
      }
      if(!closed) return null;
      tokens.push({ k: 'str', v: text }); continue;
    }
    if((ch >= '0' && ch <= '9') || (ch === '.' && input.charAt(i + 1) >= '0' && input.charAt(i + 1) <= '9')){
      var start = i;
      while(i < input.length && ((input.charAt(i) >= '0' && input.charAt(i) <= '9') || input.charAt(i) === '.')) i++;
      var numText = input.slice(start, i);
      if(!isFinite(parseFloat(numText))) return null;
      tokens.push({ k: 'num', v: parseFloat(numText) }); continue;
    }
    if((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_' || ch === '$'){
      var s2 = i + 1;
      while(s2 < input.length){
        var nc = input.charAt(s2);
        if((nc >= 'A' && nc <= 'Z') || (nc >= 'a' && nc <= 'z') || (nc >= '0' && nc <= '9') || nc === '_' || nc === '$' || nc === '.') s2++;
        else break;
      }
      tokens.push({ k: 'id', v: input.slice(i, s2) }); i = s2; continue;
    }
    var two = input.slice(i, i + 2);
    if(two === '>=' || two === '<=' || two === '!=' || two === '<>'){ tokens.push({ k: 'op', v: two }); i += 2; continue; }
    if(ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '=' || ch === '<' || ch === '>' || ch === '&'){ tokens.push({ k: 'op', v: ch }); i++; continue; }
    if(ch === '('){ tokens.push({ k: 'lp' }); i++; continue; }
    if(ch === ')'){ tokens.push({ k: 'rp' }); i++; continue; }
    if(ch === ','){ tokens.push({ k: 'comma' }); i++; continue; }
    if(ch === ':'){ tokens.push({ k: 'colon' }); i++; continue; }
    return null;
  }
  return tokens;
}
function officeParseFormula(input){
  var tokens = officeTokenize(input);
  if(!tokens || !tokens.length) return null;
  var pos = 0;
  function peek(){ return tokens[pos]; }
  function take(){ return tokens[pos++]; }
  function parseComparison(){
    var left = parseAdditive(); if(!left) return null;
    var nx = peek();
    if(nx && nx.k === 'op' && (nx.v === '=' || nx.v === '!=' || nx.v === '<>' || nx.v === '<' || nx.v === '>' || nx.v === '<=' || nx.v === '>=')){
      var op = take().v; var right = parseAdditive(); if(!right) return null;
      return { k: 'bin', op: op, left: left, right: right };
    }
    return left;
  }
  function parseAdditive(){
    var left = parseMultiplicative(); if(!left) return null;
    while(true){
      var nx = peek();
      if(nx && nx.k === 'op' && (nx.v === '+' || nx.v === '-')){
        var op = take().v; var right = parseMultiplicative(); if(!right) return null;
        left = { k: 'bin', op: op, left: left, right: right }; continue;
      }
      break;
    }
    return left;
  }
  function parseMultiplicative(){
    var left = parseUnary(); if(!left) return null;
    while(true){
      var nx = peek();
      if(nx && nx.k === 'op' && (nx.v === '*' || nx.v === '/')){
        var op = take().v; var right = parseUnary(); if(!right) return null;
        left = { k: 'bin', op: op, left: left, right: right }; continue;
      }
      break;
    }
    return left;
  }
  function parseUnary(){
    var nx = peek();
    if(nx && nx.k === 'op' && (nx.v === '-' || nx.v === '+')){
      var op = take().v; var operand = parseUnary(); if(!operand) return null;
      return { k: 'un', op: op, operand: operand };
    }
    return parsePrimary();
  }
  function parsePrimary(){
    var t = peek(); if(!t) return null;
    if(t.k === 'num'){ take(); return { k: 'num', v: t.v }; }
    if(t.k === 'str'){ take(); return { k: 'str', v: t.v }; }
    if(t.k === 'lp'){
      take(); var inner = parseComparison(); if(!inner || !peek() || peek().k !== 'rp') return null;
      take(); return inner;
    }
    if(t.k === 'id'){
      take(); var upper = t.v.toUpperCase();
      if(peek() && peek().k === 'lp'){
        take(); var args = [];
        if(!peek() || peek().k !== 'rp'){
          while(true){
            var arg = parseComparison(); if(!arg) return null;
            args.push(arg);
            if(peek() && peek().k === 'comma'){ take(); continue; }
            break;
          }
        }
        if(!peek() || peek().k !== 'rp') return null;
        take();
        return { k: 'call', name: upper, args: args };
      }
      if(peek() && peek().k === 'colon'){
        take(); var endTok = peek(); if(!endTok || endTok.k !== 'id') return null;
        take();
        var a = officeRefParts(t.v), b = officeRefParts(endTok.v); if(!a || !b) return null;
        return { k: 'range', sc: Math.min(a.col, b.col), sr: Math.min(a.row, b.row), ec: Math.max(a.col, b.col), er: Math.max(a.row, b.row) };
      }
      if(upper === 'TRUE') return { k: 'bool', v: true };
      if(upper === 'FALSE') return { k: 'bool', v: false };
      var ref = officeRefParts(t.v);
      if(ref) return { k: 'ref', ref: ref.letters + ref.row };
      return { k: 'err', v: '#ERROR!' };
    }
    return null;
  }
  var node = parseComparison();
  if(!node || pos !== tokens.length) return null;
  return node;
}
function officeFormatCell(value, format){
  if(value.k === 'err') return { value: value.v, display: value.v, error: true };
  if(value.k === 'bool') return { value: value.v ? 1 : 0, display: value.v ? 'TRUE' : 'FALSE', error: false };
  if(value.k === 'str') return { value: value.v, display: value.v, error: false };
  var num = value.v;
  if(!isFinite(num)) return { value: '#ERROR!', display: '#ERROR!', error: true };
  if(format === 'currency'){
    var fixed = Math.abs(num).toFixed(2).split('.');
    return { value: num, display: (num < 0 ? '-' : '') + '$' + officeGroupDigits(fixed[0]) + '.' + fixed[1], error: false };
  }
  if(format === 'percent') return { value: num, display: officeFormatNumber(num, 2) + '%', error: false };
  if(format === 'text') return { value: num, display: Number.isInteger(num) ? String(num) : String(Math.round(num * 1e6) / 1e6), error: false };
  return { value: num, display: officeFormatNumber(num, 2), error: false };
}
function officeEvaluateSheet(sheet){
  var cache = {}, evaluating = {}, evaluated = {}, formulaCount = 0, errorCount = 0;
  function normRef(ref){
    var p = officeRefParts(ref);
    return p ? p.letters + p.row : String(ref || '').toUpperCase();
  }
  function lookupCell(ref){
    var p = officeRefParts(ref); if(!p) return { raw: '', cell: null };
    var key = p.letters + p.row;
    var explicit = (sheet.cells && (sheet.cells[key] || sheet.cells[key.toLowerCase()])) || null;
    if(p.row === 1 && p.col >= 0 && p.col < (sheet.columns || []).length){
      return { raw: explicit ? explicit.raw : (sheet.columns[p.col] || ''), cell: explicit };
    }
    return { raw: explicit ? explicit.raw : '', cell: explicit };
  }
  function err(code){ return { k: 'err', v: code }; }
  function toNum(v){
    if(v.k === 'num') return v.v;
    if(v.k === 'bool') return v.v ? 1 : 0;
    if(v.k === 'err') return v.v;
    var t = String(v.v).trim();
    if(t === '') return 0;
    var n = Number(t.split(',').join(''));
    return isFinite(n) ? n : '#ERROR!';
  }
  function resolveRef(ref){
    var key = normRef(ref);
    if(Object.prototype.hasOwnProperty.call(cache, key)) return cache[key];
    if(evaluating[key]) return err('#CYCLE!');
    var found = lookupCell(key);
    if(!found.cell && found.raw === ''){ cache[key] = { k: 'num', v: 0 }; return cache[key]; }
    if(found.cell && found.cell.error){ var e = err(found.cell.error); cache[key] = e; return e; }
    var raw = found.raw === undefined || found.raw === null ? '' : String(found.raw);
    var trimmed = raw.trim();
    var val;
    if(trimmed.charAt(0) === '='){
      evaluating[key] = true;
      try { val = evalFormula(trimmed); } catch(ex){ val = err('#ERROR!'); }
      evaluating[key] = false;
      cache[key] = val; return val;
    }
    if(found.cell && found.cell.format === 'text'){ val = { k: 'str', v: raw }; }
    else if(trimmed === ''){ val = found.cell ? { k: 'str', v: '' } : { k: 'num', v: 0 }; }
    else {
      var cleaned = trimmed.split(',').join('');
      if(cleaned !== '' && isFinite(Number(cleaned)) && cleaned.charAt(0) !== '+'){ val = { k: 'num', v: Number(cleaned) }; }
      else { val = { k: 'str', v: raw }; }
    }
    cache[key] = val; return val;
  }
  function evalFormula(rawFormula){
    var node = officeParseFormula(rawFormula.replace(/^=/, ''));
    if(!node) return err('#ERROR!');
    try { return evalNode(node); } catch(ex){ return err('#ERROR!'); }
  }
  function evalNode(node){
    if(node.k === 'num') return { k: 'num', v: node.v };
    if(node.k === 'str') return { k: 'str', v: node.v };
    if(node.k === 'bool') return { k: 'bool', v: node.v };
    if(node.k === 'err') return err(node.v);
    if(node.k === 'ref') return resolveRef(node.ref);
    if(node.k === 'range') return err('#ERROR!');
    if(node.k === 'un'){
      var ov = evalNode(node.operand); if(ov.k === 'err') return ov;
      var on = toNum(ov); if(typeof on === 'string') return err(on);
      return { k: 'num', v: node.op === '-' ? -on : on };
    }
    if(node.k === 'bin'){
      if(node.op === '=' || node.op === '!=' || node.op === '<>' || node.op === '<' || node.op === '>' || node.op === '<=' || node.op === '>='){
        var l = evalNode(node.left); if(l.k === 'err') return l;
        var r = evalNode(node.right); if(r.k === 'err') return r;
        if(node.op === '=' || node.op === '!=' || node.op === '<>'){
          var eq;
          if(l.k === 'num' && r.k === 'num') eq = l.v === r.v;
          else if(l.k === 'str' && r.k === 'str') eq = l.v.toLowerCase() === r.v.toLowerCase();
          else if(l.k === 'bool' && r.k === 'bool') eq = l.v === r.v;
          else { var ln1 = toNum(l), rn1 = toNum(r); eq = typeof ln1 === 'number' && typeof rn1 === 'number' ? ln1 === rn1 : false; }
          return { k: 'bool', v: node.op === '=' ? eq : !eq };
        }
        var ln2 = toNum(l), rn2 = toNum(r);
        if(typeof ln2 === 'string') return err(ln2);
        if(typeof rn2 === 'string') return err(rn2);
        if(node.op === '>') return { k: 'bool', v: ln2 > rn2 };
        if(node.op === '<') return { k: 'bool', v: ln2 < rn2 };
        if(node.op === '>=') return { k: 'bool', v: ln2 >= rn2 };
        if(node.op === '<=') return { k: 'bool', v: ln2 <= rn2 };
        return err('#ERROR!');
      }
      var lv = evalNode(node.left); if(lv.k === 'err') return lv;
      var rv = evalNode(node.right); if(rv.k === 'err') return rv;
      var a = toNum(lv); if(typeof a === 'string') return err(a);
      var b = toNum(rv); if(typeof b === 'string') return err(b);
      if(node.op === '+') return { k: 'num', v: a + b };
      if(node.op === '-') return { k: 'num', v: a - b };
      if(node.op === '*') return { k: 'num', v: a * b };
      if(node.op === '/') return b === 0 ? err('#DIV/0!') : { k: 'num', v: a / b };
      return err('#ERROR!');
    }
    if(node.k === 'call'){
      var name = node.name;
      if(name === 'IF'){
        if(node.args.length < 2 || node.args.length > 3) return err('#ERROR!');
        var cond = evalNode(node.args[0]); if(cond.k === 'err') return cond;
        var truthy = cond.k === 'bool' ? cond.v : cond.k === 'num' ? cond.v !== 0 : String(cond.v).length > 0;
        if(truthy) return evalNode(node.args[1]);
        return node.args.length === 3 ? evalNode(node.args[2]) : { k: 'bool', v: false };
      }
      if(name === 'ROUND'){
        if(node.args.length < 1 || node.args.length > 2) return err('#ERROR!');
        var v = evalNode(node.args[0]); if(v.k === 'err') return v;
        var n = toNum(v); if(typeof n === 'string') return err(n);
        var digits = 0;
        if(node.args.length === 2){
          var dv = evalNode(node.args[1]); if(dv.k === 'err') return dv;
          var dn = toNum(dv); if(typeof dn === 'string') return err(dn);
          digits = Math.max(-6, Math.min(6, Math.trunc(dn)));
        }
        var factor = Math.pow(10, digits);
        var rounded = n < 0 ? -Math.round(Math.abs(n) * factor) / factor : Math.round(n * factor) / factor;
        return { k: 'num', v: rounded };
      }
      if(name === 'ABS'){
        if(node.args.length !== 1) return err('#ERROR!');
        var av = evalNode(node.args[0]); if(av.k === 'err') return av;
        var an = toNum(av); if(typeof an === 'string') return err(an);
        return { k: 'num', v: Math.abs(an) };
      }
      if(name === 'SUM' || name === 'AVG' || name === 'AVERAGE' || name === 'MIN' || name === 'MAX' || name === 'COUNT'){
        var numbers = [];
        for(var ai = 0; ai < node.args.length; ai++){
          var arg = node.args[ai];
          if(arg.k === 'range'){
            for(var rr = arg.sr; rr <= arg.er; rr++){
              for(var cc = arg.sc; cc <= arg.ec; cc++){
                var cellVal = resolveRef(officeColLetters(cc) + rr);
                if(cellVal.k === 'err'){
                  if(cellVal.v === '#CYCLE!' || cellVal.v === '#DIV/0!') return cellVal;
                  continue;
                }
                if(cellVal.k === 'num') numbers.push(cellVal.v);
              }
            }
          } else {
            var sv = evalNode(arg); if(sv.k === 'err') return sv;
            if(sv.k === 'num') numbers.push(sv.v);
            else if(name !== 'COUNT' && sv.k === 'str'){
              var svTrim = sv.v.trim();
              if(svTrim !== ''){ var scv = Number(svTrim.split(',').join('')); if(isFinite(scv)) numbers.push(scv); }
            }
          }
        }
        if(name === 'COUNT') return { k: 'num', v: numbers.length };
        var total = 0;
        for(var si = 0; si < numbers.length; si++) total += numbers[si];
        if(name === 'SUM') return { k: 'num', v: total };
        if(name === 'AVG' || name === 'AVERAGE'){ if(!numbers.length) return err('#DIV/0!'); return { k: 'num', v: total / numbers.length }; }
        if(name === 'MIN'){ if(!numbers.length) return { k: 'num', v: 0 }; return { k: 'num', v: Math.min.apply(Math, numbers) }; }
        if(name === 'MAX'){ if(!numbers.length) return { k: 'num', v: 0 }; return { k: 'num', v: Math.max.apply(Math, numbers) }; }
      }
      return err('#ERROR!');
    }
    return err('#ERROR!');
  }
  var rawKeys = [];
  var sourceKeys = Object.keys(sheet.cells || {});
  for(var ki = 0; ki < sourceKeys.length; ki++){
    var nk = normRef(sourceKeys[ki]);
    if(rawKeys.indexOf(nk) < 0) rawKeys.push(nk);
  }
  rawKeys.sort(function(a, b){
    var pa = officeRefParts(a), pb = officeRefParts(b);
    if(!pa || !pb) return a < b ? -1 : a > b ? 1 : 0;
    return pa.row - pb.row || pa.col - pb.col;
  });
  for(var k = 0; k < rawKeys.length; k++){
    var refKey = rawKeys[k];
    var src = sheet.cells[refKey] || sheet.cells[refKey.toLowerCase()];
    if(!src) continue;
    var raw = src.raw === undefined || src.raw === null ? '' : String(src.raw);
    var isFormula = raw.trim().charAt(0) === '=';
    if(isFormula) formulaCount++;
    var val2;
    if(src.error) val2 = err(src.error);
    else if(isFormula){
      evaluating[refKey] = true;
      try { val2 = evalFormula(raw.trim()); } catch(ex2){ val2 = err('#ERROR!'); }
      evaluating[refKey] = false;
      cache[refKey] = val2;
    } else {
      val2 = resolveRef(refKey);
    }
    var fmt = officeFormatCell(val2, src.format);
    if(fmt.error) errorCount++;
    evaluated[refKey] = fmt;
  }
  return { evaluated: evaluated, formulaCount: formulaCount, errorCount: errorCount };
}

/* --- Office state helpers --- */
function officeCurrentTitle(){
  if(officeState.mode === 'writer') return officeState.writer.title || '';
  if(officeState.mode === 'calc') return officeState.spreadsheet.name || '';
  return officeState.presentation.title || '';
}
function officeFileNames(){
  var slug = officeState.slug || 'o-code-office';
  if(officeState.mode === 'writer') return [slug + '.fodt', slug + '.md'];
  if(officeState.mode === 'calc') return [slug + '.fods', slug + '.csv'];
  return [slug + '.fodp'];
}
function officeWordCount(){
  var doc = officeState.writer || { sections: [] };
  var parts = [doc.title || '', doc.subtitle || ''];
  var sections = doc.sections || [];
  for(var i = 0; i < sections.length; i++){
    parts.push(sections[i].heading || '');
    var paragraphs = sections[i].paragraphs || [];
    for(var p = 0; p < paragraphs.length; p++) parts.push(paragraphs[p]);
    var bullets = sections[i].bullets || [];
    for(var b = 0; b < bullets.length; b++) parts.push(bullets[b]);
    if(sections[i].callout) parts.push(sections[i].callout);
  }
  var joined = parts.join(' ').trim();
  return joined ? joined.split(/\s+/).length : 0;
}
function applyOfficeBundle(bundle){
  if(!bundle || !bundle.mode) return;
  if(bundle.mode === 'writer' && bundle.document){
    officeState.writer = quickClone(bundle.document);
    officeState.selectedSection = 0;
  } else if(bundle.mode === 'calc' && bundle.spreadsheet){
    officeState.spreadsheet = quickClone(bundle.spreadsheet);
    officeState.selectedCell = 'B2';
  } else if(bundle.mode === 'impress' && bundle.presentation){
    officeState.presentation = quickClone(bundle.presentation);
    officeState.activeSlide = 0;
  }
  officeState.mode = bundle.mode;
  if(bundle.slug) officeState.slug = bundle.slug;
  if(bundle.title) officeState.title = bundle.title;
  var totalSlides = (officeState.presentation.slides || []).length;
  if(officeState.activeSlide >= totalSlides) officeState.activeSlide = Math.max(0, totalSlides - 1);
  var totalSections = (officeState.writer.sections || []).length;
  if(officeState.selectedSection >= totalSections) officeState.selectedSection = Math.max(0, totalSections - 1);
  refreshOfficeUI();
}
function defaultOfficeSlugForMode(mode){
  if(mode === 'calc') return 'o-code-budget-roi';
  if(mode === 'impress') return 'o-code-launch-deck';
  return 'o-code-launch-spec';
}
function setOfficeMode(mode){
  if(mode !== 'writer' && mode !== 'calc' && mode !== 'impress') mode = 'writer';
  if(officeState.mode !== mode){
    officeState.mode = mode;
    officeState.slug = defaultOfficeSlugForMode(mode);
    officeState.title = officeCurrentTitle();
  }
  refreshOfficeUI();
}
function refreshOfficeUI(){
  var mode = officeState.mode;
  document.querySelectorAll('.office-mode-btn').forEach(function(btn){
    btn.classList.toggle('active', btn.getAttribute('data-office-mode') === mode);
  });
  var modeBadge = $('officeModeBadge');
  if(modeBadge) modeBadge.textContent = T(OFFICE_MODE_LABEL_KEYS[mode] || 'officeModeWriter');
  var titleBadge = $('officeTitleBadge');
  if(titleBadge){
    var titleText = officeCurrentTitle();
    titleBadge.textContent = titleText;
  }
  var wView = $('officeWriterView'); if(wView) wView.classList.toggle('active', mode === 'writer');
  var cView = $('officeCalcView'); if(cView) cView.classList.toggle('active', mode === 'calc');
  var iView = $('officeImpressView'); if(iView) iView.classList.toggle('active', mode === 'impress');
  var wInsp = $('officeInspectorWriter'); if(wInsp) wInsp.style.display = mode === 'writer' ? 'flex' : 'none';
  var cInsp = $('officeInspectorCalc'); if(cInsp) cInsp.style.display = mode === 'calc' ? 'flex' : 'none';
  var iInsp = $('officeInspectorImpress'); if(iInsp) iInsp.style.display = mode === 'impress' ? 'flex' : 'none';
  var nativeBtn = $('btnOfficeConvertNative');
  if(nativeBtn) nativeBtn.textContent = T(OFFICE_NATIVE_LABEL_KEYS[mode] || 'officeConvertDocx');
  var chips = $('officeFileChips');
  if(chips){
    chips.innerHTML = officeFileNames().map(function(name){ return '<span class="office-file-chip">' + escapeHtml(name) + '</span>'; }).join('');
  }
  renderOfficeOutline();
  renderOfficeStats();
  if(mode === 'writer'){
    renderOfficeWriterPreview();
    populateOfficeWriterInspector();
  } else if(mode === 'calc'){
    recalcOfficeCalc();
    selectOfficeCell(officeState.selectedCell, true);
  } else {
    renderOfficeImpressSlide();
    populateOfficeImpressInspector();
  }
}
function renderOfficeStats(){
  var el = $('officeStats'); if(!el) return;
  var chips = [];
  if(officeState.mode === 'writer'){
    chips.push({ label: T('officeWordCount'), value: String(officeWordCount()) });
    chips.push({ label: T('officeSectionCount'), value: String((officeState.writer.sections || []).length) });
  } else if(officeState.mode === 'calc'){
    var evalData = officeState.calcEvaluation || officeEvaluateSheet(officeState.spreadsheet);
    officeState.calcEvaluation = evalData;
    chips.push({ label: T('officeFormulaCount'), value: String(evalData.formulaCount) });
    chips.push({ label: T('officeErrorCount'), value: String(evalData.errorCount) });
    var totalRows = officeState.spreadsheet.rows || 0;
    chips.push({ label: T('officeRowsLabel'), value: String(totalRows) });
  } else {
    var slides = officeState.presentation.slides || [];
    chips.push({ label: T('officeSlideFilmstrip'), value: String(slides.length) });
    chips.push({ label: T('officeSlideCounter').replace('{0}', String(officeState.activeSlide + 1)).replace('{1}', String(Math.max(1, slides.length))), value: '' });
  }
  el.innerHTML = chips.map(function(chip){
    if(!chip.value && chip.label) return '<span class="hud-chip"><b>' + escapeHtml(chip.label) + '</b></span>';
    return '<span class="hud-chip"><span class="muted">' + escapeHtml(chip.label) + '</span><b>' + escapeHtml(chip.value) + '</b></span>';
  }).join('');
}

/* --- Writer preview & inspector --- */
function renderOfficeWriterPreview(){
  var el = $('officeWriterPaper'); if(!el) return;
  var doc = officeState.writer || { title: '', subtitle: '', author: '', date: '', sections: [] };
  var html = '<div class="office-paper-accent"></div>';
  html += '<h1 class="office-doc-h1">' + escapeHtml(doc.title || '') + '</h1>';
  if(doc.subtitle) html += '<p class="office-doc-subtitle">' + escapeHtml(doc.subtitle) + '</p>';
  html += '<div class="office-doc-meta">' + escapeHtml(doc.author || '') + ' \u00b7 ' + escapeHtml(doc.date || '') + '</div>';
  var metrics = doc.summaryMetrics || [];
  if(metrics.length){
    html += '<div class="office-doc-metrics">';
    for(var m = 0; m < metrics.length; m++){
      html += '<div class="office-doc-metric"><div class="m-label">' + escapeHtml(metrics[m].label) + '</div><div class="m-value">' + escapeHtml(metrics[m].value) + '</div></div>';
    }
    html += '</div>';
  }
  var sections = doc.sections || [];
  for(var s = 0; s < sections.length; s++){
    var sec = sections[s];
    var selected = s === officeState.selectedSection ? ' selected' : '';
    html += '<section class="office-doc-section' + selected + '" data-office-section="' + s + '">';
    html += '<h2>' + escapeHtml(sec.heading || '') + '</h2>';
    var paragraphs = sec.paragraphs || [];
    for(var p = 0; p < paragraphs.length; p++) html += '<p>' + escapeHtml(paragraphs[p]) + '</p>';
    var bullets = sec.bullets || [];
    if(bullets.length){
      html += '<ul>';
      for(var b = 0; b < bullets.length; b++) html += '<li>' + escapeHtml(bullets[b]) + '</li>';
      html += '</ul>';
    }
    if(sec.callout) html += '<div class="office-doc-callout">' + escapeHtml(sec.callout) + '</div>';
    html += '</section>';
  }
  el.innerHTML = html;
  el.querySelectorAll('[data-office-section]').forEach(function(node){
    node.addEventListener('click', function(){
      var idx = parseInt(node.getAttribute('data-office-section'), 10) || 0;
      officeState.selectedSection = idx;
      renderOfficeWriterPreview();
      populateOfficeWriterInspector();
    });
  });
}
function populateOfficeWriterInspector(){
  var doc = officeState.writer || {};
  var titleInput = $('officeDocTitleInput'); if(titleInput) titleInput.value = doc.title || '';
  var subInput = $('officeDocSubtitleInput'); if(subInput) subInput.value = doc.subtitle || '';
  var authorInput = $('officeDocAuthorInput'); if(authorInput) authorInput.value = doc.author || '';
  var dateInput = $('officeDocDateInput'); if(dateInput) dateInput.value = doc.date || '';
  var sections = doc.sections || [];
  if(officeState.selectedSection >= sections.length) officeState.selectedSection = Math.max(0, sections.length - 1);
  if(officeState.selectedSection < 0) officeState.selectedSection = 0;
  var select = $('officeSectionSelect');
  if(select){
    select.innerHTML = sections.map(function(sec, idx){
      return '<option value="' + idx + '">' + escapeHtml((idx + 1) + '. ' + (sec.heading || '')) + '</option>';
    }).join('');
    select.value = String(officeState.selectedSection || 0);
  }
  var badge = $('officeWriterSectionBadge');
  if(badge) badge.textContent = sections.length ? String(officeState.selectedSection + 1) + ' / ' + sections.length : '0';
  var sec = sections[officeState.selectedSection];
  var headingInput = $('officeSectionHeadingInput'); if(headingInput) headingInput.value = sec ? (sec.heading || '') : '';
  var paragraphsInput = $('officeSectionParagraphsInput'); if(paragraphsInput) paragraphsInput.value = sec ? (sec.paragraphs || []).join('\n') : '';
  var bulletsInput = $('officeSectionBulletsInput'); if(bulletsInput) bulletsInput.value = sec ? (sec.bullets || []).join('\n') : '';
  var calloutInput = $('officeSectionCalloutInput'); if(calloutInput) calloutInput.value = sec ? (sec.callout || '') : '';
}
function applyOfficeWriterMeta(){
  var doc = officeState.writer;
  var titleInput = $('officeDocTitleInput');
  var subInput = $('officeDocSubtitleInput');
  var authorInput = $('officeDocAuthorInput');
  var dateInput = $('officeDocDateInput');
  if(titleInput) doc.title = titleInput.value;
  if(subInput) doc.subtitle = subInput.value;
  if(authorInput) doc.author = authorInput.value;
  if(dateInput) doc.date = dateInput.value;
  officeState.title = doc.title;
  renderOfficeWriterPreview();
  renderOfficeStats();
  renderOfficeOutline();
  var titleBadge = $('officeTitleBadge');
  if(titleBadge){ var tt = officeCurrentTitle(); titleBadge.textContent = tt; }
}
function applyOfficeWriterSection(){
  var doc = officeState.writer;
  var sections = doc.sections || [];
  var sec = sections[officeState.selectedSection];
  if(!sec) return;
  var headingInput = $('officeSectionHeadingInput');
  var paragraphsInput = $('officeSectionParagraphsInput');
  var bulletsInput = $('officeSectionBulletsInput');
  var calloutInput = $('officeSectionCalloutInput');
  function splitLines(value){
    return String(value || '').split('\n').map(function(line){ return line.trim(); }).filter(function(line){ return line.length > 0; });
  }
  if(headingInput) sec.heading = headingInput.value;
  if(paragraphsInput) sec.paragraphs = splitLines(paragraphsInput.value);
  if(bulletsInput) sec.bullets = splitLines(bulletsInput.value);
  if(calloutInput){ var calloutText = calloutInput.value.trim(); if(calloutText) sec.callout = calloutText; else delete sec.callout; }
  renderOfficeWriterPreview();
  renderOfficeStats();
  renderOfficeOutline();
  var select = $('officeSectionSelect');
  if(select && select.options[officeState.selectedSection]) select.options[officeState.selectedSection].textContent = (officeState.selectedSection + 1) + '. ' + (sec.heading || '');
}

/* --- Calc grid, fx bar & inspector --- */
function officeGetCellRaw(ref){
  var p = officeRefParts(ref); if(!p) return '';
  if(p.row === 1 && p.col >= 0 && p.col < (officeState.spreadsheet.columns || []).length){
    return officeState.spreadsheet.columns[p.col] || '';
  }
  var cell = officeState.spreadsheet.cells[ref];
  return cell ? String(cell.raw || '') : '';
}
function recalcOfficeCalc(){
  var sheet = officeState.spreadsheet;
  var evalData = officeEvaluateSheet(sheet);
  officeState.calcEvaluation = evalData;
  renderOfficeSheetTable(evalData);
  renderOfficeCalcKpis(sheet, evalData);
  renderOfficeOutline();
  renderOfficeStats();
}
function renderOfficeSheetTable(evalData){
  var table = $('officeSheetTable'); if(!table) return;
  var sheet = officeState.spreadsheet || { columns: [], rows: 9, cells: {} };
  var cols = Math.max(5, (sheet.columns || []).length);
  var rows = Math.max(9, sheet.rows || 9);
  var html = '<thead><tr><th class="corner"></th>';
  for(var c = 0; c < cols; c++) html += '<th>' + officeColLetters(c) + '</th>';
  html += '</tr></thead><tbody>';
  for(var r = 1; r <= rows; r++){
    html += '<tr><th>' + r + '</th>';
    for(var c2 = 0; c2 < cols; c2++){
      var ref = officeColLetters(c2) + r;
      var raw = '', cell = null, display = '', isFormula = false, isError = false, bold = false;
      if(r === 1){
        raw = (sheet.columns || [])[c2] || '';
        display = raw;
      } else {
        cell = sheet.cells[ref] || null;
        if(cell){
          raw = String(cell.raw || '');
          isFormula = raw.trim().charAt(0) === '=';
          bold = !!cell.bold;
          var ev = evalData.evaluated[ref];
          if(ev){ display = ev.display; isError = !!ev.error; }
          else if(cell.value !== undefined) display = String(cell.value);
          else display = raw;
        }
      }
      var cls = 'office-cell';
      if(r === 1) cls += ' header';
      if(c2 === 0 && r > 1) cls += ' row-label';
      if(isFormula) cls += ' formula';
      if(bold) cls += ' bold';
      if(isError) cls += ' error';
      if(ref === officeState.selectedCell) cls += ' selected';
      var content;
      if(r > 1 && c2 > 0 && !isError && cell && ev && typeof ev.value === 'number' && cell.format !== 'text'){
        content = '<span class="cell-num">' + escapeHtml(display) + '</span>';
      } else {
        content = escapeHtml(display);
      }
      html += '<td class="' + cls + '" data-office-cell="' + ref + '">' + content + '</td>';
    }
    html += '</tr>';
  }
  html += '</tbody>';
  table.innerHTML = html;
  table.querySelectorAll('[data-office-cell]').forEach(function(cellEl){
    cellEl.addEventListener('click', function(){
      selectOfficeCell(cellEl.getAttribute('data-office-cell'), false);
    });
  });
}
function renderOfficeCalcKpis(sheet, evalData){
  var el = $('officeCalcKpis'); if(!el) return;
  var cards = [];
  var keys = Object.keys(sheet.cells || {});
  var firstBoldRow = null;
  for(var i = 0; i < keys.length; i++){
    var ref = keys[i];
    var cell = sheet.cells[ref];
    if(!cell || !cell.bold) continue;
    var p = officeRefParts(ref);
    if(!p || p.col === 0) continue;
    if(firstBoldRow === null || p.row < firstBoldRow) firstBoldRow = p.row;
  }
  if(firstBoldRow !== null){
    var rowLabel = evalData.evaluated['A' + firstBoldRow] ? evalData.evaluated['A' + firstBoldRow].display : ('Row ' + firstBoldRow);
    for(var c = 1; c < 6; c++){
      var rref = officeColLetters(c) + firstBoldRow;
      if(evalData.evaluated[rref] && cards.length < 4){
        var header = (sheet.columns || [])[c] || officeColLetters(c);
        cards.push({ label: rowLabel + ' \u00b7 ' + header, value: evalData.evaluated[rref].display, accent: c === 1 });
      }
    }
  }
  el.innerHTML = cards.map(function(card){
    return '<div class="office-kpi' + (card.accent ? ' accent' : '') + '"><div class="k-label">' + escapeHtml(card.label) + '</div><div class="k-value">' + escapeHtml(card.value) + '</div></div>';
  }).join('');
}
function selectOfficeCell(ref, skipRender){
  var parsed = officeRefParts(ref);
  if(!parsed){ ref = 'B2'; parsed = officeRefParts(ref); }
  officeState.selectedCell = parsed.letters + parsed.row;
  if(!skipRender){
    var table = $('officeSheetTable');
    if(table){
      table.querySelectorAll('.office-cell.selected').forEach(function(el){ el.classList.remove('selected'); });
      var target = table.querySelector('[data-office-cell="' + officeState.selectedCell + '"]');
      if(target){ target.classList.add('selected'); }
    }
  }
  var badge = $('officeCellBadge'); if(badge) badge.textContent = officeState.selectedCell;
  var selBadge = $('officeSelectedCellBadge'); if(selBadge) selBadge.textContent = officeState.selectedCell;
  var raw = officeGetCellRaw(officeState.selectedCell);
  var fx = $('officeFxInput'); if(fx && document.activeElement !== fx) fx.value = raw;
  var evalData = officeState.calcEvaluation || officeEvaluateSheet(officeState.spreadsheet);
  var ev = evalData.evaluated[officeState.selectedCell];
  var evalInput = $('officeCellEvaluatedInput'); if(evalInput) evalInput.value = ev ? ev.display : '';
  var fxEval = $('officeFxEval');
  if(fxEval){
    fxEval.textContent = ev ? ev.display : '';
    fxEval.classList.toggle('error', !!(ev && ev.error));
  }
  var rawInput = $('officeCellRawInput'); if(rawInput && document.activeElement !== rawInput) rawInput.value = raw;
  var cell = parsed.row === 1 ? null : officeState.spreadsheet.cells[officeState.selectedCell];
  var formatSelect = $('officeCellFormatSelect');
  if(formatSelect){
    formatSelect.disabled = parsed.row === 1;
    var currentFormat = parsed.row === 1 ? 'text' : ((cell && cell.format) || 'number');
    formatSelect.value = currentFormat;
  }
  var boldInput = $('officeCellBoldInput');
  if(boldInput){
    boldInput.disabled = parsed.row === 1;
    boldInput.checked = !!(cell && cell.bold);
  }
}
function applyOfficeCellEdit(value){
  var parsed = officeRefParts(officeState.selectedCell);
  if(!parsed) return;
  var sheet = officeState.spreadsheet;
  if(parsed.row === 1){
    if(!sheet.columns) sheet.columns = [];
    while(sheet.columns.length <= parsed.col) sheet.columns.push('');
    sheet.columns[parsed.col] = value;
  } else {
    if(!sheet.cells) sheet.cells = {};
    var prev = sheet.cells[officeState.selectedCell] || {};
    var next = { raw: value };
    if(prev.format) next.format = prev.format;
    if(prev.bold) next.bold = true;
    if(prev.error) next.error = prev.error;
    if(parsed.row > (sheet.rows || 0)) sheet.rows = parsed.row;
    sheet.cells[officeState.selectedCell] = next;
  }
  recalcOfficeCalc();
  var evalData = officeState.calcEvaluation;
  var ev = evalData.evaluated[officeState.selectedCell];
  var fxEval = $('officeFxEval');
  if(fxEval){ fxEval.textContent = ev ? ev.display : ''; fxEval.classList.toggle('error', !!(ev && ev.error)); }
  var evalInput = $('officeCellEvaluatedInput'); if(evalInput) evalInput.value = ev ? ev.display : '';
  var rawInputNow = $('officeCellRawInput');
  if(rawInputNow && document.activeElement !== rawInputNow) rawInputNow.value = value;
}
function applyOfficeCellFormat(){
  var parsed = officeRefParts(officeState.selectedCell);
  if(!parsed || parsed.row === 1) return;
  var sheet = officeState.spreadsheet;
  var cell = sheet.cells[officeState.selectedCell];
  if(!cell) cell = sheet.cells[officeState.selectedCell] = { raw: '' };
  var select = $('officeCellFormatSelect');
  if(select) cell.format = select.value;
  recalcOfficeCalc();
  selectOfficeCell(officeState.selectedCell, true);
}
function applyOfficeCellBold(){
  var parsed = officeRefParts(officeState.selectedCell);
  if(!parsed || parsed.row === 1) return;
  var sheet = officeState.spreadsheet;
  var cell = sheet.cells[officeState.selectedCell];
  if(!cell) cell = sheet.cells[officeState.selectedCell] = { raw: '' };
  var boldInput = $('officeCellBoldInput');
  if(boldInput){
    if(boldInput.checked) cell.bold = true; else delete cell.bold;
  }
  recalcOfficeCalc();
  selectOfficeCell(officeState.selectedCell, true);
}

/* --- Impress slide canvas & inspector --- */
function officeSplitColumns(bullets){
  var half = Math.ceil(bullets.length / 2);
  return { left: bullets.slice(0, half), right: bullets.slice(half) };
}
function officeBulletsHtml(bullets){
  if(!bullets || !bullets.length) return '';
  var html = '<ul class="office-slide-bullets">';
  for(var i = 0; i < bullets.length; i++) html += '<li>' + escapeHtml(bullets[i]) + '</li>';
  html += '</ul>';
  return html;
}
function renderOfficeImpressSlide(){
  var canvas = $('officeSlideCanvas'); if(!canvas) return;
  var deck = officeState.presentation || { slides: [] };
  var slides = deck.slides || [];
  if(!slides.length){ canvas.innerHTML = ''; return; }
  if(officeState.activeSlide < 0) officeState.activeSlide = 0;
  if(officeState.activeSlide >= slides.length) officeState.activeSlide = slides.length - 1;
  var slide = slides[officeState.activeSlide];
  var layout = slide.layout || 'two-column';
  var bullets = slide.bullets || [];
  var metrics = slide.metrics || [];
  canvas.className = 'office-slide layout-' + layout;
  var html = '<div class="office-slide-accent"></div>';
  html += '<div class="office-slide-title">' + escapeHtml(slide.title || '') + '</div>';
  if(slide.subtitle) html += '<div class="office-slide-subtitle">' + escapeHtml(slide.subtitle) + '</div>';
  html += '<div class="office-slide-body">';
  if(layout === 'metrics'){
    var cards = metrics.length ? metrics.slice(0, 4) : bullets.slice(0, 4).map(function(b, idx){ return { label: T('officeMetricLabel') + ' ' + (idx + 1), value: b }; });
    if(cards.length){
      html += '<div class="office-slide-metrics">';
      for(var c = 0; c < cards.length; c++){
        html += '<div class="office-slide-metric"><div class="sm-value">' + escapeHtml(cards[c].value) + '</div><div class="sm-label">' + escapeHtml(cards[c].label) + '</div></div>';
      }
      html += '</div>';
    }
    if(metrics.length && bullets.length) html += officeBulletsHtml(bullets);
  } else if(layout === 'two-column'){
    var cols = officeSplitColumns(bullets);
    html += '<div class="office-slide-columns"><div>' + officeBulletsHtml(cols.left) + '</div><div class="col-divider"></div><div>' + officeBulletsHtml(cols.right) + '</div></div>';
  } else if(layout === 'roadmap'){
    var steps = bullets.slice(0, 8);
    if(steps.length){
      html += '<div class="office-slide-steps">';
      for(var s = 0; s < steps.length; s++){
        html += '<div class="office-slide-step"><div class="ss-num">' + (s + 1) + '</div><div class="ss-text">' + escapeHtml(steps[s]) + '</div></div>';
      }
      html += '</div>';
    }
  } else {
    html += officeBulletsHtml(bullets);
  }
  html += '</div>';
  var footer = slide.footer || '';
  if(footer){
    html += '<div class="office-slide-footer"><span>' + escapeHtml(footer) + '</span><span>' + (officeState.activeSlide + 1) + ' / ' + slides.length + '</span></div>';
  }
  canvas.innerHTML = html;
  var counter = $('officeSlideCounter');
  if(counter) counter.textContent = fmt('officeSlideCounter', officeState.activeSlide + 1, Math.max(1, slides.length));
  var badge = $('officeSlideCountBadge');
  if(badge) badge.textContent = (officeState.activeSlide + 1) + ' / ' + Math.max(1, slides.length);
}
function populateOfficeImpressInspector(){
  var deck = officeState.presentation || { slides: [] };
  var slides = deck.slides || [];
  var slide = slides[officeState.activeSlide];
  var titleInput = $('officeSlideTitleInput'); if(titleInput) titleInput.value = slide ? (slide.title || '') : '';
  var subInput = $('officeSlideSubtitleInput'); if(subInput) subInput.value = slide ? (slide.subtitle || '') : '';
  var layoutSelect = $('officeSlideLayoutSelect'); if(layoutSelect && slide) layoutSelect.value = slide.layout || 'two-column';
  var bulletsInput = $('officeSlideBulletsInput'); if(bulletsInput) bulletsInput.value = slide ? (slide.bullets || []).join('\n') : '';
  var footerInput = $('officeSlideFooterInput'); if(footerInput) footerInput.value = slide ? (slide.footer || '') : '';
  var delBtn = $('btnOfficeDeleteSlide'); if(delBtn) delBtn.disabled = slides.length <= 1;
}
function applyOfficeSlideEdit(){
  var slides = (officeState.presentation && officeState.presentation.slides) || [];
  var slide = slides[officeState.activeSlide];
  if(!slide) return;
  var titleInput = $('officeSlideTitleInput');
  var subInput = $('officeSlideSubtitleInput');
  var layoutSelect = $('officeSlideLayoutSelect');
  var bulletsInput = $('officeSlideBulletsInput');
  var footerInput = $('officeSlideFooterInput');
  if(titleInput) slide.title = titleInput.value;
  if(subInput) slide.subtitle = subInput.value;
  if(layoutSelect) slide.layout = layoutSelect.value;
  if(bulletsInput){
    slide.bullets = String(bulletsInput.value || '').split('\n').map(function(line){ return line.trim(); }).filter(function(line){ return line.length > 0; });
  }
  if(footerInput){ var ft = footerInput.value.trim(); if(ft) slide.footer = ft; else delete slide.footer; }
  officeState.title = officeState.presentation.title;
  renderOfficeImpressSlide();
  renderOfficeOutline();
  renderOfficeStats();
  var titleBadge = $('officeTitleBadge');
  if(titleBadge){ var tt = officeCurrentTitle(); titleBadge.textContent = tt; }
}
function stepOfficeSlide(delta){
  var slides = (officeState.presentation && officeState.presentation.slides) || [];
  if(!slides.length) return;
  var next = officeState.activeSlide + delta;
  if(next < 0) next = slides.length - 1;
  if(next >= slides.length) next = 0;
  officeState.activeSlide = next;
  renderOfficeImpressSlide();
  populateOfficeImpressInspector();
  renderOfficeOutline();
  renderOfficeStats();
}
function addOfficeSlide(){
  if(!officeState.presentation) officeState.presentation = { title: 'O Code', author: 'O Code', aspectRatio: '16:9', slides: [] };
  if(!officeState.presentation.slides) officeState.presentation.slides = [];
  var slides = officeState.presentation.slides;
  slides.push({
    id: 'slide-' + (slides.length + 1),
    title: T('officeSlideDefaultTitle'),
    subtitle: T('officeSlideDefaultSubtitle'),
    layout: 'two-column',
    bullets: [T('officeSlideDefaultBullet')]
  });
  officeState.activeSlide = slides.length - 1;
  renderOfficeImpressSlide();
  populateOfficeImpressInspector();
  renderOfficeOutline();
  renderOfficeStats();
  toast(T('officeSlideAdded'), 'ok');
}
function deleteOfficeSlide(){
  var slides = (officeState.presentation && officeState.presentation.slides) || [];
  if(slides.length <= 1){ toast(T('officeDeleteLastSlide'), 'error'); return; }
  slides.splice(officeState.activeSlide, 1);
  if(officeState.activeSlide >= slides.length) officeState.activeSlide = slides.length - 1;
  renderOfficeImpressSlide();
  populateOfficeImpressInspector();
  renderOfficeOutline();
  renderOfficeStats();
  toast(T('officeSlideDeleted'), 'ok');
}

/* --- Outline / slide filmstrip --- */
function renderOfficeOutline(){
  var list = $('officeOutlineList'); if(!list) return;
  var titleEl = $('officeOutlineTitle');
  var countEl = $('officeOutlineCount');
  var html = '';
  if(officeState.mode === 'writer'){
    if(titleEl) titleEl.textContent = T('officeOutlineTitle');
    var sections = (officeState.writer && officeState.writer.sections) || [];
    if(countEl) countEl.textContent = String(sections.length);
    for(var s = 0; s < sections.length; s++){
      var sec = sections[s];
      var selected = s === officeState.selectedSection ? ' selected' : '';
      var meta = (sec.paragraphs || []).length + 'p';
      html += '<div class="office-outline-row' + selected + '" data-outline-section="' + s + '"><span class="oo-index">' + (s + 1) + '</span><span class="oo-label">' + escapeHtml(sec.heading || '') + '</span><span class="oo-meta">' + meta + '</span></div>';
    }
    list.innerHTML = html;
    list.querySelectorAll('[data-outline-section]').forEach(function(row){
      row.addEventListener('click', function(){
        officeState.selectedSection = parseInt(row.getAttribute('data-outline-section'), 10) || 0;
        renderOfficeOutline();
        renderOfficeWriterPreview();
        populateOfficeWriterInspector();
        var target = document.querySelector('[data-office-section="' + officeState.selectedSection + '"]');
        if(target && target.scrollIntoView){ try { target.scrollIntoView({ block: 'nearest' }); } catch(err){} }
      });
    });
  } else if(officeState.mode === 'calc'){
    if(titleEl) titleEl.textContent = T('officeFormulaSummary');
    var sheet = officeState.spreadsheet || { cells: {} };
    var evalData = officeState.calcEvaluation || officeEvaluateSheet(sheet);
    var formulaKeys = Object.keys(sheet.cells || {}).filter(function(k){ return String(sheet.cells[k].raw || '').trim().charAt(0) === '='; });
    formulaKeys.sort(function(a, b){
      var pa = officeRefParts(a), pb = officeRefParts(b);
      if(!pa || !pb) return a < b ? -1 : 1;
      return pa.row - pb.row || pa.col - pb.col;
    });
    if(countEl) countEl.textContent = String(formulaKeys.length);
    for(var f = 0; f < formulaKeys.length; f++){
      var fkey = formulaKeys[f].toUpperCase();
      var fcell = sheet.cells[fkey] || sheet.cells[formulaKeys[f]];
      var fev = evalData.evaluated[fkey];
      var fsel = fkey === officeState.selectedCell ? ' selected' : '';
      var showVal = fev ? fev.display : '';
      html += '<div class="office-outline-row' + fsel + '" data-outline-cell="' + fkey + '"><span class="oo-index">' + officeAttr(fkey) + '</span><span class="oo-label">' + escapeHtml(fcell.raw) + '</span><span class="oo-meta">' + escapeHtml(showVal) + '</span></div>';
    }
    list.innerHTML = html;
    list.querySelectorAll('[data-outline-cell]').forEach(function(row){
      row.addEventListener('click', function(){
        selectOfficeCell(row.getAttribute('data-outline-cell'), false);
        renderOfficeOutline();
      });
    });
  } else {
    if(titleEl) titleEl.textContent = T('officeSlideFilmstrip');
    var slides = (officeState.presentation && officeState.presentation.slides) || [];
    if(countEl) countEl.textContent = String(slides.length);
    for(var i = 0; i < slides.length; i++){
      var slide = slides[i];
      var ssel = i === officeState.activeSlide ? ' selected' : '';
      html += '<div class="office-outline-row slide-row' + ssel + '" data-outline-slide="' + i + '"><span class="oo-thumb"><span class="oo-thumb-bar"></span><span class="oo-thumb-title">' + escapeHtml(slide.title || '') + '</span></span><span class="oo-label">' + escapeHtml(slide.title || '') + '</span><span class="oo-meta">' + (i + 1) + '</span></div>';
    }
    list.innerHTML = html;
    list.querySelectorAll('[data-outline-slide]').forEach(function(row){
      row.addEventListener('click', function(){
        officeState.activeSlide = parseInt(row.getAttribute('data-outline-slide'), 10) || 0;
        renderOfficeImpressSlide();
        populateOfficeImpressInspector();
        renderOfficeOutline();
        renderOfficeStats();
      });
    });
  }
}

/* --- Workspace & headless LibreOffice actions --- */
function officeCollectPayload(){
  var payload = { mode: officeState.mode, slug: officeState.slug, title: officeCurrentTitle() };
  if(officeState.mode === 'writer') payload.document = officeState.writer;
  else if(officeState.mode === 'calc') payload.spreadsheet = officeState.spreadsheet;
  else payload.presentation = officeState.presentation;
  return payload;
}
function resetOfficeActionButtons(){
  ['btnOfficeWrite', 'btnOfficeConvertPdf', 'btnOfficeConvertNative'].forEach(function(id){
    var btn = $(id); if(btn) btn.disabled = false;
  });
}
function writeOfficeToWorkspace(){
  var btn = $('btnOfficeWrite'); if(btn) btn.disabled = true;
  toast(T('officeWriting'));
  consoleLog('officeConsole', '> write ocode-office/' + officeState.slug + '\n' + T('officeWriting'));
  post({ type: 'writeOfficeBundle', payload: officeCollectPayload() });
}
function convertOfficeDocument(format){
  var btn = format === 'pdf' ? $('btnOfficeConvertPdf') : $('btnOfficeConvertNative');
  if(btn) btn.disabled = true;
  toast(T('officeConverting'));
  consoleLog('officeConsole', '> soffice --headless --convert-to ' + format + ' ' + officeState.slug + '\n' + T('officeConverting'));
  post({ type: 'convertOffice', payload: officeCollectPayload(), format: format });
}
function requestOfficePrompt(){
  var input = $('officePrompt');
  var prompt = input ? input.value.trim() : '';
  if(!prompt){ toast(T('officePromptPlaceholder'), 'error'); return; }
  var btn = $('btnOfficeGenerate');
  if(btn){ btn.disabled = true; btn.textContent = T('generating'); }
  post({ type: 'generateOffice', prompt: prompt, mode: null });
}
function applyOfficeTemplate(key){
  var tpl = officeState.templates && officeState.templates[key];
  if(!tpl) return;
  applyOfficeBundle(tpl);
  toast(fmt('officeTemplateLoaded', tpl.title || key), 'ok');
}
function initOffice(){
  officeState.mode = (DATA.office && DATA.office.mode) || 'writer';
  officeState.slug = (DATA.office && DATA.office.slug) || 'o-code-launch-spec';
  officeState.title = (DATA.office && DATA.office.title) || 'O Code Office Document';
  if(DATA.office && DATA.office.writer) officeState.writer = quickClone(DATA.office.writer);
  if(DATA.office && DATA.office.calc) officeState.spreadsheet = quickClone(DATA.office.calc);
  if(DATA.office && DATA.office.impress) officeState.presentation = quickClone(DATA.office.impress);
  if(DATA.office && DATA.office.templates) officeState.templates = DATA.office.templates;
  officeState.selectedCell = 'B2';
  officeState.selectedSection = 0;
  officeState.activeSlide = 0;
  refreshOfficeUI();
}
function bindOfficeEvents(){
  document.querySelectorAll('.office-mode-btn').forEach(function(btn){
    btn.addEventListener('click', function(){ setOfficeMode(btn.getAttribute('data-office-mode')); });
  });
  document.querySelectorAll('[data-office-template]').forEach(function(btn){
    btn.addEventListener('click', function(){ applyOfficeTemplate(btn.getAttribute('data-office-template')); });
  });
  var gen = $('btnOfficeGenerate'); if(gen) gen.addEventListener('click', requestOfficePrompt);
  var wr = $('btnOfficeWrite'); if(wr) wr.addEventListener('click', writeOfficeToWorkspace);
  var pdfBtn = $('btnOfficeConvertPdf'); if(pdfBtn) pdfBtn.addEventListener('click', function(){ convertOfficeDocument('pdf'); });
  var nativeBtn = $('btnOfficeConvertNative'); if(nativeBtn) nativeBtn.addEventListener('click', function(){ convertOfficeDocument(OFFICE_NATIVE_FORMATS[officeState.mode] || 'pdf'); });
  var inst = $('btnOfficeInstall'); if(inst) inst.addEventListener('click', function(){ installRuntime('libreoffice'); });
  var clr = $('btnOfficeClearConsole'); if(clr) clr.addEventListener('click', function(){ consoleLog('officeConsole', T('noConsoleOutput')); });
  var fx = $('officeFxInput');
  if(fx) fx.addEventListener('input', function(){ applyOfficeCellEdit(fx.value); });
  var rawInput = $('officeCellRawInput');
  if(rawInput) rawInput.addEventListener('input', function(){
    if(!officeRefParts(officeState.selectedCell)) return;
    applyOfficeCellEdit(rawInput.value);
    var fxEl = $('officeFxInput'); if(fxEl) fxEl.value = rawInput.value;
  });
  var fmtSel = $('officeCellFormatSelect'); if(fmtSel) fmtSel.addEventListener('change', applyOfficeCellFormat);
  var boldChk = $('officeCellBoldInput'); if(boldChk) boldChk.addEventListener('change', applyOfficeCellBold);
  var docTitle = $('officeDocTitleInput'); if(docTitle) docTitle.addEventListener('input', applyOfficeWriterMeta);
  var docSub = $('officeDocSubtitleInput'); if(docSub) docSub.addEventListener('input', applyOfficeWriterMeta);
  var docAuthor = $('officeDocAuthorInput'); if(docAuthor) docAuthor.addEventListener('input', applyOfficeWriterMeta);
  var docDate = $('officeDocDateInput'); if(docDate) docDate.addEventListener('input', applyOfficeWriterMeta);
  var secSelect = $('officeSectionSelect');
  if(secSelect) secSelect.addEventListener('change', function(){
    officeState.selectedSection = parseInt(secSelect.value, 10) || 0;
    populateOfficeWriterInspector();
    renderOfficeWriterPreview();
    renderOfficeOutline();
  });
  ['officeSectionHeadingInput', 'officeSectionParagraphsInput', 'officeSectionBulletsInput', 'officeSectionCalloutInput'].forEach(function(id){
    var el = $(id); if(el) el.addEventListener('input', applyOfficeWriterSection);
  });
  var prevSlide = $('btnOfficePrevSlide'); if(prevSlide) prevSlide.addEventListener('click', function(){ stepOfficeSlide(-1); });
  var nextSlide = $('btnOfficeNextSlide'); if(nextSlide) nextSlide.addEventListener('click', function(){ stepOfficeSlide(1); });
  var addSlideBtn = $('btnOfficeAddSlide'); if(addSlideBtn) addSlideBtn.addEventListener('click', addOfficeSlide);
  var delSlideBtn = $('btnOfficeDeleteSlide'); if(delSlideBtn) delSlideBtn.addEventListener('click', deleteOfficeSlide);
  var slideTitle = $('officeSlideTitleInput'); if(slideTitle) slideTitle.addEventListener('input', applyOfficeSlideEdit);
  var slideSub = $('officeSlideSubtitleInput'); if(slideSub) slideSub.addEventListener('input', applyOfficeSlideEdit);
  var slideLayout = $('officeSlideLayoutSelect'); if(slideLayout) slideLayout.addEventListener('change', applyOfficeSlideEdit);
  var slideBullets = $('officeSlideBulletsInput'); if(slideBullets) slideBullets.addEventListener('input', applyOfficeSlideEdit);
  var slideFooter = $('officeSlideFooterInput'); if(slideFooter) slideFooter.addEventListener('input', applyOfficeSlideEdit);
}
/* === LIBREOFFICE_SECTION_END === */
/* === CORE_BRIDGE_BEGIN === */
var runtimes = { godot: null, blender: null, ffmpeg: null, libreoffice: null };
var activeTab = 'godot';
var installingButtons = {};
var lastFrameTs = 0;

function godotNodeColor(node, fallbackHex){
  var colorNode = findGodotColorNode(node);
  if(colorNode && colorNode.properties && Array.isArray(colorNode.properties.color)){
    var c = colorNode.properties.color;
    return rgbToHex(c[0] * 255, c[1] * 255, c[2] * 255);
  }
  return fallbackHex || '#FFFFFF';
}
function updateRuntimePills(){
  ['godot', 'blender', 'ffmpeg', 'libreoffice'].forEach(function(kind){
    var rt = runtimes[kind];
    var pill = $('pill-' + kind);
    if(!pill) return;
    var stateEl = pill.querySelector('.pill-state');
    var available = !!(rt && rt.available);
    pill.classList.toggle('available', available);
    if(stateEl){
      if(available){
        stateEl.textContent = (rt.source === 'embedded' ? T('runtimeEmbedded') : T('runtimeSystem')) + (rt.version ? ' ' + rt.version : '');
      } else {
        stateEl.textContent = kind === 'ffmpeg' ? T('runtimeViewportReady') : kind === 'libreoffice' ? T('runtimeOfficeReady') : T('runtimeViewportOnly');
      }
    }
    pill.title = rt && rt.executablePath ? rt.executablePath : (rt && rt.downloadUrl ? rt.downloadUrl : '');
  });
}
function detectRuntimes(){
  var btn = $('btnDetectRuntimes');
  if(btn){ btn.disabled = true; btn.textContent = T('detecting'); }
  post({ type: 'detectRuntimes' });
}
function applyRuntimes(list){
  (list || []).forEach(function(rt){ if(rt && rt.kind) runtimes[rt.kind] = rt; });
  updateRuntimePills();
  var btn = $('btnDetectRuntimes');
  if(btn){ btn.disabled = false; btn.textContent = T('detectRuntimes'); }
}
function installRuntime(kind){
  var btnId = kind === 'godot' ? 'btnGodotInstall' : kind === 'blender' ? 'btnBlenderInstall' : kind === 'libreoffice' ? 'btnOfficeInstall' : 'btnMotionInstallFfmpeg';
  var btn = $(btnId);
  installingButtons[kind] = { btn: btn, original: btn ? btn.textContent : T('installGodot') };
  if(btn){ btn.disabled = true; btn.textContent = T('installing'); }
  toast(T('installStarted'));
  post({ type: 'bootstrapRuntime', kind: kind });
}
function onBootstrapResult(msg){
  var kind = msg.kind;
  var pending = installingButtons[kind];
  if(pending && pending.btn && document.body.contains(pending.btn)){
    pending.btn.disabled = false;
    pending.btn.textContent = pending.original;
  }
  delete installingButtons[kind];
  var res = msg.result || {};
  if(res.success){
    toast(fmt('installDone', res.message || res.executablePath || kind), 'ok');
    detectRuntimes();
  } else {
    toast(fmt('installFailed', res.message || 'unknown error'), 'error');
  }
}
function setActiveTab(tab){
  if(tab !== 'godot' && tab !== 'blender' && tab !== 'motion' && tab !== 'libreoffice') tab = 'godot';
  activeTab = tab;
  document.querySelectorAll('.tab-btn').forEach(function(btn){ btn.classList.toggle('active', btn.getAttribute('data-tab') === tab); });
  document.querySelectorAll('.tab-panel').forEach(function(panel){ panel.classList.toggle('active', panel.id === 'panel-' + tab); });
  onTabActivated(tab);
}
function onTabActivated(tab){
  godotState.keys = {};
  blenderState.lastTime = 0;
  motionState.lastTime = 0;
  if(tab === 'godot'){
    drawGodot();
  } else if(tab === 'blender'){
    var canvas = $('blenderCanvas');
    if(canvas){ canvas.width = 0; canvas.height = 0; }
    drawBlenderNow();
  } else if(tab === 'motion'){
    motionState.dirty = true;
    renderMotionFrame(motionState.frame);
    updateMotionPlayhead();
  } else if(tab === 'libreoffice'){
    refreshOfficeUI();
  }
}
function setGodotPlaying(playing){
  if(!godotState.world) buildGodotWorld();
  godotState.playing = playing;
  if(!playing){ godotState.keys = {}; }
  else {
    var wrap = $('godotViewportWrap');
    if(wrap){ try { wrap.focus(); } catch(err){} }
  }
  updateGodotHud();
}
function resetGodotGame(){
  godotState.playing = false;
  godotState.keys = {};
  buildGodotWorld();
  updateGodotHud();
  drawGodot();
}
function applyGodotTemplate(){
  var sel = $('godotTemplate');
  var nameInput = $('godotProjectName');
  var template = sel ? sel.value : '2d-platformer';
  var name = nameInput && nameInput.value.trim() ? nameInput.value.trim() : 'O Code ' + T(GODOT_TEMPLATE_LABELS[template] || 'templatePlatformer');
  var btn = $('btnGodotApplyTemplate');
  if(btn){ btn.disabled = true; btn.textContent = T('generating'); }
  var genBtn = $('btnGodotGenerate'); if(genBtn){ genBtn.disabled = true; genBtn.textContent = T('generating'); }
  post({ type: 'godotProject', template: template, projectName: name, prompt: null });
}
function requestGodotPrompt(){
  var input = $('godotPrompt');
  var prompt = input ? input.value.trim() : '';
  if(!prompt){ toast(T('godotPromptPlaceholder'), 'error'); return; }
  var btn = $('btnGodotGenerate');
  if(btn){ btn.disabled = true; btn.textContent = T('generating'); }
  var applyBtn = $('btnGodotApplyTemplate'); if(applyBtn){ applyBtn.disabled = true; applyBtn.textContent = T('generating'); }
  post({ type: 'godotProject', template: null, projectName: null, prompt: prompt });
}
function resetGodotButtons(){
  var gen = $('btnGodotGenerate'); if(gen){ gen.disabled = false; gen.textContent = T('generateFromPrompt'); }
  var app = $('btnGodotApplyTemplate'); if(app){ app.disabled = false; app.textContent = T('applyTemplate'); }
}
function resetGodotActionButtons(){
  ['btnGodotWrite', 'btnGodotHeadless'].forEach(function(id){ var b = $(id); if(b) b.disabled = false; });
}
function resetPendingButtons(){
  resetGodotButtons();
  resetGodotActionButtons();
  var bgen = $('btnBlenderGenerate'); if(bgen){ bgen.disabled = false; bgen.textContent = T('generateFromPrompt'); }
  var mgen = $('btnMotionGenerate'); if(mgen){ mgen.disabled = false; mgen.textContent = T('generateFromPrompt'); }
  var ogen = $('btnOfficeGenerate'); if(ogen){ ogen.disabled = false; ogen.textContent = T('officeGenerate'); }
}
function writeGodotProject(runAfter){
  if(!godotState.bundle) return;
  var btn = runAfter ? $('btnGodotHeadless') : $('btnGodotWrite');
  if(btn) btn.disabled = true;
  toast(runAfter ? T('runningHeadless') : T('writingProject'));
  post({ type: 'writeGodotProject', bundle: godotState.bundle, scene: godotState.scene, runAfter: runAfter || null });
}
function onGodotKeyDown(ev){
  if(activeTab !== 'godot') return;
  var target = ev.target;
  var tag = target && target.tagName ? target.tagName.toLowerCase() : '';
  if(tag === 'input' || tag === 'textarea' || tag === 'select') return;
  var tracked = { Space: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1 };
  if(tracked[ev.code]){ ev.preventDefault(); godotState.keys[ev.code] = true; }
}
function bindGodotInspectorInputs(){
  var applyNodeTransform = function(){
    var node = godotState.selectedNode;
    if(!node) return;
    node.position[0] = parseFloat($('godotPosX').value) || 0;
    node.position[1] = parseFloat($('godotPosY').value) || 0;
    node.position[2] = parseFloat($('godotPosZ').value) || 0;
    node.rotation[0] = (parseFloat($('godotRotX').value) || 0) * Math.PI / 180;
    node.rotation[1] = (parseFloat($('godotRotY').value) || 0) * Math.PI / 180;
    node.rotation[2] = (parseFloat($('godotRotZ').value) || 0) * Math.PI / 180;
    node.scale[0] = parseFloat($('godotSclX').value) || 1;
    node.scale[1] = parseFloat($('godotSclY').value) || 1;
    node.scale[2] = parseFloat($('godotSclZ').value) || 1;
    syncGodotWorldFromScene();
    drawGodot();
  };
  ['godotPosX', 'godotPosY', 'godotPosZ', 'godotRotX', 'godotRotY', 'godotRotZ', 'godotSclX', 'godotSclY', 'godotSclZ'].forEach(function(id){
    var el = $(id); if(el) el.addEventListener('input', applyNodeTransform);
  });
  var colorEl = $('godotColor');
  if(colorEl) colorEl.addEventListener('input', function(){
    var node = godotState.selectedNode; if(!node) return;
    var cnode = findGodotColorNode(node); if(!cnode || !cnode.properties) return;
    var rgb = hexToRgb01(colorEl.value);
    cnode.properties.color = [rgb[0], rgb[1], rgb[2], 1];
    var hex = colorEl.value.toUpperCase();
    var hexEl = $('godotColorHex'); if(hexEl) hexEl.textContent = hex;
    drawGodot();
  });
  var settingsBind = function(id, prop){
    var el = $(id); if(!el) return;
    el.addEventListener('input', function(){
      var v = parseFloat(el.value);
      if(isFinite(v)){ godotState[prop] = v; }
    });
  };
  settingsBind('godotSpeed', 'speed');
  settingsBind('godotGravity', 'gravity');
  settingsBind('godotJump', 'jump');
}

function bindBlenderOrbit(){
  var wrap = $('blenderViewportWrap'); if(!wrap) return;
  wrap.style.cursor = 'grab';
  wrap.addEventListener('contextmenu', function(ev){ ev.preventDefault(); });
  wrap.addEventListener('pointerdown', function(ev){
    blenderState.dragging = true;
    blenderState.panMode = ev.button === 2 || ev.shiftKey;
    blenderState.pointerId = ev.pointerId;
    blenderState.lastX = ev.clientX;
    blenderState.lastY = ev.clientY;
    try { wrap.setPointerCapture(ev.pointerId); } catch(err){}
    wrap.style.cursor = 'grabbing';
    ev.preventDefault();
  });
  wrap.addEventListener('pointermove', function(ev){
    if(!blenderState.dragging) return;
    var dx = ev.clientX - blenderState.lastX;
    var dy = ev.clientY - blenderState.lastY;
    blenderState.lastX = ev.clientX;
    blenderState.lastY = ev.clientY;
    var c = blenderState.camera;
    if(blenderState.panMode){
      var eye = blenderEye();
      var cam = buildCamera(eye, c.target, c.fov, Math.max(1, wrap.clientWidth), Math.max(1, wrap.clientHeight));
      var scale = c.distance * 0.0015;
      c.target[0] += (-cam.right[0] * dx + cam.up[0] * dy) * scale;
      c.target[1] += (-cam.right[1] * dx + cam.up[1] * dy) * scale;
      c.target[2] += (-cam.right[2] * dx + cam.up[2] * dy) * scale;
    } else {
      c.yaw -= dx * 0.008;
      c.pitch = clamp(c.pitch - dy * 0.006, -0.25, 1.45);
    }
    drawBlenderNow();
  });
  var release = function(){
    if(!blenderState.dragging) return;
    blenderState.dragging = false;
    try {
      if(blenderState.pointerId !== null && wrap.hasPointerCapture && wrap.hasPointerCapture(blenderState.pointerId)){
        wrap.releasePointerCapture(blenderState.pointerId);
      }
    } catch(err){}
    wrap.style.cursor = 'grab';
  };
  wrap.addEventListener('pointerup', release);
  wrap.addEventListener('pointercancel', release);
  wrap.addEventListener('wheel', function(ev){
    ev.preventDefault();
    blenderState.camera.distance = clamp(blenderState.camera.distance * (ev.deltaY > 0 ? 1.1 : 0.9), 2.5, 45);
    drawBlenderNow();
  }, { passive: false });
}
function bindBlenderInspectorInputs(){
  var apply = function(){
    var obj = blenderSelected();
    if(!obj || !obj.transform) return;
    var t = obj.transform;
    t.position[0] = parseFloat($('blenderPosX').value) || 0;
    t.position[1] = parseFloat($('blenderPosY').value) || 0;
    t.position[2] = parseFloat($('blenderPosZ').value) || 0;
    t.rotation[0] = parseFloat($('blenderRotX').value) || 0;
    t.rotation[1] = parseFloat($('blenderRotY').value) || 0;
    t.rotation[2] = parseFloat($('blenderRotZ').value) || 0;
    t.scale[0] = parseFloat($('blenderSclX').value) || 1;
    t.scale[1] = parseFloat($('blenderSclY').value) || 1;
    t.scale[2] = parseFloat($('blenderSclZ').value) || 1;
    scheduleBlenderPython();
    drawBlenderNow();
  };
  ['blenderPosX', 'blenderPosY', 'blenderPosZ', 'blenderRotX', 'blenderRotY', 'blenderRotZ', 'blenderSclX', 'blenderSclY', 'blenderSclZ'].forEach(function(id){
    var el = $(id); if(el) el.addEventListener('input', apply);
  });
  var matSel = $('blenderMaterial');
  if(matSel) matSel.addEventListener('change', function(){
    var obj = blenderSelected(); if(!obj) return;
    obj.materialId = matSel.value;
    renderBlenderObjectList();
    populateBlenderInspector();
    scheduleBlenderPython();
    drawBlenderNow();
  });
  var matColor = $('blenderMatColor');
  if(matColor) matColor.addEventListener('input', function(){
    var obj = blenderSelected(); if(!obj) return;
    var mat = blenderMaterialFor(obj);
    mat.baseColor = matColor.value.toUpperCase();
    var hex = $('blenderMatColorHex'); if(hex) hex.textContent = mat.baseColor;
    renderBlenderObjectList();
    scheduleBlenderPython();
    drawBlenderNow();
  });
  var matMetallic = $('blenderMatMetallic');
  if(matMetallic) matMetallic.addEventListener('input', function(){
    var obj = blenderSelected(); if(!obj) return;
    var mat = blenderMaterialFor(obj);
    mat.metallic = parseFloat(matMetallic.value) || 0;
    var val = $('blenderMatMetallicVal'); if(val) val.textContent = String(round2(mat.metallic));
    scheduleBlenderPython();
  });
  var matRough = $('blenderMatRoughness');
  if(matRough) matRough.addEventListener('input', function(){
    var obj = blenderSelected(); if(!obj) return;
    var mat = blenderMaterialFor(obj);
    mat.roughness = parseFloat(matRough.value) || 0;
    var val = $('blenderMatRoughnessVal'); if(val) val.textContent = String(round2(mat.roughness));
    scheduleBlenderPython();
  });
  var dup = $('btnBlenderDuplicate');
  if(dup) dup.addEventListener('click', function(){ if(blenderState.selectedId) duplicateBlenderObject(blenderState.selectedId); });
  var del = $('btnBlenderDelete');
  if(del) del.addEventListener('click', function(){ if(blenderState.selectedId) deleteBlenderObject(blenderState.selectedId); });
}

function onFilesWritten(msg){
  var paths = msg.paths || [];
  var tag = msg.tag || '';
  var firstPath = paths.length ? paths[0] : '';
  if(tag === 'webm-for-mp4'){
    var slug = msg.slug || motionSlug();
    var webmPath = firstPath || ('exports/' + slug + '.webm');
    motionState.pendingMp4Path = 'exports/' + slug + '.mp4';
    toast(T('mp4Started'));
    post({
      type: 'runEngine', kind: 'ffmpeg',
      args: ['-y', '-i', '{workspace}/' + webmPath, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '{workspace}/' + motionState.pendingMp4Path],
      timeoutMs: 240000, label: 'motion-mp4', outputPath: motionState.pendingMp4Path
    });
    return;
  }
  if(tag === 'webm'){
    toast(fmt('recordingDone', firstPath || ('exports/' + motionSlug() + '.webm')), 'ok');
    return;
  }
  if(tag === 'motion-json'){
    toast(fmt('jsonSaved', firstPath || ('exports/' + motionSlug() + '.motion.json')), 'ok');
    return;
  }
  if(tag === 'godot-project'){
    resetGodotActionButtons();
    toast(fmt('projectWritten', paths.join(', ') || 'project.godot'), 'ok');
    return;
  }
  if(tag === 'blender-export'){
    toast(fmt('filesWritten', paths.length, msg.root || 'workspace') + (paths.length ? ' (' + paths.join(', ') + ')' : ''), 'ok');
    return;
  }
  if(tag === 'office-bundle'){
    resetOfficeActionButtons();
    toast(fmt('officeBundleWritten', (msg.slug || officeState.slug) + (paths.length ? ' (' + paths.join(', ') + ')' : '')), 'ok');
    return;
  }
  toast(fmt('filesWritten', paths.length, msg.root || 'workspace'), 'ok');
}
function firstLine(text){
  return String(text || '').trim().split('\n')[0] || '';
}
function onEngineResult(msg){
  var result = msg.result || {};
  var ok = msg.ok !== false && result.exitCode === 0;
  var label = msg.label || '';
  var summary = '> ' + (result.command || (msg.kind + ' ' + (msg.args || []).join(' '))) + '\n' + (result.stdout || '') + (result.stderr ? (result.stdout ? '\n' : '') + result.stderr : '') + '\n[O Code] ' + (ok ? fmt('engineCompleted', result.durationMs || 0, result.exitCode || 0) : fmt('engineFailed', msg.error || firstLine(result.stderr) || ('exit code ' + result.exitCode)));
  if(msg.kind === 'godot'){ consoleLog('godotConsole', summary); }
  else if(msg.kind === 'blender'){ consoleLog('blenderConsole', summary); }
  else if(msg.kind === 'libreoffice'){ consoleLog('officeConsole', summary); }
  if(label === 'godot-headless'){
    resetGodotActionButtons();
    if(ok){ toast(fmt('headlessDone', result.exitCode), 'ok'); }
    else { toast(fmt('engineFailed', msg.error || firstLine(result.stderr) || ('exit code ' + result.exitCode)), 'error'); }
    return;
  }
  if(label === 'motion-mp4'){
    if(ok){ toast(fmt('mp4Done', msg.outputPath || motionState.pendingMp4Path), 'ok'); }
    else { toast(fmt('engineFailed', msg.error || firstLine(result.stderr) || ('exit code ' + result.exitCode)), 'error'); }
    return;
  }
  if(label === 'blender-render'){
    if(ok){
      toast(fmt('blenderRendered', msg.renderPath || 'exports/'), 'ok');
      if(msg.renderPath){ consoleLog('blenderConsole', summary + '\nRender saved: ' + msg.renderPath); }
    } else {
      toast(fmt('engineFailed', msg.error || firstLine(result.stderr) || ('exit code ' + result.exitCode)), 'error');
    }
    return;
  }
  if(label.indexOf('office-') === 0){
    resetOfficeActionButtons();
    if(ok){
      toast(fmt('officeConverted', msg.outputPath || label), 'ok');
    } else {
      consoleLog('officeConsole', summary + '\n' + T('officeLibreOfficeMissing'));
      toast(fmt('engineFailed', msg.error || firstLine(result.stderr) || ('exit code ' + result.exitCode)), 'error');
    }
    return;
  }
  if(ok){ toast(fmt('engineCompleted', result.durationMs || 0, result.exitCode || 0), 'ok'); }
  else { toast(fmt('engineFailed', msg.error || firstLine(result.stderr) || ('exit code ' + result.exitCode)), 'error'); }
}
function handleHostMessage(msg){
  if(!msg || typeof msg !== 'object') return;
  switch(msg.type){
    case 'runtimes':
      applyRuntimes(msg.runtimes);
      break;
    case 'selectTab':
      setActiveTab(msg.tab);
      break;
    case 'godotProject':
      if(msg.bundle){
        resetGodotButtons();
        loadGodotBundle(msg.bundle);
      }
      break;
    case 'blenderScene':
      if(msg.result && msg.result.scene){
        setBlenderScene(msg.result.scene, msg.result.pythonScript, { message: null });
        consoleLog('blenderConsole', 'Generated ' + (msg.result.summary || '3D scene') + '\nZero Data Retention | Local bpy script ready');
      }
      var bgen = $('btnBlenderGenerate'); if(bgen){ bgen.disabled = false; bgen.textContent = T('generateFromPrompt'); }
      break;
    case 'blenderPythonResult':
      if(msg.requestId === blenderState.pyRequestId && typeof msg.script === 'string'){
        blenderState.pythonScript = msg.script;
        var py = $('blenderPython'); if(py) py.textContent = msg.script;
      }
      break;
    case 'motionComposition':
      if(msg.composition){
        setMotionComposition(msg.composition, { message: T('generatedComposition') });
      }
      var mgen = $('btnMotionGenerate'); if(mgen){ mgen.disabled = false; mgen.textContent = T('generateFromPrompt'); }
      break;
    case 'officeBundle':
      if(msg.bundle){
        applyOfficeBundle(msg.bundle);
        toast(fmt('officeGenerated', msg.bundle.summary || msg.bundle.title || 'OK'), 'ok');
      }
      var ogen = $('btnOfficeGenerate'); if(ogen){ ogen.disabled = false; ogen.textContent = T('officeGenerate'); }
      break;
    case 'filesWritten':
      onFilesWritten(msg);
      break;
    case 'engineResult':
      onEngineResult(msg);
      break;
    case 'bootstrapResult':
      onBootstrapResult(msg);
      break;
    case 'blenderRenderDone':
      if(msg.path){ toast(fmt('blenderRendered', msg.path), 'ok'); }
      break;
    case 'error':
      toast(msg.message || 'Error', 'error');
      resetPendingButtons();
      break;
    default:
      break;
  }
}
function bindStudioEvents(){
  document.querySelectorAll('.tab-btn').forEach(function(btn){
    btn.addEventListener('click', function(){ setActiveTab(btn.getAttribute('data-tab')); });
  });
  var detectBtn = $('btnDetectRuntimes'); if(detectBtn) detectBtn.addEventListener('click', detectRuntimes);

  var gPlay = $('btnGodotPlay'); if(gPlay) gPlay.addEventListener('click', function(){ setGodotPlaying(true); });
  var gPause = $('btnGodotPause'); if(gPause) gPause.addEventListener('click', function(){ setGodotPlaying(false); });
  var gReset = $('btnGodotReset'); if(gReset) gReset.addEventListener('click', resetGodotGame);
  var gWrap = $('godotViewportWrap'); if(gWrap) gWrap.addEventListener('click', function(){ try { gWrap.focus(); } catch(err){} });
  var gApply = $('btnGodotApplyTemplate'); if(gApply) gApply.addEventListener('click', applyGodotTemplate);
  var gGen = $('btnGodotGenerate'); if(gGen) gGen.addEventListener('click', requestGodotPrompt);
  var gWrite = $('btnGodotWrite'); if(gWrite) gWrite.addEventListener('click', function(){ writeGodotProject(null); });
  var gHead = $('btnGodotHeadless'); if(gHead) gHead.addEventListener('click', function(){
    writeGodotProject({ kind: 'godot', args: ['--headless', '--path', '{workspace}', '--quit-after', '2'], timeoutMs: 120000 });
  });
  var gInstall = $('btnGodotInstall'); if(gInstall) gInstall.addEventListener('click', function(){ installRuntime('godot'); });
  var gClear = $('btnGodotClearConsole'); if(gClear) gClear.addEventListener('click', function(){ consoleLog('godotConsole', T('noConsoleOutput')); });
  bindGodotInspectorInputs();
  window.addEventListener('keydown', onGodotKeyDown);
  window.addEventListener('keyup', function(ev){ godotState.keys[ev.code] = false; });
  window.addEventListener('blur', function(){ godotState.keys = {}; });

  document.querySelectorAll('[data-prim]').forEach(function(btn){
    btn.addEventListener('click', function(){ addBlenderPrimitive(btn.getAttribute('data-prim')); });
  });
  var bGen = $('btnBlenderGenerate'); if(bGen) bGen.addEventListener('click', requestBlenderPrompt);
  var bObj = $('btnBlenderExportObj'); if(bObj) bObj.addEventListener('click', function(){ blenderExport('obj'); });
  var bStl = $('btnBlenderExportStl'); if(bStl) bStl.addEventListener('click', function(){ blenderExport('stl'); });
  var bPy = $('btnBlenderExportPy'); if(bPy) bPy.addEventListener('click', function(){ blenderExport('python'); });
  var bRender = $('btnBlenderRender'); if(bRender) bRender.addEventListener('click', function(){
    blenderExport('python', { kind: 'blender', args: ['--background', '--python', '{file}'], timeoutMs: 240000, label: 'blender-render' });
  });
  var bInstall = $('btnBlenderInstall'); if(bInstall) bInstall.addEventListener('click', function(){ installRuntime('blender'); });
  var bClear = $('btnBlenderClearConsole'); if(bClear) bClear.addEventListener('click', function(){ consoleLog('blenderConsole', T('noConsoleOutput')); });
  var bResetV = $('btnBlenderResetView'); if(bResetV) bResetV.addEventListener('click', function(){ resetBlenderView(); drawBlenderNow(); });
  var bFront = $('btnBlenderFront'); if(bFront) bFront.addEventListener('click', function(){ blenderState.camera.yaw = 0; blenderState.camera.pitch = 0.1; drawBlenderNow(); });
  var bTop = $('btnBlenderTop'); if(bTop) bTop.addEventListener('click', function(){ blenderState.camera.yaw = 0.0001; blenderState.camera.pitch = 1.42; drawBlenderNow(); });
  var bWire = $('btnBlenderWireframe'); if(bWire) bWire.addEventListener('click', function(){ blenderState.wireframe = !blenderState.wireframe; bWire.classList.toggle('active-toggle', blenderState.wireframe); drawBlenderNow(); });
  var bAuto = $('btnBlenderAutoRotate'); if(bAuto) bAuto.addEventListener('click', function(){ blenderState.autoRotate = !blenderState.autoRotate; bAuto.classList.toggle('active-toggle', blenderState.autoRotate); });
  bindBlenderOrbit();
  bindBlenderInspectorInputs();

  var mGen = $('btnMotionGenerate'); if(mGen) mGen.addEventListener('click', requestMotionPrompt);
  var mWebm = $('btnMotionExportWebm'); if(mWebm) mWebm.addEventListener('click', function(){ startMotionRecording(false); });
  var mJson = $('btnMotionExportJson'); if(mJson) mJson.addEventListener('click', exportMotionJson);
  var mMp4 = $('btnMotionRenderMp4'); if(mMp4) mMp4.addEventListener('click', renderMotionMp4);
  var mInstall = $('btnMotionInstallFfmpeg'); if(mInstall) mInstall.addEventListener('click', function(){ installRuntime('ffmpeg'); });
  var mPlay = $('btnMotionPlay'); if(mPlay) mPlay.addEventListener('click', toggleMotionPlay);
  var mTPlay = $('btnMotionTransportPlay'); if(mTPlay) mTPlay.addEventListener('click', toggleMotionPlay);
  var mStop = $('btnMotionStop'); if(mStop) mStop.addEventListener('click', stopMotionPlayback);
  var mLoop = $('btnMotionLoop'); if(mLoop) mLoop.addEventListener('click', function(){ motionState.loop = !motionState.loop; updateMotionTransportButtons(); });
  var mScrub = $('motionScrub'); if(mScrub) mScrub.addEventListener('input', function(){
    if(motionState.recording) return;
    var f = parseInt(mScrub.value, 10) || 0;
    motionState.playing = false;
    motionState.frame = f; motionState.frameFloat = f;
    motionState.lastRenderedFrame = -1;
    updateMotionTransportButtons();
    updateMotionPlayhead();
    renderMotionFrame(f);
  });
  var mAddKf = $('btnMotionAddKeyframe'); if(mAddKf) mAddKf.addEventListener('click', addMotionKeyframe);
  var mCancelRec = $('btnMotionRecordCancel'); if(mCancelRec) mCancelRec.addEventListener('click', cancelMotionRecording);
  bindMotionTimelineScrub();
  bindMotionInspector();
  bindOfficeEvents();
  window.addEventListener('resize', function(){
    if(activeTab === 'motion'){
      motionState.layoutKey = '';
      motionState.lastRenderedFrame = -1;
      motionState.dirty = true;
    }
  });
}
function mainLoop(now){
  if(activeTab === 'godot'){
    if(godotState.playing){
      var dt = lastFrameTs ? Math.min(0.04, Math.max(0.001, (now - lastFrameTs) / 1000)) : 0.016;
      stepGodot(dt);
    }
    drawGodot();
  } else if(activeTab === 'blender'){
    renderBlender(now);
  } else if(activeTab === 'motion'){
    tickMotion(now);
  }
  lastFrameTs = now;
  window.requestAnimationFrame(mainLoop);
}
function initStudio(){
  bindStudioEvents();
  loadGodotBundle(DATA.godot);
  var py = $('blenderPython'); if(py) py.textContent = blenderState.pythonScript;
  resetBlenderView();
  renderBlenderObjectList();
  populateBlenderInspector();
  motionState.comp = quickClone(motionState.presets[0] || {
    id: 'empty-motion', name: 'Empty Composition', width: 1280, height: 720, fps: 30, durationFrames: 150, backgroundColor: '#000000', layers: []
  });
  motionState.selectedLayerId = motionState.comp.layers && motionState.comp.layers[0] ? motionState.comp.layers[0].id : null;
  refreshMotionUI();
  initOffice();
  updateRuntimePills();
  window.addEventListener('message', function(event){ handleHostMessage(event.data); });
  post({ type: 'ready' });
  window.requestAnimationFrame(mainLoop);
}
initStudio();
/* === CORE_BRIDGE_END === */
/* === STUDIO_APP_END === */
})();
`;

//#endregion

/** Renders the full-screen O Code Creative Engines Studio webview HTML. */
export function renderEnginesStudioHtml(language: string): string {
	const S = getStrings(language);
	const lang = isTurkishLanguage(language) ? 'tr' : 'en';
	const data = buildStudioData(language);
	const dataJson = jsonForScriptTag(data);
	const markup = buildStudioMarkup(S);

	return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none';">
<style>${STUDIO_CSS}</style>
</head>
<body>
<div id="app">${markup}</div>
<script id="ocode-engines-data" type="application/json">${dataJson}</script>
<script>${STUDIO_APP_JS}</script>
</body>
</html>`;
}

//#endregion
