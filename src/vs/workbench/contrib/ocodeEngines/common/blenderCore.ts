/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code - Blender 3D Core (pure TypeScript, zero external dependencies).
 *
 * Implements a real procedural 3D geometry kernel (meshes, transforms, face
 * normals, scene compositor), an extruded voxel O Code 3D logo generator, and
 * real exporters for Wavefront OBJ + MTL, ASCII STL, and executable Blender
 * `bpy` Python scripts. 100% local and deterministic (Zero Data Retention).
 */

import {
	BlenderObjectKind,
	IBlenderCamera,
	IBlenderLight,
	IBlenderMaterial,
	IBlenderMesh,
	IBlenderObjBundle,
	IBlenderObject,
	IBlenderPromptResult,
	IBlenderScene,
	IBlenderTransform,
	Vec3,
} from '../../../../platform/ocode/common/ocodeEnginesTypes.js';

/** O Code logo palette constants (pure black / white / crimson, no blue or purple). */
export const OCODE_LOGO_PALETTE = {
	white: '#FFFFFF',
	offWhite: '#E5E5E5',
	crimson: '#FF0000',
	black: '#000000',
	panel: '#0A0A0A',
	panelRaised: '#111111',
	border: '#1F1F1F',
	borderStrong: '#2A2A2A',
} as const;

/**
 * Pixel grid for the official O Code 3D logo, sampled directly from the
 * official 1024x1024 logo artwork (88x60 cells over the 619x424 logo bounds):
 * a ceramic-white pixel cloud outline with a flat stepped base and a pointed
 * stepped peak, enclosing a surgical-crimson stepped "V" whose vertex extends
 * into a delicate forked twin-leg tail.
 * Legend: `.` empty, `W` white cloud voxel, `R` crimson emblem voxel.
 */
export const OCODE_LOGO_GRID: readonly string[] = [
	'.......................................WWWWWWWWWW.......................................',
	'.......................................WWWWWWWWWW.......................................',
	'.......................................WWWWWWWWWW.......................................',
	'.......................................WWWWWWWWWW.......................................',
	'................................WWWWWWWWWWWWWWWWWWWWWWWW................................',
	'................................WWWWWWWWWWWWWWWWWWWWWWWW................................',
	'................................WWWWWWWWWWWWWWWWWWWWWWWW................................',
	'................................WWWWWWWWWWWWWWWWWWWWWWWW................................',
	'...........................WWWWWWWWW................WWWWWWWWW...........................',
	'...........................WWWWWWWWW................WWWWWWWWW...........................',
	'...........................WWWWWWWWW................WWWWWWWWW...........................',
	'...........................WWWWWWWWW................WWWWWWWWW...........................',
	'.......................WWWWWWWW..........................WWWWWWWW.......................',
	'.......................WWWWWWWW..........................WWWWWWWW.......................',
	'.......................WWWWWWWW..........................WWWWWWWW.......................',
	'.......................WWWWWWWW..........................WWWWWWWW.......................',
	'.......................WWWW..................................WWWW.......................',
	'....................WWWWWWW..................................WWWWWWW....................',
	'....................WWWWWWW..................................WWWWWWW....................',
	'....................WWWWWWW..................................WWWWWWW....................',
	'....................WWWWWWW..................................WWWWWWW....................',
	'....................WWWWW......................................WWWWW....................',
	'....................WWWWW............................RRRRR.....WWWWW....................',
	'....................WWWWW.....RRRRR..................RRRRR.....WWWWW....................',
	'....................WWWWW.....RRRRR..................RRRRR.....WWWWW....................',
	'...........WWWWWWWWWWWWWW.....RRRRR..................RRRRR.....WWWWWWWWWWWWWW...........',
	'...........WWWWWWWWWWWWWW.....RRRRR..................RRRRR.....WWWWWWWWWWWWWW...........',
	'...........WWWWWWWWWWWWWW.....RRRRRRRRR..........RRRRRRRRR.....WWWWWWWWWWWWWW...........',
	'...........WWWWWWWWWWWWWW.....RRRRRRRRR..........RRRRRRRRR.....WWWWWWWWWWWWWW...........',
	'.......WWWWWWWWWWWWWWWWWW.........RRRRR..........RRRRR.........WWWWWWWWWWWWWWWWWW.......',
	'.......WWWWWW.....................RRRRR..........RRRRR.....................WWWWWW.......',
	'.......WWWWWW.....................RRRRR..........RRRRR.....................WWWWWW.......',
	'.......WWWWWW.....................RRRRRRRR....RRRRRRRR.....................WWWWWW.......',
	'...WWWWWWWWWW.....................RRRRRRRRR...RRRRRRRR.....................WWWWWWWWWW...',
	'...WWWWWWW........................RRRRRRRRR...RRRRRRRR........................WWWWWWW...',
	'...WWWWWWW............................RRRRR...RRRR............................WWWWWWW...',
	'...WWWWWWW............................RRRRR...RRRR............................WWWWWWW...',
	'WWWWWWWWWW............................RRRRRRRRRRRR............................WWWWWWWWWW',
	'WWWWWWW...............................RRRRRRRRRRRR...............................WWWWWWW',
	'WWWWWWW...............................RRRRRRRRRRRR...............................WWWWWWW',
	'WWWWWWW..................................RRRRRR..................................WWWWWWW',
	'WWWWWWW..................................RRRRRR...................................WWWWWW',
	'WWWWWWW..................................RRRRRR...................................WWWWWW',
	'WWWWWWW..................................RRRRRR...................................WWWWWW',
	'WWWWWWW....................................RR.....................................WWWWWW',
	'WWWWWWW....................................RR.....................................WWWWWW',
	'WWWWWWW...................................RRRR....................................WWWWWW',
	'WWWWWWW...................................RR.RR..................................WWWWWWW',
	'WWWWWWWWWWW.............................RRR..RRR..............................WWWWWWWWWW',
	'...WWWWWWWW.............................RR....RR..............................WWWWWWW...',
	'....WWWWWWW............................RRR....RRR.............................WWWWWWW...',
	'....WWWWWWW............................RR.......R.............................WWWWWWW...',
	'....WWWWWWWWWWW........................R........R........................WWWWWWWWWWWW...',
	'.......WWWWWWWW..........................................................WWWWWWWW.......',
	'.......WWWWWWWW..........................................................WWWWWWWW.......',
	'.......WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW.......',
	'........WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW.......',
	'...........WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW...........',
	'...........WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW...........',
	'...........WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW...........',
];

export function getOCodeLogoGrid(): readonly string[] {
	return OCODE_LOGO_GRID;
}

/** Axis-aligned bounds of a mesh in local space. */
export interface IMeshBounds {
	readonly min: Vec3;
	readonly max: Vec3;
	readonly center: Vec3;
	readonly size: Vec3;
}

function finiteNumber(value: number, fallback = 0): number {
	return Number.isFinite(value) ? value : fallback;
}

function formatNumber(value: number): string {
	const finite = finiteNumber(value);
	if (Number.isInteger(finite)) {
		return String(finite);
	}
	return String(parseFloat(finite.toFixed(6)));
}

