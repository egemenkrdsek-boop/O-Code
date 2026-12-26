/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code - Godot Engine 4 Core (pure TypeScript, zero external dependencies).
 *
 * Implements a real Godot 4 `.tscn` (Text Scene) parser and serializer, project
 * scaffolding for four starter templates (2D platformer, 3D arena, topdown RPG,
 * AI sandbox) with clean GDScript 4 scripts, and a deterministic prompt-to-scene
 * generator. Every generated file is a valid Godot 4.3 project that can be opened
 * or executed headlessly by the embedded Godot runtime.
 */

import {
	GodotColor,
	GodotProjectTemplate,
	GodotPropertyValue,
	GodotVector3,
	IGodotExtResource,
	IGodotGameSettings,
	IGodotNode,
	IGodotProjectBundle,
	IGodotScene,
	IGodotSubResource,
	IGodotTreeEntry,
} from '../../../../platform/ocode/common/ocodeEnginesTypes.js';

/** O Code logo palette expressed as Godot Color arrays. */
export const GODOT_PALETTE: {
	readonly black: GodotColor;
	readonly panel: GodotColor;
	readonly border: GodotColor;
	readonly borderStrong: GodotColor;
	readonly white: GodotColor;
	readonly offWhite: GodotColor;
	readonly crimson: GodotColor;
} = {
	black: [0, 0, 0, 1],
	panel: [0.04, 0.04, 0.04, 1],
	border: [0.12, 0.12, 0.12, 1],
	borderStrong: [0.165, 0.165, 0.165, 1],
	white: [1, 1, 1, 1],
	offWhite: [0.898, 0.898, 0.898, 1],
	crimson: [1, 0, 0, 1],
};

export const GODOT_TEMPLATES: readonly GodotProjectTemplate[] = ['2d-platformer', '3d-arena', 'topdown-rpg', 'ai-sandbox'];

const DEFAULT_SETTINGS: Record<GodotProjectTemplate, IGodotGameSettings> = {
	'2d-platformer': { speed: 280, gravity: 1200, jumpVelocity: 460 },
	'topdown-rpg': { speed: 250, gravity: 0, jumpVelocity: 0 },
	'3d-arena': { speed: 6.5, gravity: 18, jumpVelocity: 6 },
	'ai-sandbox': { speed: 6, gravity: 18, jumpVelocity: 5.5 },
};

export function getGodotTemplateSettings(template: GodotProjectTemplate): IGodotGameSettings {
	return { ...DEFAULT_SETTINGS[template] };
}

export function isGodot2DNodeType(type: string): boolean {
	return type.endsWith('2D');
}

export function isGodot3DNodeType(type: string): boolean {
	return type.endsWith('3D');
}

export function isGodotSpatialNodeType(type: string): boolean {
	return isGodot2DNodeType(type) || isGodot3DNodeType(type);
}

function formatNumber(value: number): string {
	if (!Number.isFinite(value)) {
		return '0';
	}
	if (Number.isInteger(value)) {
		return String(value);
	}
	return String(parseFloat(value.toFixed(6)));
}

function formatScriptFloat(value: number): string {
	if (!Number.isFinite(value)) {
		return '0.0';
	}
	return Number.isInteger(value) ? `${value}.0` : formatNumber(value);
}

function escapeGodotString(value: string): string {
	return value
		.replace(/\\/g, '\\\\')
		.replace(/"/g, '\\"')
		.replace(/\n/g, '\\n')
		.replace(/\r/g, '\\r')
		.replace(/\t/g, '\\t');
}

function unescapeGodotString(value: string): string {
	return value
		.replace(/\\n/g, '\n')
		.replace(/\\r/g, '\r')
		.replace(/\\t/g, '\t')
		.replace(/\\"/g, '"')
		.replace(/\\\\/g, '\\');
}

/** Parses a Godot `.tscn` property value into a structured, round-trippable representation. */
export function parseGodotPropertyValue(rawValue: string): GodotPropertyValue {
	const value = rawValue.trim();
	if (value === 'true') {
		return true;
	}
	if (value === 'false') {
		return false;
	}
	if (/^-?\d+$/.test(value)) {
		return parseInt(value, 10);
	}
	if (/^-?(?:\d+\.\d*|\.\d+|\d+(?:\.\d+)?[eE][-+]?\d+)$/.test(value)) {
		return parseFloat(value);
	}
	if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
		return unescapeGodotString(value.slice(1, -1));
	}

	const vector2Match = /^Vector2\(\s*(-?[\d.eE+-]+)\s*,\s*(-?[\d.eE+-]+)\s*\)$/.exec(value);
	if (vector2Match) {
		return [parseFloat(vector2Match[1]), parseFloat(vector2Match[2])];
	}
	const vector3Match = /^Vector3\(\s*(-?[\d.eE+-]+)\s*,\s*(-?[\d.eE+-]+)\s*,\s*(-?[\d.eE+-]+)\s*\)$/.exec(value);
	if (vector3Match) {
		return [parseFloat(vector3Match[1]), parseFloat(vector3Match[2]), parseFloat(vector3Match[3])];
	}
	const colorMatch = /^Color\(\s*(-?[\d.eE+-]+)\s*,\s*(-?[\d.eE+-]+)\s*,\s*(-?[\d.eE+-]+)\s*,\s*(-?[\d.eE+-]+)\s*\)$/.exec(value);
	if (colorMatch) {
		return [parseFloat(colorMatch[1]), parseFloat(colorMatch[2]), parseFloat(colorMatch[3]), parseFloat(colorMatch[4])];
	}
	return { raw: value };
}

/** Serializes a structured Godot property value back into `.tscn` syntax. */
export function serializeGodotPropertyValue(value: GodotPropertyValue): string {
	if (typeof value === 'string') {
		return `"${escapeGodotString(value)}"`;
	}
	if (typeof value === 'boolean') {
		return value ? 'true' : 'false';
	}
	if (typeof value === 'number') {
		return formatNumber(value);
	}
	if (Array.isArray(value)) {
		const values = value as readonly number[];
		if (values.length === 2) {
			return `Vector2(${formatNumber(values[0])}, ${formatNumber(values[1])})`;
		}
		if (values.length === 3) {
			return `Vector3(${formatNumber(values[0])}, ${formatNumber(values[1])}, ${formatNumber(values[2])})`;
		}
		if (values.length === 4) {
			return `Color(${formatNumber(values[0])}, ${formatNumber(values[1])}, ${formatNumber(values[2])}, ${formatNumber(values[3])})`;
		}
		return `[${values.map(formatNumber).join(', ')}]`;
	}
	return value.raw;
}

function parseSectionAttributes(attributes: string): Record<string, string> {
	const result: Record<string, string> = {};
	const pattern = /([A-Za-z_][A-Za-z0-9_]*)=("(?:[^"\\]|\\.)*"|[^\s\]]+)/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(attributes)) !== null) {
		const raw = match[2];
		result[match[1]] = raw.startsWith('"') && raw.endsWith('"') ? unescapeGodotString(raw.slice(1, -1)) : raw;
	}
	return result;
}

