use super::*;
use ocode_json::JsonValue;

fn approx(actual: f64, expected: f64, tolerance: f64) {
    assert!(
        (actual - expected).abs() <= tolerance,
        "expected {actual} to be within {tolerance} of {expected}"
    );
}

#[test]
fn godot_generates_3d_platformer_scene_and_round_trips() {
    let generated = generate_tscn("Create a 3D platformer with a player, floor and enemy");
    assert_eq!(generated.root_type, "Node3D");
    assert_eq!(generated.scene_name, "Main3D");
    assert_eq!(generated.filename, "main.tscn");
    assert!(generated.node_count >= 10);
    assert_eq!(generated.script_path.as_deref(), Some("res://scripts/player.gd"));
    assert!(generated.script.as_deref().unwrap_or("").contains("extends CharacterBody3D"));
    for expected in [
        "[gd_scene load_steps=",
        "type=\"Node3D\"",
        "name=\"Sun\"",
        "name=\"Camera3D\"",
        "name=\"Player\"",
        "type=\"CharacterBody3D\"",
        "name=\"Enemy\"",
        "name=\"Floor\"",
        "CapsuleShape3D",
        "BoxShape3D",
        "CapsuleMesh",
        "res://scripts/player.gd",
    ] {
        assert!(generated.scene.contains(expected), "missing {expected} in scene");
    }
    let parsed = parse_tscn(&generated.scene).expect("generated scene should parse");
    assert_eq!(parsed.format, 3);
    assert_eq!(parsed.nodes.len(), generated.node_count);
    assert_eq!(parsed.root_node().unwrap().node_type, "Node3D");
    assert_eq!(parsed.get_node("Player").unwrap().parent.as_deref(), Some("."));
    assert_eq!(parsed.get_node("CollisionShape3D").unwrap().parent.as_deref(), Some("Player"));
    assert_eq!(parsed.ext_resources.len(), 2);
    assert!(parsed.ext_resources.iter().all(|resource| resource.0 == "Script"));
    let json = JsonValue::parse(&generated.to_json().stringify()).unwrap();
    assert_eq!(json.get("engine").and_then(|v| v.as_str()), Some("godot"));
    assert_eq!(json.get("format").and_then(|v| v.as_str()), Some("tscn"));
}

#[test]
fn godot_generates_2d_and_ui_scenes() {
    let scene_2d = generate_tscn("Make a 2D platformer level");
    assert_eq!(scene_2d.root_type, "Node2D");
    assert!(scene_2d.scene.contains("Camera2D"));
    assert!(scene_2d.scene.contains("CharacterBody2D"));
    assert!(scene_2d.scene.contains("StaticBody2D"));
    assert_eq!(scene_2d.script_path.as_deref(), Some("res://scripts/player_2d.gd"));
    assert!(scene_2d.script.as_deref().unwrap_or("").contains("extends CharacterBody2D"));
    let parsed_2d = parse_tscn(&scene_2d.scene).unwrap();
    assert_eq!(parsed_2d.root_node().unwrap().node_type, "Node2D");
    assert!(parsed_2d.get_node("Player").is_some());

    let scene_ui = generate_tscn("Build a main menu UI with a settings button");
    assert_eq!(scene_ui.root_type, "Control");
    assert!(scene_ui.scene.contains("name=\"TitleLabel\""));
    assert!(scene_ui.scene.contains("text = \"O Code\""));
    assert!(scene_ui.scene.contains("name=\"StartButton\""));
    assert!(scene_ui.scene.contains("name=\"SettingsButton\""));
    assert!(scene_ui.scene.contains("name=\"QuitButton\""));
    let parsed_ui = parse_tscn(&scene_ui.scene).unwrap();
    assert_eq!(parsed_ui.root_node().unwrap().node_type, "Control");
    assert!(parsed_ui.get_node("Background").is_some());
}