function normalizeVector(vector: Vec3): Vec3 {
	const length = Math.hypot(vector[0], vector[1], vector[2]);
	if (length < 1e-9) {
		return [0, 1, 0];
	}
	return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function cross(a: Vec3, b: Vec3): Vec3 {
	return [
		a[1] * b[2] - a[2] * b[1],
		a[2] * b[0] - a[0] * b[2],
		a[0] * b[1] - a[1] * b[0],
	];
}

function dot(a: Vec3, b: Vec3): number {
	return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function subtract(a: Vec3, b: Vec3): Vec3 {
	return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

/** Computes unit face normals using Newell's method, aligned with the input faces. */
export function computeFaceNormals(vertices: readonly Vec3[], faces: readonly number[][]): Vec3[] {
	return faces.map(face => {
		if (face.length < 3) {
			return [0, 1, 0];
		}
		let nx = 0;
		let ny = 0;
		let nz = 0;
		for (let i = 0; i < face.length; i++) {
			const a = vertices[face[i]];
			const b = vertices[face[(i + 1) % face.length]];
			if (!a || !b) {
				return [0, 1, 0];
			}
			nx += (a[1] - b[1]) * (a[2] + b[2]);
			ny += (a[2] - b[2]) * (a[0] + b[0]);
			nz += (a[0] - b[0]) * (a[1] + b[1]);
		}
		return normalizeVector([nx, ny, nz]);
	});
}

function faceCentroid(vertices: readonly Vec3[], face: readonly number[]): Vec3 {
	let x = 0;
	let y = 0;
	let z = 0;
	for (const index of face) {
		const vertex = vertices[index];
		x += vertex[0];
		y += vertex[1];
		z += vertex[2];
	}
	const count = Math.max(1, face.length);
	return [x / count, y / count, z / count];
}

/** Returns faces re-wound so their normal points away from `referencePoint`. */
function orientFacesOutwardFrom(vertices: readonly Vec3[], faces: number[][], referencePoint: Vec3): number[][] {
	return faces.map(face => {
		const normal = computeFaceNormals(vertices, [face])[0];
		const centroid = faceCentroid(vertices, face);
		const outward = subtract(centroid, referencePoint);
		return dot(normal, outward) < 0 ? [...face].reverse() : face;
	});
}

function makeMesh(vertices: Vec3[], faces: number[][], color: string, faceColors?: string[]): IBlenderMesh {
	const mesh: IBlenderMesh = {
		vertices,
		faces,
		normals: computeFaceNormals(vertices, faces),
		color,
	};
	return faceColors ? { ...mesh, faceColors } : mesh;
}

//#region Procedural mesh generators

/** Creates a centered box mesh. */
export function createCube(size = 1, color: string = OCODE_LOGO_PALETTE.white): IBlenderMesh {
	const half = Math.abs(finiteNumber(size, 1)) / 2 || 0.5;
	const vertices: Vec3[] = [
		[-half, -half, -half],
		[half, -half, -half],
		[half, half, -half],
		[-half, half, -half],
		[-half, -half, half],
		[half, -half, half],
		[half, half, half],
		[-half, half, half],
	];
	const faces: number[][] = [
		[0, 3, 2, 1],
		[4, 5, 6, 7],
		[0, 1, 5, 4],
		[3, 7, 6, 2],
		[0, 4, 7, 3],
		[1, 2, 6, 5],
	];
	return makeMesh(vertices, faces, color);
}

/** Creates a UV sphere centered at the origin. */
export function createUvSphere(radius = 1, segments = 16, rings = 10, color: string = OCODE_LOGO_PALETTE.white): IBlenderMesh {
	const r = Math.max(0.0001, Math.abs(finiteNumber(radius, 1)));
	const seg = Math.max(3, Math.floor(finiteNumber(segments, 16)));
	const ringCount = Math.max(2, Math.floor(finiteNumber(rings, 10)));
	const vertices: Vec3[] = [[0, r, 0]];
	for (let ring = 1; ring < ringCount; ring++) {
		const phi = (ring * Math.PI) / ringCount;
		const ringRadius = r * Math.sin(phi);
		const y = r * Math.cos(phi);
		for (let s = 0; s < seg; s++) {
			const theta = (s * Math.PI * 2) / seg;
			vertices.push([ringRadius * Math.cos(theta), y, ringRadius * Math.sin(theta)]);
		}
	}
	const bottomIndex = vertices.length;
	vertices.push([0, -r, 0]);

	const middle = (ring: number, s: number): number => 1 + (ring - 1) * seg + (((s % seg) + seg) % seg);
	const faces: number[][] = [];
	for (let s = 0; s < seg; s++) {
		faces.push([0, middle(1, s), middle(1, s + 1)]);
	}
	for (let ring = 1; ring < ringCount - 1; ring++) {
		for (let s = 0; s < seg; s++) {
			faces.push([middle(ring, s), middle(ring + 1, s), middle(ring + 1, s + 1), middle(ring, s + 1)]);
		}
	}
	for (let s = 0; s < seg; s++) {
		faces.push([bottomIndex, middle(ringCount - 1, s + 1), middle(ringCount - 1, s)]);
	}
	return makeMesh(vertices, orientFacesOutwardFrom(vertices, faces, [0, 0, 0]), color);
}

/** Creates a cylinder aligned with the Y axis and centered at the origin. */
export function createCylinder(radius = 1, height = 2, segments = 16, color: string = OCODE_LOGO_PALETTE.white): IBlenderMesh {
	const r = Math.max(0.0001, Math.abs(finiteNumber(radius, 1)));
	const h = Math.max(0.0001, Math.abs(finiteNumber(height, 2)));
	const seg = Math.max(3, Math.floor(finiteNumber(segments, 16)));
	const half = h / 2;
	const vertices: Vec3[] = [[0, half, 0], [0, -half, 0]];
	for (let s = 0; s < seg; s++) {
		const theta = (s * Math.PI * 2) / seg;
		vertices.push([r * Math.cos(theta), half, r * Math.sin(theta)]);
	}
	for (let s = 0; s < seg; s++) {
		const theta = (s * Math.PI * 2) / seg;
		vertices.push([r * Math.cos(theta), -half, r * Math.sin(theta)]);
	}
	const topRing = (s: number): number => 2 + (((s % seg) + seg) % seg);
	const bottomRing = (s: number): number => 2 + seg + (((s % seg) + seg) % seg);

	const faces: number[][] = [];
	for (let s = 0; s < seg; s++) {
		faces.push([topRing(s), topRing(s + 1), bottomRing(s + 1), bottomRing(s)]);
		faces.push([0, topRing(s), topRing(s + 1)]);
		faces.push([1, bottomRing(s + 1), bottomRing(s)]);
	}
	return makeMesh(vertices, orientFacesOutwardFrom(vertices, faces, [0, 0, 0]), color);
}

/** Creates a cone with its base at `-height / 2` and apex at `+height / 2`. */
export function createCone(radius = 1, height = 2, segments = 16, color: string = OCODE_LOGO_PALETTE.white): IBlenderMesh {
	const r = Math.max(0.0001, Math.abs(finiteNumber(radius, 1)));
	const h = Math.max(0.0001, Math.abs(finiteNumber(height, 2)));
	const seg = Math.max(3, Math.floor(finiteNumber(segments, 16)));
	const half = h / 2;
	const vertices: Vec3[] = [[0, half, 0], [0, -half, 0]];
	for (let s = 0; s < seg; s++) {
		const theta = (s * Math.PI * 2) / seg;
		vertices.push([r * Math.cos(theta), -half, r * Math.sin(theta)]);
	}
	const baseRing = (s: number): number => 2 + (((s % seg) + seg) % seg);
	const faces: number[][] = [];
	for (let s = 0; s < seg; s++) {
		faces.push([0, baseRing(s), baseRing(s + 1)]);
		faces.push([1, baseRing(s + 1), baseRing(s)]);
	}
	return makeMesh(vertices, orientFacesOutwardFrom(vertices, faces, [0, 0, 0]), color);
}

/** Creates a torus lying on the XZ plane around the Y axis. */
export function createTorus(
	majorRadius = 1,
	minorRadius = 0.35,
	majorSegments = 20,
	minorSegments = 10,
	color: string = OCODE_LOGO_PALETTE.white,
): IBlenderMesh {
	const R = Math.max(0.001, Math.abs(finiteNumber(majorRadius, 1)));
	const r = Math.max(0.0001, Math.abs(finiteNumber(minorRadius, 0.35)));
	const major = Math.max(3, Math.floor(finiteNumber(majorSegments, 20)));
	const minor = Math.max(3, Math.floor(finiteNumber(minorSegments, 10)));
	const vertices: Vec3[] = [];
	for (let i = 0; i < major; i++) {
		const u = (i * Math.PI * 2) / major;
		for (let j = 0; j < minor; j++) {
			const v = (j * Math.PI * 2) / minor;
			const tube = R + r * Math.cos(v);
			vertices.push([tube * Math.cos(u), r * Math.sin(v), tube * Math.sin(u)]);
		}
	}
	const index = (i: number, j: number): number => (((i % major) + major) % major) * minor + (((j % minor) + minor) % minor);
	const faces: number[][] = [];
	for (let i = 0; i < major; i++) {
		for (let j = 0; j < minor; j++) {
			const face = [index(i, j), index(i + 1, j), index(i + 1, j + 1), index(i, j + 1)];
			const uMid = ((i + 0.5) * Math.PI * 2) / major;
			const tubeCenter: Vec3 = [R * Math.cos(uMid), 0, R * Math.sin(uMid)];
			const normal = computeFaceNormals(vertices, [face])[0];
			const centroid = faceCentroid(vertices, face);
			faces.push(dot(normal, subtract(centroid, tubeCenter)) < 0 ? face.reverse() : face);
		}
	}
	return makeMesh(vertices, faces, color);
}

/** Deterministic value noise on a 2D lattice, used for terrain height fields. */
function valueNoise2D(x: number, z: number, seed: number): number {
	const hash = (ix: number, iz: number): number => {
		const value = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453;
		return value - Math.floor(value);
	};
	const ix = Math.floor(x);
	const iz = Math.floor(z);
	const fx = x - ix;
	const fz = z - iz;
	const sx = fx * fx * (3 - 2 * fx);
	const sz = fz * fz * (3 - 2 * fz);
	const n00 = hash(ix, iz);
	const n10 = hash(ix + 1, iz);
	const n01 = hash(ix, iz + 1);
	const n11 = hash(ix + 1, iz + 1);
	const nx0 = n00 + (n10 - n00) * sx;
	const nx1 = n01 + (n11 - n01) * sx;
	return nx0 + (nx1 - nx0) * sz;
}

/** Creates a deterministic procedural terrain height field mesh. */
export function createTerrainGrid(
	width = 6,
	depth = 6,
	resolution = 16,
	amplitude = 0.8,
	seed = 7,
	color: string = OCODE_LOGO_PALETTE.offWhite,
): IBlenderMesh {
	const w = Math.max(0.5, Math.abs(finiteNumber(width, 6)));
	const d = Math.max(0.5, Math.abs(finiteNumber(depth, 6)));
	const res = Math.max(2, Math.min(64, Math.floor(finiteNumber(resolution, 16))));
	const amp = Math.max(0, finiteNumber(amplitude, 0.8));
	const n = res + 1;
	const vertices: Vec3[] = [];
	for (let i = 0; i < n; i++) {
		const x = -w / 2 + (i / res) * w;
		for (let j = 0; j < n; j++) {
			const z = -d / 2 + (j / res) * d;
			const noise = valueNoise2D(x * 1.15, z * 1.15, seed) * 0.72 + valueNoise2D(x * 2.6 + 11.3, z * 2.6 + 7.1, seed + 3) * 0.28;
			const y = (noise - 0.5) * 2 * amp;
			vertices.push([x, y, z]);
		}
	}
	const idx = (i: number, j: number): number => i * n + j;
	const faces: number[][] = [];
	for (let i = 0; i < res; i++) {
		for (let j = 0; j < res; j++) {
			const face = [idx(i, j), idx(i, j + 1), idx(i + 1, j + 1), idx(i + 1, j)];
			faces.push(face);
		}
	}
	const normals = computeFaceNormals(vertices, faces);
	// Ensure terrain normals always face upward.
	const upwardFaces = faces.map((face, index) => {
		if (normals[index][1] < 0) {
			return [...face].reverse();
		}
		return face;
	});
	return makeMesh(vertices, upwardFaces, color);
}

/** Builds an extruded voxel surface mesh from the pixel grid. */
function extrudeVoxelGrid(grid: readonly string[], cellSize: number, depth: number): IBlenderMesh {
	const rows = grid.length;
	const cols = grid.reduce((max, row) => Math.max(max, row.length), 0);
	const cell = (r: number, c: number): string => {
		if (r < 0 || r >= rows || c < 0 || c >= cols) {
			return '.';
		}
		return grid[r][c] ?? '.';
	};
	const colorFor = (ch: string): string => ch === 'R' ? OCODE_LOGO_PALETTE.crimson : OCODE_LOGO_PALETTE.white;

	const vertices: Vec3[] = [];
	const vertexIndex = new Map<string, number>();
	const addVertex = (x: number, y: number, z: number): number => {
		const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
		const existing = vertexIndex.get(key);
		if (existing !== undefined) {
			return existing;
		}
		const index = vertices.length;
		vertices.push([x, y, z]);
		vertexIndex.set(key, index);
		return index;
	};

	const halfD = depth / 2;
	const halfC = cellSize / 2;
	const faces: number[][] = [];
	const faceColors: string[] = [];

	const emitQuad = (points: Vec3[], color: string): void => {
		faces.push(points.map(p => addVertex(p[0], p[1], p[2])));
		faceColors.push(color);
	};

	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const ch = cell(r, c);
			if (ch !== 'W' && ch !== 'R') {
				continue;
			}
			const cx = (c - (cols - 1) / 2) * cellSize;
			const cy = ((rows - 1) / 2 - r) * cellSize;
			const x0 = cx - halfC;
			const x1 = cx + halfC;
			const y0 = cy - halfC;
			const y1 = cy + halfC;
			const z0 = -halfD;
			const z1 = halfD;
			const color = colorFor(ch);

			// +X
			if (cell(r, c + 1) === '.') {
				emitQuad([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], color);
			}
			// -X
			if (cell(r, c - 1) === '.') {
				emitQuad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], color);
			}
			// +Y (top)
			if (cell(r - 1, c) === '.') {
				emitQuad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], color);
			}
			// -Y (bottom)
			if (cell(r + 1, c) === '.') {
				emitQuad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], color);
			}
			// +Z (front)
			emitQuad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], color);
			// -Z (back)
			emitQuad([[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]], color);
		}
	}

	return makeMesh(vertices, faces, OCODE_LOGO_PALETTE.white, faceColors);
}