function toVector3(value: GodotPropertyValue, fallback: GodotVector3): GodotVector3 {
	if (Array.isArray(value)) {
		if (value.length === 2) {
			return [value[0], value[1], fallback[2]];
		}
		if (value.length === 3) {
			return [value[0], value[1], value[2]];
		}
	}
	return fallback;
}

function toVector2Or3(value: GodotPropertyValue): GodotVector3 | undefined {
	if (Array.isArray(value)) {
		if (value.length === 2) {
			return [value[0], value[1], 0];
		}
		if (value.length === 3) {
			return [value[0], value[1], value[2]];
		}
	}
	return undefined;
}

/**
 * Parses a Godot 4 `.tscn` text scene into a structured {@link IGodotScene}.
 * Supports `gd_scene`, `ext_resource`, `sub_resource`, `node` sections and
 * transform properties (`position`, `rotation`, `scale`) for 2D and 3D nodes.
 */
export function parseTscn(source: string): IGodotScene {
	const lines = source.split(/\r?\n/);

	let format = 3;
	let uid: string | undefined;
	let loadStepsFromHeader: number | undefined;
	const extResources: IGodotExtResource[] = [];
	const subResources: IGodotSubResource[] = [];
	const nodes: IGodotNode[] = [];

	type SectionKind = 'none' | 'gd_scene' | 'ext_resource' | 'sub_resource' | 'node' | 'other';
	let section: SectionKind = 'none';
	let currentSubResource: { id: string; type: string; properties: Record<string, GodotPropertyValue> } | undefined;
	let currentNode:
		| {
			name: string;
			type: string;
			parent: string | undefined;
			position: GodotVector3;
			rotation: GodotVector3;
			scale: GodotVector3;
			properties: Record<string, GodotPropertyValue>;
		}
		| undefined;

	const propertyPattern = /^([A-Za-z0-9_./-]+)\s*=\s*(.+)$/;

	for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
		const rawLine = lines[lineIndex];
		const trimmed = rawLine.trim();
		if (!trimmed || trimmed.startsWith(';')) {
			continue;
		}

		if (trimmed.startsWith('[')) {
			if (!trimmed.endsWith(']')) {
				throw new Error(`Invalid .tscn section header on line ${lineIndex + 1}: ${trimmed}`);
			}
			const headerBody = trimmed.slice(1, -1).trim();
			const spaceIndex = headerBody.search(/\s/);
			const tag = spaceIndex === -1 ? headerBody : headerBody.slice(0, spaceIndex);
			const attributes = spaceIndex === -1 ? '' : headerBody.slice(spaceIndex + 1);
			const attrs = parseSectionAttributes(attributes);

			if (tag === 'gd_scene') {
				section = 'gd_scene';
				currentSubResource = undefined;
				currentNode = undefined;
				format = attrs['format'] ? parseInt(attrs['format'], 10) || 3 : format;
				uid = attrs['uid'];
				loadStepsFromHeader = attrs['load_steps'] ? parseInt(attrs['load_steps'], 10) : undefined;
			} else if (tag === 'ext_resource') {
				section = 'ext_resource';
				currentSubResource = undefined;
				currentNode = undefined;
				extResources.push({
					id: attrs['id'] ?? `ext_${extResources.length + 1}`,
					type: attrs['type'] ?? 'Resource',
					path: attrs['path'] ?? '',
				});
			} else if (tag === 'sub_resource') {
				section = 'sub_resource';
				currentNode = undefined;
				currentSubResource = {
					id: attrs['id'] ?? `sub_${subResources.length + 1}`,
					type: attrs['type'] ?? 'Resource',
					properties: {},
				};
				subResources.push(currentSubResource);
			} else if (tag === 'node') {
				section = 'node';
				currentSubResource = undefined;
				currentNode = {
					name: attrs['name'] ?? `Node${nodes.length}`,
					type: attrs['type'] ?? 'Node',
					parent: attrs['parent'],
					position: [0, 0, 0],
					rotation: [0, 0, 0],
					scale: [1, 1, 1],
					properties: {},
				};
				nodes.push(currentNode);
			} else {
				section = 'other';
				currentSubResource = undefined;
				currentNode = undefined;
			}
			continue;
		}

		const propertyMatch = propertyPattern.exec(trimmed);
		if (!propertyMatch) {
			continue;
		}
		const key = propertyMatch[1];
		const parsedValue = parseGodotPropertyValue(propertyMatch[2]);

		if (section === 'sub_resource' && currentSubResource) {
			currentSubResource.properties[key] = parsedValue;
		} else if (section === 'node' && currentNode) {
			switch (key) {
				case 'position': {
					currentNode.position = toVector3(parsedValue, currentNode.position);
					break;
				}
				case 'rotation': {
					if (typeof parsedValue === 'number') {
						currentNode.rotation = [parsedValue, 0, 0];
					} else {
						currentNode.rotation = toVector3(parsedValue, currentNode.rotation);
					}
					break;
				}
				case 'scale': {
					const vector = toVector2Or3(parsedValue);
					if (vector) {
						currentNode.scale = isGodot2DNodeType(currentNode.type) ? [vector[0], vector[1], 1] : vector;
					}
					break;
				}
				default: {
					currentNode.properties[key] = parsedValue;
				}
			}
		} else if (section === 'other') {
			continue;
		}
	}

	const loadSteps = loadStepsFromHeader ?? (extResources.length + subResources.length + 1);
	const scene: IGodotScene = {
		format,
		uid,
		loadSteps,
		extResources,
		subResources,
		nodes: nodes.map(node => ({
			name: node.name,
			type: node.type,
			parent: node.parent,
			position: node.position,
			rotation: node.rotation,
			scale: node.scale,
			properties: node.properties,
		})),
	};
	return scene;
}

/**
 * Serializes an {@link IGodotScene} into valid Godot 4 `.tscn` text format.
 * Transform fields are emitted as `Vector2` for 2D node types and `Vector3`
 * for 3D node types.
 */
