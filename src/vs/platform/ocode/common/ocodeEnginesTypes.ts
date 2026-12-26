/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code - Shared contracts for the embedded creative and office engines:
 * Godot Engine Core, Blender 3D Core, Motion Video Core (FFmpeg backend), and
 * LibreOffice Document Core (Writer, Calc & Impress OpenDocument pipeline).
 *
 * This module has zero Node-only imports so it is safe to use from the main
 * process, the desktop workbench, and pure unit tests. All processing happens
 * locally in the user's private runtime directory `~/.o-code/engines/` with
 * strictly Zero Data Retention (ZDR).
 */

import { createDecorator } from '../../instantiation/common/instantiation.js';

export const OCODE_ENGINES_IPC_CHANNEL = 'ocodeEngines';

/** Relative path (under the user home directory) of O Code's private embedded runtime root. */
export const OCODE_ENGINES_RUNTIME_DIR = '.o-code/engines';

export type OCodeEngineKind = 'godot' | 'blender' | 'ffmpeg' | 'libreoffice';

export type OCodeEngineRuntimeSource = 'embedded' | 'system' | 'builtin-viewport';

export type OCodeEnginesTabId = 'godot' | 'blender' | 'motion' | 'libreoffice';

export type OCodeEngineLogLevel = 'info' | 'warn' | 'error';

/** Runtime discovery result for one embedded engine. */
export interface IEngineRuntimeInfo {
	readonly kind: OCodeEngineKind;
	readonly available: boolean;
	readonly source: OCodeEngineRuntimeSource;
	readonly executablePath: string;
	readonly version: string;
	readonly runtimeDir: string;
	readonly downloadUrl: string;
	readonly notes?: string;
}

export interface IEngineRuntimeDetectionOptions {
	readonly overrides?: Partial<Record<OCodeEngineKind, string>>;
}

export interface IEngineExecRequest {
	readonly kind: OCodeEngineKind;
	readonly args: string[];
	readonly cwd?: string;
	readonly timeoutMs?: number;
	/** Optional explicit executable path (for example from `ocode.engines.*Path`); falls back to embedded/PATH detection. */
	readonly executablePath?: string;
}

export interface IEngineExecResult {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly durationMs: number;
	readonly command: string;
}

export interface IEngineBootstrapRequest {
	readonly kind: OCodeEngineKind;
	readonly downloadUrl?: string;
}

export interface IEngineBootstrapResult {
	readonly kind: OCodeEngineKind;
	readonly success: boolean;
	readonly runtimeDir: string;
	readonly executablePath: string;
	readonly version: string;
	readonly message: string;
}

/**
 * Main-process remote service contract exposing local embedded engine runtime
 * discovery, safe child-process execution (no shell), and portable runtime
 * bootstrap into `~/.o-code/engines/`.
 */
export interface IOCodeEngineProcessService {
	readonly _serviceBrand: undefined;

	/** Detects embedded runtimes first, then system PATH binaries. Returns one entry per engine kind. */
	detectRuntimes(options?: IEngineRuntimeDetectionOptions): Promise<IEngineRuntimeInfo[]>;

	/** Spawns a detected engine binary directly with an argument array and timeout guard (no shell). */
	executeEngine(request: IEngineExecRequest): Promise<IEngineExecResult>;

	/** Downloads and extracts an official portable standalone engine runtime into `~/.o-code/engines/<kind>/`. */
	bootstrapRuntime(request: IEngineBootstrapRequest): Promise<IEngineBootstrapResult>;

	/** Returns the absolute path of the private embedded runtime root (`~/.o-code/engines`). */
	getRuntimeRoot(): Promise<string>;
}

export const IOCodeEngineProcessService = createDecorator<IOCodeEngineProcessService>('ocodeEngineProcessService');

//#region Godot Engine Core types

export type GodotProjectTemplate = '2d-platformer' | '3d-arena' | 'topdown-rpg' | 'ai-sandbox';

export type GodotVector2 = [number, number];
export type GodotVector3 = [number, number, number];
export type GodotColor = [number, number, number, number];

/** Structured value of a property inside a Godot `.tscn` section. Raw expressions (for example `ExtResource("1")`) are preserved verbatim. */
export type GodotPropertyValue =
	| string
	| number
	| boolean
	| GodotVector2
	| GodotVector3
	| GodotColor
	| { readonly raw: string };

export interface IGodotExtResource {
	readonly id: string;
	readonly type: string;
	readonly path: string;
}

export interface IGodotSubResource {
	readonly id: string;
	readonly type: string;
	readonly properties: Record<string, GodotPropertyValue>;
}