function extractFacesByColor(mesh: IBlenderMesh, color: string): IBlenderMesh {
	const faces: number[][] = [];
	const indexMap = new Map<number, number>();
	const vertices: Vec3[] = [];
	mesh.faces.forEach((face, faceIndex) => {
		if ((mesh.faceColors?.[faceIndex] ?? mesh.color) !== color) {
			return;
		}
		const remapped = face.map(vertexIndex => {
			const existing = indexMap.get(vertexIndex);
			if (existing !== undefined) {
				return existing;
			}
			const next = vertices.length;
			vertices.push(mesh.vertices[vertexIndex]);
			indexMap.set(vertexIndex, next);
			return next;
		});
		faces.push(remapped);
	});
	return makeMesh(vertices, faces, color);
}

/**
 * Creates the iconic 3D extruded voxel O Code logo: a ceramic-white pixel cloud
 * outline with a pointed stepped peak enclosing a crimson stepped "V" with a
 * forked twin-leg tail. The default 0.1 cell keeps the 88x60 grid at the same
 * ~8.8 x 6.0 x 1.0 unit footprint as previous builds. Returns a single
 * surface-extracted mesh with per-face colors (`faceColors`).
 */
export function createOCode3DLogo(options?: { readonly cellSize?: number; readonly depth?: number }): IBlenderMesh {
	const cellSize = options?.cellSize ?? 0.1;
	const depth = options?.depth ?? 1.0;
	return extrudeVoxelGrid(OCODE_LOGO_GRID, cellSize, depth);
}

/** Creates the O Code 3D logo as two scene objects (white cloud + crimson emblem). */
export function createOCode3DLogoParts(options?: { readonly cellSize?: number; readonly depth?: number }): { readonly cloud: IBlenderMesh; readonly emblem: IBlenderMesh } {
	const full = createOCode3DLogo(options);
	return {
		cloud: extractFacesByColor(full, OCODE_LOGO_PALETTE.white),
		emblem: extractFacesByColor(full, OCODE_LOGO_PALETTE.crimson),
	};
}

//#endregion

//#region Mesh transforms and bounds

function rotatePointXYZ(point: Vec3, degrees: Vec3): Vec3 {
	const rx = (finiteNumber(degrees[0]) * Math.PI) / 180;
	const ry = (finiteNumber(degrees[1]) * Math.PI) / 180;
	const rz = (finiteNumber(degrees[2]) * Math.PI) / 180;
	const [x, y, z] = point;

	const cx = Math.cos(rx);
	const sx = Math.sin(rx);
	const y1 = y * cx - z * sx;
	const z1 = y * sx + z * cx;

	const cy = Math.cos(ry);
	const sy = Math.sin(ry);
	const x2 = x * cy + z1 * sy;
	const z2 = -x * sy + z1 * cy;

	const cz = Math.cos(rz);
	const sz = Math.sin(rz);
	const x3 = x2 * cz - y1 * sz;
	const y3 = x2 * sz + y1 * cz;
	return [x3, y3, z2];
}

export function translateMesh(mesh: IBlenderMesh, offset: Vec3): IBlenderMesh {
	return {
		...mesh,
		vertices: mesh.vertices.map(vertex => [vertex[0] + offset[0], vertex[1] + offset[1], vertex[2] + offset[2]] as Vec3),
	};
}