#[test]
fn godot_generates_3d_primitives_and_logo() {
    let sphere_scene = generate_tscn("Create a 3D sphere and cube");
    assert!(sphere_scene.scene.contains("SphereMesh"));
    assert!(sphere_scene.scene.contains("BoxMesh"));
    assert!(parse_tscn(&sphere_scene.scene).is_ok());

    let logo_scene = generate_tscn("Create a 3D O Code logo monument");
    assert!(logo_scene.scene.contains("name=\"OCodeLogo\""));
    assert!(parse_tscn(&logo_scene.scene).is_ok());

    let default_scene = generate_tscn("make a game scene");
    assert!(default_scene.scene.contains("Camera3D"));
    assert!(default_scene.scene.contains("name=\"Cube\""));
    assert!(parse_tscn(&default_scene.scene).is_ok());
}

#[test]
fn godot_parser_handles_sections_and_rejects_malformed() {
    let hand_written = "[gd_scene load_steps=3 format=3]\n\n[ext_resource type=\"Script\" path=\"res://scripts/main.gd\" id=\"1_script\"]\n\n[sub_resource type=\"BoxMesh\" id=\"BoxMesh_1\"]\nsize = Vector3(2, 2, 2)\n\n[node name=\"Root\" type=\"Node3D\"]\nscript = ExtResource(\"1_script\")\n\n[node name=\"Box\" type=\"MeshInstance3D\" parent=\".\"]\nmesh = SubResource(\"BoxMesh_1\")\n\n[node name=\"Child\" type=\"Node3D\" parent=\"Box\"]\nposition = Vector3(0, 1, 0)\n";
    let parsed = parse_tscn(hand_written).unwrap();
    assert_eq!(parsed.format, 3);
    assert_eq!(parsed.load_steps, 3);
    assert_eq!(parsed.ext_resources.len(), 1);
    assert_eq!(parsed.ext_resources[0], ("Script".to_owned(), "res://scripts/main.gd".to_owned(), "1_script".to_owned()));
    assert_eq!(parsed.nodes.len(), 3);
    let root = parsed.root_node().unwrap();
    assert_eq!(root.name, "Root");
    assert_eq!(root.properties.len(), 1);
    assert_eq!(root.properties[0].0, "script");
    let box_node = parsed.get_node("Box").unwrap();
    assert_eq!(box_node.properties[0], ("mesh".to_owned(), "SubResource(\"BoxMesh_1\")".to_owned()));
    let child = parsed.get_node("Child").unwrap();
    assert_eq!(child.parent.as_deref(), Some("Box"));
    assert!(child.line > box_node.line);

    assert!(parse_tscn("[node name=\"Orphan\" type=\"Node3D\"]\n").is_err());
    assert!(parse_tscn("[gd_scene format=3]\n[node name=\"Root\"]\n").is_err());
    assert!(parse_tscn("[gd_scene format=3]\n[node name=\"Root type=\"Node3D\"]\n").is_err());
    assert!(parse_tscn("[gd_scene format=3]\n[node name=\"Root\" type=\"Node3D\"]\nnot a property\n").is_err());
}

#[test]
fn blender_ocode_logo_mesh_is_watertight_and_metadata_correct() {
    let mesh = generate_ocode_logo_mesh();
    assert_eq!(mesh.name, "OCodeLogo");
    assert_eq!(mesh.vertex_count(), 256);
    assert_eq!(mesh.triangle_count(), 512);
    let (edges, watertight) = mesh.edge_analysis();
    assert_eq!(edges, 768);
    assert!(watertight, "O Code logo mesh must be a watertight oriented manifold");
    assert_eq!(mesh.euler_characteristic(), 0, "extruded ring is a torus (chi = 0)");
    let volume = mesh.signed_volume();
    let analytic = std::f64::consts::PI * (1.0f64 - 0.55f64 * 0.55) * 0.35;
    assert!(volume > 0.0, "outward normals must give positive volume");
    approx(volume, analytic, 0.01);
    let (min, max) = mesh.bounds();
    approx(min.x, -1.0, 1e-6);
    approx(max.x, 1.0, 1e-6);
    approx(min.y, -1.0, 1e-6);
    approx(max.y, 1.0, 1e-6);
    approx(min.z, -0.175, 1e-6);
    approx(max.z, 0.175, 1e-6);
}

