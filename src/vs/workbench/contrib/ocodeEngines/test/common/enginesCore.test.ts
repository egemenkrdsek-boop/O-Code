/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import {
	createAICodeWalkthroughComposition,
	createOCodeLaunchReelComposition,
	createVerticalShortsPromoComposition,
	easingInCubic,
	easingLinear,
	easingOutBack,
	easingOutCubic,
	easingOutExpo,
	evaluateCompositionAtFrame,
	evaluateKeyframeTrack,
	evaluateLayerAtFrame,
	evaluateMotionEasing,
	generateMotionFromPrompt,
	getMotionPreset,
	getMotionPresets,
	parseMotionComposition,
	serializeMotionComposition,
	solveSpring,
} from '../../common/motionCore.js';
import {
	addPrimitiveToScene,
	computeFaceNormals,
	computeMeshBounds,
	createCone,
	createCube,
	createCylinder,
	createOCode3DLogo,
	createOCode3DLogoParts,
	createOCodeLogoScene,
	createTerrainGrid,
	createTorus,
	createUvSphere,
	exportSceneObjBundle,
	exportSceneToBlenderPython,
	exportSceneToMtl,
	exportSceneToObj,
	exportSceneToStl,
	generateBlenderFromPrompt,
	getBlenderSceneBaseName,
	getOCodeLogoGrid,
	removeBlenderObject,
	transformPoint,
	transformMesh,
} from '../../common/blenderCore.js';
import {
	findGodotNode,
	flattenGodotSceneTree,
	generateGodotFromPrompt,
	getGodotNodeShapeSize,
	parseGodotPropertyValue,
	parseTscn,
	resolveGodotNodePath,
	scaffoldGodotProject,
	serializeGodotPropertyValue,
	serializeTscn,
} from '../../common/godotCore.js';
import { renderEnginesLauncherHtml, renderEnginesStudioHtml, isTurkishLanguage } from '../../browser/enginesStudioHtml.js';
import {
	detectOfficeMode,
	evaluateSpreadsheet,
	generateOfficeFromPrompt,
	getDefaultPresentation,
	getDefaultSpreadsheet,
	getDefaultWriterDocument,
	serializeCsv,
	serializeFodp,
	serializeFods,
	serializeFodt,
	serializeWriterMarkdown,
	slugifyOfficePrompt,
	toOpenFormula,
} from '../../common/libreofficeCore.js';
import { getOfficialEngineDownloadUrl, OCodeEngineProcessInternals } from '../../../../../platform/ocode/node/ocodeEngineProcessService.js';
import { GodotProjectTemplate, ILibreOfficeOfficeBundle, IMotionComposition, IMotionLayer } from '../../../../../platform/ocode/common/ocodeEnginesTypes.js';

function assertFiniteVec(values: readonly number[], label: string): void {
	assert.ok(values.every(value => Number.isFinite(value)), `${label} must be finite`);
}

function approx(actual: number, expected: number, epsilon = 1e-6): void {
	assert.ok(Math.abs(actual - expected) <= epsilon, `Expected ${actual} to be within ${epsilon} of ${expected}`);
}

function assertWellFormedXml(xml: string): void {
	const stack: string[] = [];
	let index = 0;
	while (index < xml.length) {
		const open = xml.indexOf('<', index);
		if (open < 0) {
			break;
		}
		const close = xml.indexOf('>', open);
		assert.ok(close > open, 'unterminated XML tag');
		const inner = xml.slice(open + 1, close);
		index = close + 1;
		if (inner.startsWith('?') || inner.startsWith('!')) {
			continue;
		}
		if (inner.startsWith('/')) {
			const name = inner.slice(1).trim();
			assert.strictEqual(stack.pop(), name, 'mismatched XML closing tag');
			continue;
		}
		const selfClosing = inner.endsWith('/');
		const body = selfClosing ? inner.slice(0, -1) : inner;
		const nameMatch = /^[^\s]+/.exec(body);
		assert.ok(nameMatch, 'XML tag must have a name');
		if (!selfClosing) {
			stack.push(nameMatch[0]);
		}
	}
	assert.deepStrictEqual(stack, [], 'XML must be well-formed with no unclosed tags');
}

function extractMainScript(html: string): string {
	const dataScriptIndex = html.indexOf('<script id="ocode-engines-data"');
	const afterData = html.indexOf('</script>', dataScriptIndex) + '</script>'.length;
	const start = html.indexOf('<script>', afterData) + '<script>'.length;
	const end = html.lastIndexOf('</script>');
	return html.slice(start, end);
}

suite('O Code Embedded Engines - Godot Engine Core', () => {

	test('parses and serializes .tscn scenes with a lossless roundtrip', () => {
		const source = [
			'[gd_scene load_steps=3 format=3 uid="uid://ocode-test"]',
			'',
			'[ext_resource type="Script" path="res://scripts/player.gd" id="1_player"]',
			'',
			'[sub_resource type="RectangleShape2D" id="Rect_1"]',
			'size = Vector2(24, 32)',
			'',
			'[node name="Main" type="Node2D"]',
			'',
			'[node name="Player" type="CharacterBody2D" parent="."]',
			'position = Vector2(120, 240)',
			'rotation = 0.5',
			'scale = Vector2(1, 1)',
			'script = ExtResource("1_player")',
			'collision_layer = 1',
			'player_title = "O Code Hero"',
			'invulnerable = true',
			'',
			'[node name="CollisionShape2D" type="CollisionShape2D" parent="Player"]',
			'shape = SubResource("Rect_1")',
			'',
			'[node name="Marker" type="Node3D" parent="."]',
			'position = Vector3(1.5, 2.5, -3.5)',
			'rotation = Vector3(0.1, 0.2, 0.3)',
			'scale = Vector3(2, 2, 2)',
			'',
			'[node name="Tint" type="ColorRect" parent="."]',
			'color = Color(1, 0, 0, 1)',
		].join('\n');

		const parsed = parseTscn(source);
		assert.deepStrictEqual({
			format: parsed.format,
			uid: parsed.uid,
			loadSteps: parsed.loadSteps,
			extCount: parsed.extResources.length,
			subCount: parsed.subResources.length,
			nodePaths: flattenGodotSceneTree(parsed).map(entry => `${entry.depth}:${entry.path}:${entry.node.type}`),
		}, {
			format: 3,
			uid: 'uid://ocode-test',
			loadSteps: 3,
			extCount: 1,
			subCount: 1,
			nodePaths: ['0:.:Node2D', '1:Player:CharacterBody2D', '2:Player/CollisionShape2D:CollisionShape2D', '1:Marker:Node3D', '1:Tint:ColorRect'],
		});

		const player = findGodotNode(parsed, 'Player');
		assert.ok(player);
		assert.deepStrictEqual({
			position: player.position,
			rotation: player.rotation,
			scale: player.scale,
			propertyKeys: Object.keys(player.properties),
			script: player.properties['script'],
			layer: player.properties['collision_layer'],
			title: player.properties['player_title'],
			invulnerable: player.properties['invulnerable'],
		}, {
			position: [120, 240, 0],
			rotation: [0.5, 0, 0],
			scale: [1, 1, 1],
			propertyKeys: ['script', 'collision_layer', 'player_title', 'invulnerable'],
			script: { raw: 'ExtResource("1_player")' },
			layer: 1,
			title: 'O Code Hero',
			invulnerable: true,
		});

		const reparsed = parseTscn(serializeTscn(parsed));
		assert.deepStrictEqual(reparsed, parsed);
		assert.strictEqual(resolveGodotNodePath(player), 'Player');
		assert.deepStrictEqual(getGodotNodeShapeSize(parsed, player), [24, 32, 1]);
	});

	test('round-trips Godot property values and escapes strings', () => {
		const values = [true, false, 42, 1.25, 'hello "O Code"', [10, 20], [1, 2, 3], [1, 0, 0, 1], { raw: 'ExtResource("1_script")' }] as const;
		const serialized = values.map(value => serializeGodotPropertyValue(value as never));
		const parsed = serialized.map(text => parseGodotPropertyValue(text));
		assert.deepStrictEqual(parsed, values);
		assert.deepStrictEqual({
			string: serialized[4],
			vector2: serialized[5],
			vector3: serialized[6],
			color: serialized[7],
			raw: serialized[8],
		}, {
			string: '"hello \\"O Code\\""',
			vector2: 'Vector2(10, 20)',
			vector3: 'Vector3(1, 2, 3)',
			color: 'Color(1, 0, 0, 1)',
			raw: 'ExtResource("1_script")',
		});
	});

	test('scaffolds all four Godot 4 templates as valid parseable projects', () => {
		const templates: GodotProjectTemplate[] = ['2d-platformer', '3d-arena', 'topdown-rpg', 'ai-sandbox'];
		const summary = templates.map(template => {
			const bundle = scaffoldGodotProject(`O Code ${template}`, template);
			const fileNames = Object.keys(bundle.files).sort();
			const reparsed = parseTscn(bundle.files['scenes/main.tscn']);
			const roundtrip = parseTscn(serializeTscn(reparsed));
			assert.deepStrictEqual(roundtrip, reparsed);
			assert.ok(bundle.files['scenes/main.tscn'].startsWith('[gd_scene '));
			assert.ok(bundle.files['project.godot'].includes(`config/name="O Code ${template}"`));
			assert.ok(bundle.files['project.godot'].includes('run/main_scene="res://scenes/main.tscn"'));
			assert.ok(bundle.files['scripts/player.gd'].includes(`extends ${template === '2d-platformer' || template === 'topdown-rpg' ? 'CharacterBody2D' : 'CharacterBody3D'}`));
			assert.ok(bundle.files['scripts/player.gd'].includes('@export var speed'));
			assert.ok(bundle.files['scripts/ai_agent_bridge.gd'].includes('func observe'));
			const root = bundle.scene.nodes.find(node => node.parent === undefined);
			const player = bundle.scene.nodes.find(node => node.type === 'CharacterBody2D' || node.type === 'CharacterBody3D');
			assert.ok(root && player);
			const shapeSize = getGodotNodeShapeSize(bundle.scene, player);
			return {
				template,
				fileNames,
				rootType: root.type,
				playerType: player.type,
				nodeCount: reparsed.nodes.length,
				extCount: reparsed.extResources.length,
				hasExtScript: reparsed.extResources.some(resource => resource.type === 'Script' && resource.path === 'res://scripts/player.gd'),
				playerShape: shapeSize ? shapeSize.slice(0, 2) : null,
			};
		});

		assert.deepStrictEqual(summary, [
			{ template: '2d-platformer', fileNames: ['project.godot', 'scenes/main.tscn', 'scripts/ai_agent_bridge.gd', 'scripts/player.gd'], rootType: 'Node2D', playerType: 'CharacterBody2D', nodeCount: 51, extCount: 1, hasExtScript: true, playerShape: [28, 36] },
			{ template: '3d-arena', fileNames: ['project.godot', 'scenes/main.tscn', 'scripts/ai_agent_bridge.gd', 'scripts/player.gd'], rootType: 'Node3D', playerType: 'CharacterBody3D', nodeCount: 50, extCount: 1, hasExtScript: true, playerShape: [0.9, 1.8] },
			{ template: 'topdown-rpg', fileNames: ['project.godot', 'scenes/main.tscn', 'scripts/ai_agent_bridge.gd', 'scripts/player.gd'], rootType: 'Node2D', playerType: 'CharacterBody2D', nodeCount: 79, extCount: 1, hasExtScript: true, playerShape: [26, 30] },
			{ template: 'ai-sandbox', fileNames: ['project.godot', 'scenes/main.tscn', 'scripts/ai_agent_bridge.gd', 'scripts/player.gd'], rootType: 'Node3D', playerType: 'CharacterBody3D', nodeCount: 55, extCount: 2, hasExtScript: true, playerShape: [0.9, 1.8] },
		]);
	});

	test('generates deterministic scenes from natural-language prompts', () => {
		const arenaPrompt = '3D arena with 6 enemies, 8 coins and 3 platforms gravity 24 speed 8';
		const arenaA = generateGodotFromPrompt(arenaPrompt);
		const arenaB = generateGodotFromPrompt(arenaPrompt);
		assert.deepStrictEqual(arenaA, arenaB);
		assert.deepStrictEqual({
			template: arenaA.template,
			enemies: arenaA.scene.nodes.filter(node => node.name.startsWith('Enemy')).length,
			coins: arenaA.scene.nodes.filter(node => node.name.startsWith('Coin')).length,
			platforms: arenaA.scene.nodes.filter(node => node.name.startsWith('Platform')).length,
			settings: arenaA.settings,
			prompt: arenaA.prompt,
		}, {
			template: '3d-arena',
			enemies: 6,
			coins: 8,
			platforms: 3,
			settings: { speed: 8, gravity: 24, jumpVelocity: 6 },
			prompt: arenaPrompt,
		});

		const platformer = generateGodotFromPrompt('2D platformer for "Neon Runner" with 2 enemies, 7 coins and gravity 900');
		assert.deepStrictEqual({
			template: platformer.template,
			projectName: platformer.projectName,
			enemies: platformer.scene.nodes.filter(node => node.name.startsWith('Enemy')).length,
			coins: platformer.scene.nodes.filter(node => node.name.startsWith('Coin')).length,
			gravity: platformer.settings?.gravity,
		}, {
			template: '2d-platformer',
			projectName: 'Neon Runner',
			enemies: 2,
			coins: 7,
			gravity: 900,
		});

		const topdown = generateGodotFromPrompt('topdown rpg with 4 enemies and 10 coins');
		const aiSandbox = generateGodotFromPrompt('ai sandbox simulation with 5 coins');
		assert.deepStrictEqual({
			topdown: topdown.template,
			aiSandbox: aiSandbox.template,
			aiHasBridge: aiSandbox.scene.extResources.some(resource => resource.path === 'res://scripts/ai_agent_bridge.gd'),
			roundtripOk: JSON.stringify(parseTscn(serializeTscn(parseTscn(platformer.files['scenes/main.tscn'])))) === JSON.stringify(parseTscn(platformer.files['scenes/main.tscn'])),
		}, {
			topdown: 'topdown-rpg',
			aiSandbox: 'ai-sandbox',
			aiHasBridge: true,
			roundtripOk: true,
		});
	});
});