export interface IGodotNode {
	readonly name: string;
	readonly type: string;
	/** Parent node path inside the scene (`"."` for root children, omitted for the root node). */
	readonly parent?: string;
	readonly position: GodotVector3;
	readonly rotation: GodotVector3;
	readonly scale: GodotVector3;
	readonly properties: Record<string, GodotPropertyValue>;
}

export interface IGodotScene {
	readonly format: number;
	readonly uid?: string;
	readonly loadSteps: number;
	readonly extResources: readonly IGodotExtResource[];
	readonly subResources: readonly IGodotSubResource[];
	readonly nodes: readonly IGodotNode[];
}

export interface IGodotProjectBundle {
	readonly projectName: string;
	readonly template: GodotProjectTemplate;
	readonly scene: IGodotScene;
	/** Relative workspace paths mapped to file contents (`project.godot`, `scenes/main.tscn`, scripts). */
	readonly files: Record<string, string>;
	readonly prompt?: string;
	readonly settings?: IGodotGameSettings;
}

export interface IGodotTreeEntry {
	readonly path: string;
	readonly depth: number;
	readonly node: IGodotNode;
}

export interface IGodotGameSettings {
	readonly speed: number;
	readonly gravity: number;
	readonly jumpVelocity: number;
}

//#endregion

//#region Blender 3D Core types

export type Vec3 = [number, number, number];

export interface IBlenderMesh {
	/** Vertex positions in local object space. */
	readonly vertices: Vec3[];
	/** Polygon face vertex indices (counter-clockwise when viewed from outside). */
	readonly faces: number[][];
	/** Unit face normals aligned with `faces` (flat shading). */
	readonly normals: Vec3[];
	/** Default mesh color in `#RRGGBB` form. */
	readonly color?: string;
	/** Optional per-face color overrides aligned with `faces` in `#RRGGBB` form. */
	readonly faceColors?: string[];
}

export interface IBlenderMaterial {
	readonly name: string;
	readonly baseColor: string;
	readonly metallic: number;
	readonly roughness: number;
	readonly emission?: string;
	readonly emissionStrength?: number;
	readonly opacity?: number;
}

export interface IBlenderTransform {
	readonly position: Vec3;
	/** Euler XYZ rotation in degrees. */
	readonly rotation: Vec3;
	readonly scale: Vec3;
}

export type BlenderObjectKind = 'cube' | 'sphere' | 'cylinder' | 'torus' | 'cone' | 'terrain' | 'ocode-logo' | 'custom';

export interface IBlenderObject {
	readonly id: string;
	readonly name: string;
	readonly kind: BlenderObjectKind;
	readonly mesh: IBlenderMesh;
	readonly transform: IBlenderTransform;
	readonly materialId?: string;
	readonly visible?: boolean;
}

export interface IBlenderCamera {
	readonly position: Vec3;
	readonly target: Vec3;
	readonly fov: number;
	readonly orthographic?: boolean;
}

export type BlenderLightType = 'sun' | 'point' | 'area';

export interface IBlenderLight {
	readonly id: string;
	readonly name: string;
	readonly type: BlenderLightType;
	readonly position: Vec3;
	readonly rotation: Vec3;
	readonly color: string;
	readonly energy: number;
}

export interface IBlenderScene {
	readonly name: string;
	readonly objects: IBlenderObject[];
	readonly materials: IBlenderMaterial[];
	readonly camera: IBlenderCamera;
	readonly lights: IBlenderLight[];
	readonly unitScale?: number;
	readonly render?: {
		readonly width: number;
		readonly height: number;
		readonly samples?: number;
	};
}

export interface IBlenderPromptResult {
	readonly scene: IBlenderScene;
	readonly pythonScript: string;
	readonly summary: string;
	readonly objectCount: number;
}

export interface IBlenderObjBundle {
	readonly obj: string;
	readonly mtl: string;
	readonly objFileName: string;
	readonly mtlFileName: string;
}

//#endregion

//#region Motion Video Core types

export type MotionEasingName =
	| 'linear'
	| 'easeInCubic'
	| 'easeOutCubic'
	| 'easeInOutCubic'
	| 'easeOutExpo'
	| 'easeOutBack'
	| 'spring';

export interface IMotionKeyframe {
	readonly frame: number;
	readonly value: number;
	/** Easing used for the segment leaving this keyframe toward the next keyframe. Defaults to `linear`. */
	readonly easing?: MotionEasingName;
	readonly stiffness?: number;
	readonly damping?: number;
	readonly mass?: number;
}

export type MotionPropertyName = 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'progress';

export interface IMotionKeyframeTrack {
	readonly property: MotionPropertyName;
	readonly keyframes: readonly IMotionKeyframe[];
}

export type MotionLayerType = 'text' | 'shape' | 'ocode-logo' | 'code-block' | 'particles' | 'progress-bar';

