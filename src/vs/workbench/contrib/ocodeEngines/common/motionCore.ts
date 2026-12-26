/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code - Motion Video Core (pure TypeScript, zero external dependencies).
 *
 * A declarative keyframe + spring animation engine with easing curves, an
 * analytical damped-spring solver, layer evaluation, three flagship ready-to-
 * render compositions (O Code Launch Reel, AI Code Walkthrough, Vertical Shorts
 * Kinetic Promo), reproducible `.motion.json` serialization, and a deterministic
 * prompt-to-composition generator. 100% local with Zero Data Retention.
 */

import {
	IEvaluatedMotionFrame,
	IEvaluatedMotionLayer,
	IEvaluatedMotionLayerResult,
	IMotionComposition,
	IMotionKeyframe,
	IMotionKeyframeTrack,
	IMotionLayer,
	MotionEasingName,
	MotionLayerType,
	MotionPropertyName,
} from '../../../../platform/ocode/common/ocodeEnginesTypes.js';

export const OCODE_MOTION_PALETTE = {
	black: '#000000',
	panel: '#0A0A0A',
	panelRaised: '#111111',
	border: '#1F1F1F',
	borderStrong: '#2A2A2A',
	white: '#FFFFFF',
	offWhite: '#E5E5E5',
	crimson: '#FF0000',
} as const;

export const OCODE_LAUNCH_REEL_ID = 'o-code-launch-reel';
export const OCODE_CODE_WALKTHROUGH_ID = 'ai-code-walkthrough';
export const OCODE_VERTICAL_PROMO_ID = 'vertical-shorts-promo';

//#region Easing functions

function clamp01(value: number): number {
	if (!Number.isFinite(value)) {
		return 0;
	}
	return Math.max(0, Math.min(1, value));
}

export function easingLinear(t: number): number {
	return clamp01(t);
}

export function easingInCubic(t: number): number {
	const x = clamp01(t);
	return x * x * x;
}

export function easingOutCubic(t: number): number {
	const x = clamp01(t);
	const inv = 1 - x;
	return 1 - inv * inv * inv;
}