export function serializeTscn(scene: IGodotScene): string {
	const out: string[] = [];
	const loadSteps = scene.loadSteps || (scene.extResources.length + scene.subResources.length + 1);
	const uidAttr = scene.uid ? ` uid="${escapeGodotString(scene.uid)}"` : '';
	out.push(`[gd_scene load_steps=${loadSteps} format=${scene.format}${uidAttr}]`);

	for (const resource of scene.extResources) {
		out.push('');
		out.push(`[ext_resource type="${escapeGodotString(resource.type)}" path="${escapeGodotString(resource.path)}" id="${escapeGodotString(resource.id)}"]`);
	}

	for (const subResource of scene.subResources) {
		out.push('');
		out.push(`[sub_resource type="${escapeGodotString(subResource.type)}" id="${escapeGodotString(subResource.id)}"]`);
		for (const [key, value] of Object.entries(subResource.properties)) {
			out.push(`${key} = ${serializeGodotPropertyValue(value)}`);
		}
	}

	for (const node of scene.nodes) {
		out.push('');
		const parentAttr = node.parent !== undefined ? ` parent="${escapeGodotString(node.parent)}"` : '';
		out.push(`[node name="${escapeGodotString(node.name)}" type="${escapeGodotString(node.type)}"${parentAttr}]`);
		if (isGodotSpatialNodeType(node.type)) {
			if (isGodot2DNodeType(node.type)) {
				out.push(`position = Vector2(${formatNumber(node.position[0])}, ${formatNumber(node.position[1])})`);
				out.push(`rotation = ${formatNumber(node.rotation[0])}`);
				out.push(`scale = Vector2(${formatNumber(node.scale[0])}, ${formatNumber(node.scale[1])})`);
			} else {
				out.push(`position = Vector3(${formatNumber(node.position[0])}, ${formatNumber(node.position[1])}, ${formatNumber(node.position[2])})`);
				out.push(`rotation = Vector3(${formatNumber(node.rotation[0])}, ${formatNumber(node.rotation[1])}, ${formatNumber(node.rotation[2])})`);
				out.push(`scale = Vector3(${formatNumber(node.scale[0])}, ${formatNumber(node.scale[1])}, ${formatNumber(node.scale[2])})`);
			}
		}
		for (const [key, value] of Object.entries(node.properties)) {
			out.push(`${key} = ${serializeGodotPropertyValue(value)}`);
		}
	}

	return `${out.join('\n')}\n`;
}

/** Resolves the scene-local path of a node (`"."` for the root, `"Player"`, `"Player/Sprite"`, ...). */
export function resolveGodotNodePath(node: IGodotNode): string {
	if (node.parent === undefined || node.parent === '') {
		return '.';
	}
	if (node.parent === '.') {
		return node.name;
	}
	return `${node.parent}/${node.name}`;
}

/** Flattens the scene hierarchy into traversal-ordered tree entries with indentation depth. */
export function flattenGodotSceneTree(scene: IGodotScene): IGodotTreeEntry[] {
	const childrenByParent = new Map<string, IGodotNode[]>();
	const roots: IGodotNode[] = [];
	for (const node of scene.nodes) {
		if (node.parent === undefined || node.parent === '') {
			roots.push(node);
		} else {
			const list = childrenByParent.get(node.parent) ?? [];
			list.push(node);
			childrenByParent.set(node.parent, list);
		}
	}

	const entries: IGodotTreeEntry[] = [];
	const visited = new Set<IGodotNode>();

	const walk = (node: IGodotNode, depth: number): void => {
		if (visited.has(node)) {
			return;
		}
		visited.add(node);
		const path = resolveGodotNodePath(node);
		entries.push({ path, depth, node });
		const childParentKey = node.parent === undefined || node.parent === '' ? '.' : path;
		const children = childrenByParent.get(childParentKey) ?? [];
		for (const child of children) {
			walk(child, depth + 1);
		}
	};

	for (const root of roots) {
		walk(root, 0);
	}
	for (const node of scene.nodes) {
		if (!visited.has(node)) {
			walk(node, 0);
		}
	}
	return entries;
}

/** Finds a node by its scene-local path. */
export function findGodotNode(scene: IGodotScene, path: string): IGodotNode | undefined {
	return flattenGodotSceneTree(scene).find(entry => entry.path === path)?.node;
}

/** Resolves the collision shape size of a StaticBody/CharacterBody node from its `CollisionShape2D/3D` sub-resource. */
export function getGodotNodeShapeSize(scene: IGodotScene, node: IGodotNode): GodotVector3 | undefined {
	const nodePath = resolveGodotNodePath(node);
	const child = scene.nodes.find(candidate => {
		if (candidate.parent !== nodePath) {
			return false;
		}
		return candidate.type === 'CollisionShape2D' || candidate.type === 'CollisionShape3D';
	});
	if (!child) {
		return undefined;
	}
	const shapeProp = child.properties['shape'];
	if (!shapeProp || typeof shapeProp !== 'object' || Array.isArray(shapeProp) || !('raw' in shapeProp)) {
		return undefined;
	}
	const match = /SubResource\("([^"]+)"\)/.exec(shapeProp.raw);
	if (!match) {
		return undefined;
	}
	const sub = scene.subResources.find(resource => resource.id === match[1]);
	if (!sub) {
		return undefined;
	}
	const radius = sub.properties['radius'];
	const height = sub.properties['height'];
	if (typeof radius === 'number' && typeof height === 'number') {
		return [radius * 2, height, radius * 2];
	}
	if (typeof radius === 'number') {
		return [radius * 2, radius * 2, radius * 2];
	}
	const size = sub.properties['size'];
	if (Array.isArray(size)) {
		if (size.length === 2) {
			return [size[0], size[1], 1];
		}
		if (size.length === 3) {
			return [size[0], size[1], size[2]];
		}
	}
	if (typeof size === 'number') {
		return [size, size, size];
	}
	return undefined;
}

//#region Scene construction helpers

interface IGodotNodeInit {
	readonly name: string;
	readonly type: string;
	readonly parent?: string;
	readonly position?: GodotVector3;
	readonly rotation?: GodotVector3;
	readonly scale?: GodotVector3;
	readonly properties?: Record<string, GodotPropertyValue>;
}

function makeNode(init: IGodotNodeInit): IGodotNode {
	return {
		name: init.name,
		type: init.type,
		parent: init.parent,
		position: init.position ?? [0, 0, 0],
		rotation: init.rotation ?? [0, 0, 0],
		scale: init.scale ?? [1, 1, 1],
		properties: init.properties ?? {},
	};
}

function extRef(id: string): GodotPropertyValue {
	return { raw: `ExtResource("${id}")` };
}

function subRef(id: string): GodotPropertyValue {
	return { raw: `SubResource("${id}")` };
}

class GodotSceneBuilder {
	readonly nodes: IGodotNode[] = [];
	readonly extResources: IGodotExtResource[] = [];
	readonly subResources: IGodotSubResource[] = [];

	addExtResource(id: string, type: string, path: string): string {
		if (!this.extResources.some(resource => resource.id === id)) {
			this.extResources.push({ id, type, path });
		}
		return id;
	}

	addSubResource(id: string, type: string, properties: Record<string, GodotPropertyValue>): string {
		this.subResources.push({ id, type, properties });
		return id;
	}

	addNode(init: IGodotNodeInit): IGodotNode {
		const node = makeNode(init);
		this.nodes.push(node);
		return node;
	}

	addColorRect(name: string, parent: string, offsets: [number, number, number, number], color: GodotColor, extra?: Record<string, GodotPropertyValue>): IGodotNode {
		return this.addNode({
			name,
			type: 'ColorRect',
			parent,
			properties: {
				offset_left: offsets[0],
				offset_top: offsets[1],
				offset_right: offsets[2],
				offset_bottom: offsets[3],
				color,
				mouse_filter: 2,
				...extra,
			},
		});
	}