export function rotateMeshXYZ(mesh: IBlenderMesh, degrees: Vec3): IBlenderMesh {
	const vertices = mesh.vertices.map(vertex => rotatePointXYZ(vertex, degrees));
	return {
		...mesh,
		vertices,
		normals: computeFaceNormals(vertices, mesh.faces),
	};
}

export function scaleMesh(mesh: IBlenderMesh, factor: Vec3): IBlenderMesh {
	const determinant = factor[0] * factor[1] * factor[2];
	const vertices = mesh.vertices.map(vertex => [vertex[0] * factor[0], vertex[1] * factor[1], vertex[2] * factor[2]] as Vec3);
	const faces = determinant < 0 ? mesh.faces.map(face => [...face].reverse()) : mesh.faces;
	const faceColors = determinant < 0 && mesh.faceColors ? [...mesh.faceColors].reverse() : mesh.faceColors;
	const next: IBlenderMesh = {
		...mesh,
		vertices,
		faces,
		normals: computeFaceNormals(vertices, faces),
	};
	return faceColors ? { ...next, faceColors } : next;
}

/** Applies scale, Euler XYZ rotation (degrees), and translation to a mesh. */
export function transformMesh(mesh: IBlenderMesh, transform: IBlenderTransform): IBlenderMesh {
	const scaled = scaleMesh(mesh, transform.scale);
	const rotatedVertices = scaled.vertices.map(vertex => rotatePointXYZ(vertex, transform.rotation));
	const vertices = rotatedVertices.map(vertex => [vertex[0] + transform.position[0], vertex[1] + transform.position[1], vertex[2] + transform.position[2]] as Vec3);
	return {
		...scaled,
		vertices,
		normals: computeFaceNormals(vertices, scaled.faces),
	};
}

/** Transforms a single point by scale, rotation (degrees), then translation. */
export function transformPoint(point: Vec3, transform: IBlenderTransform): Vec3 {
	const scaled: Vec3 = [point[0] * transform.scale[0], point[1] * transform.scale[1], point[2] * transform.scale[2]];
	const rotated = rotatePointXYZ(scaled, transform.rotation);
	return [rotated[0] + transform.position[0], rotated[1] + transform.position[1], rotated[2] + transform.position[2]];
}

export function computeMeshBounds(mesh: IBlenderMesh): IMeshBounds {
	if (mesh.vertices.length === 0) {
		return { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0], size: [0, 0, 0] };
	}
	let minX = Infinity, minY = Infinity, minZ = Infinity;
	let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
	for (const vertex of mesh.vertices) {
		minX = Math.min(minX, vertex[0]);
		minY = Math.min(minY, vertex[1]);
		minZ = Math.min(minZ, vertex[2]);
		maxX = Math.max(maxX, vertex[0]);
		maxY = Math.max(maxY, vertex[1]);
		maxZ = Math.max(maxZ, vertex[2]);
	}
	return {
		min: [minX, minY, minZ],
		max: [maxX, maxY, maxZ],
		center: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2],
		size: [maxX - minX, maxY - minY, maxZ - minZ],
	};
}

//#endregion

//#region Scene composition

export function createDefaultBlenderMaterials(): IBlenderMaterial[] {
	return [
		{ name: 'ocode_white', baseColor: OCODE_LOGO_PALETTE.white, metallic: 0.1, roughness: 0.35 },
		{ name: 'ocode_crimson', baseColor: OCODE_LOGO_PALETTE.crimson, metallic: 0.05, roughness: 0.3, emission: OCODE_LOGO_PALETTE.crimson, emissionStrength: 1.4 },
		{ name: 'ocode_charcoal', baseColor: OCODE_LOGO_PALETTE.panelRaised, metallic: 0.15, roughness: 0.78 },
		{ name: 'ocode_graphite', baseColor: OCODE_LOGO_PALETTE.borderStrong, metallic: 0.2, roughness: 0.62 },
		{ name: 'ocode_steel', baseColor: OCODE_LOGO_PALETTE.offWhite, metallic: 0.35, roughness: 0.4 },
	];
}

export function createDefaultBlenderCamera(): IBlenderCamera {
	return {
		position: [7.5, 4.8, 11.5],
		target: [0, 0, 0],
		fov: 40,
	};
}

export function createDefaultBlenderLights(): IBlenderLight[] {
	return [
		{
			id: 'light_key',
			name: 'O Code Key Sun',
			type: 'sun',
			position: [6, 9, 7],
			rotation: [-0.85, -0.55, 0],
			color: OCODE_LOGO_PALETTE.white,
			energy: 3.2,
		},
		{
			id: 'light_crimson_fill',
			name: 'O Code Crimson Fill',
			type: 'point',
			position: [-5.5, 3.2, 4.5],
			rotation: [0, 0, 0],
			color: OCODE_LOGO_PALETTE.crimson,
			energy: 260,
		},
		{
			id: 'light_rim',
			name: 'O Code Rim Light',
			type: 'point',
			position: [4.5, 2.4, -6],
			rotation: [0, 0, 0],
			color: OCODE_LOGO_PALETTE.white,
			energy: 180,
		},
	];
}

/** Creates an empty O Code scene with default materials, camera, and lights. */
export function createBlenderScene(name = 'O Code Scene'): IBlenderScene {
	return {
		name,
		objects: [],
		materials: createDefaultBlenderMaterials(),
		camera: createDefaultBlenderCamera(),
		lights: createDefaultBlenderLights(),
		unitScale: 1,
		render: { width: 1280, height: 720, samples: 32 },
	};
}

export function createBlenderTransform(position: Vec3 = [0, 0, 0], rotation: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]): IBlenderTransform {
	return { position, rotation, scale };
}

function createSceneObject(
	id: string,
	name: string,
	kind: BlenderObjectKind,
	mesh: IBlenderMesh,
	position: Vec3 = [0, 0, 0],
	materialId?: string,
	rotation: Vec3 = [0, 0, 0],
	scale: Vec3 = [1, 1, 1],
): IBlenderObject {
	return {
		id,
		name,
		kind,
		mesh,
		transform: createBlenderTransform(position, rotation, scale),
		materialId,
		visible: true,
	};
}

/** Creates the flagship pre-loaded O Code 3D Logo scene (white pixel cloud + crimson V emblem). */
export function createOCodeLogoScene(): IBlenderScene {
	const base = createBlenderScene('O Code 3D Logo');
	const parts = createOCode3DLogoParts();
	return {
		...base,
		objects: [
			createSceneObject('obj_ocode_cloud', 'O Code Cloud', 'ocode-logo', parts.cloud, [0, 3.35, 0], 'ocode_white'),
			createSceneObject('obj_ocode_emblem', 'O Code V Emblem', 'ocode-logo', parts.emblem, [0, 3.35, 0], 'ocode_crimson'),
		],
		camera: { position: [4.55, 6.15, 10.75], target: [0, 3.35, 0], fov: 40 },
	};
}

function meshForPrimitive(kind: BlenderObjectKind): IBlenderMesh {
	switch (kind) {
		case 'sphere':
			return createUvSphere(1, 20, 12);
		case 'cylinder':
			return createCylinder(0.75, 1.8, 20);
		case 'torus':
			return createTorus(1, 0.34, 24, 12);
		case 'cone':
			return createCone(0.85, 1.8, 20);
		case 'terrain':
			return createTerrainGrid(6, 6, 20, 0.9, 7);
		case 'ocode-logo':
			return createOCode3DLogo();
		case 'cube':
		default:
			return createCube(1.4);
	}
}

function primitiveLabel(kind: BlenderObjectKind): string {
	switch (kind) {
		case 'sphere': return 'Sphere';
		case 'cylinder': return 'Cylinder';
		case 'torus': return 'Torus';
		case 'cone': return 'Cone';
		case 'terrain': return 'Terrain';
		case 'ocode-logo': return 'O Code 3D Logo';
		case 'cube': return 'Cube';
		default: return 'Object';
	}
}

function nextObjectId(scene: IBlenderScene, prefix: string): string {
	const existing = new Set(scene.objects.map(object => object.id));
	let counter = 1;
	while (existing.has(`${prefix}_${counter}`)) {
		counter++;
	}
	return `${prefix}_${counter}`;
}