export function easingInOutCubic(t: number): number {
	const x = clamp01(t);
	return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easingOutExpo(t: number): number {
	const x = clamp01(t);
	return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

export function easingOutBack(t: number): number {
	const x = clamp01(t);
	const c1 = 1.70158;
	const c3 = c1 + 1;
	return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/**
 * Analytical solution of a damped harmonic oscillator responding to a unit
 * step input (0 -> 1) with zero initial velocity.
 *
 *  - `stiffness` (k) > 0, default 170
 *  - `damping` (c) >= 0, default 26
 *  - `mass` (m) > 0, default 1
 *
 * Handles underdamped (with natural overshoot), critically damped, and
 * overdamped regimes. Returns 0 at t <= 0 and converges to 1 as t grows.
 */
export function solveSpring(t: number, stiffness = 170, damping = 26, mass = 1): number {
	if (!Number.isFinite(t) || t <= 0) {
		return 0;
	}
	const k = Number.isFinite(stiffness) && stiffness > 0 ? stiffness : 170;
	const m = Number.isFinite(mass) && mass > 0 ? mass : 1;
	const c = Number.isFinite(damping) && damping >= 0 ? damping : 26;

	const omega0 = Math.sqrt(k / m);
	const zeta = c / (2 * Math.sqrt(k * m));

	if (zeta < 1 - 1e-6) {
		const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
		const envelope = Math.exp(-zeta * omega0 * t);
		return 1 - envelope * (Math.cos(omegaD * t) + ((zeta * omega0) / omegaD) * Math.sin(omegaD * t));
	}
	if (zeta <= 1 + 1e-6) {
		return 1 - Math.exp(-omega0 * t) * (1 + omega0 * t);
	}
	const root = Math.sqrt(zeta * zeta - 1);
	const r1 = -omega0 * (zeta - root);
	const r2 = -omega0 * (zeta + root);
	if (Math.abs(r2 - r1) < 1e-12) {
		return 1 - Math.exp(-omega0 * t) * (1 + omega0 * t);
	}
	return 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
}

/** Returns the easing function for a named easing mode (spring uses default physics parameters). */
export function getMotionEasing(name: MotionEasingName): (t: number) => number {
	switch (name) {
		case 'linear':
			return easingLinear;
		case 'easeInCubic':
			return easingInCubic;
		case 'easeOutCubic':
			return easingOutCubic;
		case 'easeInOutCubic':
			return easingInOutCubic;
		case 'easeOutExpo':
			return easingOutExpo;
		case 'easeOutBack':
			return easingOutBack;
		case 'spring':
			return t => solveSpring(t, 170, 26, 1);
	}
}

/** Evaluates a named easing (or spring physics) at normalized progress `t`. */
export function evaluateMotionEasing(name: MotionEasingName, t: number, stiffness?: number, damping?: number, mass?: number): number {
	if (name === 'spring') {
		return solveSpring(t, stiffness ?? 170, damping ?? 26, mass ?? 1);
	}
	return getMotionEasing(name)(t);
}

//#endregion

//#region Keyframe & layer evaluation

/**
 * Evaluates a keyframe track at `frame`. The easing defined on a keyframe
 * governs the segment leaving that keyframe toward the next one. Spring
 * keyframes may override `stiffness`, `damping`, and `mass`.
 */
export function evaluateKeyframeTrack(track: IMotionKeyframeTrack, frame: number, _fps?: number): number {
	const keyframes: IMotionKeyframe[] = [...track.keyframes].sort((a, b) => a.frame - b.frame);
	if (keyframes.length === 0) {
		return 0;
	}
	if (keyframes.length === 1 || frame <= keyframes[0].frame) {
		return keyframes[0].value;
	}
	const last = keyframes[keyframes.length - 1];
	if (frame >= last.frame) {
		return last.value;
	}

	for (let i = 0; i < keyframes.length - 1; i++) {
		const k0 = keyframes[i];
		const k1 = keyframes[i + 1];
		if (frame >= k0.frame && frame <= k1.frame) {
			const span = k1.frame - k0.frame;
			if (span <= 0) {
				return k1.value;
			}
			const localT = (frame - k0.frame) / span;
			const eased = evaluateMotionEasing(k0.easing ?? 'linear', localT, k0.stiffness, k0.damping, k0.mass);
			return k0.value + (k1.value - k0.value) * eased;
		}
	}
	return last.value;
}

/**
 * Evaluates every animated property of a layer at `frame`. Layers outside of
 * their `[startFrame, endFrame]` range report zero opacity (hidden) and a
 * clamped progress value.
 */
export function evaluateLayerAtFrame(layer: IMotionLayer, frame: number, fps = 30): IEvaluatedMotionLayer {
	let x = layer.x ?? 0;
	let y = layer.y ?? 0;
	let scale = layer.scale ?? 1;
	let rotation = layer.rotation ?? 0;
	let opacity = layer.opacity ?? 1;
	const span = Math.max(1, layer.endFrame - layer.startFrame);
	let progress = clamp01((frame - layer.startFrame) / span);

	const tracks = layer.tracks ?? [];
	for (const track of tracks) {
		if (!track.keyframes || track.keyframes.length === 0) {
			continue;
		}
		const value = evaluateKeyframeTrack(track, frame, fps);
		switch (track.property) {
			case 'x':
				x = value;
				break;
			case 'y':
				y = value;
				break;
			case 'scale':
				scale = value;
				break;
			case 'rotation':
				rotation = value;
				break;
			case 'opacity':
				opacity = value;
				break;
			case 'progress':
				progress = value;
				break;
		}
	}

	const inRange = frame >= layer.startFrame && frame <= layer.endFrame;
	opacity = inRange ? clamp01(opacity) : 0;
	progress = clamp01(progress);

	return { x, y, scale, rotation, opacity, progress };
}

/** Evaluates an entire composition at `frame`. */
export function evaluateCompositionAtFrame(composition: IMotionComposition, frame: number): IEvaluatedMotionFrame {
	const layers: IEvaluatedMotionLayerResult[] = composition.layers.map(layer => ({
		layer,
		state: evaluateLayerAtFrame(layer, frame, composition.fps),
	}));
	return {
		frame,
		timeSeconds: frame / Math.max(1, composition.fps),
		layers,
	};
}

/** Converts a frame index to seconds. */
export function motionFrameToSeconds(frame: number, fps: number): number {
	return frame / Math.max(1, fps);
}

/** Accepts a frame with fractional component; keeps it clamped within `[0, durationFrames]`. */
export function clampMotionFrame(frame: number, durationFrames: number): number {
	if (!Number.isFinite(frame)) {
		return 0;
	}
	return Math.max(0, Math.min(Math.max(0, durationFrames), frame));
}

//#endregion

//#region Layer builder helpers

interface ITextLayerOptions {
	readonly id: string;
	readonly name: string;
	readonly text: string;
	readonly x: number;
	readonly y: number;
	readonly fontSize: number;
	readonly color?: string;
	readonly fontWeight?: number;
	readonly letterSpacing?: number;
	readonly textAlign?: 'left' | 'center' | 'right';
	readonly startFrame: number;
	readonly endFrame: number;
	readonly opacity?: number;
	readonly scale?: number;
	readonly rotation?: number;
	readonly tracks?: readonly IMotionKeyframeTrack[];
}

function makeTextLayer(options: ITextLayerOptions): IMotionLayer {
	return {
		id: options.id,
		name: options.name,
		type: 'text',
		startFrame: options.startFrame,
		endFrame: options.endFrame,
		x: options.x,
		y: options.y,
		text: options.text,
		fontSize: options.fontSize,
		fontWeight: options.fontWeight ?? 700,
		letterSpacing: options.letterSpacing ?? 0,
		textAlign: options.textAlign ?? 'center',
		color: options.color ?? OCODE_MOTION_PALETTE.white,
		opacity: options.opacity ?? 1,
		scale: options.scale ?? 1,
		rotation: options.rotation ?? 0,
		tracks: options.tracks ?? [],
	};
}

//#endregion

//#region Flagship presets

/** Preset 1 - O Code Launch Reel: animated pixel logo reveal, kinetic typography, scanline sweep, particle burst. */
export function createOCodeLaunchReelComposition(): IMotionComposition {
	return {
		id: OCODE_LAUNCH_REEL_ID,
		name: 'O Code Launch Reel',
		width: 1280,
		height: 720,
		fps: 30,
		durationFrames: 150,
		backgroundColor: OCODE_MOTION_PALETTE.black,
		accentColor: OCODE_MOTION_PALETTE.crimson,
		metadata: {
			author: 'O Code Motion Core',
			description: 'Flagship O Code launch reel with 3D-style pixel logo reveal, kinetic typography, crimson scanline sweep, and particle burst.',
			preset: 'launch-reel',
			zdr: true,
		},
		layers: [
			{
				id: 'launch-bg-ring',
				name: 'Backdrop Ring',
				type: 'shape',
				shape: 'ring',
				startFrame: 0,
				endFrame: 150,
				x: 640,
				y: 318,
				width: 340,
				height: 340,
				strokeWidth: 2,
				color: OCODE_MOTION_PALETTE.borderStrong,
				accentColor: OCODE_MOTION_PALETTE.white,
				tracks: [
					{ property: 'scale', keyframes: [{ frame: 0, value: 0.55, easing: 'easeOutExpo' }, { frame: 42, value: 1.02, easing: 'easeInOutCubic' }, { frame: 150, value: 1.12 }] },
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0.75, easing: 'easeOutCubic' }, { frame: 96, value: 0.55 }, { frame: 150, value: 0.22 }] },
					{ property: 'rotation', keyframes: [{ frame: 0, value: 0, easing: 'linear' }, { frame: 150, value: 32 }] },
				],
			},
			{
				id: 'launch-accent-ring',
				name: 'Crimson Orbit Ring',
				type: 'shape',
				shape: 'ring',
				startFrame: 14,
				endFrame: 150,
				x: 640,
				y: 318,
				width: 410,
				height: 410,
				strokeWidth: 2,
				color: OCODE_MOTION_PALETTE.crimson,
				accentColor: OCODE_MOTION_PALETTE.crimson,
				opacity: 0.6,
				tracks: [
					{ property: 'scale', keyframes: [{ frame: 14, value: 0.78, easing: 'easeOutBack' }, { frame: 54, value: 1.0, easing: 'easeInOutCubic' }, { frame: 150, value: 1.07 }] },
					{ property: 'opacity', keyframes: [{ frame: 14, value: 0, easing: 'easeOutCubic' }, { frame: 26, value: 0.55 }, { frame: 116, value: 0.3 }, { frame: 150, value: 0.12 }] },
					{ property: 'rotation', keyframes: [{ frame: 14, value: 48, easing: 'linear' }, { frame: 150, value: -28 }] },
				],
			},
			{
				id: 'launch-particles',
				name: 'Particle Burst',
				type: 'particles',
				startFrame: 0,
				endFrame: 150,
				x: 640,
				y: 318,
				particleCount: 56,
				seed: 1337,
				color: OCODE_MOTION_PALETTE.white,
				accentColor: OCODE_MOTION_PALETTE.crimson,
				opacity: 0.85,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 20, value: 0.75 }, { frame: 108, value: 0.65 }, { frame: 150, value: 0 }] },
					{ property: 'scale', keyframes: [{ frame: 0, value: 0.7, easing: 'easeOutExpo' }, { frame: 60, value: 1.1, easing: 'easeInOutCubic' }, { frame: 150, value: 1.38 }] },
				],
			},
			{
				id: 'launch-logo',
				name: 'O Code Pixel Logo',
				type: 'ocode-logo',
				startFrame: 0,
				endFrame: 150,
				x: 640,
				y: 300,
				scale: 1,
				color: OCODE_MOTION_PALETTE.white,
				accentColor: OCODE_MOTION_PALETTE.crimson,
				tracks: [
					{ property: 'scale', keyframes: [{ frame: 0, value: 0.42, easing: 'easeOutBack' }, { frame: 26, value: 1.06, easing: 'easeInOutCubic' }, { frame: 44, value: 0.98, easing: 'easeInOutCubic' }, { frame: 70, value: 1.03, easing: 'easeInOutCubic' }, { frame: 112, value: 1.0 }, { frame: 150, value: 1.02 }] },
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 12, value: 1 }] },
					{ property: 'y', keyframes: [{ frame: 0, value: 344, easing: 'easeOutExpo' }, { frame: 36, value: 296, easing: 'easeInOutCubic' }, { frame: 150, value: 288 }] },
					{ property: 'rotation', keyframes: [{ frame: 0, value: -8, easing: 'easeOutBack' }, { frame: 42, value: 0 }, { frame: 150, value: 0 }] },
				],
			},
			{
				id: 'launch-scanline',
				name: 'Crimson Scanline',
				type: 'shape',
				shape: 'line',
				startFrame: 16,
				endFrame: 150,
				x: 300,
				y: 302,
				width: 540,
				height: 3,
				color: OCODE_MOTION_PALETTE.crimson,
				accentColor: OCODE_MOTION_PALETTE.white,
				tracks: [
					{ property: 'x', keyframes: [{ frame: 16, value: 170, easing: 'easeInOutCubic' }, { frame: 68, value: 640, easing: 'easeInOutCubic' }, { frame: 118, value: 1110 }, { frame: 150, value: 1110 }] },
					{ property: 'opacity', keyframes: [{ frame: 16, value: 0, easing: 'easeOutCubic' }, { frame: 28, value: 0.9 }, { frame: 64, value: 0.55 }, { frame: 112, value: 0 }] },
				],
			},
			{
				id: 'launch-title',
				name: 'Title - O Code',
				type: 'text',
				startFrame: 16,
				endFrame: 150,
				x: 640,
				y: 470,
				text: 'O CODE',
				fontSize: 76,
				fontWeight: 800,
				letterSpacing: 12,
				textAlign: 'center',
				color: OCODE_MOTION_PALETTE.white,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 16, value: 0, easing: 'easeOutCubic' }, { frame: 44, value: 1 }] },
					{ property: 'y', keyframes: [{ frame: 16, value: 508, easing: 'easeOutExpo' }, { frame: 54, value: 466, easing: 'easeInOutCubic' }, { frame: 150, value: 462 }] },
					{ property: 'scale', keyframes: [{ frame: 16, value: 0.86, easing: 'easeOutBack' }, { frame: 56, value: 1 }] },
				],
			},
			{
				id: 'launch-subtitle',
				name: 'Subtitle - Local AI',
				type: 'text',
				startFrame: 42,
				endFrame: 150,
				x: 640,
				y: 528,
				text: 'LOCAL AI WORKBENCH  |  ZERO DATA RETENTION',
				fontSize: 20,
				fontWeight: 500,
				letterSpacing: 5,
				textAlign: 'center',
				color: OCODE_MOTION_PALETTE.offWhite,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 42, value: 0, easing: 'easeOutCubic' }, { frame: 72, value: 1 }] },
					{ property: 'y', keyframes: [{ frame: 42, value: 544, easing: 'easeOutExpo' }, { frame: 74, value: 524 }] },
				],
			},
			{
				id: 'launch-rule',
				name: 'Accent Rule',
				type: 'shape',
				shape: 'rect',
				startFrame: 52,
				endFrame: 150,
				x: 640,
				y: 574,
				width: 280,
				height: 2,
				color: OCODE_MOTION_PALETTE.crimson,
				opacity: 0.9,
				tracks: [
					{ property: 'scale', keyframes: [{ frame: 52, value: 0.05, easing: 'easeOutExpo' }, { frame: 86, value: 1 }] },
					{ property: 'opacity', keyframes: [{ frame: 52, value: 0, easing: 'easeOutCubic' }, { frame: 64, value: 0.9 }] },
				],
			},
			{
				id: 'launch-progress',
				name: 'Reel Progress Bar',
				type: 'progress-bar',
				startFrame: 0,
				endFrame: 150,
				x: 640,
				y: 654,
				width: 760,
				height: 4,
				color: OCODE_MOTION_PALETTE.crimson,
				accentColor: OCODE_MOTION_PALETTE.white,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 30, value: 0.85 }, { frame: 140, value: 0.85 }, { frame: 150, value: 0.5 }] },
					{ property: 'progress', keyframes: [{ frame: 0, value: 0, easing: 'linear' }, { frame: 150, value: 1 }] },
				],
			},
			{
				id: 'launch-flash',
				name: 'Intro Flash',
				type: 'shape',
				shape: 'rect',
				startFrame: 0,
				endFrame: 150,
				x: 640,
				y: 360,
				width: 1280,
				height: 720,
				color: OCODE_MOTION_PALETTE.crimson,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0.32, easing: 'easeOutCubic' }, { frame: 5, value: 0.26 }, { frame: 16, value: 0 }] },
				],
			},
		],
	};
}