	addLabel(name: string, parent: string, text: string, offsets: [number, number, number, number], color: GodotColor, fontSize?: number): IGodotNode {
		const properties: Record<string, GodotPropertyValue> = {
			offset_left: offsets[0],
			offset_top: offsets[1],
			offset_right: offsets[2],
			offset_bottom: offsets[3],
			text,
			'theme_override_colors/font_color': color,
			mouse_filter: 2,
		};
		if (fontSize !== undefined) {
			properties['theme_override_font_sizes/font_size'] = fontSize;
		}
		return this.addNode({ name, type: 'Label', parent, properties });
	}

	toScene(): IGodotScene {
		return {
			format: 3,
			loadSteps: this.extResources.length + this.subResources.length + 1,
			extResources: this.extResources,
			subResources: this.subResources,
			nodes: this.nodes,
		};
	}
}

//#endregion

//#region Scene templates

interface ITemplateBuildOptions {
	enemies: number;
	coins: number;
	platforms: number;
	extraLights: number;
	settings: IGodotGameSettings;
}

function defaultTemplateOptions(template: GodotProjectTemplate): ITemplateBuildOptions {
	return {
		enemies: 3,
		coins: 5,
		platforms: template === 'topdown-rpg' ? 4 : 3,
		extraLights: 1,
		settings: getGodotTemplateSettings(template),
	};
}

function build2DPlatformerScene(options: ITemplateBuildOptions): IGodotScene {
	const b = new GodotSceneBuilder();
	b.addExtResource('1_player', 'Script', 'res://scripts/player.gd');
	b.addSubResource('Rect_floor', 'RectangleShape2D', { size: [960, 40] });
	b.addSubResource('Rect_player', 'RectangleShape2D', { size: [28, 36] });

	b.addNode({ name: 'Main', type: 'Node2D' });
	b.addColorRect('Background', '.', [-480, -270, 480, 270], GODOT_PALETTE.black, { z_index: -10 });
	b.addColorRect('Horizon', '.', [-480, 110, 480, 112], GODOT_PALETTE.border, { z_index: -9 });
	b.addColorRect('VerticalLine', '.', [-1, -270, 1, 270], GODOT_PALETTE.panel, { z_index: -9 });

	// Floor
	b.addNode({ name: 'Floor', type: 'StaticBody2D', parent: '.', position: [480, 520, 0] });
	b.addColorRect('Visual', 'Floor', [-480, -20, 480, 20], GODOT_PALETTE.borderStrong);
	b.addColorRect('Edge', 'Floor', [-480, -20, 480, -17], GODOT_PALETTE.white);
	b.addNode({ name: 'CollisionShape2D', type: 'CollisionShape2D', parent: 'Floor', properties: { shape: subRef('Rect_floor') } });

	// Platforms
	for (let i = 0; i < options.platforms; i++) {
		const width = 140 + (i % 3) * 30;
		const x = 170 + ((i * 233) % 640);
		const y = 410 - Math.floor(i / 2) * 74;
		const bodyName = `Platform${i + 1}`;
		const subId = `Rect_platform_${i + 1}`;
		b.addSubResource(subId, 'RectangleShape2D', { size: [width, 22] });
		b.addNode({ name: bodyName, type: 'StaticBody2D', parent: '.', position: [x, y, 0] });
		b.addColorRect('Visual', bodyName, [-width / 2, -11, width / 2, 11], GODOT_PALETTE.borderStrong);
		b.addColorRect('Accent', bodyName, [-width / 2, -11, -width / 2 + 26, -8], GODOT_PALETTE.crimson);
		b.addNode({ name: 'CollisionShape2D', type: 'CollisionShape2D', parent: bodyName, properties: { shape: subRef(subId) } });
	}

	// Player
	b.addNode({ name: 'Player', type: 'CharacterBody2D', parent: '.', position: [160, 420, 0], properties: { script: extRef('1_player'), collision_layer: 1 } });
	b.addColorRect('Body', 'Player', [-14, -18, 14, 18], GODOT_PALETTE.white);
	b.addColorRect('Emblem', 'Player', [-4, -6, 4, 6], GODOT_PALETTE.crimson);
	b.addNode({ name: 'CollisionShape2D', type: 'CollisionShape2D', parent: 'Player', properties: { shape: subRef('Rect_player') } });

	// Camera
	b.addNode({ name: 'Camera2D', type: 'Camera2D', parent: '.', position: [480, 270, 0], properties: { enabled: true, zoom: [1, 1] } });

	// Coins
	for (let i = 0; i < options.coins; i++) {
		const x = 190 + ((i * 137) % 590);
		const y = 310 - (i % 3) * 56;
		const coinName = `Coin${i + 1}`;
		b.addNode({ name: coinName, type: 'Node2D', parent: '.', position: [x, y, 0] });
		b.addColorRect('Core', coinName, [-7, -7, 7, 7], GODOT_PALETTE.white);
		b.addColorRect('Center', coinName, [-3, -3, 3, 3], GODOT_PALETTE.crimson);
	}

	// Enemies
	for (let i = 0; i < options.enemies; i++) {
		const x = 320 + ((i * 173) % 520);
		const y = 486 - (i % 2) * 74;
		const enemyName = `Enemy${i + 1}`;
		b.addNode({ name: enemyName, type: 'Area2D', parent: '.', position: [x, y, 0] });
		b.addColorRect('Body', enemyName, [-13, -13, 13, 13], GODOT_PALETTE.crimson);
		b.addColorRect('Core', enemyName, [-4, -4, 4, 4], GODOT_PALETTE.black);
	}

	b.addLabel('ControlsHint', '.', 'A/D Move  |  Space Jump  |  O Code Godot Core', [22, 14, 560, 42], GODOT_PALETTE.offWhite, 15);
	b.addLabel('Hud', '.', `Coins 0 / ${options.coins}`, [760, 14, 940, 42], GODOT_PALETTE.white, 15);
	return b.toScene();
}