suite('O Code Embedded Engines - Blender 3D Core', () => {

	test('generates valid procedural meshes with unit face normals', () => {
		const meshes = {
			cube: createCube(2),
			sphere: createUvSphere(1, 12, 6),
			cylinder: createCylinder(1, 2, 12),
			torus: createTorus(1, 0.3, 16, 8),
			cone: createCone(1, 2, 12),
			terrain: createTerrainGrid(6, 6, 8, 0.8, 7),
		};
		const summary: Record<string, { verts: number; faces: number; unitNormals: boolean; indicesValid: boolean }> = {};
		for (const [name, mesh] of Object.entries(meshes)) {
			assert.strictEqual(mesh.normals.length, mesh.faces.length, `${name} normals aligned with faces`);
			const indicesValid = mesh.faces.every(face => face.length >= 3 && face.every(index => index >= 0 && index < mesh.vertices.length));
			const unitNormals = mesh.normals.every(normal => {
				assertFiniteVec(normal, name);
				return Math.abs(Math.hypot(normal[0], normal[1], normal[2]) - 1) < 1e-6;
			});
			assert.ok(indicesValid, `${name} indices valid`);
			for (const vertex of mesh.vertices) {
				assertFiniteVec(vertex, name);
			}
			summary[name] = { verts: mesh.vertices.length, faces: mesh.faces.length, unitNormals, indicesValid };
		}
		assert.deepStrictEqual(summary, {
			cube: { verts: 8, faces: 6, unitNormals: true, indicesValid: true },
			sphere: { verts: 62, faces: 72, unitNormals: true, indicesValid: true },
			cylinder: { verts: 26, faces: 36, unitNormals: true, indicesValid: true },
			torus: { verts: 128, faces: 128, unitNormals: true, indicesValid: true },
			cone: { verts: 14, faces: 24, unitNormals: true, indicesValid: true },
			terrain: { verts: 81, faces: 64, unitNormals: true, indicesValid: true },
		});
	});

	test('builds the iconic extruded voxel O Code 3D logo with white cloud and crimson V emblem', () => {
		const grid = getOCodeLogoGrid();
		assert.strictEqual(grid.length, 60);
		assert.ok(grid.every(row => row.length === 88));
		assert.ok(grid.some(row => row.includes('W')));
		assert.ok(grid.some(row => row.includes('R')));

		// Official O Code logo silhouette: pointed stepped white cloud peak, hollow ring,
		// crimson stepped V arms and a forked twin-leg tail below the V vertex.
		const filled = (row: string): number => row.split('').filter(ch => ch !== '.').length;
		const redRuns = (row: string): number => (row.match(/R+/g) ?? []).length;
		assert.ok(!grid[0].includes('R') && filled(grid[0]) > 0 && filled(grid[0]) < filled(grid[4]), 'cloud peak tapers upward');
		assert.ok(!grid[59].includes('R') && filled(grid[59]) > filled(grid[0]), 'flat stepped cloud base');
		assert.strictEqual(redRuns(grid[27]), 2, 'crimson V arms are separated by the hollow centre');
		assert.strictEqual(redRuns(grid[51]), 2, 'crimson tail forks into two legs');
		assert.strictEqual(redRuns(grid[52]), 2, 'forked tail legs reach the bottom');
		assert.ok(!grid[58].includes('R') && filled(grid[58]) > 0, 'bottom rows are pure white cloud');

		const logo = createOCode3DLogo();
		const bounds = computeMeshBounds(logo);
		const whiteFaces = (logo.faceColors ?? []).filter(color => color === '#FFFFFF').length;
		const crimsonFaces = (logo.faceColors ?? []).filter(color => color === '#FF0000').length;
		const parts = createOCode3DLogoParts();
		assert.strictEqual(logo.normals.length, logo.faces.length);
		assert.strictEqual(logo.faceColors?.length, logo.faces.length);
		assert.strictEqual(parts.cloud.faces.length + parts.emblem.faces.length, logo.faces.length);
		assert.strictEqual(parts.cloud.color, '#FFFFFF');
		assert.strictEqual(parts.emblem.color, '#FF0000');
		assert.strictEqual(parts.cloud.faceColors, undefined);
		assert.strictEqual(parts.emblem.faceColors, undefined);
		assert.deepStrictEqual({
			whiteFaces: whiteFaces > 0,
			crimsonFaces: crimsonFaces > 0,
			emblemFaces: parts.emblem.faces.length > 0,
			cloudFaces: parts.cloud.faces.length > 0,
			width: Math.round(bounds.size[0] * 10) / 10,
			height: Math.round(bounds.size[1] * 10) / 10,
			depth: Math.round(bounds.size[2] * 10) / 10,
		}, {
			whiteFaces: true,
			crimsonFaces: true,
			emblemFaces: true,
			cloudFaces: true,
			width: 8.8,
			height: 6,
			depth: 1,
		});
	});

	test('applies mesh transforms, scene composition and OBJ / MTL / STL / bpy exports', () => {
		const transformed = transformMesh(createCube(2), { position: [10, 0, 0], rotation: [0, 90, 0], scale: [2, 1, 1] });
		const bounds = computeMeshBounds(transformed);
		const point = transformPoint([1, 0, 0], { position: [10, 0, 0], rotation: [0, 90, 0], scale: [2, 1, 1] });
		assertFiniteVec(point, 'transformPoint');
		assert.deepStrictEqual({
			pointX: Math.round(point[0] * 1000) / 1000,
			pointY: Math.round(point[1] * 1000) / 1000,
			pointZ: Math.round(point[2] * 1000) / 1000,
			rotatedWidth: Math.round(bounds.size[0] * 1000) / 1000,
			rotatedDepth: Math.round(bounds.size[2] * 1000) / 1000,
		}, {
			pointX: 10,
			pointY: 0,
			pointZ: -2,
			rotatedWidth: 2,
			rotatedDepth: 4,
		});

		let scene = createOCodeLogoScene();
		assert.deepStrictEqual({
			objects: scene.objects.map(object => `${object.name}:${object.materialId}`),
			hasCamera: scene.camera.fov > 0,
			lightCount: scene.lights.length,
			crimsonMaterial: scene.materials.find(material => material.name === 'ocode_crimson')?.baseColor,
			baseName: getBlenderSceneBaseName(scene),
		}, {
			objects: ['O Code Cloud:ocode_white', 'O Code V Emblem:ocode_crimson'],
			hasCamera: true,
			lightCount: 3,
			crimsonMaterial: '#FF0000',
			baseName: 'o_code_3d_logo',
		});

		scene = addPrimitiveToScene(scene, 'cube');
		scene = addPrimitiveToScene(scene, 'terrain');
		assert.strictEqual(scene.objects.length, 4);
		scene = removeBlenderObject(scene, scene.objects[scene.objects.length - 1].id);
		assert.strictEqual(scene.objects.length, 3);

		const objBundle = exportSceneObjBundle(scene);
		const obj = objBundle.obj;
		const mtl = objBundle.mtl;
		const objLines = obj.split('\n');
		const faceLines = objLines.filter(line => line.startsWith('f '));
		const vertexLines = objLines.filter(line => line.startsWith('v '));
		const normalLines = objLines.filter(line => line.startsWith('vn '));
		assert.ok(obj.includes('mtllib o_code_3d_logo.mtl'));
		assert.ok(obj.includes('o O_Code_Cloud'));
		assert.ok(obj.includes('usemtl ocode_white'));
		assert.ok(obj.includes('usemtl ocode_crimson'));
		assert.ok(faceLines.every(line => /^f (?:\d+\/\/\d+ ){3,}\d+\/\/\d+$/.test(line)));
		assert.ok(vertexLines.length > 0 && normalLines.length > 0);
		assert.ok(!obj.includes('NaN') && !obj.includes('undefined'));
		assert.ok(mtl.includes('newmtl ocode_white') && mtl.includes('newmtl ocode_crimson'));
		assert.ok(mtl.includes('Kd 1 0 0'));
		assert.ok(mtl.includes('Ke 1 0 0'));

		const stl = exportSceneToStl(scene);
		const facetCount = (stl.match(/facet normal /g) ?? []).length;
		assert.ok(stl.startsWith('solid o_code_3d_logo\n'));
		assert.ok(stl.trimEnd().endsWith('endsolid o_code_3d_logo'));
		assert.ok(facetCount > 0);
		assert.ok(!stl.includes('NaN'));
		const expectedTriangles = scene.objects.reduce((total, object) => total + transformMesh(object.mesh, object.transform).faces.reduce((sum, face) => sum + Math.max(0, face.length - 2), 0), 0);
		assert.strictEqual(facetCount, expectedTriangles);

		const python = exportSceneToBlenderPython(scene);
		assert.deepStrictEqual({
			hasImport: python.includes('import bpy'),
			hasMathutils: python.includes('from mathutils import Vector'),
			hasPrincipled: python.includes('Principled BSDF'),
			hasMaterialFactory: python.includes('def make_material('),
			hasMeshFactory: python.includes('def add_mesh_object('),
			hasCloudObject: python.includes('add_mesh_object("O Code Cloud"'),
			hasCamera: python.includes('bpy.data.cameras.new("OCodeCamera")'),
			hasLights: python.includes('bpy.data.lights.new('),
			hasRender: python.includes('bpy.ops.render.render(write_still=True)'),
			hasOutputPath: python.includes('_render.png'),
			balancedParens: (python.match(/\(/g) ?? []).length === (python.match(/\)/g) ?? []).length,
			balancedBrackets: (python.match(/\[/g) ?? []).length === (python.match(/\]/g) ?? []).length,
			clean: !python.includes('NaN') && !python.includes('undefined'),
		}, {
			hasImport: true,
			hasMathutils: true,
			hasPrincipled: true,
			hasMaterialFactory: true,
			hasMeshFactory: true,
			hasCloudObject: true,
			hasCamera: true,
			hasLights: true,
			hasRender: true,
			hasOutputPath: true,
			balancedParens: true,
			balancedBrackets: true,
			clean: true,
		});

		// Direct exporters remain consistent.
		assert.strictEqual(exportSceneToObj(scene), obj);
		assert.strictEqual(exportSceneToMtl(scene), mtl);
		assert.strictEqual(computeFaceNormals(createCube(1).vertices, createCube(1).faces).length, 6);
	});

	test('maps natural-language 3D prompts into deterministic multi-object scenes', () => {
		const terrainPrompt = 'low poly terrain with 5 rocks and red sun';
		const terrainA = generateBlenderFromPrompt(terrainPrompt);
		const terrainB = generateBlenderFromPrompt(terrainPrompt);
		assert.deepStrictEqual(terrainA, terrainB);
		assert.ok(terrainA.scene.objects.length >= 6);
		assert.ok(terrainA.scene.objects.some(object => object.kind === 'terrain'));
		assert.ok(terrainA.pythonScript.includes('import bpy'));
		assert.ok(terrainA.summary.includes('objects'));
		assert.strictEqual(terrainA.objectCount, terrainA.scene.objects.length);

		const logo = generateBlenderFromPrompt('O Code 3D logo on black background');
		const city = generateBlenderFromPrompt('voxel city with 6 cubes');
		const podium = generateBlenderFromPrompt('product podium showcase with torus');
		assert.deepStrictEqual({
			logoObjects: logo.scene.objects.map(object => object.name),
			cityBuildings: city.scene.objects.filter(object => object.kind === 'cube').length,
			cityFirstKind: city.scene.objects[0].kind,
			podiumKind: podium.scene.objects[0].kind,
			podiumHasTorus: podium.scene.objects.some(object => object.kind === 'torus'),
		}, {
			logoObjects: ['O Code Cloud', 'O Code V Emblem'],
			cityBuildings: 6,
			cityFirstKind: 'terrain',
			podiumKind: 'cylinder',
			podiumHasTorus: true,
		});
	});
});