function nextObjectName(scene: IBlenderScene, baseName: string): string {
	const existing = new Set(scene.objects.map(object => object.name));
	if (!existing.has(baseName)) {
		return baseName;
	}
	let counter = 2;
	while (existing.has(`${baseName} ${counter}`)) {
		counter++;
	}
	return `${baseName} ${counter}`;
}

/** Returns a new scene with an additional procedural primitive object. */
export function addPrimitiveToScene(scene: IBlenderScene, kind: BlenderObjectKind, position?: Vec3): IBlenderScene {
	const slot = scene.objects.length;
	const autoPosition: Vec3 = position ?? [
		((slot % 3) - 1) * 2.4,
		kind === 'terrain' ? 0 : kind === 'ocode-logo' ? 3.35 : 0.95,
		Math.floor(slot / 3) * 2.4 - 1.2,
	];

	if (kind === 'ocode-logo') {
		const parts = createOCode3DLogoParts();
		const cloud: IBlenderObject = createSceneObject(
			nextObjectId(scene, 'obj_ocode_cloud'),
			nextObjectName(scene, 'O Code Cloud'),
			'ocode-logo',
			parts.cloud,
			autoPosition,
			'ocode_white',
		);
		const emblem: IBlenderObject = createSceneObject(
			nextObjectId(scene, 'obj_ocode_emblem'),
			nextObjectName(scene, 'O Code V Emblem'),
			'ocode-logo',
			parts.emblem,
			autoPosition,
			'ocode_crimson',
		);
		return { ...scene, objects: [...scene.objects, cloud, emblem] };
	}

	const mesh = meshForPrimitive(kind);
	const materialId = kind === 'terrain'
		? 'ocode_graphite'
		: kind === 'torus'
			? 'ocode_crimson'
			: kind === 'sphere'
				? 'ocode_white'
				: 'ocode_steel';
	const object = createSceneObject(
		nextObjectId(scene, `obj_${kind}`),
		nextObjectName(scene, primitiveLabel(kind)),
		kind,
		mesh,
		autoPosition,
		materialId,
	);
	return { ...scene, objects: [...scene.objects, object] };
}

export function removeBlenderObject(scene: IBlenderScene, objectId: string): IBlenderScene {
	return { ...scene, objects: scene.objects.filter(object => object.id !== objectId) };
}

export function updateBlenderObjectTransform(scene: IBlenderScene, objectId: string, transform: IBlenderTransform): IBlenderScene {
	return {
		...scene,
		objects: scene.objects.map(object => object.id === objectId ? { ...object, transform } : object),
	};
}

export function updateBlenderObjectMaterial(scene: IBlenderScene, objectId: string, materialId: string): IBlenderScene {
	return {
		...scene,
		objects: scene.objects.map(object => object.id === objectId ? { ...object, materialId } : object),
	};
}

export function duplicateBlenderObject(scene: IBlenderScene, objectId: string): IBlenderScene {
	const source = scene.objects.find(object => object.id === objectId);
	if (!source) {
		return scene;
	}
	const clone: IBlenderObject = {
		...source,
		id: nextObjectId(scene, `obj_${source.kind}`),
		name: nextObjectName(scene, `${source.name} Copy`),
		transform: {
			...source.transform,
			position: [source.transform.position[0] + 0.8, source.transform.position[1], source.transform.position[2] + 0.8],
		},
	};
	return { ...scene, objects: [...scene.objects, clone] };
}

//#endregion

//#region Exporters (OBJ + MTL, STL, Blender Python)

function normalizeHexColor(color: string | undefined, fallback = OCODE_LOGO_PALETTE.white): string {
	if (!color) {
		return fallback;
	}
	const trimmed = color.trim();
	const short = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
	if (short) {
		const [r, g, b] = short[1];
		return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
	}
	const full = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
	if (full) {
		return `#${full[1].toUpperCase()}`;
	}
	return fallback;
}

export function hexToRgb(color: string): [number, number, number] {
	const hex = normalizeHexColor(color).slice(1);
	return [
		parseInt(hex.slice(0, 2), 16) / 255,
		parseInt(hex.slice(2, 4), 16) / 255,
		parseInt(hex.slice(4, 6), 16) / 255,
	];
}

function slugify(name: string, fallback = 'ocode_scene'): string {
	const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
	return slug || fallback;
}

/** Returns the file-safe base name (`o_code_3d_logo`) used for OBJ, MTL, STL, and Python exports. */
export function getBlenderSceneBaseName(scene: IBlenderScene): string {
	return slugify(scene.name);
}

/** Collects all scene materials plus implicit materials for face-colored meshes. */
function collectSceneMaterials(scene: IBlenderScene): IBlenderMaterial[] {
	const materials = scene.materials.map(material => ({ ...material, baseColor: normalizeHexColor(material.baseColor) }));
	const byColor = new Map<string, string>();
	for (const material of materials) {
		byColor.set(material.baseColor.toUpperCase(), material.name);
	}
	const ensureColorMaterial = (color: string): string => {
		const normalized = normalizeHexColor(color);
		const existing = byColor.get(normalized);
		if (existing) {
			return existing;
		}
		const name = `mat_${normalized.slice(1).toLowerCase()}`;
		const crimson = normalized === OCODE_LOGO_PALETTE.crimson;
		materials.push({
			name,
			baseColor: normalized,
			metallic: 0.05,
			roughness: crimson ? 0.3 : 0.45,
			emission: crimson ? normalized : undefined,
			emissionStrength: crimson ? 1.2 : 0,
		});
		byColor.set(normalized, name);
		return name;
	};
	for (const object of scene.objects) {
		if (object.mesh.faceColors) {
			for (const color of object.mesh.faceColors) {
				ensureColorMaterial(color);
			}
		}
		if (!object.materialId && !object.mesh.faceColors) {
			ensureColorMaterial(object.mesh.color ?? OCODE_LOGO_PALETTE.white);
		}
	}
	if (materials.length === 0) {
		materials.push({ name: 'ocode_white', baseColor: OCODE_LOGO_PALETTE.white, metallic: 0.1, roughness: 0.4 });
	}
	return materials;
}

function resolveFaceMaterialName(scene: IBlenderScene, object: IBlenderObject, faceIndex: number, materials: readonly IBlenderMaterial[]): string {
	const colorMaterial = (color: string): string => {
		const normalized = normalizeHexColor(color);
		return materials.find(material => normalizeHexColor(material.baseColor) === normalized)?.name ?? `mat_${normalized.slice(1).toLowerCase()}`;
	};
	const faceColor = object.mesh.faceColors?.[faceIndex];
	if (faceColor) {
		return colorMaterial(faceColor);
	}
	if (object.materialId) {
		return object.materialId;
	}
	return colorMaterial(object.mesh.color ?? OCODE_LOGO_PALETTE.white);
}

function formatObjNumber(value: number): string {
	return formatNumber(value);
}

/** Exports scene materials as a Wavefront MTL file. */
export function exportSceneToMtl(scene: IBlenderScene): string {
	const materials = collectSceneMaterials(scene);
	const lines: string[] = ['# O Code 3D Core - Material Library', `# Scene: ${scene.name}`, ''];
	for (const material of materials) {
		const [r, g, b] = hexToRgb(material.baseColor);
		const [er, eg, eb] = material.emission ? hexToRgb(material.emission) : [0, 0, 0];
		const roughness = Math.max(0, Math.min(1, material.roughness));
		const specular = 1 - roughness * 0.7;
		lines.push(`newmtl ${material.name}`);
		lines.push(`Ka ${formatObjNumber(r * 0.25)} ${formatObjNumber(g * 0.25)} ${formatObjNumber(b * 0.25)}`);
		lines.push(`Kd ${formatObjNumber(r)} ${formatObjNumber(g)} ${formatObjNumber(b)}`);
		lines.push(`Ks ${formatObjNumber(specular)} ${formatObjNumber(specular)} ${formatObjNumber(specular)}`);
		lines.push(`Ns ${formatObjNumber(Math.max(1, (1 - roughness) * 250))}`);
		lines.push(`Pm ${formatObjNumber(material.metallic)}`);
		lines.push(`Pr ${formatObjNumber(roughness)}`);
		lines.push(`d ${formatObjNumber(material.opacity ?? 1)}`);
		lines.push(`illum 2`);
		if (material.emission && (material.emissionStrength ?? 0) > 0) {
			lines.push(`Ke ${formatObjNumber(er)} ${formatObjNumber(eg)} ${formatObjNumber(eb)}`);
		}
		lines.push('');
	}
	return `${lines.join('\n')}\n`;
}