function buildTopdownRpgScene(options: ITemplateBuildOptions): IGodotScene {
	const b = new GodotSceneBuilder();
	b.addExtResource('1_player', 'Script', 'res://scripts/player.gd');
	b.addSubResource('Rect_player', 'RectangleShape2D', { size: [26, 30] });

	b.addNode({ name: 'Main', type: 'Node2D' });
	b.addColorRect('Ground', '.', [-480, -270, 480, 270], GODOT_PALETTE.panel, { z_index: -10 });
	for (let i = 0; i < 5; i++) {
		b.addColorRect(`GridH${i + 1}`, '.', [-480, -200 + i * 96, 480, -199 + i * 96], GODOT_PALETTE.border, { z_index: -9 });
	}
	for (let i = 0; i < 7; i++) {
		b.addColorRect(`GridV${i + 1}`, '.', [-420 + i * 140, -270, -419 + i * 140, 270], GODOT_PALETTE.border, { z_index: -9 });
	}

	const houses: Array<[string, number, number, number, number]> = [
		['House1', 210, 150, 150, 108],
		['House2', 760, 160, 140, 104],
		['House3', 250, 410, 170, 100],
	];
	houses.forEach(([name, x, y, width, height], index) => {
		const subId = `Rect_house_${index + 1}`;
		b.addSubResource(subId, 'RectangleShape2D', { size: [width, height] });
		b.addNode({ name, type: 'StaticBody2D', parent: '.', position: [x, y, 0] });
		b.addColorRect('Body', name, [-width / 2, -height / 2, width / 2, height / 2], GODOT_PALETTE.borderStrong);
		b.addColorRect('Roof', name, [-width / 2 - 6, -height / 2 - 12, width / 2 + 6, -height / 2 + 2], GODOT_PALETTE.black);
		b.addColorRect('Window', name, [-14, -10, 14, 14], GODOT_PALETTE.white);
		b.addColorRect('Door', name, [-10, 18, 10, height / 2], GODOT_PALETTE.crimson);
		b.addNode({ name: 'CollisionShape2D', type: 'CollisionShape2D', parent: name, properties: { shape: subRef(subId) } });
	});

	// Player
	b.addNode({ name: 'Player', type: 'CharacterBody2D', parent: '.', position: [480, 300, 0], properties: { script: extRef('1_player'), collision_layer: 1 } });
	b.addColorRect('Body', 'Player', [-14, -16, 14, 16], GODOT_PALETTE.white);
	b.addColorRect('Emblem', 'Player', [-4, -5, 4, 5], GODOT_PALETTE.crimson);
	b.addNode({ name: 'CollisionShape2D', type: 'CollisionShape2D', parent: 'Player', properties: { shape: subRef('Rect_player') } });

	b.addNode({ name: 'Camera2D', type: 'Camera2D', parent: '.', position: [480, 270, 0], properties: { enabled: true, zoom: [1, 1] } });

	// NPCs
	const npcPositions: Array<[number, number, string]> = [[370, 200, 'Elder'], [610, 390, 'Merchant'], [790, 300, 'Scout']];
	npcPositions.forEach(([x, y, label], index) => {
		const npcName = `NPC${index + 1}`;
		b.addNode({ name: npcName, type: 'Area2D', parent: '.', position: [x, y, 0] });
		b.addColorRect('Body', npcName, [-12, -14, 12, 14], GODOT_PALETTE.offWhite);
		b.addColorRect('Emblem', npcName, [-3, -4, 3, 4], GODOT_PALETTE.black);
		b.addLabel('Name', npcName, label, [-44, 16, 44, 36], GODOT_PALETTE.white, 12);
	});

	// Coins
	for (let i = 0; i < options.coins; i++) {
		const x = 330 + ((i * 113) % 360) + (i % 2) * 40;
		const y = 100 + ((i * 87) % 340);
		const coinName = `Coin${i + 1}`;
		b.addNode({ name: coinName, type: 'Node2D', parent: '.', position: [x, y, 0] });
		b.addColorRect('Core', coinName, [-7, -7, 7, 7], GODOT_PALETTE.white);
		b.addColorRect('Center', coinName, [-3, -3, 3, 3], GODOT_PALETTE.crimson);
	}

	// Enemies
	for (let i = 0; i < options.enemies; i++) {
		const x = 360 + ((i * 151) % 360);
		const y = 260 + ((i * 67) % 180);
		const enemyName = `Enemy${i + 1}`;
		b.addNode({ name: enemyName, type: 'Area2D', parent: '.', position: [x, y, 0] });
		b.addColorRect('Body', enemyName, [-13, -13, 13, 13], GODOT_PALETTE.crimson);
		b.addColorRect('Core', enemyName, [-4, -4, 4, 4], GODOT_PALETTE.black);
	}

	// Extra trees / obstacles for platform count
	for (let i = 0; i < Math.max(0, options.platforms - houses.length); i++) {
		const x = 150 + ((i * 190) % 660);
		const y = 320 + ((i * 53) % 110);
		const treeName = `Obstacle${i + 1}`;
		const subId = `Rect_obstacle_${i + 1}`;
		b.addSubResource(subId, 'RectangleShape2D', { size: [36, 36] });
		b.addNode({ name: treeName, type: 'StaticBody2D', parent: '.', position: [x, y, 0] });
		b.addColorRect('Body', treeName, [-18, -18, 18, 18], GODOT_PALETTE.borderStrong);
		b.addColorRect('Crown', treeName, [-11, -11, 11, 11], GODOT_PALETTE.white);
		b.addNode({ name: 'CollisionShape2D', type: 'CollisionShape2D', parent: treeName, properties: { shape: subRef(subId) } });
	}

	b.addLabel('ControlsHint', '.', 'WASD Move  |  Explore The Village  |  O Code Topdown RPG', [22, 14, 620, 42], GODOT_PALETTE.offWhite, 15);
	b.addLabel('Hud', '.', `Coins 0 / ${options.coins}`, [760, 14, 940, 42], GODOT_PALETTE.white, 15);
	return b.toScene();
}