#[test]
fn blender_primitives_are_watertight_and_positive_volume() {
    let cube_mesh = cube("Cube", 2.0);
    assert_eq!(cube_mesh.vertex_count(), 8);
    assert_eq!(cube_mesh.triangle_count(), 12);
    assert!(cube_mesh.is_watertight());
    assert_eq!(cube_mesh.euler_characteristic(), 2);
    approx(cube_mesh.signed_volume(), 8.0, 1e-6);

    let sphere = uv_sphere("Sphere", 1.0, 24, 12);
    assert!(sphere.is_watertight());
    assert_eq!(sphere.euler_characteristic(), 2);
    assert!(sphere.signed_volume() > 3.5 && sphere.signed_volume() < 4.3);
    let (sphere_min, sphere_max) = sphere.bounds();
    approx(sphere_max.y, 1.0, 1e-6);
    approx(sphere_min.y, -1.0, 1e-6);

    let cyl = cylinder("Cylinder", 1.0, 2.0, 24);
    assert!(cyl.is_watertight());
    assert_eq!(cyl.euler_characteristic(), 2);
    approx(cyl.signed_volume(), std::f64::consts::PI * 2.0, 0.25);

    let donut = torus("Torus", 1.0, 0.35, 24, 12);
    assert!(donut.is_watertight());
    assert_eq!(donut.euler_characteristic(), 0);
    let torus_volume = 2.0 * std::f64::consts::PI * std::f64::consts::PI * 1.0 * 0.35 * 0.35;
    approx(donut.signed_volume(), torus_volume, 0.2);
}

#[test]
fn blender_exporters_and_prompt_dispatch() {
    let bundle = generate_blender("Generate a 3D O Code logo emblem");
    assert_eq!(bundle.shape, "ocode-logo");
    assert!(bundle.obj.starts_with("# O Code Blender Engine"));
    assert_eq!(bundle.obj.lines().filter(|line| line.starts_with("v ")).count(), bundle.mesh.vertex_count());
    assert_eq!(bundle.obj.lines().filter(|line| line.starts_with("f ")).count(), bundle.mesh.triangle_count());
    assert!(bundle.stl.starts_with("solid ocode_OCodeLogo"));
    assert!(bundle.stl.trim_end().ends_with("endsolid ocode_OCodeLogo"));
    assert_eq!(bundle.stl.matches("facet normal").count(), bundle.mesh.triangle_count());
    assert_eq!(bundle.stl.matches("vertex ").count(), bundle.mesh.triangle_count() * 3);
    for expected in [
        "import bpy",
        "MESH_NAME = \"OCodeLogo\"",
        "from_pydata(VERTICES, [], FACES)",
        "bpy.data.meshes.new",
        "MATERIAL_COLOR = (0.0, 0.0, 0.0, 1.0)",
        "bpy.ops.wm.obj_export",
        "bpy.ops.wm.stl_export",
        "EdgeBevel",
    ] {
        assert!(bundle.bpy.contains(expected), "missing {expected} in bpy script");
    }
    let json = JsonValue::parse(&bundle.to_json().stringify()).unwrap();
    assert_eq!(json.get("engine").and_then(|v| v.as_str()), Some("blender"));
    assert_eq!(json.get("shape").and_then(|v| v.as_str()), Some("ocode-logo"));
    let stats = json.get("stats").unwrap();
    assert_eq!(stats.get("watertight").and_then(|v| v.as_bool()), Some(true));
    assert_eq!(stats.get("eulerCharacteristic").and_then(|v| v.as_i64()), Some(0));
    assert_eq!(stats.get("vertices").and_then(|v| v.as_i64()), Some(256));

    assert_eq!(generate_blender("make a sphere").shape, "sphere");
    assert_eq!(generate_blender("make a cube").shape, "cube");
    assert_eq!(generate_blender("make a torus donut").shape, "torus");
    assert_eq!(generate_blender("make a cylinder").shape, "cylinder");
    assert_eq!(generate_blender("something generic").shape, "ocode-logo");
}