suite('O Code Embedded Engines - Motion Video Core', () => {

	test('computes easing curves and analytical spring physics', () => {
		const samples = [0, 0.25, 0.5, 0.75, 1];
		assert.deepStrictEqual(samples.map(easingLinear), [0, 0.25, 0.5, 0.75, 1]);
		approx(easingInCubic(0.5), 0.125);
		approx(easingOutCubic(0.5), 0.875);
		approx(easingOutExpo(0), 0);
		approx(easingOutExpo(1), 1);
		approx(easingOutBack(0), 0, 1e-9);
		approx(easingOutBack(1), 1, 1e-9);
		assert.ok(easingOutBack(0.6) > 1, 'easeOutBack overshoots');
		approx(easingOutCubic(-2), 0);
		approx(easingOutCubic(4), 1);

		approx(solveSpring(0), 0);
		approx(solveSpring(-1), 0);
		assert.ok(solveSpring(5) > 0.999 && solveSpring(5) < 1.001);
		const underdampedSamples = [0.15, 0.25, 0.35, 0.45, 0.6].map(t => solveSpring(t, 170, 12, 1));
		assert.ok(Math.max(...underdampedSamples) > 1.0, 'underdamped spring overshoots');
		const critical = solveSpring(0.2, 100, 20, 1);
		const overdamped = solveSpring(0.2, 100, 40, 1);
		assert.ok(critical > 0 && critical < 1);
		assert.ok(overdamped > 0 && overdamped < critical);
		assert.ok(Number.isFinite(solveSpring(1, 0, -5, 0)));
		approx(evaluateMotionEasing('spring', 0), 0);
		approx(evaluateMotionEasing('spring', 6), 1, 0.02);
	});

	test('evaluates keyframe tracks and layer states across frame ranges', () => {
		const track = {
			property: 'x' as const,
			keyframes: [
				{ frame: 0, value: 0, easing: 'easeOutCubic' as const },
				{ frame: 60, value: 100, easing: 'linear' as const },
			],
		};
		approx(evaluateKeyframeTrack(track, 0), 0);
		approx(evaluateKeyframeTrack(track, 30), 87.5, 1e-6);
		approx(evaluateKeyframeTrack(track, 60), 100);
		approx(evaluateKeyframeTrack(track, 120), 100);
		approx(evaluateKeyframeTrack(track, -10), 0);

		const springTrack = {
			property: 'scale' as const,
			keyframes: [{ frame: 0, value: 0.5, easing: 'spring' as const, stiffness: 180, damping: 14, mass: 1 }, { frame: 30, value: 1 }],
		};
		const springMid = evaluateKeyframeTrack(springTrack, 4);
		assert.ok(springMid > 0.5);

		const layer: IMotionLayer = {
			id: 'layer-1',
			name: 'Test Layer',
			type: 'text',
			startFrame: 10,
			endFrame: 50,
			x: 40,
			y: 80,
			scale: 1,
			opacity: 1,
			tracks: [
				{ property: 'x', keyframes: [{ frame: 10, value: 40, easing: 'linear' }, { frame: 50, value: 240 }] },
				{ property: 'opacity', keyframes: [{ frame: 10, value: 0, easing: 'easeOutCubic' }, { frame: 30, value: 1 }] },
			],
		};
		const before = evaluateLayerAtFrame(layer, 0, 30);
		const mid = evaluateLayerAtFrame(layer, 30, 30);
		const after = evaluateLayerAtFrame(layer, 60, 30);
		approx(before.opacity, 0);
		approx(before.progress, 0);
		approx(mid.x, 140);
		approx(mid.opacity, 1);
		approx(mid.progress, 0.5);
		approx(after.opacity, 0);
		approx(after.progress, 1);

		const defaultProgress = evaluateLayerAtFrame({ id: 'bare', name: 'Bare', type: 'shape', startFrame: 0, endFrame: 100, x: 0, y: 0 }, 25, 30);
		approx(defaultProgress.progress, 0.25);
	});

	test('provides three flagship presets with valid finite evaluation at start, middle, and end', () => {
		const launch = createOCodeLaunchReelComposition();
		const walkthrough = createAICodeWalkthroughComposition();
		const shorts = createVerticalShortsPromoComposition();
		const presets = getMotionPresets();
		assert.strictEqual(presets.length, 3);
		assert.deepStrictEqual(presets.map(preset => preset.id), [launch.id, walkthrough.id, shorts.id]);
		assert.deepStrictEqual(getMotionPreset('O Code Launch Reel')?.id, launch.id);
		assert.deepStrictEqual(getMotionPreset('vertical-shorts-promo')?.id, shorts.id);
		assert.strictEqual(getMotionPreset('missing'), undefined);

		const inspect = (composition: IMotionComposition) => {
			const ids = composition.layers.map(layer => layer.id);
			assert.strictEqual(new Set(ids).size, ids.length, `${composition.id} layer ids unique`);
			const frames = [0, Math.floor(composition.durationFrames / 2), composition.durationFrames];
			const evaluations = frames.map(frame => {
				const evaluated = evaluateCompositionAtFrame(composition, frame);
				let visible = 0;
				for (const entry of evaluated.layers) {
					const state = entry.state;
					for (const value of [state.x, state.y, state.scale, state.rotation, state.opacity, state.progress]) {
						assert.ok(Number.isFinite(value), `${composition.id}@${frame}:${entry.layer.id} finite`);
					}
					assert.ok(state.opacity >= 0 && state.opacity <= 1);
					assert.ok(state.progress >= 0 && state.progress <= 1);
					if (state.opacity > 0.01) {
						visible++;
					}
				}
				return { frame, visible: visible > 0, layerCount: evaluated.layers.length, timeSeconds: Math.round(evaluated.timeSeconds * 100) / 100 };
			});
			return {
				id: composition.id,
				name: composition.name,
				size: `${composition.width}x${composition.height}`,
				fps: composition.fps,
				durationFrames: composition.durationFrames,
				layerTypes: [...new Set(composition.layers.map(layer => layer.type))].sort(),
				hasZdrMetadata: composition.metadata?.zdr === true,
				evaluations,
			};
		};

		assert.deepStrictEqual([inspect(launch), inspect(walkthrough), inspect(shorts)], [
			{
				id: 'o-code-launch-reel', name: 'O Code Launch Reel', size: '1280x720', fps: 30, durationFrames: 150,
				layerTypes: ['ocode-logo', 'particles', 'progress-bar', 'shape', 'text'], hasZdrMetadata: true,
				evaluations: [{ frame: 0, visible: true, layerCount: 10, timeSeconds: 0 }, { frame: 75, visible: true, layerCount: 10, timeSeconds: 2.5 }, { frame: 150, visible: true, layerCount: 10, timeSeconds: 5 }],
			},
			{
				id: 'ai-code-walkthrough', name: 'AI Code Walkthrough', size: '1280x720', fps: 30, durationFrames: 180,
				layerTypes: ['code-block', 'progress-bar', 'shape', 'text'], hasZdrMetadata: true,
				evaluations: [{ frame: 0, visible: true, layerCount: walkthrough.layers.length, timeSeconds: 0 }, { frame: 90, visible: true, layerCount: walkthrough.layers.length, timeSeconds: 3 }, { frame: 180, visible: true, layerCount: walkthrough.layers.length, timeSeconds: 6 }],
			},
			{
				id: 'vertical-shorts-promo', name: 'Vertical Shorts Kinetic Promo', size: '1080x1920', fps: 30, durationFrames: 120,
				layerTypes: ['ocode-logo', 'particles', 'progress-bar', 'shape', 'text'], hasZdrMetadata: true,
				evaluations: [{ frame: 0, visible: true, layerCount: 12, timeSeconds: 0 }, { frame: 60, visible: true, layerCount: 12, timeSeconds: 2 }, { frame: 120, visible: true, layerCount: 12, timeSeconds: 4 }],
			},
		]);

		// Signature animations check.
		const launchMid = evaluateCompositionAtFrame(launch, 60);
		const logoMid = launchMid.layers.find(entry => entry.layer.type === 'ocode-logo');
		const codeMid = evaluateCompositionAtFrame(walkthrough, 90).layers.find(entry => entry.layer.type === 'code-block');
		const shortsMid = evaluateCompositionAtFrame(shorts, 60);
		assert.ok(logoMid && logoMid.state.opacity > 0.9);
		assert.ok(codeMid && codeMid.state.progress > 0.4 && codeMid.state.progress < 1);
		assert.ok(shortsMid.layers.find(entry => entry.layer.id === 'shorts-title-2')!.state.opacity > 0.9);
	});

	test('serializes, parses, and generates declarative .motion.json compositions from prompts', () => {
		const launch = createOCodeLaunchReelComposition();
		const json = serializeMotionComposition(launch);
		const parsed = parseMotionComposition(json);
		assert.deepStrictEqual(parsed, launch);
		assert.throws(() => parseMotionComposition('{not json'));
		assert.throws(() => parseMotionComposition('{"id":"x"}'));
		assert.throws(() => parseMotionComposition(JSON.stringify({ ...launch, layers: [{ id: 'bad', name: 'Bad', type: 'unknown', startFrame: 0, endFrame: 10, x: 0, y: 0 }] })));

		const verticalPrompt = 'vertical 6s promo for O Code with title "SHIP FASTER"';
		const verticalA = generateMotionFromPrompt(verticalPrompt);
		const verticalB = generateMotionFromPrompt(verticalPrompt);
		assert.deepStrictEqual(verticalA, verticalB);
		const codeComposition = generateMotionFromPrompt('walkthrough code reveal 60fps 4s square');
		const launchComposition = generateMotionFromPrompt('launch 5s for O Code');

		const summarize = (composition: IMotionComposition) => ({
			id: composition.id,
			name: composition.name,
			size: `${composition.width}x${composition.height}`,
			fps: composition.fps,
			durationFrames: composition.durationFrames,
			layerTypes: composition.layers.map(layer => layer.type),
			headline: composition.layers.find(layer => layer.id === 'prompt-headline')?.text,
			background: composition.backgroundColor,
			accent: composition.accentColor,
			zdr: composition.metadata?.zdr,
		});
		assert.deepStrictEqual(summarize(verticalA), {
			id: 'ship-faster-1080x1920',
			name: 'SHIP FASTER',
			size: '1080x1920',
			fps: 30,
			durationFrames: 180,
			layerTypes: ['shape', 'shape', 'particles', 'ocode-logo', 'text', 'text', 'shape', 'progress-bar'],
			headline: 'SHIP FASTER',
			background: '#000000',
			accent: '#FF0000',
			zdr: true,
		});
		assert.deepStrictEqual(summarize(codeComposition), {
			id: 'ai-code-walkthrough-1080x1080',
			name: 'AI Code Walkthrough',
			size: '1080x1080',
			fps: 60,
			durationFrames: 240,
			layerTypes: ['shape', 'shape', 'particles', 'ocode-logo', 'text', 'text', 'code-block', 'progress-bar'],
			headline: 'AI CODE WALKTHROUGH',
			background: '#000000',
			accent: '#FF0000',
			zdr: true,
		});
		assert.deepStrictEqual({
			name: launchComposition.name,
			size: `${launchComposition.width}x${launchComposition.height}`,
			fps: launchComposition.fps,
			durationFrames: launchComposition.durationFrames,
			hasAccentBar: launchComposition.layers.some(layer => layer.id === 'prompt-accent-bar'),
			roundtrip: parseMotionComposition(serializeMotionComposition(verticalA)),
		}, {
			name: 'O Code Launch',
			size: '1280x720',
			fps: 30,
			durationFrames: 150,
			hasAccentBar: true,
			roundtrip: verticalA,
		});

		const generatedMid = evaluateCompositionAtFrame(verticalA, 90);
		assert.ok(generatedMid.layers.some(entry => entry.state.opacity > 0.5));

		const unquotedTitle = generateMotionFromPrompt('vertical 6s promo with title SHIP FASTER');
		const turkishPrompt = generateMotionFromPrompt('dikey 4 saniye tan\u0131t\u0131m ba\u015fl\u0131k: HIZLI GEL\u0130\u015eT\u0130R');
		assert.deepStrictEqual({
			unquotedName: unquotedTitle.name,
			unquotedHeadline: unquotedTitle.layers.find(layer => layer.id === 'prompt-headline')?.text,
			turkishName: turkishPrompt.name,
			turkishSize: `${turkishPrompt.width}x${turkishPrompt.height}`,
			turkishDuration: turkishPrompt.durationFrames,
		}, {
			unquotedName: 'SHIP FASTER',
			unquotedHeadline: 'SHIP FASTER',
			turkishName: 'HIZLI GEL\u0130\u015eT\u0130R',
			turkishSize: '1080x1920',
			turkishDuration: 120,
		});
	});
});