/** Preset 2 - AI Code Walkthrough: typewriter code reveal inside a dark editor chrome with animated callouts. */
export function createAICodeWalkthroughComposition(): IMotionComposition {
	const codeSample = [
		'// O Code - Local AI, Zero Data Retention',
		"import { OCodeEngines } from '@o-code/engines';",
		'',
		"const studio = await OCodeEngines.open('godot');",
		'const arena = await studio.scaffoldFromPrompt(',
		"  '3D arena with 6 enemies and 8 coins'",
		');',
		'',
		'await studio.writeProject(arena);',
		'await studio.runHeadless({ zdr: true, telemetry: false });',
	].join('\n');

	return {
		id: OCODE_CODE_WALKTHROUGH_ID,
		name: 'AI Code Walkthrough',
		width: 1280,
		height: 720,
		fps: 30,
		durationFrames: 180,
		backgroundColor: OCODE_MOTION_PALETTE.black,
		accentColor: OCODE_MOTION_PALETTE.crimson,
		metadata: {
			author: 'O Code Motion Core',
			description: 'Typewriter animated code walkthrough inside O Code editor chrome with kinetic callout badges.',
			preset: 'code-walkthrough',
			zdr: true,
		},
		layers: [
			{
				id: 'walkthrough-glow',
				name: 'Crimson Ambient Glow',
				type: 'shape',
				shape: 'circle',
				startFrame: 0,
				endFrame: 180,
				x: 1020,
				y: 160,
				width: 560,
				height: 560,
				color: OCODE_MOTION_PALETTE.crimson,
				accentColor: OCODE_MOTION_PALETTE.crimson,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0.12, easing: 'easeInOutCubic' }, { frame: 90, value: 0.2, easing: 'easeInOutCubic' }, { frame: 180, value: 0.1 }] },
					{ property: 'scale', keyframes: [{ frame: 0, value: 0.9, easing: 'easeInOutCubic' }, { frame: 90, value: 1.05, easing: 'easeInOutCubic' }, { frame: 180, value: 0.95 }] },
				],
			},
			{
				id: 'walkthrough-frame',
				name: 'Editor Window',
				type: 'shape',
				shape: 'rect',
				startFrame: 0,
				endFrame: 180,
				x: 640,
				y: 360,
				width: 1080,
				height: 600,
				cornerRadius: 14,
				color: OCODE_MOTION_PALETTE.panel,
				accentColor: OCODE_MOTION_PALETTE.borderStrong,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 20, value: 1 }] },
					{ property: 'scale', keyframes: [{ frame: 0, value: 0.94, easing: 'easeOutExpo' }, { frame: 32, value: 1 }] },
				],
			},
			{
				id: 'walkthrough-header',
				name: 'Window Title Bar',
				type: 'shape',
				shape: 'rect',
				startFrame: 0,
				endFrame: 180,
				x: 640,
				y: 92,
				width: 1080,
				height: 44,
				cornerRadius: 10,
				color: OCODE_MOTION_PALETTE.panelRaised,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 24, value: 1 }] },
					{ property: 'y', keyframes: [{ frame: 0, value: 66, easing: 'easeOutExpo' }, { frame: 32, value: 92 }] },
				],
			},
			{
				id: 'walkthrough-dot-1',
				name: 'Window Dot Crimson',
				type: 'shape',
				shape: 'circle',
				startFrame: 0,
				endFrame: 180,
				x: 128,
				y: 92,
				width: 13,
				height: 13,
				color: OCODE_MOTION_PALETTE.crimson,
				tracks: [{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 24, value: 1 }] }],
			},
			{
				id: 'walkthrough-dot-2',
				name: 'Window Dot White',
				type: 'shape',
				shape: 'circle',
				startFrame: 0,
				endFrame: 180,
				x: 150,
				y: 92,
				width: 13,
				height: 13,
				color: OCODE_MOTION_PALETTE.offWhite,
				opacity: 0.55,
				tracks: [{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 26, value: 0.55 }] }],
			},
			{
				id: 'walkthrough-dot-3',
				name: 'Window Dot Graphite',
				type: 'shape',
				shape: 'circle',
				startFrame: 0,
				endFrame: 180,
				x: 172,
				y: 92,
				width: 13,
				height: 13,
				color: OCODE_MOTION_PALETTE.borderStrong,
				opacity: 0.8,
				tracks: [{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 28, value: 0.8 }] }],
			},
			makeTextLayer({
				id: 'walkthrough-file-title',
				name: 'File Tab Title',
				text: 'engines.ts - O Code Studio',
				x: 248,
				y: 92,
				fontSize: 14,
				fontWeight: 500,
				letterSpacing: 1,
				textAlign: 'left',
				color: OCODE_MOTION_PALETTE.offWhite,
				startFrame: 0,
				endFrame: 180,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 30, value: 0.9 }] },
				],
			}),
			{
				id: 'walkthrough-sidebar',
				name: 'Explorer Sidebar',
				type: 'shape',
				shape: 'rect',
				startFrame: 0,
				endFrame: 180,
				x: 188,
				y: 388,
				width: 176,
				height: 528,
				color: OCODE_MOTION_PALETTE.black,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 26, value: 1 }] },
				],
			},
			{
				id: 'walkthrough-divider',
				name: 'Sidebar Divider',
				type: 'shape',
				shape: 'line',
				startFrame: 0,
				endFrame: 180,
				x: 188,
				y: 388,
				width: 1,
				height: 528,
				color: OCODE_MOTION_PALETTE.border,
				tracks: [{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 26, value: 1 }] }],
			},
			makeTextLayer({
				id: 'walkthrough-sidebar-title',
				name: 'Sidebar Header',
				text: 'EXPLORER',
				x: 188,
				y: 144,
				fontSize: 11,
				fontWeight: 700,
				letterSpacing: 2.5,
				textAlign: 'center',
				color: OCODE_MOTION_PALETTE.offWhite,
				startFrame: 0,
				endFrame: 180,
				tracks: [{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 32, value: 0.7 }] }],
			}),
			makeTextLayer({
				id: 'walkthrough-file-1',
				name: 'File - main.tscn',
				text: 'scenes/main.tscn',
				x: 188,
				y: 190,
				fontSize: 13,
				fontWeight: 500,
				textAlign: 'left',
				color: OCODE_MOTION_PALETTE.white,
				startFrame: 26,
				endFrame: 180,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 26, value: 0, easing: 'easeOutCubic' }, { frame: 42, value: 1 }] },
					{ property: 'x', keyframes: [{ frame: 26, value: 168, easing: 'easeOutExpo' }, { frame: 44, value: 188 }] },
				],
			}),
			makeTextLayer({
				id: 'walkthrough-file-2',
				name: 'File - player.gd',
				text: 'scripts/player.gd',
				x: 188,
				y: 224,
				fontSize: 13,
				fontWeight: 500,
				textAlign: 'left',
				color: OCODE_MOTION_PALETTE.offWhite,
				startFrame: 34,
				endFrame: 180,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 34, value: 0, easing: 'easeOutCubic' }, { frame: 50, value: 0.9 }] },
					{ property: 'x', keyframes: [{ frame: 34, value: 168, easing: 'easeOutExpo' }, { frame: 52, value: 188 }] },
				],
			}),
			makeTextLayer({
				id: 'walkthrough-file-3',
				name: 'File - ai_agent_bridge.gd',
				text: 'ai_agent_bridge.gd',
				x: 188,
				y: 258,
				fontSize: 13,
				fontWeight: 500,
				textAlign: 'left',
				color: OCODE_MOTION_PALETTE.offWhite,
				startFrame: 42,
				endFrame: 180,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 42, value: 0, easing: 'easeOutCubic' }, { frame: 58, value: 0.9 }] },
					{ property: 'x', keyframes: [{ frame: 42, value: 168, easing: 'easeOutExpo' }, { frame: 60, value: 188 }] },
				],
			}),
			makeTextLayer({
				id: 'walkthrough-file-4',
				name: 'File - motion.json',
				text: 'exports/launch.json',
				x: 188,
				y: 292,
				fontSize: 13,
				fontWeight: 500,
				textAlign: 'left',
				color: OCODE_MOTION_PALETTE.crimson,
				startFrame: 50,
				endFrame: 180,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 50, value: 0, easing: 'easeOutCubic' }, { frame: 66, value: 1 }] },
					{ property: 'x', keyframes: [{ frame: 50, value: 168, easing: 'easeOutExpo' }, { frame: 68, value: 188 }] },
				],
			}),
			{
				id: 'walkthrough-code',
				name: 'Typewriter Code Block',
				type: 'code-block',
				startFrame: 26,
				endFrame: 180,
				x: 726,
				y: 388,
				width: 860,
				height: 466,
				code: codeSample,
				language: 'typescript',
				fontSize: 20,
				lineHeight: 30,
				typewriter: true,
				color: OCODE_MOTION_PALETTE.offWhite,
				accentColor: OCODE_MOTION_PALETTE.crimson,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 26, value: 0, easing: 'easeOutCubic' }, { frame: 42, value: 1 }] },
					{ property: 'progress', keyframes: [{ frame: 26, value: 0, easing: 'linear' }, { frame: 124, value: 1 }] },
				],
			},
			{
				id: 'walkthrough-scanline',
				name: 'Editor Scanline',
				type: 'shape',
				shape: 'line',
				startFrame: 30,
				endFrame: 180,
				x: 726,
				y: 210,
				width: 850,
				height: 2,
				color: OCODE_MOTION_PALETTE.crimson,
				opacity: 0.4,
				tracks: [
					{ property: 'y', keyframes: [{ frame: 30, value: 140, easing: 'linear' }, { frame: 140, value: 636 }] },
					{ property: 'opacity', keyframes: [{ frame: 30, value: 0, easing: 'easeOutCubic' }, { frame: 42, value: 0.35 }, { frame: 128, value: 0.25 }, { frame: 150, value: 0 }] },
				],
			},
			{
				id: 'walkthrough-callout-1-bg',
				name: 'Callout 1 Backdrop',
				type: 'shape',
				shape: 'rect',
				startFrame: 78,
				endFrame: 180,
				x: 1030,
				y: 206,
				width: 262,
				height: 52,
				cornerRadius: 8,
				color: OCODE_MOTION_PALETTE.panelRaised,
				accentColor: OCODE_MOTION_PALETTE.borderStrong,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 78, value: 0, easing: 'easeOutCubic' }, { frame: 96, value: 1 }] },
					{ property: 'scale', keyframes: [{ frame: 78, value: 0.84, easing: 'easeOutBack' }, { frame: 102, value: 1 }] },
				],
			},
			makeTextLayer({
				id: 'walkthrough-callout-1-text',
				name: 'Callout 1 - Prompt',
				text: '1. PROMPT -> SCENE',
				x: 1030,
				y: 206,
				fontSize: 15,
				fontWeight: 700,
				letterSpacing: 1.8,
				textAlign: 'center',
				color: OCODE_MOTION_PALETTE.white,
				startFrame: 78,
				endFrame: 180,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 78, value: 0, easing: 'easeOutCubic' }, { frame: 96, value: 1 }] },
					{ property: 'scale', keyframes: [{ frame: 78, value: 0.84, easing: 'easeOutBack' }, { frame: 102, value: 1 }] },
				],
			}),
			{
				id: 'walkthrough-callout-2-bg',
				name: 'Callout 2 Backdrop',
				type: 'shape',
				shape: 'rect',
				startFrame: 110,
				endFrame: 180,
				x: 1030,
				y: 482,
				width: 262,
				height: 52,
				cornerRadius: 8,
				color: OCODE_MOTION_PALETTE.panelRaised,
				accentColor: OCODE_MOTION_PALETTE.borderStrong,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 110, value: 0, easing: 'easeOutCubic' }, { frame: 128, value: 1 }] },
					{ property: 'scale', keyframes: [{ frame: 110, value: 0.84, easing: 'easeOutBack' }, { frame: 134, value: 1 }] },
				],
			},
			makeTextLayer({
				id: 'walkthrough-callout-2-text',
				name: 'Callout 2 - Export',
				text: '2. VERIFY & EXPORT',
				x: 1030,
				y: 482,
				fontSize: 15,
				fontWeight: 700,
				letterSpacing: 1.8,
				textAlign: 'center',
				color: OCODE_MOTION_PALETTE.white,
				startFrame: 110,
				endFrame: 180,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 110, value: 0, easing: 'easeOutCubic' }, { frame: 128, value: 1 }] },
					{ property: 'scale', keyframes: [{ frame: 110, value: 0.84, easing: 'easeOutBack' }, { frame: 134, value: 1 }] },
				],
			}),
			{
				id: 'walkthrough-callout-3-bg',
				name: 'Callout 3 Backdrop',
				type: 'shape',
				shape: 'rect',
				startFrame: 138,
				endFrame: 180,
				x: 1030,
				y: 566,
				width: 262,
				height: 52,
				cornerRadius: 8,
				color: OCODE_MOTION_PALETTE.crimson,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 138, value: 0, easing: 'easeOutCubic' }, { frame: 154, value: 1 }] },
					{ property: 'scale', keyframes: [{ frame: 138, value: 0.84, easing: 'easeOutBack' }, { frame: 160, value: 1 }] },
				],
			},
			makeTextLayer({
				id: 'walkthrough-callout-3-text',
				name: 'Callout 3 - ZDR',
				text: '3. ZERO DATA RETENTION',
				x: 1030,
				y: 566,
				fontSize: 14,
				fontWeight: 800,
				letterSpacing: 1.5,
				textAlign: 'center',
				color: OCODE_MOTION_PALETTE.black,
				startFrame: 138,
				endFrame: 180,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 138, value: 0, easing: 'easeOutCubic' }, { frame: 154, value: 1 }] },
					{ property: 'scale', keyframes: [{ frame: 138, value: 0.84, easing: 'easeOutBack' }, { frame: 160, value: 1 }] },
				],
			}),
			{
				id: 'walkthrough-progress',
				name: 'Walkthrough Progress Bar',
				type: 'progress-bar',
				startFrame: 0,
				endFrame: 180,
				x: 640,
				y: 668,
				width: 1080,
				height: 3,
				color: OCODE_MOTION_PALETTE.crimson,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0.55, easing: 'linear' }, { frame: 170, value: 0.55 }, { frame: 180, value: 0.3 }] },
				],
			},
		],
	};
}