#[test]
fn motion_keyframes_and_easing_evaluate_correctly() {
    let linear = Track::new(
        "x",
        vec![
            Keyframe::new(0.0, 0.0, Easing::Linear),
            Keyframe::new(1000.0, 100.0, Easing::Linear),
        ],
    );
    approx(linear.evaluate(-100.0), 0.0, 1e-9);
    approx(linear.evaluate(0.0), 0.0, 1e-9);
    approx(linear.evaluate(500.0), 50.0, 1e-9);
    approx(linear.evaluate(1000.0), 100.0, 1e-9);
    approx(linear.evaluate(5000.0), 100.0, 1e-9);

    let ease_out = Track::new(
        "x",
        vec![
            Keyframe::new(0.0, 0.0, Easing::Linear),
            Keyframe::new(1000.0, 100.0, Easing::EaseOut),
        ],
    );
    approx(ease_out.evaluate(500.0), 87.5, 1e-9);

    let multi = Track::new(
        "x",
        vec![
            Keyframe::new(0.0, 0.0, Easing::Linear),
            Keyframe::new(500.0, 50.0, Easing::Linear),
            Keyframe::new(1000.0, 100.0, Easing::Linear),
        ],
    );
    approx(multi.evaluate(250.0), 25.0, 1e-9);
    approx(multi.evaluate(750.0), 75.0, 1e-9);

    approx(Easing::Linear.evaluate(0.3), 0.3, 1e-9);
    approx(Easing::EaseIn.evaluate(0.5), 0.125, 1e-9);
    approx(Easing::EaseOut.evaluate(0.5), 0.875, 1e-9);
    approx(Easing::EaseInOut.evaluate(0.5), 0.5, 1e-9);
    let css_ease = Easing::CubicBezier {
        x1: 0.25,
        y1: 0.1,
        x2: 0.25,
        y2: 1.0,
    };
    approx(css_ease.evaluate(0.0), 0.0, 1e-9);
    approx(css_ease.evaluate(1.0), 1.0, 1e-9);
    let mid = css_ease.evaluate(0.5);
    assert!(mid > 0.5 && mid < 1.0, "CSS ease at 0.5 should be between 0.5 and 1, got {mid}");
    let identity = Easing::CubicBezier {
        x1: 0.0,
        y1: 0.0,
        x2: 1.0,
        y2: 1.0,
    };
    approx(identity.evaluate(0.4), 0.4, 1e-4);
    assert_eq!(css_ease.to_css(), "cubic-bezier(0.25, 0.10, 0.25, 1.00)");
    assert_eq!(Easing::EaseInOut.to_css(), "ease-in-out");
}

#[test]
fn motion_spring_physics_matches_analytic_regimes() {
    let underdamped = SpringParams {
        stiffness: 180.0,
        damping: 12.0,
        mass: 1.0,
    };
    assert!(underdamped.damping_ratio() < 1.0);
    approx(spring_evaluate(underdamped, 0.0, 1.0, 0.0, 0.0), 0.0, 1e-9);
    approx(spring_evaluate(underdamped, 0.0, 1.0, 10_000.0, 0.0), 1.0, 1e-4);
    let samples = spring_curve(underdamped, 0.0, 1.0, 600.0, 25, 0.0);
    let max_value = samples.iter().map(|step| step.value).fold(f64::NEG_INFINITY, f64::max);
    assert!(max_value > 1.05, "underdamped spring should overshoot, max={max_value}");
    let settle_under = spring_settling_time_ms(underdamped, 0.0, 1.0, 0.0, 0.001);
    assert!(settle_under > 0.0 && settle_under < 5000.0);
    assert!((spring_evaluate(underdamped, 0.0, 1.0, settle_under, 0.0) - 1.0).abs() <= 0.0011);

    let critical = SpringParams {
        stiffness: 100.0,
        damping: 20.0,
        mass: 1.0,
    };
    approx(critical.damping_ratio(), 1.0, 1e-9);
    approx(critical.critical_damping(), 20.0, 1e-9);
    let mut previous = 0.0;
    for step in 0..=20 {
        let value = spring_evaluate(critical, 0.0, 1.0, step as f64 * 50.0, 0.0);
        assert!(value >= previous - 1e-9, "critically damped spring must be monotonic");
        assert!(value <= 1.0 + 1e-6);
        previous = value;
    }
    approx(spring_evaluate(critical, 0.0, 1.0, 2000.0, 0.0), 1.0, 1e-3);
    let settle_critical = spring_settling_time_ms(critical, 0.0, 1.0, 0.0, 0.001);
    assert!(settle_critical > 0.0 && settle_critical < 3000.0);
    assert!((spring_evaluate(critical, 0.0, 1.0, settle_critical, 0.0) - 1.0).abs() <= 0.001);

    let overdamped = SpringParams {
        stiffness: 100.0,
        damping: 40.0,
        mass: 1.0,
    };
    assert!(overdamped.damping_ratio() > 1.0);
    let early = spring_evaluate(overdamped, 0.0, 1.0, 200.0, 0.0);
    assert!(early > 0.0 && early < 1.0);
    approx(spring_evaluate(overdamped, 0.0, 1.0, 5000.0, 0.0), 1.0, 1e-3);
    let settle_over = spring_settling_time_ms(overdamped, 0.0, 1.0, 0.0, 0.001);
    assert!((spring_evaluate(overdamped, 0.0, 1.0, settle_over, 0.0) - 1.0).abs() <= 0.001);

    approx(spring_evaluate(underdamped, 10.0, 20.0, 0.0, 0.0), 10.0, 1e-9);
    approx(spring_evaluate(underdamped, 10.0, 20.0, 10_000.0, 0.0), 20.0, 1e-3);
    let bouncy_samples = spring_curve(SpringParams::bouncy(), 0.0, 1.0, 600.0, 13, 1.5);
    assert!(bouncy_samples.iter().any(|step| step.value > 1.05));
}