/** Exports the scene as a Wavefront OBJ file (referencing the matching `.mtl` file). */
export function exportSceneToObj(scene: IBlenderScene, mtlFileName?: string): string {
	const materials = collectSceneMaterials(scene);
	const baseName = slugify(scene.name);
	const mtlName = mtlFileName ?? `${baseName}.mtl`;
	const lines: string[] = [
		'# O Code 3D Core - Wavefront OBJ Export',
		`# Scene: ${scene.name}`,
		'# 100% local generation, Zero Data Retention.',
		`mtllib ${mtlName}`,
		'',
	];

	let vertexCounter = 0;
	let normalCounter = 0;

	for (const object of scene.objects) {
		if (object.visible === false || object.mesh.faces.length === 0) {
			continue;
		}
		const worldMesh = transformMesh(object.mesh, object.transform);
		const objectName = object.name.replace(/\s+/g, '_') || object.id;
		lines.push(`o ${objectName}`);

		for (const vertex of worldMesh.vertices) {
			lines.push(`v ${formatObjNumber(vertex[0])} ${formatObjNumber(vertex[1])} ${formatObjNumber(vertex[2])}`);
		}

		let currentMaterial = '';
		for (let faceIndex = 0; faceIndex < worldMesh.faces.length; faceIndex++) {
			const face = worldMesh.faces[faceIndex];
			const normals = worldMesh.normals[faceIndex] ?? [0, 1, 0];
			const materialName = resolveFaceMaterialName(scene, object, faceIndex, materials);
			if (materialName !== currentMaterial) {
				lines.push(`usemtl ${materialName}`);
				lines.push('s off');
				currentMaterial = materialName;
			}
			normalCounter++;
			lines.push(`vn ${formatObjNumber(normals[0])} ${formatObjNumber(normals[1])} ${formatObjNumber(normals[2])}`);
			const refs = face.map(index => `${vertexCounter + index + 1}//${normalCounter}`);
			lines.push(`f ${refs.join(' ')}`);
		}
		vertexCounter += worldMesh.vertices.length;
		lines.push('');
	}

	return `${lines.join('\n')}\n`;
}

/** Exports the scene as a valid Wavefront OBJ + MTL bundle. */
export function exportSceneObjBundle(scene: IBlenderScene): IBlenderObjBundle {
	const baseName = slugify(scene.name);
	const objFileName = `${baseName}.obj`;
	const mtlFileName = `${baseName}.mtl`;
	return {
		obj: exportSceneToObj(scene, mtlFileName),
		mtl: exportSceneToMtl(scene),
		objFileName,
		mtlFileName,
	};
}

function formatStlNumber(value: number): string {
	return finiteNumber(value).toFixed(5);
}

/** Exports the scene as ASCII STL (triangulated, transformed to world space). */
export function exportSceneToStl(scene: IBlenderScene): string {
	const solidName = slugify(scene.name, 'ocode_scene');
	const lines: string[] = [`solid ${solidName}`];
	for (const object of scene.objects) {
		if (object.visible === false || object.mesh.faces.length === 0) {
			continue;
		}
		const worldMesh = transformMesh(object.mesh, object.transform);
		for (const face of worldMesh.faces) {
			if (face.length < 3) {
				continue;
			}
			for (let i = 1; i < face.length - 1; i++) {
				const a = worldMesh.vertices[face[0]];
				const b = worldMesh.vertices[face[i]];
				const c = worldMesh.vertices[face[i + 1]];
				const normal = normalizeVector(cross(subtract(b, a), subtract(c, a)));
				lines.push(`  facet normal ${formatStlNumber(normal[0])} ${formatStlNumber(normal[1])} ${formatStlNumber(normal[2])}`);
				lines.push('    outer loop');
				lines.push(`      vertex ${formatStlNumber(a[0])} ${formatStlNumber(a[1])} ${formatStlNumber(a[2])}`);
				lines.push(`      vertex ${formatStlNumber(b[0])} ${formatStlNumber(b[1])} ${formatStlNumber(b[2])}`);
				lines.push(`      vertex ${formatStlNumber(c[0])} ${formatStlNumber(c[1])} ${formatStlNumber(c[2])}`);
				lines.push('    endloop');
				lines.push('  endfacet');
			}
		}
	}
	lines.push(`endsolid ${solidName}`);
	return `${lines.join('\n')}\n`;
}

function pyString(value: string): string {
	return JSON.stringify(value);
}

function pyTuple(values: readonly number[]): string {
	return `(${values.map(value => formatNumber(value)).join(', ')})`;
}

/**
 * Exports the scene as a complete, executable Blender `bpy` Python script.
 * Running `blender --background --python scene.py` rebuilds every object,
 * material, camera, and light, then renders a PNG next to the script using
 * Cycles/EEVEE. The script is 100% local and makes zero network requests.
 */