suite('O Code Embedded Engines - Studio HTML & Localization', () => {

	test('renders bilingual O Code palette studio and launcher HTML without external scripts', () => {
		assert.strictEqual(isTurkishLanguage('tr-TR'), true);
		assert.strictEqual(isTurkishLanguage('en-US'), false);

		const enHtml = renderEnginesStudioHtml('en-US');
		const trHtml = renderEnginesStudioHtml('tr-TR');
		const trLauncher = renderEnginesLauncherHtml('tr-TR');
		const enLauncher = renderEnginesLauncherHtml('en-US');

		const studioScript = extractMainScript(enHtml);
		assert.doesNotThrow(() => new Function(studioScript));
		assert.doesNotThrow(() => new Function(extractMainScript(trLauncher)));

		const dataMatch = /<script id="ocode-engines-data" type="application\/json">([\s\S]*?)<\/script>/.exec(enHtml);
		assert.ok(dataMatch);
		const data = JSON.parse(dataMatch[1]);

		const forbiddenBluePurple = /#(?:0000ff|1e90ff|6366f1|8b5cf6|7c3aed|3b82f6|007acc|0078d4|3794ff|569cd6|0e639c|1177bb|0098ff|1f6feb|6f42c1|8250df)/i;
		const brandPattern = /\bVS\s+Code\b|\bVisual\s+Studio\s+Code\b|\bCode\s*-\s*OSS\b/i;
		const summary = {
			enTitle: enHtml.includes('O Code Creative &amp; Office Engines Studio'),
			enTabs: ['Godot Engine Core', 'Blender 3D Core', 'Motion Video Core', 'LibreOffice Document Core'].every(label => enHtml.includes(label)),
			trTitle: trHtml.includes('O Code Yaratıcı ve Ofis Çekirdekleri Stüdyosu'),
			trTabs: ['Godot Oyun Çekirdeği', 'Blender 3B Çekirdeği', 'Motion Devinim Çekirdeği', 'LibreOffice Belge Çekirdeği'].every(label => trHtml.includes(label)),
			twoRowHeader: enHtml.includes('topbar-row-1') && enHtml.includes('topbar-row-2') && trHtml.includes('topbar-row-1') && trHtml.includes('topbar-row-2'),
			fourRuntimePills: ['pill-godot', 'pill-blender', 'pill-ffmpeg', 'pill-libreoffice'].every(id => enHtml.includes(`id="${id}"`)),
			trLauncherTitle: trLauncher.includes('O Code Çekirdekleri'),
			enLauncherTitle: enLauncher.includes('O Code Engines'),
			launcherOfficeCard: enLauncher.includes('LibreOffice Document Core') && enLauncher.includes('Open LibreOffice Core') && trLauncher.includes('LibreOffice Belge Çekirdeği') && trLauncher.includes('LibreOffice Çekirdeğini Aç'),
			csp: enHtml.includes("default-src 'none'; script-src 'unsafe-inline'"),
			noExternalScript: !/<script[^>]+src=/.test(enHtml) && !/<link[^>]+href=/.test(enHtml),
			noCustomStudioLogo: !enHtml.includes('brandLogo') && !trHtml.includes('brandLogo') && !enLauncher.includes('brandLogo') && !trLauncher.includes('brandLogo')
				&& !studioScript.includes('drawBrandLogo') && !enLauncher.includes('drawLogo') && !trLauncher.includes('drawLogo'),
			noTabGlyphs: !enHtml.includes('tab-glyph') && !trHtml.includes('tab-glyph') && !enHtml.includes('\u25C6') && !trHtml.includes('\u25C6'),
			noBluePurple: !forbiddenBluePurple.test(enHtml) && !forbiddenBluePurple.test(trHtml) && !forbiddenBluePurple.test(enLauncher) && !forbiddenBluePurple.test(trLauncher),
			noBrandMentions: !brandPattern.test(enHtml) && !brandPattern.test(trHtml) && !brandPattern.test(enLauncher) && !brandPattern.test(trLauncher) && !brandPattern.test(JSON.stringify(data.strings)),
			hasRecorder: studioScript.includes('canvas.captureStream') && studioScript.includes('MediaRecorder') && studioScript.includes('acquireVsCodeApi'),
			hasCanvases: ['godotCanvas', 'blenderCanvas', 'motionCanvas', 'officeSlideCanvas'].every(id => enHtml.includes(`id="${id}"`)),
			hasOfficeShell: ['panel-libreoffice', 'officeFxInput', 'officeSheetTable', 'officeWriterPaper', 'officeSlideCanvas', 'officeOutlineList', 'officeInspectorCalc', 'officeInspectorImpress', 'btnOfficeWrite', 'btnOfficeConvertPdf', 'btnOfficeConvertNative', 'btnOfficeInstall'].every(id => enHtml.includes(`id="${id}"`)),
			hasOfficeScriptEngine: studioScript.includes('function officeEvaluateSheet') && studioScript.includes('function officeParseFormula') && studioScript.includes('function renderOfficeImpressSlide') && studioScript.includes('function bindOfficeEvents'),
			embeddedGodotNodes: data.godot.scene.nodes.length > 30,
			embeddedLogoObjects: data.blender.scene.objects.length === 2,
			embeddedPresets: data.motion.presets.map((preset: IMotionComposition) => preset.id),
			embeddedOffice: {
				mode: data.office.mode,
				slug: data.office.slug,
				writerSections: data.office.writer.sections.length,
				calcFormulas: (Object.values(data.office.calc.cells) as Array<{ readonly raw?: string }>).filter(cell => (cell.raw ?? '').startsWith('=')).length,
				deckSlides: data.office.impress.slides.length,
				templates: Object.keys(data.office.templates).sort(),
			},
			logoGridRows: data.logoGrid.length,
			placeholderFree: !enHtml.includes('PLACEHOLDER') && !studioScript.includes('STUDIO_APP_BEGIN'),
		};

		assert.deepStrictEqual(summary, {
			enTitle: true,
			enTabs: true,
			trTitle: true,
			trTabs: true,
			twoRowHeader: true,
			fourRuntimePills: true,
			trLauncherTitle: true,
			enLauncherTitle: true,
			launcherOfficeCard: true,
			csp: true,
			noExternalScript: true,
			noCustomStudioLogo: true,
			noTabGlyphs: true,
			noBluePurple: true,
			noBrandMentions: true,
			hasRecorder: true,
			hasCanvases: true,
			hasOfficeShell: true,
			hasOfficeScriptEngine: true,
			embeddedGodotNodes: true,
			embeddedLogoObjects: true,
			embeddedPresets: ['o-code-launch-reel', 'ai-code-walkthrough', 'vertical-shorts-promo'],
			embeddedOffice: {
				mode: 'writer',
				slug: 'o-code-launch-spec',
				writerSections: 4,
				calcFormulas: 24,
				deckSlides: 5,
				templates: ['budgetRoi', 'launchDeck', 'launchSpec', 'meetingBrief'],
			},
			logoGridRows: 60,
			placeholderFree: true,
		});
	});

	test('renders overlap-free studio layout primitives and clean motion ruler ticks', () => {
		const enHtml = renderEnginesStudioHtml('en-US');
		const trHtml = renderEnginesStudioHtml('tr-TR');
		const enLauncher = renderEnginesLauncherHtml('en-US');
		const trLauncher = renderEnginesLauncherHtml('tr-TR');
		const studioScript = extractMainScript(enHtml);

		const rulerFnMatch = /function motionRulerTicks\(total\)\{[\s\S]*?\n\}/.exec(studioScript);
		assert.ok(rulerFnMatch, 'motionRulerTicks function must exist in the studio script');
		const motionRulerTicks = new Function(`${rulerFnMatch[0]}; return motionRulerTicks;`)() as (total: number) => number[];

		const summary = {
			noCustomLogos: !enHtml.includes('brandLogo') && !enLauncher.includes('brandLogo')
				&& !studioScript.includes('drawBrandLogo') && !enLauncher.includes('drawLogo') && !trLauncher.includes('drawLogo')
				&& !enHtml.includes('tab-glyph') && !trHtml.includes('tab-glyph'),
			typographyOnlyHeader: enHtml.includes('<div class="brand-title">O Code Creative &amp; Office Engines Studio</div>')
				&& trHtml.includes('<div class="brand-title">O Code Yaratıcı ve Ofis Çekirdekleri Stüdyosu</div>')
				&& !/<div class="brand">\s*<(?:canvas|svg|img)/.test(enHtml) && !/<div class="brand">\s*<(?:canvas|svg|img)/.test(enLauncher),
			cleanTextTabs: [0, 1, 2, 3].every(index => enHtml.includes(`<button class="tab-btn${index === 0 ? ' active' : ''}" data-tab=`) && !enHtml.includes('tab-glyph'))
				&& enHtml.includes('.tab-btn.active{color:var(--text);border-bottom-color:var(--accent);background:#111111}'),
			dockedViewportBars: !enHtml.includes('viewport-overlay') && !trHtml.includes('viewport-overlay')
				&& enHtml.includes('<div class="viewport-dock"><span class="dock-text" id="godotOverlayHint">')
				&& enHtml.includes('<div class="viewport-status-bar"><span id="godotControlsHint">')
				&& enHtml.includes('<div class="viewport-dock"><span class="dock-text">')
				&& enHtml.includes('<div class="viewport-status-bar"><span id="blenderSelectedOverlay">'),
			scrollableRails: enHtml.includes('.section.grow{flex:1 0 auto;min-height:0}')
				&& enHtml.includes('#motionLayerList{min-height:150px}')
				&& enHtml.includes('@media (max-height:760px){')
				&& enHtml.includes('#panel-godot .side-panel:not(.right) .section.grow,#panel-motion .side-panel:not(.right) .section.grow,#panel-libreoffice .side-panel:not(.right) .section.grow{flex:1 1 0;min-height:120px}')
				&& enHtml.includes('#panel-godot .side-panel:not(.right) .section.grow>.tree-list,#panel-motion .side-panel:not(.right) .section.grow>.object-list,#panel-libreoffice .side-panel:not(.right) .section.grow>.office-outline-list{flex:1 1 0;min-height:0}')
				&& enHtml.includes('#motionLayerList{min-height:96px}')
				&& enHtml.includes('.zdr-note .zdr-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}')
				&& enHtml.includes('<div class="zdr-note"><span class="zdr-text"'),
			godotTreeLayout: enHtml.includes('.engines-grid{display:grid;grid-template-columns:284px minmax(0,1fr) 316px;height:100%;min-height:0}')
				&& enHtml.includes('@media (max-width:1280px){.engines-grid{grid-template-columns:284px minmax(0,1fr) 284px}}')
				&& enHtml.includes('.tree-row{display:flex;align-items:center;gap:8px;')
				&& enHtml.includes('.tree-row .tree-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;')
				&& enHtml.includes('.tree-row .tree-type{flex:0 0 auto;font-size:10px;opacity:.65;white-space:nowrap;')
				&& studioScript.includes("name.className = 'tree-name'") && studioScript.includes("type.className = 'tree-type'")
				&& studioScript.includes('row.style.paddingLeft = (6 + entry.depth * 10)'),
			blenderLayout: enHtml.includes('class="section-title panel-head"><span class="section-title-label">')
				&& enHtml.includes('.object-row .obj-info{display:flex;flex-direction:column;')
				&& enHtml.includes('<div class="action-bar single-row">')
				&& studioScript.includes("info.className = 'obj-info'") && studioScript.includes("actions.className = 'obj-actions'"),
			motionExportGrid: enHtml.includes('.export-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}')
				&& enHtml.includes('<div class="export-grid">')
				&& ['btnMotionExportWebm', 'btnMotionExportJson', 'btnMotionRenderMp4', 'btnMotionInstallFfmpeg'].every(id => enHtml.includes(`id="${id}"`)),
			conciseActionLabels: ['Export .WebM', 'Export .JSON', 'Render .MP4', 'Install FFmpeg', 'Export .OBJ', 'Render Blender', 'Install Blender'].every(label => enHtml.includes(label))
				&& ['WebM Aktar', 'JSON Aktar', 'MP4 Oluştur', 'FFmpeg Kur', '.OBJ Aktar', 'Blender Oluştur', 'Blender Kur'].every(label => trHtml.includes(label)),
			rulerTicks: {
				oldBuggyStepRemoved: !studioScript.includes('Math.ceil(total / 8 / 5) * 5'),
				closestGuard: studioScript.includes('(total - t) / Math.max(1, total) >= 0.12'),
				rightAlignedLastTick: enHtml.includes('.ruler-tick.last{left:auto;right:6px;border-left:none;padding-left:0}'),
				playheadClearsLabels: enHtml.includes('.ruler-tick{position:absolute;top:10px;height:15px;') && enHtml.includes('.playhead-handle{position:absolute;top:0;left:-3px;width:6px;height:8px;'),
				t150: motionRulerTicks(150),
				t180: motionRulerTicks(180),
				t120: motionRulerTicks(120),
				t110: motionRulerTicks(110),
			},
			officeLayout: enHtml.includes('.office-kpi-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:10px 0 0;flex:none}')
				&& !studioScript.includes("cards.push({ label: T('officeFormulaCount'), value: String(evalData.formulaCount), accent: false })")
				&& enHtml.includes('.office-doc-preview{padding-bottom:24px}')
				&& enHtml.includes('class="office-paper office-doc-preview"')
				&& !studioScript.includes('tt.length > 34')
				&& enHtml.includes('.office-mode-switch{display:flex;align-items:stretch;gap:4px;'),
			launcherWrapSafe: enLauncher.includes('.card-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;')
				&& trLauncher.includes('.card-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;')
				&& !enLauncher.includes('brandLogo') && !trLauncher.includes('brandLogo'),
		};

		assert.deepStrictEqual(summary, {
			noCustomLogos: true,
			typographyOnlyHeader: true,
			cleanTextTabs: true,
			dockedViewportBars: true,
			scrollableRails: true,
			godotTreeLayout: true,
			blenderLayout: true,
			motionExportGrid: true,
			conciseActionLabels: true,
			rulerTicks: {
				oldBuggyStepRemoved: true,
				closestGuard: true,
				rightAlignedLastTick: true,
				playheadClearsLabels: true,
				t150: [0, 30, 60, 90, 120, 150],
				t180: [0, 30, 60, 90, 120, 150, 180],
				t120: [0, 20, 40, 60, 80, 100, 120],
				t110: [0, 20, 40, 60, 80, 110],
			},
			officeLayout: true,
			launcherWrapSafe: true,
		});
	});
});

