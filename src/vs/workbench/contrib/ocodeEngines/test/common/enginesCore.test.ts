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
import { GodotProjectTemplate, IMotionComposition, IMotionLayer } from '../../../../../platform/ocode/common/ocodeEnginesTypes.js';

function assertFiniteVec(values: readonly number[], label: string): void {
	assert.ok(values.every(value => Number.isFinite(value)), `${label} must be finite`);
}

function approx(actual: number, expected: number, epsilon = 1e-6): void {
	assert.ok(Math.abs(actual - expected) <= epsilon, `Expected ${actual} to be within ${epsilon} of ${expected}`);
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
		assert.strictEqual(grid.length, 13);
		assert.ok(grid.every(row => row.length === 17));
		assert.ok(grid.some(row => row.includes('W')));
		assert.ok(grid.some(row => row.includes('R')));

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
			width: 8.5,
			height: 6.5,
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

		const summary = {
			enTitle: enHtml.includes('O Code Creative Engines Studio'),
			enTabs: ['Godot Engine Core', 'Blender 3D Core', 'Motion Video Core'].every(label => enHtml.includes(label)),
			trTitle: trHtml.includes('O Code Yaratıcı Çekirdek Stüdyosu'),
			trTabs: ['Godot Oyun Çekirdeği', 'Blender 3B Çekirdeği', 'Motion Devinim Çekirdeği'].every(label => trHtml.includes(label)),
			trLauncherTitle: trLauncher.includes('O Code Çekirdekleri'),
			enLauncherTitle: enLauncher.includes('O Code Engines'),
			csp: enHtml.includes("default-src 'none'; script-src 'unsafe-inline'"),
			noExternalScript: !/<script[^>]+src=/.test(enHtml) && !/<link[^>]+href=/.test(enHtml),
			noBluePurple: !/#(?:0000ff|1e90ff|6366f1|8b5cf6|7c3aed|3b82f6)/i.test(enHtml),
			hasRecorder: studioScript.includes('canvas.captureStream') && studioScript.includes('MediaRecorder') && studioScript.includes('acquireVsCodeApi'),
			hasThreeCanvases: ['godotCanvas', 'blenderCanvas', 'motionCanvas'].every(id => enHtml.includes(`id="${id}"`)),
			embeddedGodotNodes: data.godot.scene.nodes.length > 30,
			embeddedLogoObjects: data.blender.scene.objects.length === 2,
			embeddedPresets: data.motion.presets.map((preset: IMotionComposition) => preset.id),
			logoGridRows: data.logoGrid.length,
			placeholderFree: !enHtml.includes('PLACEHOLDER') && !studioScript.includes('STUDIO_APP_BEGIN'),
		};

		assert.deepStrictEqual(summary, {
			enTitle: true,
			enTabs: true,
			trTitle: true,
			trTabs: true,
			trLauncherTitle: true,
			enLauncherTitle: true,
			csp: true,
			noExternalScript: true,
			noBluePurple: true,
			hasRecorder: true,
			hasThreeCanvases: true,
			embeddedGodotNodes: true,
			embeddedLogoObjects: true,
			embeddedPresets: ['o-code-launch-reel', 'ai-code-walkthrough', 'vertical-shorts-promo'],
			logoGridRows: 13,
			placeholderFree: true,
		});
	});
});