export function exportSceneToBlenderPython(scene: IBlenderScene): string {
	const materials = collectSceneMaterials(scene);
	const renderWidth = Math.max(64, Math.round(scene.render?.width ?? 1280));
	const renderHeight = Math.max(64, Math.round(scene.render?.height ?? 720));
	const samples = Math.max(1, Math.round(scene.render?.samples ?? 32));

	const lines: string[] = [
		'# O Code 3D Core - Generated Blender Python Script (bpy)',
		`# Scene: ${scene.name.replace(/\r?\n/g, ' ')}`,
		'# Run locally: blender --background --python <this_file>.py',
		'# 100% local generation with Zero Data Retention. No network access.',
		'',
		'import bpy',
		'import math',
		'import os',
		'from mathutils import Vector',
		'',
		'RENDER_OUTPUT = True',
		'OUTPUT_PATH = os.path.splitext(os.path.abspath(__file__))[0] + "_render.png" if "__file__" in globals() else "ocode_render.png"',
		'',
		'def clear_scene():',
		'    bpy.ops.object.select_all(action="SELECT")',
		'    bpy.ops.object.delete(use_global=False)',
		'    for datablock in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):',
		'        for item in list(datablock):',
		'            if item.users == 0:',
		'                datablock.remove(item)',
		'',
		'def make_material(name, base_color, metallic=0.0, roughness=0.5, emission=None, emission_strength=0.0, opacity=1.0):',
		'    mat = bpy.data.materials.new(name=name)',
		'    mat.use_nodes = True',
		'    bsdf = mat.node_tree.nodes.get("Principled BSDF")',
		'    if bsdf:',
		'        bsdf.inputs["Base Color"].default_value = (base_color[0], base_color[1], base_color[2], opacity)',
		'        bsdf.inputs["Metallic"].default_value = metallic',
		'        bsdf.inputs["Roughness"].default_value = roughness',
		'        if emission is not None and emission_strength > 0.0:',
		'            for key in ("Emission Color", "Emission"):',
		'                if key in bsdf.inputs:',
		'                    bsdf.inputs[key].default_value = (emission[0], emission[1], emission[2], 1.0)',
		'                    break',
		'            if "Emission Strength" in bsdf.inputs:',
		'                bsdf.inputs["Emission Strength"].default_value = emission_strength',
		'        if opacity < 1.0:',
		'            try:',
		'                mat.blend_method = "BLEND"',
		'            except Exception:',
		'                pass',
		'    mat.diffuse_color = (base_color[0], base_color[1], base_color[2], opacity)',
		'    return mat',
		'',
		'def add_mesh_object(name, vertices, faces, location=(0, 0, 0), rotation=(0, 0, 0), scale=(1, 1, 1), material=None):',
		'    mesh = bpy.data.meshes.new(name + "_Mesh")',
		'    mesh.from_pydata(vertices, [], faces)',
		'    mesh.update()',
		'    mesh.validate()',
		'    obj = bpy.data.objects.new(name, mesh)',
		'    bpy.context.collection.objects.link(obj)',
		'    obj.location = location',
		'    obj.rotation_euler = (math.radians(rotation[0]), math.radians(rotation[1]), math.radians(rotation[2]))',
		'    obj.scale = scale',
		'    if material is not None:',
		'        obj.data.materials.append(material)',
		'    return obj',
		'',
		'def assign_face_materials(obj, face_material_names, materials):',
		'    unique = []',
		'    for name in face_material_names:',
		'        if name in materials and name not in unique:',
		'            unique.append(name)',
		'    for name in unique:',
		'        obj.data.materials.append(materials[name])',
		'    index_map = {name: index for index, name in enumerate(unique)}',
		'    for poly, name in zip(obj.data.polygons, face_material_names):',
		'        poly.material_index = index_map.get(name, 0)',
		'',
	];

	// Camera & lens
	const cameraPosition = scene.camera.position.map(value => finiteNumber(value)) as Vec3;
	const cameraTarget = scene.camera.target.map(value => finiteNumber(value)) as Vec3;

	lines.push('def main():');
	lines.push('    clear_scene()');
	lines.push('    scene = bpy.context.scene');
	lines.push(`    scene.render.resolution_x = ${renderWidth}`);
	lines.push(`    scene.render.resolution_y = ${renderHeight}`);
	lines.push('    scene.render.resolution_percentage = 100');
	lines.push('    scene.render.image_settings.file_format = "PNG"');
	lines.push('    scene.render.filepath = OUTPUT_PATH');
	lines.push('    try:');
	lines.push('        scene.render.engine = "CYCLES"');
	lines.push(`        scene.cycles.samples = ${samples}`);
	lines.push('    except Exception:');
	lines.push('        pass');
	lines.push('    world = scene.world or bpy.data.worlds.new("OCodeWorld")');
	lines.push('    scene.world = world');
	lines.push('    world.use_nodes = True');
	lines.push('    bg = world.node_tree.nodes.get("Background")');
	lines.push('    if bg:');
	lines.push('        bg.inputs["Color"].default_value = (0.0, 0.0, 0.0, 1.0)');
	lines.push('        bg.inputs["Strength"].default_value = 0.6');
	lines.push('');
	lines.push('    materials = {}');

	for (const material of materials) {
		const [r, g, b] = hexToRgb(material.baseColor);
		const emission = material.emission && (material.emissionStrength ?? 0) > 0 ? hexToRgb(material.emission) : undefined;
		const args = [
			pyString(material.name),
			pyTuple([r, g, b]),
			`metallic=${formatNumber(material.metallic)}`,
			`roughness=${formatNumber(material.roughness)}`,
			`emission=${emission ? pyTuple(emission) : 'None'}`,
			`emission_strength=${formatNumber(emission ? (material.emissionStrength ?? 0) : 0)}`,
			`opacity=${formatNumber(material.opacity ?? 1)}`,
		];
		lines.push(`    materials[${pyString(material.name)}] = make_material(${args.join(', ')})`);
	}
	lines.push('');

	let objectVarCounter = 0;
	for (const object of scene.objects) {
		if (object.visible === false || object.mesh.faces.length === 0) {
			continue;
		}
		const worldMesh = transformMesh(object.mesh, object.transform);
		const vertexLines: string[] = [];
		for (const vertex of worldMesh.vertices) {
			vertexLines.push(`[${formatNumber(vertex[0])}, ${formatNumber(vertex[1])}, ${formatNumber(vertex[2])}]`);
		}
		// Bake transforms into world-space vertices; object origins stay at the world origin.
		const facesLiteral = worldMesh.faces.map(face => `[${face.join(', ')}]`).join(', ');
		const verticesLiteral = `[${vertexLines.join(', ')}]`;
		const hasFaceColors = Array.isArray(object.mesh.faceColors) && object.mesh.faceColors.length > 0;
		const varName = `obj_${++objectVarCounter}`;
		const objectMaterial = !hasFaceColors && object.materialId && materials.some(material => material.name === object.materialId)
			? `materials[${pyString(object.materialId)}]`
			: !hasFaceColors ? `materials[${pyString(resolveFaceMaterialName(scene, object, 0, materials))}]` : 'None';
		lines.push(
			`    ${varName} = add_mesh_object(${pyString(object.name)}, ${verticesLiteral}, [${facesLiteral}], location=(0, 0, 0), rotation=(0, 0, 0), scale=(1, 1, 1), material=${objectMaterial})`
		);
		if (hasFaceColors) {
			const faceMaterialNames = worldMesh.faces.map((_face, faceIndex) => pyString(resolveFaceMaterialName(scene, object, faceIndex, materials)));
			lines.push(`    assign_face_materials(${varName}, [${faceMaterialNames.join(', ')}], materials)`);
		}
	}
	lines.push('');

	// Camera
	lines.push('    cam_data = bpy.data.cameras.new("OCodeCamera")');
	lines.push(`    cam_data.angle = math.radians(${formatNumber(finiteNumber(scene.camera.fov, 40))})`);
	lines.push('    cam_obj = bpy.data.objects.new("OCodeCamera", cam_data)');
	lines.push('    bpy.context.collection.objects.link(cam_obj)');
	lines.push(`    cam_obj.location = ${pyTuple(cameraPosition)}`);
	lines.push(`    cam_direction = Vector(${pyTuple(cameraTarget)}) - cam_obj.location`);
	lines.push('    cam_obj.rotation_euler = cam_direction.to_track_quat("-Z", "Y").to_euler()');
	lines.push('    scene.camera = cam_obj');
	lines.push('');

	// Lights
	for (const light of scene.lights) {
		const [r, g, b] = hexToRgb(light.color);
		const lightType = light.type === 'sun' ? 'SUN' : light.type === 'area' ? 'AREA' : 'POINT';
		const varName = `light_${slugify(light.id, 'light')}`;
		lines.push(`    ${varName}_data = bpy.data.lights.new(${pyString(light.name)}, type=${pyString(lightType)})`);
		lines.push(`    ${varName}_data.energy = ${formatNumber(Math.max(0, light.energy))}`);
		lines.push(`    ${varName}_data.color = ${pyTuple([r, g, b])}`);
		lines.push(`    ${varName} = bpy.data.objects.new(${pyString(light.name)}, ${varName}_data)`);
		lines.push('    bpy.context.collection.objects.link(' + varName + ')');
		lines.push(`    ${varName}.location = ${pyTuple(light.position)}`);
		lines.push(`    ${varName}.rotation_euler = (math.radians(${formatNumber(light.rotation[0])}), math.radians(${formatNumber(light.rotation[1])}), math.radians(${formatNumber(light.rotation[2])}))`);
	}
	lines.push('');
	lines.push('    if RENDER_OUTPUT:');
	lines.push('        bpy.ops.render.render(write_still=True)');
	lines.push('        print("O Code render saved to:", OUTPUT_PATH)');
	lines.push('');
	lines.push('');
	lines.push('if __name__ == "__main__":');
	lines.push('    main()');
	lines.push('');

	return lines.join('\n');
}

//#endregion

//#region Prompt to parametric 3D scene

function clampCount(value: number, min: number, max: number): number {
	if (!Number.isFinite(value)) {
		return min;
	}
	return Math.max(min, Math.min(max, Math.round(value)));
}

function parsePromptCount(lower: string, pattern: RegExp): number | undefined {
	const match = pattern.exec(lower);
	if (!match) {
		return undefined;
	}
	const parsed = parseInt(match[1], 10);
	return Number.isFinite(parsed) ? parsed : undefined;
}