export type MotionShapeKind = 'rect' | 'circle' | 'ring' | 'line' | 'triangle';

export interface IMotionLayer {
	readonly id: string;
	readonly name: string;
	readonly type: MotionLayerType;
	readonly startFrame: number;
	readonly endFrame: number;
	readonly x: number;
	readonly y: number;
	readonly width?: number;
	readonly height?: number;
	readonly rotation?: number;
	readonly scale?: number;
	readonly opacity?: number;
	readonly color?: string;
	readonly accentColor?: string;
	readonly text?: string;
	readonly fontSize?: number;
	readonly fontWeight?: number;
	readonly fontFamily?: string;
	readonly letterSpacing?: number;
	readonly textAlign?: 'left' | 'center' | 'right';
	readonly shape?: MotionShapeKind;
	readonly strokeWidth?: number;
	readonly cornerRadius?: number;
	readonly code?: string;
	readonly language?: string;
	readonly lineHeight?: number;
	readonly typewriter?: boolean;
	readonly particleCount?: number;
	readonly seed?: number;
	readonly tracks?: readonly IMotionKeyframeTrack[];
}

export interface IMotionComposition {
	readonly id: string;
	readonly name: string;
	readonly width: number;
	readonly height: number;
	readonly fps: number;
	readonly durationFrames: number;
	readonly backgroundColor: string;
	readonly accentColor?: string;
	readonly layers: readonly IMotionLayer[];
	readonly metadata?: {
		readonly author?: string;
		readonly description?: string;
		readonly preset?: string;
		readonly zdr?: boolean;
	};
}

export interface IEvaluatedMotionLayer {
	readonly x: number;
	readonly y: number;
	readonly scale: number;
	readonly rotation: number;
	readonly opacity: number;
	readonly progress: number;
}

export interface IEvaluatedMotionLayerResult {
	readonly layer: IMotionLayer;
	readonly state: IEvaluatedMotionLayer;
}

export interface IEvaluatedMotionFrame {
	readonly frame: number;
	readonly timeSeconds: number;
	readonly layers: readonly IEvaluatedMotionLayerResult[];
}

//#endregion

//#region LibreOffice Document Core types

export type LibreOfficeAppMode = 'writer' | 'calc' | 'impress';

export type LibreOfficeConvertFormat = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'odt' | 'ods' | 'odp';

export interface ILibreOfficeWriterSection {
	readonly heading: string;
	readonly paragraphs: readonly string[];
	readonly bullets?: readonly string[];
	readonly callout?: string;
}

export interface ILibreOfficeDocument {
	readonly title: string;
	readonly subtitle: string;
	readonly author: string;
	readonly date: string;
	readonly sections: readonly ILibreOfficeWriterSection[];
	readonly summaryMetrics?: ReadonlyArray<{ readonly label: string; readonly value: string }>;
}

export interface ILibreOfficeSheetCell {
	/** Raw cell text as authored by the user (may start with `=` for formulas). */
	readonly raw: string;
	/** Optional cached value; formulas are always re-evaluated live by the Calc engine. */
	readonly value?: string | number;
	readonly format?: 'text' | 'number' | 'currency' | 'percent';
	readonly bold?: boolean;
	readonly error?: string;
}

export interface ILibreOfficeSpreadsheet {
	readonly name: string;
	readonly columns: readonly string[];
	readonly rows: number;
	/** Sparse cell map keyed by A1-style reference (for example `B2`, `D7`). */
	readonly cells: Record<string, ILibreOfficeSheetCell>;
}

export type LibreOfficeSlideLayout = 'title' | 'metrics' | 'two-column' | 'roadmap' | 'closing';

export interface ILibreOfficeSlide {
	readonly id: string;
	readonly title: string;
	readonly subtitle?: string;
	readonly layout: LibreOfficeSlideLayout;
	readonly bullets: readonly string[];
	readonly metrics?: ReadonlyArray<{ readonly label: string; readonly value: string }>;
	readonly footer?: string;
}

export interface ILibreOfficePresentation {
	readonly title: string;
	readonly author: string;
	readonly aspectRatio: '16:9';
	readonly slides: readonly ILibreOfficeSlide[];
}

export interface ILibreOfficeOfficeBundle {
	readonly mode: LibreOfficeAppMode;
	readonly slug: string;
	readonly title: string;
	readonly document?: ILibreOfficeDocument;
	readonly spreadsheet?: ILibreOfficeSpreadsheet;
	readonly presentation?: ILibreOfficePresentation;
	/** Relative file name mapped to document contents (`.fodt` + `.md`, `.fods` + `.csv`, or `.fodp`). */
	readonly files: Record<string, string>;
	readonly primaryFile: string;
	readonly summary: string;
}

//#endregion