#[test]
fn motion_prompt_generation_produces_css_and_json() {
    let generated = generate_motion("fade and slide in with spring bounce");
    assert!(generated.name.contains("fade"));
    assert!(generated.name.contains("slide"));
    assert!(generated.name.contains("spring"));
    assert_eq!(generated.duration_ms, 600.0);
    assert_eq!(generated.fps, 60);
    assert!(generated.spring.is_some());
    assert_eq!(generated.spring_samples.len(), 7);
    let max_sample = generated
        .spring_samples
        .iter()
        .map(|step| step.value)
        .fold(f64::NEG_INFINITY, f64::max);
    assert!(max_sample > 1.0, "spring bounce samples should overshoot, got {max_sample}");
    let at_zero = generated.evaluate_at(0.0);
    assert!(at_zero.iter().any(|(property, value)| property == "opacity" && value.abs() < 1e-9));
    assert!(at_zero.iter().any(|(property, value)| property == "translateX" && (*value + 48.0).abs() < 1e-9));
    let at_end = generated.evaluate_at(600.0);
    assert!(at_end.iter().any(|(property, value)| property == "opacity" && (*value - 1.0).abs() < 1e-9));
    assert!(at_end.iter().any(|(property, value)| property == "translateX" && value.abs() < 1e-9));
    for expected in [
        "@keyframes ocode-fade-slide-spring",
        "animation: ocode-fade-slide-spring 600ms cubic-bezier(",
        "opacity:",
        "translateX(",
        "100% {",
    ] {
        assert!(generated.css.contains(expected), "missing {expected} in CSS");
    }
    let parsed = JsonValue::parse(&generated.to_json().stringify()).unwrap();
    assert_eq!(parsed.get("engine").and_then(|v| v.as_str()), Some("motion"));
    assert_eq!(parsed.get("durationMs").and_then(|v| v.as_f64()), Some(600.0));
    assert_eq!(
        parsed.get("springSamples").and_then(|v| v.as_array()).map(|s| s.len()),
        Some(7)
    );
    assert!(parsed.get("spring").and_then(|v| v.get("stiffness")).is_some());

    let spin = generate_motion("rotate fast linear");
    assert_eq!(spin.duration_ms, 300.0);
    assert_eq!(spin.easing, Easing::Linear);
    assert!(spin.name.contains("spin"));
    assert!(spin.css.contains("rotate("));
    assert!(spin.css.contains("linear"));
    assert!(spin.spring.is_none());

    let slow_scale = generate_motion("scale pop slow");
    assert_eq!(slow_scale.duration_ms, 1000.0);
    assert!(slow_scale.tracks.iter().any(|track| track.property == "scale"));

    let shake = generate_motion("shake attention");
    let shake_track = shake.tracks.iter().find(|track| track.property == "translateX").unwrap();
    assert_eq!(shake_track.keyframes.len(), 6);

    let default = generate_motion("");
    assert_eq!(default.name, "ocode-fade-slide");
    assert!(default.tracks.iter().any(|track| track.property == "opacity"));
    assert!(default.tracks.iter().any(|track| track.property == "translateX"));
}