function promptSceneName(prompt: string): string {
	const quoted = /(?:name|ad|isim|titled)\s+["']([^"']{2,48})["']/i.exec(prompt) ?? /["']([^"']{2,48})["']/.exec(prompt);
	if (quoted) {
		return quoted[1].trim();
	}
	const collapsed = prompt.replace(/\s+/g, ' ').trim();
	if (!collapsed) {
		return 'O Code 3D Scene';
	}
	const words = collapsed.split(' ').slice(0, 5).join(' ');
	return words.length > 40 ? `${words.slice(0, 37).trim()}...` : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

function circlePosition(index: number, count: number, radius: number, y = 0): Vec3 {
	const angle = count <= 1 ? 0 : (index / count) * Math.PI * 2;
	return [Math.cos(angle) * radius, y, Math.sin(angle) * radius];
}

/**
 * Deterministically converts a natural-language 3D prompt into a multi-object
 * parametric Blender scene and its executable `bpy` Python script.
 */
export function generateBlenderFromPrompt(prompt: string): IBlenderPromptResult {
	const text = typeof prompt === 'string' ? prompt : '';
	const lower = text.toLowerCase();
	const name = promptSceneName(text);

	const wantsLogo = /logo|o code|emblem|marka/.test(lower);
	if (wantsLogo) {
		const base = createOCodeLogoScene();
		const scene: IBlenderScene = {
			...base,
			name: name === 'O Code 3D Scene' ? 'O Code 3D Logo' : name,
		};
		const pythonScript = exportSceneToBlenderPython(scene);
		const vertexCount = scene.objects.reduce((sum, object) => sum + object.mesh.vertices.length, 0);
		const faceCount = scene.objects.reduce((sum, object) => sum + object.mesh.faces.length, 0);
		return {
			scene,
			pythonScript,
			summary: `${scene.objects.length} objects | ${vertexCount} vertices | ${faceCount} faces`,
			objectCount: scene.objects.length,
		};
	}

	let scene = createBlenderScene(name);
	const wantsCrimson = /red|crimson|k\u0131rm\u0131z\u0131/.test(lower);
	const wantsMonochrome = /black|dark|siyah|monochrome|minimal/.test(lower);
	const accentMaterial = wantsMonochrome ? 'ocode_white' : 'ocode_crimson';
	const primaryMaterial = wantsCrimson ? 'ocode_crimson' : wantsMonochrome ? 'ocode_charcoal' : 'ocode_white';
	const secondaryMaterial = wantsMonochrome ? 'ocode_graphite' : 'ocode_steel';

	// Explicit counts
	const cubeCount = parsePromptCount(lower, /(\d+)\s+(?:cubes?|voxels?|blocks?|k\u00fcp)/i);
	const sphereCount = parsePromptCount(lower, /(\d+)\s+(?:spheres?|balls?|planets?|k\u00fcre)/i);
	const torusCount = parsePromptCount(lower, /(\d+)\s+(?:torus|tori|rings?|halka)/i);
	const cylinderCount = parsePromptCount(lower, /(\d+)\s+(?:cylinders?|pillars?|towers?|silindir)/i);
	const coneCount = parsePromptCount(lower, /(\d+)\s+(?:cones?|koni)/i);
	const hasExplicitCounts = cubeCount !== undefined || sphereCount !== undefined || torusCount !== undefined || cylinderCount !== undefined || coneCount !== undefined;

	const wantsTerrain = /terrain|landscape|mountain|hill|island|arazi|da\u011f/.test(lower);
	const wantsCity = /city|skyline|buildings|voxel city|\u015fehir/.test(lower);
	const wantsPodium = /podium|product|showcase|stage|display|\u00fcr\u00fcn|sahne/.test(lower);

	const addObj = (kind: BlenderObjectKind, mesh: IBlenderMesh, position: Vec3, material: string, rotation: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]): void => {
		const object = createSceneObject(
			nextObjectId(scene, `obj_${kind}`),
			nextObjectName(scene, primitiveLabel(kind)),
			kind,
			mesh,
			position,
			material,
			rotation,
			scale,
		);
		scene = { ...scene, objects: [...scene.objects, object] };
	};

	if (wantsCity) {
		addObj('terrain', createTerrainGrid(12, 12, 16, 0.06, 11), [0, -0.55, 0], 'ocode_charcoal');
		const buildingCount = clampCount(cubeCount ?? 10, 2, 16);
		for (let i = 0; i < buildingCount; i++) {
			const col = i % 4;
			const row = Math.floor(i / 4);
			const height = 1.4 + ((i * 7) % 6) * 0.55;
			const position: Vec3 = [(col - 1.5) * 2.2, height / 2 - 0.4, (row - 0.5) * 2.4 - 0.4];
			addObj('cube', createCube(1), position, i % 4 === 1 ? accentMaterial : i % 3 === 0 ? primaryMaterial : secondaryMaterial, [0, (i * 17) % 30, 0], [1.3, height, 1.3]);
		}
		scene = { ...scene, camera: { position: [10, 7.5, 12.5], target: [0, 1.4, 0], fov: 42 } };
	} else if (wantsTerrain) {
		addObj('terrain', createTerrainGrid(9, 9, 22, 1.15, 7), [0, 0, 0], accentMaterial === 'ocode_crimson' ? 'ocode_graphite' : 'ocode_steel');
		const rockCount = clampCount(sphereCount ?? 4, 1, 8);
		for (let i = 0; i < rockCount; i++) {
			const position = circlePosition(i, rockCount, 2.6, 0.6 + (i % 3) * 0.25);
			addObj(
				i % 3 === 0 ? 'cone' : 'sphere',
				i % 3 === 0 ? createCone(0.55, 1.5, 12) : createUvSphere(0.55 + (i % 2) * 0.18, 14, 8),
				position,
				i % 3 === 0 ? primaryMaterial : secondaryMaterial,
				[0, i * 24, 0],
			);
		}
		addObj('sphere', createUvSphere(0.55, 20, 12), [-4.2, 3.3, -3.8], accentMaterial);
		scene = { ...scene, camera: { position: [9.5, 7, 11.5], target: [0, 0.4, 0], fov: 42 } };
	} else if (wantsPodium) {
		addObj('cylinder', createCylinder(1.7, 0.45, 32), [0, -0.6, 0], 'ocode_charcoal');
		addObj('torus', createTorus(1.85, 0.12, 32, 12), [0, -0.35, 0], accentMaterial);
		addObj('sphere', createUvSphere(0.95, 24, 14), [0, 0.75, 0], primaryMaterial);
		addObj('torus', createTorus(1.25, 0.09, 28, 10), [0, 0.75, 0], accentMaterial, [0.85, 0, 0.35]);
		addObj('cube', createCube(0.55), [-1.9, -0.1, 1.2], secondaryMaterial, [0, 0.6, 0]);
		addObj('cone', createCone(0.45, 1.1, 16), [1.9, 0.05, 0.9], accentMaterial);
		scene = { ...scene, camera: { position: [6.5, 4.4, 8.5], target: [0, 0.2, 0], fov: 42 } };
	} else {
		const counts = {
			cube: cubeCount ?? (hasExplicitCounts ? 0 : 2),
			sphere: sphereCount ?? (hasExplicitCounts ? 0 : 2),
			torus: torusCount ?? (hasExplicitCounts ? 0 : 1),
			cylinder: cylinderCount ?? 0,
			cone: coneCount ?? 0,
		};
		const total = counts.cube + counts.sphere + counts.torus + counts.cylinder + counts.cone;
		if (total === 0) {
			counts.torus = 1;
			counts.sphere = 1;
			counts.cube = 1;
		}
		const totalObjects = counts.cube + counts.sphere + counts.torus + counts.cylinder + counts.cone;
		let cursor = 0;
		const radius = Math.max(2.2, Math.min(4.2, totalObjects * 0.55));
		const place = (kind: BlenderObjectKind, mesh: IBlenderMesh, material: string, y: number, rotation: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]): void => {
			const position: Vec3 = totalObjects <= 1 ? [0, y, 0] : circlePosition(cursor, totalObjects, radius, y);
			cursor++;
			addObj(kind, mesh, position, material, rotation, scale);
		};

		for (let i = 0; i < counts.cube; i++) {
			place('cube', createCube(1.15), i % 2 === 0 ? primaryMaterial : secondaryMaterial, 0.6, [0, (i * 24) % 90, 0]);
		}
		for (let i = 0; i < counts.sphere; i++) {
			place('sphere', createUvSphere(0.72 + (i % 2) * 0.14, 18, 11), i % 3 === 0 ? accentMaterial : primaryMaterial, 0.85);
		}
		for (let i = 0; i < counts.torus; i++) {
			place('torus', createTorus(0.88, 0.26, 22, 11), i % 2 === 0 ? accentMaterial : secondaryMaterial, 0.95, [i % 2 === 0 ? 0.4 : 1.1, i * 0.6, 0.25]);
		}
		for (let i = 0; i < counts.cylinder; i++) {
			place('cylinder', createCylinder(0.55, 1.7, 18), i % 2 === 0 ? primaryMaterial : secondaryMaterial, 0.85);
		}
		for (let i = 0; i < counts.cone; i++) {
			place('cone', createCone(0.68, 1.55, 18), i % 2 === 0 ? accentMaterial : primaryMaterial, 0.8);
		}
		scene = { ...scene, camera: { position: [7.5, 5.2, 10.5], target: [0, 0.6, 0], fov: 42 } };
	}

	const pythonScript = exportSceneToBlenderPython(scene);
	const vertexCount = scene.objects.reduce((sum, object) => sum + object.mesh.vertices.length, 0);
	const faceCount = scene.objects.reduce((sum, object) => sum + object.mesh.faces.length, 0);
	return {
		scene,
		pythonScript,
		summary: `${scene.objects.length} objects | ${vertexCount} vertices | ${faceCount} faces`,
		objectCount: scene.objects.length,
	};
}

//#endregion