function build3DArenaScene(options: ITemplateBuildOptions, aiSandbox: boolean): IGodotScene {
	const b = new GodotSceneBuilder();
	b.addExtResource('1_player', 'Script', 'res://scripts/player.gd');
	if (aiSandbox) {
		b.addExtResource('2_ai', 'Script', 'res://scripts/ai_agent_bridge.gd');
	}

	// Shapes
	b.addSubResource('BoxShape_floor', 'BoxShape3D', { size: [16, 1, 16] });
	b.addSubResource('BoxShape_wallNS', 'BoxShape3D', { size: [16.6, 2.4, 0.6] });
	b.addSubResource('BoxShape_wallEW', 'BoxShape3D', { size: [0.6, 2.4, 16.6] });
	b.addSubResource('BoxShape_platform', 'BoxShape3D', { size: [3, 0.5, 3] });
	b.addSubResource('BoxShape_enemy', 'BoxShape3D', { size: [1, 1, 1] });
	b.addSubResource('CapsuleShape_player', 'CapsuleShape3D', { radius: 0.45, height: 1.8 });
	b.addSubResource('SphereShape_sensor', 'SphereShape3D', { radius: 6.5 });

	// Meshes
	b.addSubResource('BoxMesh_floor', 'BoxMesh', { size: [16, 1, 16] });
	b.addSubResource('BoxMesh_wallNS', 'BoxMesh', { size: [16.6, 2.4, 0.6] });
	b.addSubResource('BoxMesh_wallEW', 'BoxMesh', { size: [0.6, 2.4, 16.6] });
	b.addSubResource('BoxMesh_platform', 'BoxMesh', { size: [3, 0.5, 3] });
	b.addSubResource('BoxMesh_enemy', 'BoxMesh', { size: [1, 1, 1] });
	b.addSubResource('BoxMesh_emblem', 'BoxMesh', { size: [0.32, 0.42, 0.12] });
	b.addSubResource('BoxMesh_agent', 'BoxMesh', { size: [1.1, 1.1, 1.1] });
	b.addSubResource('BoxMesh_agent_emblem', 'BoxMesh', { size: [0.5, 0.16, 0.5] });
	b.addSubResource('CapsuleMesh_player', 'CapsuleMesh', { radius: 0.45, height: 1.8 });
	b.addSubResource('SphereMesh_coin', 'SphereMesh', { radius: 0.32, height: 0.64, radial_segments: 20, rings: 10 });

	// Materials (O Code logo palette only)
	b.addSubResource('Mat_white', 'StandardMaterial3D', { albedo_color: GODOT_PALETTE.white, metallic: 0.05, roughness: 0.42 });
	b.addSubResource('Mat_crimson', 'StandardMaterial3D', {
		albedo_color: GODOT_PALETTE.crimson,
		roughness: 0.35,
		emission_enabled: true,
		emission: GODOT_PALETTE.crimson,
		emission_energy_multiplier: 1.6,
	});
	b.addSubResource('Mat_floor', 'StandardMaterial3D', { albedo_color: GODOT_PALETTE.panel, metallic: 0.1, roughness: 0.85 });
	b.addSubResource('Mat_wall', 'StandardMaterial3D', { albedo_color: GODOT_PALETTE.borderStrong, metallic: 0.15, roughness: 0.7 });
	b.addSubResource('Mat_platform', 'StandardMaterial3D', { albedo_color: GODOT_PALETTE.offWhite, metallic: 0.2, roughness: 0.5 });
	b.addSubResource('Mat_agent', 'StandardMaterial3D', { albedo_color: GODOT_PALETTE.white, metallic: 0.2, roughness: 0.3 });

	b.addNode({ name: 'Main', type: 'Node3D' });

	b.addNode({ name: 'Camera3D', type: 'Camera3D', parent: '.', position: [0, 6.5, 13], rotation: [-0.46, 0, 0], properties: { fov: 55, current: true } });
	b.addNode({ name: 'DirectionalLight3D', type: 'DirectionalLight3D', parent: '.', position: [0, 8, 0], rotation: [-0.95, -0.65, 0], properties: { light_color: GODOT_PALETTE.white, light_energy: 1.3, shadow_enabled: true } });
	b.addNode({ name: 'AccentLight', type: 'PointLight3D', parent: '.', position: [4.5, 3.5, -3], properties: { light_color: GODOT_PALETTE.crimson, light_energy: 2.6, omni_range: 14 } });
	for (let i = 0; i < options.extraLights; i++) {
		b.addNode({
			name: `FillLight${i + 1}`,
			type: 'PointLight3D',
			parent: '.',
			position: [-5.5 + i * 3, 3.2, 2.5 - i * 2],
			properties: { light_color: i % 2 === 0 ? GODOT_PALETTE.white : GODOT_PALETTE.crimson, light_energy: 1.4, omni_range: 11 },
		});
	}

	// Floor
	b.addNode({ name: 'Floor', type: 'StaticBody3D', parent: '.', position: [0, -0.5, 0] });
	b.addNode({ name: 'Visual', type: 'MeshInstance3D', parent: 'Floor', properties: { mesh: subRef('BoxMesh_floor'), 'surface_material_override/0': subRef('Mat_floor') } });
	b.addNode({ name: 'CollisionShape3D', type: 'CollisionShape3D', parent: 'Floor', properties: { shape: subRef('BoxShape_floor') } });

	// Arena walls
	const walls: Array<[string, GodotVector3, string, string]> = [
		['WallNorth', [0, 1.2, -8.3], 'BoxShape_wallNS', 'BoxMesh_wallNS'],
		['WallSouth', [0, 1.2, 8.3], 'BoxShape_wallNS', 'BoxMesh_wallNS'],
		['WallWest', [-8.3, 1.2, 0], 'BoxShape_wallEW', 'BoxMesh_wallEW'],
		['WallEast', [8.3, 1.2, 0], 'BoxShape_wallEW', 'BoxMesh_wallEW'],
	];
	for (const [name, position, shapeId, meshId] of walls) {
		b.addNode({ name, type: 'StaticBody3D', parent: '.', position });
		b.addNode({ name: 'Visual', type: 'MeshInstance3D', parent: name, properties: { mesh: subRef(meshId), 'surface_material_override/0': subRef('Mat_wall') } });
		b.addNode({ name: 'CollisionShape3D', type: 'CollisionShape3D', parent: name, properties: { shape: subRef(shapeId) } });
	}

	// Platforms
	for (let i = 0; i < options.platforms; i++) {
		const x = -5.5 + ((i * 3.1) % 11);
		const z = 1.5 - ((i * 2.7) % 8);
		const y = 0.6 + (i % 3) * 0.5;
		const platformName = `Platform${i + 1}`;
		b.addNode({ name: platformName, type: 'StaticBody3D', parent: '.', position: [x, y, z] });
		b.addNode({ name: 'Visual', type: 'MeshInstance3D', parent: platformName, properties: { mesh: subRef('BoxMesh_platform'), 'surface_material_override/0': subRef('Mat_platform') } });
		b.addNode({ name: 'CollisionShape3D', type: 'CollisionShape3D', parent: platformName, properties: { shape: subRef('BoxShape_platform') } });
	}

	if (aiSandbox) {
		b.addNode({ name: 'AIAgent', type: 'Node3D', parent: '.', position: [0, 1.6, -4], properties: { script: extRef('2_ai') } });
		b.addNode({ name: 'AgentCore', type: 'MeshInstance3D', parent: 'AIAgent', properties: { mesh: subRef('BoxMesh_agent'), 'surface_material_override/0': subRef('Mat_agent') } });
		b.addNode({ name: 'AgentEmblem', type: 'MeshInstance3D', parent: 'AIAgent', position: [0, 0.66, 0], properties: { mesh: subRef('BoxMesh_agent_emblem'), 'surface_material_override/0': subRef('Mat_crimson') } });
		b.addNode({ name: 'Sensor', type: 'Area3D', parent: '.', position: [0, 1.2, 0] });
		b.addNode({ name: 'CollisionShape3D', type: 'CollisionShape3D', parent: 'Sensor', properties: { shape: subRef('SphereShape_sensor') } });
	}

	// Player
	b.addNode({ name: 'Player', type: 'CharacterBody3D', parent: '.', position: [0, 1.2, 4], properties: { script: extRef('1_player'), collision_layer: 1 } });
	b.addNode({ name: 'Body', type: 'MeshInstance3D', parent: 'Player', properties: { mesh: subRef('CapsuleMesh_player'), 'surface_material_override/0': subRef('Mat_white') } });
	b.addNode({ name: 'Emblem', type: 'MeshInstance3D', parent: 'Player', position: [0, 0.1, 0.56], rotation: [0, 0, 0.78], properties: { mesh: subRef('BoxMesh_emblem'), 'surface_material_override/0': subRef('Mat_crimson') } });
	b.addNode({ name: 'CollisionShape3D', type: 'CollisionShape3D', parent: 'Player', properties: { shape: subRef('CapsuleShape_player') } });

	// Coins
	for (let i = 0; i < options.coins; i++) {
		const x = -5.5 + ((i * 2.9) % 11);
		const z = -6.5 + ((i * 2.3) % 9.5);
		const y = 1.15;
		const coinName = `Coin${i + 1}`;
		b.addNode({
			name: coinName,
			type: 'MeshInstance3D',
			parent: '.',
			position: [x, y, z],
			properties: { mesh: subRef('SphereMesh_coin'), 'surface_material_override/0': subRef(i % 3 === 0 ? 'Mat_crimson' : 'Mat_white') },
		});
	}

	// Enemies
	for (let i = 0; i < options.enemies; i++) {
		const x = -5.2 + ((i * 3.3) % 10.4);
		const z = -5.2 + ((i * 2.1) % 8.2);
		const enemyName = `Enemy${i + 1}`;
		b.addNode({ name: enemyName, type: 'Area3D', parent: '.', position: [x, 0.65, z] });
		b.addNode({ name: 'Body', type: 'MeshInstance3D', parent: enemyName, properties: { mesh: subRef('BoxMesh_enemy'), 'surface_material_override/0': subRef('Mat_crimson') } });
		b.addNode({ name: 'CollisionShape3D', type: 'CollisionShape3D', parent: enemyName, properties: { shape: subRef('BoxShape_enemy') } });
	}

	b.addNode({ name: 'HUD', type: 'CanvasLayer', parent: '.' });
	const title = aiSandbox ? 'AI Agent Sandbox  |  WASD Move  |  Space Jump  |  O Code Godot 3D' : 'WASD Move  |  Space Jump  |  O Code Godot 3D Core';
	b.addLabel('ControlsHint', 'HUD', title, [22, 16, 700, 46], GODOT_PALETTE.offWhite, 15);
	b.addLabel('Hud', 'HUD', `Coins 0 / ${options.coins}`, [760, 16, 940, 46], GODOT_PALETTE.white, 15);
	return b.toScene();
}