/** Preset 3 - Vertical Shorts Kinetic Promo: 9:16 social motion graphics with spring pop typography. */
export function createVerticalShortsPromoComposition(): IMotionComposition {
	return {
		id: OCODE_VERTICAL_PROMO_ID,
		name: 'Vertical Shorts Kinetic Promo',
		width: 1080,
		height: 1920,
		fps: 30,
		durationFrames: 120,
		backgroundColor: OCODE_MOTION_PALETTE.black,
		accentColor: OCODE_MOTION_PALETTE.crimson,
		metadata: {
			author: 'O Code Motion Core',
			description: 'Vertical 9:16 kinetic promo for Shorts, Reels, and TikTok with spring pop typography and diagonal crimson bars.',
			preset: 'vertical-shorts',
			zdr: true,
		},
		layers: [
			{
				id: 'shorts-bg-ring',
				name: 'Backdrop Orbit Ring',
				type: 'shape',
				shape: 'ring',
				startFrame: 0,
				endFrame: 120,
				x: 540,
				y: 760,
				width: 860,
				height: 860,
				strokeWidth: 3,
				color: OCODE_MOTION_PALETTE.border,
				accentColor: OCODE_MOTION_PALETTE.white,
				tracks: [
					{ property: 'scale', keyframes: [{ frame: 0, value: 0.7, easing: 'easeOutExpo' }, { frame: 40, value: 1, easing: 'easeInOutCubic' }, { frame: 120, value: 1.06 }] },
					{ property: 'rotation', keyframes: [{ frame: 0, value: 0, easing: 'linear' }, { frame: 120, value: 46 }] },
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0.9, easing: 'linear' }, { frame: 120, value: 0.5 }] },
				],
			},
			{
				id: 'shorts-accent-ring',
				name: 'Crimson Orbit Ring',
				type: 'shape',
				shape: 'ring',
				startFrame: 6,
				endFrame: 120,
				x: 540,
				y: 760,
				width: 930,
				height: 930,
				strokeWidth: 4,
				color: OCODE_MOTION_PALETTE.crimson,
				tracks: [
					{ property: 'scale', keyframes: [{ frame: 6, value: 0.6, easing: 'easeOutBack' }, { frame: 46, value: 1 }] },
					{ property: 'opacity', keyframes: [{ frame: 6, value: 0, easing: 'easeOutCubic' }, { frame: 20, value: 0.75 }, { frame: 100, value: 0.35 }, { frame: 120, value: 0.2 }] },
					{ property: 'rotation', keyframes: [{ frame: 6, value: -30, easing: 'linear' }, { frame: 120, value: 25 }] },
				],
			},
			{
				id: 'shorts-particles',
				name: 'Particle Field',
				type: 'particles',
				startFrame: 0,
				endFrame: 120,
				x: 540,
				y: 800,
				particleCount: 64,
				seed: 4242,
				color: OCODE_MOTION_PALETTE.white,
				accentColor: OCODE_MOTION_PALETTE.crimson,
				opacity: 0.85,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0.2, easing: 'easeOutCubic' }, { frame: 24, value: 0.85 }, { frame: 100, value: 0.55 }, { frame: 120, value: 0.2 }] },
					{ property: 'scale', keyframes: [{ frame: 0, value: 0.7, easing: 'linear' }, { frame: 120, value: 1.35 }] },
				],
			},
			{
				id: 'shorts-bar-1',
				name: 'Crimson Diagonal Bar',
				type: 'shape',
				shape: 'rect',
				startFrame: 10,
				endFrame: 120,
				x: -500,
				y: 1570,
				width: 1500,
				height: 92,
				rotation: -8,
				color: OCODE_MOTION_PALETTE.crimson,
				opacity: 0.92,
				tracks: [
					{ property: 'x', keyframes: [{ frame: 10, value: -520, easing: 'easeOutExpo' }, { frame: 46, value: 540 }] },
					{ property: 'opacity', keyframes: [{ frame: 10, value: 0.92, easing: 'linear' }, { frame: 100, value: 0.85 }, { frame: 120, value: 0.6 }] },
				],
			},
			{
				id: 'shorts-bar-2',
				name: 'White Diagonal Bar',
				type: 'shape',
				shape: 'rect',
				startFrame: 16,
				endFrame: 120,
				x: 1600,
				y: 1672,
				width: 1500,
				height: 24,
				rotation: -8,
				color: OCODE_MOTION_PALETTE.white,
				opacity: 0.9,
				tracks: [
					{ property: 'x', keyframes: [{ frame: 16, value: 1620, easing: 'easeOutExpo' }, { frame: 54, value: 540 }] },
					{ property: 'opacity', keyframes: [{ frame: 16, value: 0.9, easing: 'linear' }, { frame: 120, value: 0.6 }] },
				],
			},
			{
				id: 'shorts-logo',
				name: 'O Code Pixel Logo',
				type: 'ocode-logo',
				startFrame: 0,
				endFrame: 120,
				x: 540,
				y: 690,
				color: OCODE_MOTION_PALETTE.white,
				accentColor: OCODE_MOTION_PALETTE.crimson,
				tracks: [
					{ property: 'scale', keyframes: [{ frame: 0, value: 0.4, easing: 'easeOutBack' }, { frame: 34, value: 1.06, easing: 'easeInOutCubic' }, { frame: 60, value: 1, easing: 'easeInOutCubic' }, { frame: 96, value: 1.04, easing: 'easeInOutCubic' }, { frame: 120, value: 1 }] },
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: 12, value: 1 }] },
					{ property: 'y', keyframes: [{ frame: 0, value: 760, easing: 'easeOutExpo' }, { frame: 38, value: 690 }] },
					{ property: 'rotation', keyframes: [{ frame: 0, value: -10, easing: 'easeOutBack' }, { frame: 40, value: 0, easing: 'linear' }, { frame: 120, value: 4 }] },
				],
			},
			makeTextLayer({
				id: 'shorts-title-1',
				name: 'Kinetic Title - O Code',
				text: 'O CODE',
				x: 540,
				y: 1120,
				fontSize: 138,
				fontWeight: 900,
				letterSpacing: 8,
				textAlign: 'center',
				color: OCODE_MOTION_PALETTE.white,
				startFrame: 14,
				endFrame: 120,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 14, value: 0, easing: 'easeOutCubic' }, { frame: 32, value: 1 }] },
					{ property: 'y', keyframes: [{ frame: 14, value: 1210, easing: 'easeOutExpo' }, { frame: 48, value: 1120, easing: 'easeInOutCubic' }, { frame: 120, value: 1114 }] },
					{ property: 'scale', keyframes: [{ frame: 14, value: 0.8, easing: 'easeOutBack' }, { frame: 44, value: 1 }] },
				],
			}),
			makeTextLayer({
				id: 'shorts-title-2',
				name: 'Kinetic Title - Local AI',
				text: 'LOCAL AI',
				x: 540,
				y: 1276,
				fontSize: 104,
				fontWeight: 800,
				letterSpacing: 10,
				textAlign: 'center',
				color: OCODE_MOTION_PALETTE.crimson,
				startFrame: 28,
				endFrame: 120,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 28, value: 0, easing: 'easeOutCubic' }, { frame: 46, value: 1 }] },
					{ property: 'y', keyframes: [{ frame: 28, value: 1340, easing: 'easeOutExpo' }, { frame: 60, value: 1272 }] },
					{ property: 'scale', keyframes: [{ frame: 28, value: 0.84, easing: 'easeOutBack' }, { frame: 58, value: 1 }] },
				],
			}),
			makeTextLayer({
				id: 'shorts-title-3',
				name: 'Kinetic Title - Zero Retention',
				text: 'ZERO RETENTION',
				x: 540,
				y: 1398,
				fontSize: 54,
				fontWeight: 700,
				letterSpacing: 8,
				textAlign: 'center',
				color: OCODE_MOTION_PALETTE.offWhite,
				startFrame: 44,
				endFrame: 120,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 44, value: 0, easing: 'easeOutCubic' }, { frame: 64, value: 1 }] },
					{ property: 'y', keyframes: [{ frame: 44, value: 1448, easing: 'easeOutExpo' }, { frame: 74, value: 1394 }] },
				],
			}),
			{
				id: 'shorts-cta-pill',
				name: 'Call To Action Pill',
				type: 'shape',
				shape: 'rect',
				startFrame: 58,
				endFrame: 120,
				x: 540,
				y: 1500,
				width: 560,
				height: 84,
				cornerRadius: 42,
				color: OCODE_MOTION_PALETTE.crimson,
				tracks: [
					{ property: 'scale', keyframes: [{ frame: 58, value: 0.6, easing: 'easeOutBack' }, { frame: 84, value: 1 }] },
					{ property: 'opacity', keyframes: [{ frame: 58, value: 0, easing: 'easeOutCubic' }, { frame: 70, value: 1 }] },
					{ property: 'rotation', keyframes: [{ frame: 58, value: -3, easing: 'easeOutBack' }, { frame: 86, value: 0 }] },
				],
			},
			makeTextLayer({
				id: 'shorts-cta-text',
				name: 'Call To Action Label',
				text: 'CREATE IN 3D',
				x: 540,
				y: 1500,
				fontSize: 34,
				fontWeight: 800,
				letterSpacing: 4,
				textAlign: 'center',
				color: OCODE_MOTION_PALETTE.black,
				startFrame: 64,
				endFrame: 120,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 64, value: 0, easing: 'easeOutCubic' }, { frame: 76, value: 1 }] },
					{ property: 'scale', keyframes: [{ frame: 64, value: 0.8, easing: 'easeOutBack' }, { frame: 88, value: 1 }] },
				],
			}),
			{
				id: 'shorts-progress',
				name: 'Vertical Progress Bar',
				type: 'progress-bar',
				startFrame: 0,
				endFrame: 120,
				x: 540,
				y: 1852,
				width: 820,
				height: 6,
				color: OCODE_MOTION_PALETTE.crimson,
				tracks: [
					{ property: 'opacity', keyframes: [{ frame: 0, value: 0.85, easing: 'linear' }] },
				],
			},
		],
	};
}