suite('O Code Embedded Engines - LibreOffice Document Core', () => {

	const cell = (raw: string): { readonly raw: string } => ({ raw });

	test('evaluates live Calc formulas, ranges, precedence, functions and error guards', () => {
		const evaluation = evaluateSpreadsheet({
			name: 'Formula Test',
			columns: ['A', 'B', 'C', 'D'],
			rows: 12,
			cells: {
				B2: cell('10'),
				B3: cell('20'),
				B4: cell('30'),
				B5: cell('=SUM(B2:B4)'),
				B6: cell('=AVG(B2:B4)'),
				B7: cell('=AVERAGE(B2:B4)'),
				B8: cell('=MIN(B2:B4)'),
				B9: cell('=MAX(B2:B4)'),
				B10: cell('=COUNT(B2:B4)'),
				B11: cell('=ROUND(B6/3, 1)'),
				B12: cell('=ABS(0-B8)'),
				C2: cell('=B5-B2'),
				C3: cell('=B5/0'),
				C4: cell('=UNKNOWN(B2)'),
				C5: cell('=SUM('),
				C6: cell('=IF(B2<B3, 1, 0)'),
				C7: cell('=IF(B2>B3, "Yes", "No")'),
				C8: cell('=(B2+B3)*2/4'),
				C9: cell('=-(B2+B3)+100'),
				D2: cell('=E2'),
				E2: cell('=D2'),
			},
		});

		const summary: Record<string, string> = {};
		for (const key of ['B5', 'B6', 'B7', 'B8', 'B9', 'B10', 'B11', 'B12', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'D2', 'E2']) {
			summary[key] = evaluation.evaluated[key].display;
		}
		assert.deepStrictEqual({
			values: summary,
			formulaCount: evaluation.formulaCount,
			errorCount: evaluation.errorCount,
			divByZero: evaluation.evaluated.C3.error,
			cycle: evaluation.evaluated.D2.error,
			syntax: evaluation.evaluated.C5.error,
		}, {
			values: {
				B5: '60', B6: '20', B7: '20', B8: '10', B9: '30', B10: '3', B11: '6.7', B12: '10',
				C2: '50', C3: '#DIV/0!', C4: '#ERROR!', C5: '#ERROR!', C6: '1', C7: 'No', C8: '15', C9: '70',
				D2: '#CYCLE!', E2: '#CYCLE!',
			},
			formulaCount: 18,
			errorCount: 5,
			divByZero: '#DIV/0!',
			cycle: '#CYCLE!',
			syntax: '#ERROR!',
		});
	});

	test('provides a flagship Q1-Q4 budget preset with live formulas and clean formatting', () => {
		const sheet = getDefaultSpreadsheet();
		const evaluation = evaluateSpreadsheet(sheet);
		const display = (ref: string) => evaluation.evaluated[ref]?.display;
		const summary = {
			name: sheet.name,
			columns: sheet.columns,
			rows: sheet.rows,
			d2: display('D2'),
			e2: display('E2'),
			b6: display('B6'),
			c6: display('C6'),
			d6: display('D6'),
			e6: display('E6'),
			b7: display('B7'),
			e7: display('E7'),
			b8: display('B8'),
			c8: display('C8'),
			b9: display('B9'),
			e9: display('E9'),
			formulaCount: evaluation.formulaCount,
			errorCount: evaluation.errorCount,
			formulas: {
				b6: sheet.cells.B6.raw,
				b7: sheet.cells.B7.raw,
				d2: sheet.cells.D2.raw,
				e2: sheet.cells.E2.raw,
			},
			trColumns: getDefaultSpreadsheet(true).columns,
		};
		assert.deepStrictEqual(summary, {
			name: 'O Code Q1-Q4 Production Launch Budget',
			columns: ['Quarter', 'Revenue', 'Cost', 'Gross Profit', 'Margin %'],
			rows: 9,
			d2: '$66,000.00',
			e2: '55%',
			b6: '$905,000.00',
			c6: '$364,000.00',
			d6: '$541,000.00',
			e6: '59.78%',
			b7: '$226,250.00',
			e7: '58.8%',
			b8: '$340,000.00',
			c8: '$54,000.00',
			b9: '$75,417.00',
			e9: '4',
			formulaCount: 24,
			errorCount: 0,
			formulas: {
				b6: '=SUM(B2:B5)',
				b7: '=AVG(B2:B5)',
				d2: '=B2-C2',
				e2: '=(D2/B2)*100',
			},
			trColumns: ['Çeyrek', 'Gelir', 'Maliyet', 'Brüt Kâr', 'Marj %'],
		});

		// Edited raw values always win over stale cached values sent from the live webview editor.
		const editedSheet = {
			...sheet,
			cells: { ...sheet.cells, B2: { raw: '200000', value: 120000, format: 'currency' as const } },
		};
		const editedEval = evaluateSpreadsheet(editedSheet);
		assert.deepStrictEqual({
			b2: editedEval.evaluated.B2.display,
			d2: editedEval.evaluated.D2.display,
			e2: editedEval.evaluated.E2.display,
			b6: editedEval.evaluated.B6.display,
		}, {
			b2: '$200,000.00',
			d2: '$146,000.00',
			e2: '73%',
			b6: '$985,000.00',
		});
	});

	test('serializes FODS with OpenFormula and evaluated values plus RFC 4180 CSV', () => {
		const sheet = getDefaultSpreadsheet();
		const fods = serializeFods(sheet);
		assertWellFormedXml(fods);
		const csv = serializeCsv(sheet);
		const csvLines = csv.split('\r\n');
		assert.deepStrictEqual({
			startsWithXml: fods.startsWith('<?xml version="1.0" encoding="UTF-8"?>'),
			mimetype: fods.includes('office:mimetype="application/vnd.oasis.opendocument.spreadsheet"'),
			odfVersion: fods.includes('office:version="1.2"'),
			hasSumFormula: fods.includes('table:formula="of:=SUM([.B2:.B5])"'),
			hasAvgFormula: fods.includes('table:formula="of:=AVG([.B2:.B5])"'),
			hasMarginFormula: fods.includes('table:formula="of:=([.D2]/[.B2])*100"'),
			hasCachedValue: fods.includes('office:value="905000"'),
			hasFloatType: fods.includes('office:value-type="float"'),
			hasCurrencyStyle: fods.includes('style:name="NCurrency"') && fods.includes('number:currency-symbol'),
			csvHeader: csvLines[0],
			csvRow2: csvLines[1],
			csvTotal: csvLines[5],
			csvRunRate: csvLines[8],
			csvCrlf: csv.endsWith('\r\n'),
			openFormulaIf: toOpenFormula('=IF(D2>0,"Yes","No")'),
			openFormulaRange: toOpenFormula('=SUM(B2:B5)'),
			openFormulaRejectsLiteral: toOpenFormula('B2+B3'),
		}, {
			startsWithXml: true,
			mimetype: true,
			odfVersion: true,
			hasSumFormula: true,
			hasAvgFormula: true,
			hasMarginFormula: true,
			hasCachedValue: true,
			hasFloatType: true,
			hasCurrencyStyle: true,
			csvHeader: 'Quarter,Revenue,Cost,Gross Profit,Margin %',
			csvRow2: 'Q1 Launch,"$120,000.00","$54,000.00","$66,000.00",55%',
			csvTotal: 'Total,"$905,000.00","$364,000.00","$541,000.00",59.78%',
			csvRunRate: 'Monthly Run-Rate,"$75,417.00","$30,333.00","$45,083.00",4',
			csvCrlf: true,
			openFormulaIf: 'of:=IF([.D2]>0;"Yes";"No")',
			openFormulaRange: 'of:=SUM([.B2:.B5])',
			openFormulaRejectsLiteral: undefined,
		});

		const escapedCsv = serializeCsv({
			name: 'Escape Test',
			columns: ['Label', 'Value'],
			rows: 2,
			cells: { A2: cell('He said "Hi", then left'), B2: cell('42') },
		});
		assert.strictEqual(escapedCsv, 'Label,Value\r\n"He said ""Hi"", then left",42\r\n');
	});

	test('serializes valid ODF 1.2 Flat Writer FODT and Markdown with XML escaping', () => {
		const doc = getDefaultWriterDocument();
		const fodt = serializeFodt(doc);
		assertWellFormedXml(fodt);
		const markdown = serializeWriterMarkdown(doc);
		const trDoc = getDefaultWriterDocument(true);
		const trFodt = serializeFodt(trDoc);
		assertWellFormedXml(trFodt);

		const escapedDoc = {
			title: 'A & B <C> "D"',
			subtitle: '',
			author: "O'Code",
			date: '2026-12-26',
			sections: [{ heading: 'H & <I>', paragraphs: ['x < y && y > z'], bullets: ['<tag>'], callout: 'a "quote" & more' }],
		};
		const escapedFodt = serializeFodt(escapedDoc);
		assertWellFormedXml(escapedFodt);

		assert.deepStrictEqual({
			startsWithXml: fodt.startsWith('<?xml version="1.0" encoding="UTF-8"?>'),
			mimetype: fodt.includes('office:mimetype="application/vnd.oasis.opendocument.text"'),
			odfVersion: fodt.includes('office:version="1.2"'),
			title: fodt.includes('<text:h text:outline-level="1" text:style-name="Title">O Code 1.152.0 Production Launch Specification</text:h>'),
			metricsTable: fodt.includes('table:name="SummaryMetrics"') && fodt.includes('table:number-columns-repeated="4"'),
			crimsonHeading: fodt.includes('fo:color="#FF0000"'),
			crimsonAccentBorder: fodt.includes('fo:border-left="0.12cm solid #FF0000"'),
			blackPage: fodt.includes('fo:background-color="#000000"'),
			bulletList: fodt.includes('<text:list text:style-name="L1">') && fodt.includes('text:bullet-char="\u2022"'),
			calloutStyle: fodt.includes('text:style-name="Callout"'),
			noSniffBrand: !/\bVS\s+Code\b|\bVisual\s+Studio\s+Code\b/i.test(fodt) && !/\bVS\s+Code\b|\bVisual\s+Studio\s+Code\b/i.test(trFodt),
			escapedTitle: escapedFodt.includes('A &amp; B &lt;C&gt; &quot;D&quot;'),
			escapedParagraph: escapedFodt.includes('x &lt; y &amp;&amp; y &gt; z'),
			escapedBullet: escapedFodt.includes('&lt;tag&gt;'),
			escapedAuthor: escapedFodt.includes('O&apos;Code'),
			markdown: {
				title: markdown.startsWith('# O Code 1.152.0 Production Launch Specification\n'),
				metricsRow: markdown.includes('| Release Version | 1.152.0 |'),
				heading: markdown.includes('## Executive Summary'),
				bullet: markdown.includes('- Rust Core Engine with #![forbid(unsafe_code)] and zero external crates'),
				callout: markdown.includes('> Zero Data Retention is the default'),
			},
		}, {
			startsWithXml: true,
			mimetype: true,
			odfVersion: true,
			title: true,
			metricsTable: true,
			crimsonHeading: true,
			crimsonAccentBorder: true,
			blackPage: true,
			bulletList: true,
			calloutStyle: true,
			noSniffBrand: true,
			escapedTitle: true,
			escapedParagraph: true,
			escapedBullet: true,
			escapedAuthor: true,
			markdown: {
				title: true,
				metricsRow: true,
				heading: true,
				bullet: true,
				callout: true,
			},
		});
	});

	test('serializes valid 16:9 ODF 1.2 Flat Impress FODP with O Code palette and five layouts', () => {
		const deck = getDefaultPresentation();
		const fodp = serializeFodp(deck);
		assertWellFormedXml(fodp);
		const trDeck = getDefaultPresentation(true);
		const trFodp = serializeFodp(trDeck);
		assertWellFormedXml(trFodp);
		const brandPattern = /\bVS\s+Code\b|\bVisual\s+Studio\s+Code\b/i;

		assert.deepStrictEqual({
			title: deck.title,
			aspectRatio: deck.aspectRatio,
			slides: deck.slides.map(slide => `${slide.id}:${slide.layout}`),
			startsWithXml: fodp.startsWith('<?xml version="1.0" encoding="UTF-8"?>'),
			mimetype: fodp.includes('office:mimetype="application/vnd.oasis.opendocument.presentation"'),
			odfVersion: fodp.includes('office:version="1.2"'),
			wide16x9: fodp.includes('fo:page-width="28cm"') && fodp.includes('fo:page-height="15.75cm"') && fodp.includes('style:print-orientation="landscape"'),
			pitchBlackBackground: fodp.includes('draw:fill-color="#000000"'),
			whiteHeadings: fodp.includes('fo:color="#FFFFFF"'),
			crimsonAccents: fodp.includes('draw:fill-color="#FF0000"') && fodp.includes('fo:color="#FF0000"'),
			fivePages: (fodp.match(/<draw:page /g) ?? []).length,
			layoutStyles: ['P_CoverTitle', 'P_MetricValue', 'P_RoadmapStep', 'P_CoverTitleCenter', 'P_Bullet'].every(style => fodp.includes(`text:style-name="${style}"`)),
			metricCards: fodp.includes('draw:style-name="grCard"') && fodp.includes('draw:style-name="grAccent"'),
			footerPresent: fodp.includes('text:style-name="P_Footer"'),
			trTitlePresent: trFodp.includes('O Code Üretim Lansman Sunumu'),
			noBrand: !brandPattern.test(fodp) && !brandPattern.test(trFodp),
		}, {
			title: 'O Code Production Launch Deck',
			aspectRatio: '16:9',
			slides: ['slide-1:title', 'slide-2:metrics', 'slide-3:two-column', 'slide-4:roadmap', 'slide-5:closing'],
			startsWithXml: true,
			mimetype: true,
			odfVersion: true,
			wide16x9: true,
			pitchBlackBackground: true,
			whiteHeadings: true,
			crimsonAccents: true,
			fivePages: 5,
			layoutStyles: true,
			metricCards: true,
			footerPresent: true,
			trTitlePresent: true,
			noBrand: true,
		});
	});

	test('generates deterministic bilingual office bundles from natural-language prompts', () => {
		assert.strictEqual(detectOfficeMode('Q1 Launch Budget'), 'calc');
		assert.strictEqual(detectOfficeMode('O Code Launch Pitch Deck'), 'impress');
		assert.strictEqual(detectOfficeMode('Production Launch Specification'), 'writer');
		assert.strictEqual(slugifyOfficePrompt('Q1 Launch Budget'), 'q1-launch-budget');
		assert.strictEqual(slugifyOfficePrompt('Üretim lansman bütçesi hazırla'), 'uretim-lansman-butcesi-hazirla');

		const calcA = generateOfficeFromPrompt('Q1 Launch Budget with 250000 revenue and 110000 cost');
		const calcB = generateOfficeFromPrompt('Q1 Launch Budget with 250000 revenue and 110000 cost');
		assert.deepStrictEqual(calcA, calcB);
		const calcEval = evaluateSpreadsheet(calcA.spreadsheet!);

		const deck = generateOfficeFromPrompt('O Code Launch Pitch Deck');
		const writer = generateOfficeFromPrompt('Write a production launch specification with metrics 42');
		const trCalc = generateOfficeFromPrompt('Üretim lansman bütçesi tablosu hazırla');
		const trDeck = generateOfficeFromPrompt('Lansman sunumu hazırla');
		const trWriter = generateOfficeFromPrompt('Toplantı raporu yaz');
		const forced = generateOfficeFromPrompt('Anything', 'impress');
		const empty = generateOfficeFromPrompt('');

		const summarize = (bundle: ILibreOfficeOfficeBundle) => ({
			mode: bundle.mode,
			slug: bundle.slug,
			title: bundle.title,
			primaryFile: bundle.primaryFile,
			files: Object.keys(bundle.files).sort(),
			xmlValid: Object.values(bundle.files).filter(content => content.startsWith('<?xml')).every(content => {
				try {
					assertWellFormedXml(content);
					return true;
				} catch {
					return false;
				}
			}),
		});

		assert.deepStrictEqual({
			calc: summarize(calcA),
			calcValues: {
				b6: calcEval.evaluated.B6?.display,
				e2: calcEval.evaluated.E2?.display,
				formulaCount: calcEval.formulaCount,
				errorCount: calcEval.errorCount,
			},
			calcSummaryMentions: calcA.summary.includes('24 live formulas'),
			deck: summarize(deck),
			deckSlides: deck.presentation!.slides.length,
			writer: summarize(writer),
			writerMetrics: writer.document!.summaryMetrics?.map(metric => metric.value),
			trCalc: { mode: trCalc.mode, slug: trCalc.slug, files: Object.keys(trCalc.files).sort(), hasCeyrek: trCalc.files[trCalc.primaryFile].includes('Çeyrek') && trCalc.files[trCalc.primaryFile].includes('Gelir') },
			trDeck: { mode: trDeck.mode, files: Object.keys(trDeck.files), hasTurkishSlide: trDeck.files[trDeck.primaryFile].includes('Temel Ölçütler') },
			trWriter: { mode: trWriter.mode, files: Object.keys(trWriter.files).sort(), hasTurkishOverview: trWriter.files[trWriter.primaryFile].includes('Genel Bakış') },
			forced: { mode: forced.mode, primaryFile: forced.primaryFile.endsWith('.fodp') },
			empty: { mode: empty.mode, primaryFile: empty.primaryFile.endsWith('.fodt'), title: empty.title },
		}, {
			calc: {
				mode: 'calc',
				slug: 'q1-launch-budget-with-250000-revenue-and',
				title: 'Q1 Launch Budget with 250000 Revenue and 110000 Cost',
				primaryFile: 'q1-launch-budget-with-250000-revenue-and.fods',
				files: ['q1-launch-budget-with-250000-revenue-and.csv', 'q1-launch-budget-with-250000-revenue-and.fods'],
				xmlValid: true,
			},
			calcValues: {
				b6: '$1,475,000.00',
				e2: '56%',
				formulaCount: 24,
				errorCount: 0,
			},
			calcSummaryMentions: true,
			deck: {
				mode: 'impress',
				slug: 'o-code-launch-pitch-deck',
				title: 'O Code Launch Pitch Deck',
				primaryFile: 'o-code-launch-pitch-deck.fodp',
				files: ['o-code-launch-pitch-deck.fodp'],
				xmlValid: true,
			},
			deckSlides: 5,
			writer: {
				mode: 'writer',
				slug: 'write-a-production-launch-specification',
				title: 'Production Launch Specification with Metrics 42',
				primaryFile: 'write-a-production-launch-specification.fodt',
				files: ['write-a-production-launch-specification.fodt', 'write-a-production-launch-specification.md'],
				xmlValid: true,
			},
			writerMetrics: ['42'],
			trCalc: {
				mode: 'calc',
				slug: 'uretim-lansman-butcesi-tablosu-hazirla',
				files: ['uretim-lansman-butcesi-tablosu-hazirla.csv', 'uretim-lansman-butcesi-tablosu-hazirla.fods'],
				hasCeyrek: true,
			},
			trDeck: { mode: 'impress', files: ['lansman-sunumu-hazirla.fodp'], hasTurkishSlide: true },
			trWriter: { mode: 'writer', files: ['toplanti-raporu-yaz.fodt', 'toplanti-raporu-yaz.md'], hasTurkishOverview: true },
			forced: { mode: 'impress', primaryFile: true },
			empty: { mode: 'writer', primaryFile: true, title: 'O Code Office Document' },
		});
	});

	test('detects LibreOffice runtime metadata, download URLs and executable names', () => {
		const internals = OCodeEngineProcessInternals;
		assert.deepStrictEqual({
			linuxUrl: getOfficialEngineDownloadUrl('libreoffice', 'linux', 'x64'),
			winUrl: getOfficialEngineDownloadUrl('libreoffice', 'win32', 'x64'),
			macUrl: getOfficialEngineDownloadUrl('libreoffice', 'darwin', 'arm64'),
			winNames: internals.executableNamesFor('libreoffice', 'win32'),
			linuxNames: internals.executableNamesFor('libreoffice', 'linux'),
			macNames: internals.executableNamesFor('libreoffice', 'darwin'),
			matches: [
				internals.matchesEngineExecutable('libreoffice', 'soffice', 'linux'),
				internals.matchesEngineExecutable('libreoffice', 'soffice.com', 'win32'),
				internals.matchesEngineExecutable('libreoffice', 'soffice.exe', 'win32'),
				internals.matchesEngineExecutable('libreoffice', 'libreoffice.exe', 'win32'),
				internals.matchesEngineExecutable('libreoffice', 'LibreOfficePortable.exe', 'win32'),
				internals.matchesEngineExecutable('libreoffice', 'LibreOffice-still.standard-x86_64.AppImage', 'linux'),
				internals.matchesEngineExecutable('libreoffice', 'notepad.exe', 'win32'),
				internals.matchesEngineExecutable('godot', 'soffice', 'linux'),
			],
			versionArgs: internals.versionArgsFor('libreoffice'),
			versionParsed: internals.parseVersionText('libreoffice', 'LibreOffice 24.8.4.2 420(Build:2)\nCopyright (c) 2024'),
			versionFallback: internals.parseVersionText('libreoffice', 'LibreOffice Development Build'),
			downloadTrimmed: internals.parseVersionText('libreoffice', '   \n  LibreOffice 7.6.7.2  '),
			trustedHost: (() => {
				try {
					internals.validateTrustedDownloadUrl('https://download.documentfoundation.org/libreoffice/stable/24.8.4/mac/aarch64/LibreOffice_24.8.4_MacOS_aarch64.dmg');
					internals.validateTrustedDownloadUrl('https://downloadarchive.documentfoundation.org/libreoffice/old/');
					internals.validateTrustedDownloadUrl('https://appimages.libreitalia.org/LibreOffice-still.standard-x86_64.AppImage');
					return true;
				} catch {
					return false;
				}
			})(),
			untrustedHost: (() => {
				try {
					internals.validateTrustedDownloadUrl('https://example.com/libreoffice.AppImage');
					return false;
				} catch {
					return true;
				}
			})(),
		}, {
			linuxUrl: 'https://appimages.libreitalia.org/LibreOffice-still.standard-x86_64.AppImage',
			winUrl: 'https://download.documentfoundation.org/libreoffice/portable/24.8.4/LibreOfficePortable_24.8.4_MultilingualStandard.paf.exe',
			macUrl: 'https://download.documentfoundation.org/libreoffice/stable/24.8.4/mac/aarch64/LibreOffice_24.8.4_MacOS_aarch64.dmg',
			winNames: ['soffice.com', 'soffice.exe', 'libreoffice.exe', 'LibreOfficePortable.exe'],
			linuxNames: ['soffice', 'libreoffice', 'LibreOffice-still.standard-x86_64.AppImage'],
			macNames: ['soffice', 'libreoffice', 'LibreOffice-still.standard-x86_64.AppImage'],
			matches: [true, true, true, true, true, true, false, false],
			versionArgs: ['--headless', '--version'],
			versionParsed: '24.8.4.2',
			versionFallback: 'LibreOffice Development Build',
			downloadTrimmed: '7.6.7.2',
			trustedHost: true,
			untrustedHost: true,
		});
	});
});