//#endregion

//#region Scripts & project file generation

function buildPlayerScript(template: GodotProjectTemplate, settings: IGodotGameSettings): string {
	const speed = formatScriptFloat(settings.speed);
	const gravity = formatScriptFloat(settings.gravity);
	const jump = formatScriptFloat(settings.jumpVelocity);

	if (template === 'topdown-rpg') {
		return `extends CharacterBody2D
## O Code Player Controller - Topdown RPG
## Generated locally by O Code Godot Core. Zero network calls, Zero Data Retention.

@export var speed: float = ${speed}

func _ready() -> void:
	add_to_group("player")

func _physics_process(_delta: float) -> void:
	var direction := Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down")
	velocity = direction * speed
	move_and_slide()
`;
	}

	if (template === '2d-platformer') {
		return `extends CharacterBody2D
## O Code Player Controller - 2D Platformer
## Generated locally by O Code Godot Core. Zero network calls, Zero Data Retention.

@export var speed: float = ${speed}
@export var jump_velocity: float = ${jump}
@export var gravity: float = ${gravity}

func _ready() -> void:
	add_to_group("player")

func _physics_process(delta: float) -> void:
	if not is_on_floor():
		velocity.y += gravity * delta
	if Input.is_action_just_pressed("ui_accept") and is_on_floor():
		velocity.y = -jump_velocity
	var direction := Input.get_axis("ui_left", "ui_right")
	if direction != 0.0:
		velocity.x = direction * speed
	else:
		velocity.x = move_toward(velocity.x, 0.0, speed * 8.0 * delta)
	move_and_slide()
`;
	}

	return `extends CharacterBody3D
## O Code Player Controller - 3D ${template === 'ai-sandbox' ? 'AI Sandbox' : 'Arena'}
## Generated locally by O Code Godot Core. Zero network calls, Zero Data Retention.

@export var speed: float = ${speed}
@export var jump_velocity: float = ${jump}
@export var gravity: float = ${gravity}

func _ready() -> void:
	add_to_group("player")

func _physics_process(delta: float) -> void:
	if not is_on_floor():
		velocity.y -= gravity * delta
	if Input.is_action_just_pressed("ui_accept") and is_on_floor():
		velocity.y = jump_velocity
	var input := Vector2(
		Input.get_axis("ui_left", "ui_right"),
		Input.get_axis("ui_up", "ui_down")
	)
	var direction := (transform.basis * Vector3(input.x, 0.0, input.y)).normalized()
	if direction.length() > 0.01:
		velocity.x = direction.x * speed
		velocity.z = direction.z * speed
	else:
		velocity.x = move_toward(velocity.x, 0.0, speed * 10.0 * delta)
		velocity.z = move_toward(velocity.z, 0.0, speed * 10.0 * delta)
	move_and_slide()
`;
}

function buildAiAgentBridgeScript(threeDimensional: boolean): string {
	if (threeDimensional) {
		return `extends Node
## O Code Local AI Agent Bridge (3D)
## Connects a local agent loop to scene actors. Zero network calls, Zero Data Retention.

signal observation_ready(observation: Dictionary)
signal action_dispatched(action: String, payload: Dictionary)

@export var agent_name: String = "OCodeLocalAgent"
@export var move_speed: float = ${formatScriptFloat(DEFAULT_SETTINGS['ai-sandbox'].speed)}
@export var detection_range: float = 10.0

var _step_count: int = 0
var _decision_log: Array[String] = []

func observe(actor: Node3D, target: Node3D) -> Dictionary:
	var delta: Vector3 = target.global_position - actor.global_position
	var observation := {
		"agent": agent_name,
		"step": _step_count,
		"distance": delta.length(),
		"direction": delta.normalized(),
		"in_range": delta.length() <= detection_range,
	}
	observation_ready.emit(observation)
	return observation

func dispatch_action(action: String, payload: Dictionary = {}) -> void:
	_step_count += 1
	_decision_log.append(action)
	action_dispatched.emit(action, payload)
`;
	}
	return `extends Node
## O Code Local AI Agent Bridge (2D)
## Connects a local agent loop to scene actors. Zero network calls, Zero Data Retention.

signal observation_ready(observation: Dictionary)
signal action_dispatched(action: String, payload: Dictionary)

@export var agent_name: String = "OCodeLocalAgent"
@export var move_speed: float = 3.5
@export var detection_range: float = 220.0

var _step_count: int = 0
var _decision_log: Array[String] = []

func observe(actor: Node2D, target: Node2D) -> Dictionary:
	var delta: Vector2 = target.global_position - actor.global_position
	var observation := {
		"agent": agent_name,
		"step": _step_count,
		"distance": delta.length(),
		"direction": delta.normalized(),
		"in_range": delta.length() <= detection_range,
	}
	observation_ready.emit(observation)
	return observation

func dispatch_action(action: String, payload: Dictionary = {}) -> void:
	_step_count += 1
	_decision_log.append(action)
	action_dispatched.emit(action, payload)
`;
}