/** Returns fresh copies of all three flagship motion presets. */
export function getMotionPresets(): IMotionComposition[] {
	return [
		createOCodeLaunchReelComposition(),
		createAICodeWalkthroughComposition(),
		createVerticalShortsPromoComposition(),
	];
}

/** Finds a preset by id or case-insensitive name. */
export function getMotionPreset(idOrName: string): IMotionComposition | undefined {
	const needle = (idOrName ?? '').trim().toLowerCase();
	return getMotionPresets().find(preset => preset.id.toLowerCase() === needle || preset.name.toLowerCase() === needle);
}

//#endregion

//#region Serialization

/** Serializes a composition as pretty-printed `.motion.json`. */
export function serializeMotionComposition(composition: IMotionComposition): string {
	return `${JSON.stringify(composition, null, 2)}\n`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateKeyframeTrack(raw: unknown, layerIndex: number): IMotionKeyframeTrack {
	if (!isRecord(raw) || typeof raw['property'] !== 'string' || !Array.isArray(raw['keyframes'])) {
		throw new Error(`Invalid keyframe track in layer ${layerIndex}.`);
	}
	const validProperties: readonly MotionPropertyName[] = ['x', 'y', 'scale', 'rotation', 'opacity', 'progress'];
	if (!validProperties.includes(raw['property'] as MotionPropertyName)) {
		throw new Error(`Unsupported keyframe track property "${raw['property']}" in layer ${layerIndex}.`);
	}
	for (const keyframe of raw['keyframes'] as unknown[]) {
		if (!isRecord(keyframe) || typeof keyframe['frame'] !== 'number' || typeof keyframe['value'] !== 'number') {
			throw new Error(`Invalid keyframe in layer ${layerIndex}.`);
		}
	}
	return raw as unknown as IMotionKeyframeTrack;
}

/** Parses and validates a `.motion.json` composition document. */
export function parseMotionComposition(json: string): IMotionComposition {
	let raw: unknown;
	try {
		raw = JSON.parse(json);
	} catch (error) {
		throw new Error(`Invalid motion JSON: ${error instanceof Error ? error.message : String(error)}`);
	}
	if (!isRecord(raw)) {
		throw new Error('Motion composition must be a JSON object.');
	}
	const { id, name, width, height, fps, durationFrames, backgroundColor, layers } = raw;
	if (
		typeof id !== 'string'
		|| typeof name !== 'string'
		|| typeof width !== 'number' || width <= 0
		|| typeof height !== 'number' || height <= 0
		|| typeof fps !== 'number' || fps <= 0
		|| typeof durationFrames !== 'number' || durationFrames <= 0
		|| typeof backgroundColor !== 'string'
		|| !Array.isArray(layers)
	) {
		throw new Error('Motion composition is missing required fields (id, name, width, height, fps, durationFrames, backgroundColor, layers).');
	}

	const validLayerTypes: readonly MotionLayerType[] = ['text', 'shape', 'ocode-logo', 'code-block', 'particles', 'progress-bar'];
	layers.forEach((layer, index) => {
		if (!isRecord(layer)) {
			throw new Error(`Invalid layer at index ${index}.`);
		}
		if (typeof layer['id'] !== 'string' || typeof layer['name'] !== 'string' || typeof layer['type'] !== 'string') {
			throw new Error(`Layer ${index} is missing id, name, or type.`);
		}
		if (!validLayerTypes.includes(layer['type'] as MotionLayerType)) {
			throw new Error(`Unsupported layer type "${layer['type']}" in layer ${index}.`);
		}
		if (typeof layer['startFrame'] !== 'number' || typeof layer['endFrame'] !== 'number' || typeof layer['x'] !== 'number' || typeof layer['y'] !== 'number') {
			throw new Error(`Layer ${index} is missing numeric startFrame, endFrame, x, or y.`);
		}
		if (layer['tracks'] !== undefined) {
			if (!Array.isArray(layer['tracks'])) {
				throw new Error(`Layer ${index} has invalid tracks.`);
			}
			for (const track of layer['tracks']) {
				validateKeyframeTrack(track, index);
			}
		}
	});

	return raw as unknown as IMotionComposition;
}

//#endregion

//#region Prompt to composition

function slugifyMotion(value: string): string {
	const slug = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
	return slug || 'motion-scene';
}

function titleCasePromptHeadline(text: string): string {
	const clean = text.replace(/["']/g, '').replace(/\s+/g, ' ').trim();
	if (!clean) {
		return 'O Code Motion';
	}
	return clean.length > 46 ? `${clean.slice(0, 43).trim()}...` : clean;
}

function extractMotionHeadline(prompt: string, fallback: string): string {
	const labelled = /(?:title|headline|ba\u015fl\u0131k|metin)\s*[:=]?\s*["']?([^"'\n.,;]{2,44})/i.exec(prompt);
	if (labelled) {
		return titleCasePromptHeadline(labelled[1]);
	}
	const quoted = /["']([^"']{2,44})["']/.exec(prompt);
	if (quoted) {
		return titleCasePromptHeadline(quoted[1]);
	}
	return fallback;
}

/**
 * Deterministically generates a complete declarative `.motion.json`
 * composition from a natural-language prompt. Understands orientation
 * (vertical/square/landscape), fps, duration, title text, and code/launch/promo
 * themes.
 */
export function generateMotionFromPrompt(prompt: string): IMotionComposition {
	const text = typeof prompt === 'string' ? prompt : '';
	const lower = text.toLowerCase();

	const isVertical = /vertical|shorts|reel|tiktok|9:16|dikey/.test(lower);
	const isSquare = !isVertical && /square|1:1|kare/.test(lower);
	const width = isVertical ? 1080 : isSquare ? 1080 : 1280;
	const height = isVertical ? 1920 : isSquare ? 1080 : 720;

	const fpsMatch = /(\d+)\s*fps/.exec(lower);
	const fps = fpsMatch ? Math.max(12, Math.min(60, parseInt(fpsMatch[1], 10) || 30)) : 30;

	const isCodeTheme = /walkthrough|tutorial|typewriter|code reveal|code block|source code|kod|yaz\u0131l\u0131m/.test(lower);
	const isLaunchTheme = /launch|promo|intro|reveal|trailer|tan\u0131t\u0131m|lansman/.test(lower);
	const isPromoTheme = /promo|advert|commercial|reklam|shorts|reel/.test(lower);

	const secondsMatch = /(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds|sn|saniye)\b/.exec(lower);
	const framesMatch = /(\d+)\s*frames?\b/.exec(lower);
	let durationFrames: number;
	if (framesMatch) {
		durationFrames = Math.max(30, Math.min(900, parseInt(framesMatch[1], 10) || 150));
	} else if (secondsMatch) {
		const seconds = parseFloat(secondsMatch[1]);
		durationFrames = Math.max(30, Math.min(900, Math.round((Number.isFinite(seconds) && seconds > 0 ? seconds : 5) * fps)));
	} else {
		durationFrames = isVertical ? 120 : isCodeTheme ? 180 : 150;
	}

	const headline = extractMotionHeadline(text, isCodeTheme ? 'AI Code Walkthrough' : isVertical || isPromoTheme ? 'Create With O Code' : 'O Code Launch');
	const subtitleMatch = /(?:subtitle|alt\s*ba\u015fl\u0131k|alt metin)\s*[:=]\s*["']?([^"'\n]{2,56})/i.exec(text);
	const subtitle = subtitleMatch
		? subtitleMatch[1].trim().toUpperCase()
		: isVertical
			? 'LOCAL AI WORKBENCH  |  ZERO RETENTION'
			: 'LOCAL AI WORKBENCH  |  ZERO DATA RETENTION';

	const cx = width / 2;
	const scaleRef = Math.min(width / 1280, height / 720);
	const logoY = isVertical ? Math.round(height * 0.36) : Math.round(height * 0.42);
	const titleY = isVertical ? Math.round(height * 0.585) : Math.round(height * 0.65);
	const headlineFontSize = isVertical ? 96 : Math.round(64 * Math.min(1, scaleRef + 0.15));
	const subtitleY = isVertical ? Math.round(height * 0.675) : Math.round(height * 0.73);
	const accent = OCODE_MOTION_PALETTE.crimson;
	const progressY = height - (isVertical ? 66 : 66);

	const layers: IMotionLayer[] = [
		{
			id: 'prompt-bg-ring',
			name: 'Backdrop Orbit Ring',
			type: 'shape',
			shape: 'ring',
			startFrame: 0,
			endFrame: durationFrames,
			x: cx,
			y: logoY,
			width: Math.round((isVertical ? 760 : 380) * (isSquare ? 1.15 : 1)),
			height: Math.round((isVertical ? 760 : 380) * (isSquare ? 1.15 : 1)),
			strokeWidth: 2,
			color: OCODE_MOTION_PALETTE.borderStrong,
			accentColor: OCODE_MOTION_PALETTE.white,
			tracks: [
				{ property: 'scale', keyframes: [{ frame: 0, value: 0.6, easing: 'easeOutExpo' }, { frame: Math.round(durationFrames * 0.3), value: 1.02, easing: 'easeInOutCubic' }, { frame: durationFrames, value: 1.1 }] },
				{ property: 'opacity', keyframes: [{ frame: 0, value: 0.7, easing: 'linear' }, { frame: durationFrames, value: 0.25 }] },
				{ property: 'rotation', keyframes: [{ frame: 0, value: 0, easing: 'linear' }, { frame: durationFrames, value: 30 }] },
			],
		},
		{
			id: 'prompt-accent-ring',
			name: 'Crimson Orbit Ring',
			type: 'shape',
			shape: 'ring',
			startFrame: Math.round(durationFrames * 0.08),
			endFrame: durationFrames,
			x: cx,
			y: logoY,
			width: Math.round((isVertical ? 850 : 440) * (isSquare ? 1.15 : 1)),
			height: Math.round((isVertical ? 850 : 440) * (isSquare ? 1.15 : 1)),
			strokeWidth: 3,
			color: accent,
			tracks: [
				{ property: 'scale', keyframes: [{ frame: Math.round(durationFrames * 0.08), value: 0.72, easing: 'easeOutBack' }, { frame: Math.round(durationFrames * 0.34), value: 1 }] },
				{ property: 'opacity', keyframes: [{ frame: Math.round(durationFrames * 0.08), value: 0, easing: 'easeOutCubic' }, { frame: Math.round(durationFrames * 0.18), value: 0.6 }, { frame: durationFrames, value: 0.15 }] },
				{ property: 'rotation', keyframes: [{ frame: Math.round(durationFrames * 0.08), value: 40, easing: 'linear' }, { frame: durationFrames, value: -25 }] },
			],
		},
		{
			id: 'prompt-particles',
			name: 'Particle Field',
			type: 'particles',
			startFrame: 0,
			endFrame: durationFrames,
			x: cx,
			y: logoY,
			particleCount: isVertical ? 64 : 48,
			seed: 2025,
			color: OCODE_MOTION_PALETTE.white,
			accentColor: accent,
			tracks: [
				{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: Math.round(durationFrames * 0.14), value: 0.8 }, { frame: Math.round(durationFrames * 0.75), value: 0.55 }, { frame: durationFrames, value: 0 }] },
				{ property: 'scale', keyframes: [{ frame: 0, value: 0.7, easing: 'easeOutExpo' }, { frame: durationFrames, value: 1.3 }] },
			],
		},
		{
			id: 'prompt-logo',
			name: 'O Code Pixel Logo',
			type: 'ocode-logo',
			startFrame: 0,
			endFrame: durationFrames,
			x: cx,
			y: logoY,
			color: OCODE_MOTION_PALETTE.white,
			accentColor: accent,
			tracks: [
				{ property: 'scale', keyframes: [{ frame: 0, value: 0.42, easing: 'easeOutBack' }, { frame: Math.round(durationFrames * 0.2), value: 1.05, easing: 'easeInOutCubic' }, { frame: Math.round(durationFrames * 0.32), value: 1, easing: 'easeInOutCubic' }, { frame: durationFrames, value: 1.03 }] },
				{ property: 'opacity', keyframes: [{ frame: 0, value: 0, easing: 'easeOutCubic' }, { frame: Math.round(durationFrames * 0.09), value: 1 }] },
				{ property: 'y', keyframes: [{ frame: 0, value: logoY + 70, easing: 'easeOutExpo' }, { frame: Math.round(durationFrames * 0.26), value: logoY }] },
			],
		},
		makeTextLayer({
			id: 'prompt-headline',
			name: 'Kinetic Headline',
			text: headline.toUpperCase(),
			x: cx,
			y: titleY,
			fontSize: headlineFontSize,
			fontWeight: 900,
			letterSpacing: isVertical ? 6 : 8,
			textAlign: 'center',
			color: OCODE_MOTION_PALETTE.white,
			startFrame: Math.round(durationFrames * 0.1),
			endFrame: durationFrames,
			tracks: [
				{ property: 'opacity', keyframes: [{ frame: Math.round(durationFrames * 0.1), value: 0, easing: 'easeOutCubic' }, { frame: Math.round(durationFrames * 0.26), value: 1 }] },
				{ property: 'y', keyframes: [{ frame: Math.round(durationFrames * 0.1), value: titleY + 46, easing: 'easeOutExpo' }, { frame: Math.round(durationFrames * 0.32), value: titleY }] },
				{ property: 'scale', keyframes: [{ frame: Math.round(durationFrames * 0.1), value: 0.82, easing: 'spring', stiffness: 190, damping: 18, mass: 1 }, { frame: Math.round(durationFrames * 0.38), value: 1 }] },
			],
		}),
		makeTextLayer({
			id: 'prompt-subtitle',
			name: 'Subtitle',
			text: subtitle,
			x: cx,
			y: subtitleY,
			fontSize: isVertical ? 30 : 20,
			fontWeight: 500,
			letterSpacing: isVertical ? 4 : 4.5,
			textAlign: 'center',
			color: OCODE_MOTION_PALETTE.offWhite,
			startFrame: Math.round(durationFrames * 0.28),
			endFrame: durationFrames,
			tracks: [
				{ property: 'opacity', keyframes: [{ frame: Math.round(durationFrames * 0.28), value: 0, easing: 'easeOutCubic' }, { frame: Math.round(durationFrames * 0.44), value: 1 }] },
				{ property: 'y', keyframes: [{ frame: Math.round(durationFrames * 0.28), value: subtitleY + 16, easing: 'easeOutExpo' }, { frame: Math.round(durationFrames * 0.46), value: subtitleY }] },
			],
		}),
	];

	if (isCodeTheme) {
		const codeSample = [
			'// O Code - Local AI, Zero Data Retention',
			'const scene = await studio.generate({',
			"  engine: 'godot',",
			"  prompt: '3D arena with 6 enemies',",
			'  headless: true,',
			'});',
			'await studio.exportVideo(scene, "launch.webm");',
		].join('\n');
		layers.push({
			id: 'prompt-code-block',
			name: 'Typewriter Code Block',
			type: 'code-block',
			startFrame: Math.round(durationFrames * 0.22),
			endFrame: durationFrames,
			x: cx,
			y: Math.round(height * 0.86),
			width: Math.round(width * 0.82),
			height: Math.round(height * (isVertical ? 0.2 : 0.28)),
			code: codeSample,
			language: 'typescript',
			fontSize: isVertical ? 21 : 20,
			lineHeight: isVertical ? 32 : 28,
			typewriter: true,
			color: OCODE_MOTION_PALETTE.offWhite,
			accentColor: accent,
			tracks: [
				{ property: 'opacity', keyframes: [{ frame: Math.round(durationFrames * 0.22), value: 0, easing: 'easeOutCubic' }, { frame: Math.round(durationFrames * 0.34), value: 1 }] },
				{ property: 'progress', keyframes: [{ frame: Math.round(durationFrames * 0.22), value: 0, easing: 'linear' }, { frame: Math.round(durationFrames * 0.86), value: 1 }] },
			],
		});
	} else if (isLaunchTheme || isPromoTheme) {
		layers.push({
			id: 'prompt-accent-bar',
			name: 'Crimson Accent Bar',
			type: 'shape',
			shape: 'rect',
			startFrame: Math.round(durationFrames * 0.2),
			endFrame: durationFrames,
			x: cx,
			y: Math.round(height * 0.8),
			width: Math.round(width * 0.42),
			height: 5,
			color: accent,
			tracks: [
				{ property: 'scale', keyframes: [{ frame: Math.round(durationFrames * 0.2), value: 0.05, easing: 'easeOutExpo' }, { frame: Math.round(durationFrames * 0.42), value: 1 }] },
				{ property: 'opacity', keyframes: [{ frame: Math.round(durationFrames * 0.2), value: 0, easing: 'easeOutCubic' }, { frame: Math.round(durationFrames * 0.3), value: 0.95 }] },
			],
		});
	}

	layers.push({
		id: 'prompt-progress',
		name: 'Progress Bar',
		type: 'progress-bar',
		startFrame: 0,
		endFrame: durationFrames,
		x: cx,
		y: progressY,
		width: Math.round(width * 0.72),
		height: 4,
		color: accent,
		accentColor: OCODE_MOTION_PALETTE.white,
		tracks: [
			{ property: 'opacity', keyframes: [{ frame: 0, value: 0.35, easing: 'easeOutCubic' }, { frame: Math.round(durationFrames * 0.2), value: 0.85 }, { frame: durationFrames, value: 0.65 }] },
			{ property: 'progress', keyframes: [{ frame: 0, value: 0, easing: 'linear' }, { frame: durationFrames, value: 1 }] },
		],
	});

	return {
		id: slugifyMotion(`${headline}-${width}x${height}`),
		name: titleCasePromptHeadline(headline),
		width,
		height,
		fps,
		durationFrames,
		backgroundColor: OCODE_MOTION_PALETTE.black,
		accentColor: accent,
		layers,
		metadata: {
			author: 'O Code Motion Core',
			description: text.trim() || 'Generated locally by O Code Motion Video Core.',
			preset: 'prompt',
			zdr: true,
		},
	};
}

//#endregion