function buildProjectGodotFile(projectName: string, template: GodotProjectTemplate, settings: IGodotGameSettings): string {
	const is3D = template === '3d-arena' || template === 'ai-sandbox';
	const viewportWidth = 960;
	const viewportHeight = 540;
	const gravity2d = is3D ? DEFAULT_SETTINGS['2d-platformer'].gravity : (settings.gravity || DEFAULT_SETTINGS['2d-platformer'].gravity);
	const gravity3d = is3D ? (settings.gravity || DEFAULT_SETTINGS['3d-arena'].gravity) : DEFAULT_SETTINGS['3d-arena'].gravity;
	return `; Engine configuration file.
; O Code Embedded Godot Core - generated locally with Zero Data Retention.

config_version=5

[application]

config/name="${escapeGodotString(projectName)}"
run/main_scene="res://scenes/main.tscn"
config/features=PackedStringArray("4.3", "GL Compatibility")

[display]

window/size/viewport_width=${viewportWidth}
window/size/viewport_height=${viewportHeight}
window/stretch/mode="${is3D ? 'disabled' : 'canvas_items'}"
${is3D ? 'window/stretch/aspect="expand"' : ''}

[rendering]

renderer/rendering_method="gl_compatibility"
renderer/rendering_method.mobile="gl_compatibility"
environment/defaults/default_clear_color=Color(0, 0, 0, 1)

[physics]

2d/default_gravity=${formatScriptFloat(gravity2d)}
3d/default_gravity=${formatScriptFloat(gravity3d)}
`;
}

function buildProjectBundle(name: string, template: GodotProjectTemplate, options: ITemplateBuildOptions, prompt?: string): IGodotProjectBundle {
	const projectName = name.trim() || 'O Code Godot Project';
	const scene = template === '2d-platformer'
		? build2DPlatformerScene(options)
		: template === 'topdown-rpg'
			? buildTopdownRpgScene(options)
			: build3DArenaScene(options, template === 'ai-sandbox');
	const threeDimensional = template === '3d-arena' || template === 'ai-sandbox';
	const files: Record<string, string> = {
		'project.godot': buildProjectGodotFile(projectName, template, options.settings),
		'scenes/main.tscn': serializeTscn(scene),
		'scripts/player.gd': buildPlayerScript(template, options.settings),
		'scripts/ai_agent_bridge.gd': buildAiAgentBridgeScript(threeDimensional),
	};
	return {
		projectName,
		template,
		scene,
		files,
		prompt,
		settings: options.settings,
	};
}

/**
 * Scaffolds a complete, valid Godot 4 project for one of the four starter
 * templates. Returns the parsed scene plus the exact file contents for
 * `project.godot`, `scenes/main.tscn`, `scripts/player.gd`, and
 * `scripts/ai_agent_bridge.gd`.
 */
export function scaffoldGodotProject(projectName: string, template: GodotProjectTemplate): IGodotProjectBundle {
	const safeTemplate = GODOT_TEMPLATES.includes(template) ? template : '2d-platformer';
	return buildProjectBundle(projectName, safeTemplate, defaultTemplateOptions(safeTemplate));
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
	if (!Number.isFinite(value)) {
		return fallback;
	}
	return Math.max(min, Math.min(max, Math.round(value)));
}

function extractPromptName(prompt: string): string {
	const quoted = /(?:name|ad|isim)\s+["']([^"']{2,48})["']/i.exec(prompt) ?? /["']([^"']{2,48})["']/.exec(prompt);
	if (quoted) {
		return quoted[1].trim();
	}
	const collapsed = prompt.replace(/\s+/g, ' ').trim();
	if (!collapsed) {
		return 'O Code Prompt Scene';
	}
	const words = collapsed.split(' ').slice(0, 6).join(' ');
	const truncated = words.length > 44 ? `${words.slice(0, 41).trim()}...` : words;
	return truncated.charAt(0).toUpperCase() + truncated.slice(1);
}

/**
 * Deterministically converts a natural-language prompt into a complete Godot 4
 * project bundle. Recognizes 2D vs 3D themes, template keywords (platformer,
 * arena, topdown RPG, AI sandbox), entity counts, gravity, speed, and lights.
 */
export function generateGodotFromPrompt(prompt: string): IGodotProjectBundle {
	const text = typeof prompt === 'string' ? prompt : '';
	const lower = text.toLowerCase();

	let template: GodotProjectTemplate;
	if (/ai|agent|sandbox|simulation|yapay\s*zeka|simulasyon|sim\u00fclasyon/.test(lower)) {
		template = 'ai-sandbox';
	} else if (/topdown|top-down|rpg|dungeon|roguelike|\u00fcstten|ustten/.test(lower)) {
		template = 'topdown-rpg';
	} else if (/3d|3b|arena|shooter|fps|combat|sava\u015f|savas/.test(lower)) {
		template = '3d-arena';
	} else if (/platform|jump|z\u0131pla|zipla|runner|2d|2b/.test(lower)) {
		template = '2d-platformer';
	} else {
		template = /3/.test(lower) ? '3d-arena' : '2d-platformer';
	}

	const options = defaultTemplateOptions(template);
	const enemyMatch = /(\d+)\s+(?:enemies|enemy|d\u00fc\u015fman)/i.exec(lower);
	if (enemyMatch) {
		options.enemies = clampInt(parseInt(enemyMatch[1], 10), 1, 12, options.enemies);
	}
	const coinMatch = /(\d+)\s+(?:coins|coin|gold|alt\u0131n)/i.exec(lower);
	if (coinMatch) {
		options.coins = clampInt(parseInt(coinMatch[1], 10), 1, 20, options.coins);
	}
	const platformMatch = /(\d+)\s+(?:platforms|platform|platformu)/i.exec(lower);
	if (platformMatch) {
		options.platforms = clampInt(parseInt(platformMatch[1], 10), 1, 10, options.platforms);
	}
	const lightMatch = /(\d+)\s+(?:lights|light|\u0131\u015f\u0131k)/i.exec(lower);
	if (lightMatch) {
		options.extraLights = clampInt(parseInt(lightMatch[1], 10), 0, 4, options.extraLights);
	}

	const gravityMatch = /(?:gravity|yer\s*cekimi|yer\s*cismi)\s*[:=]?\s*(\d+(?:\.\d+)?)/i.exec(lower);
	const speedMatch = /(?:speed|h\u0131z)\s*[:=]?\s*(\d+(?:\.\d+)?)/i.exec(lower);
	let settings = { ...options.settings };
	if (gravityMatch) {
		const parsedGravity = parseFloat(gravityMatch[1]);
		if (Number.isFinite(parsedGravity) && parsedGravity > 0) {
			settings = { ...settings, gravity: Math.min(5000, parsedGravity) };
		}
	}
	if (speedMatch) {
		const parsedSpeed = parseFloat(speedMatch[1]);
		if (Number.isFinite(parsedSpeed) && parsedSpeed > 0) {
			const maxSpeed = template === '2d-platformer' || template === 'topdown-rpg' ? 1200 : 40;
			settings = { ...settings, speed: Math.min(maxSpeed, parsedSpeed) };
		}
	}
	options.settings = settings;
	if (/s\u0131f\u0131r\s*yer\s*cekimi|zero\s*gravity/.test(lower)) {
		options.settings = { ...options.settings, gravity: 0 };
	}

	return buildProjectBundle(extractPromptName(text), template, options, text);
}

//#endregion
