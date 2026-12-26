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

fn assert_well_formed_xml(xml: &str) {
    let mut stack: Vec<String> = Vec::new();
    let bytes = xml.as_bytes();
    let mut index = 0usize;
    while index < bytes.len() {
        if bytes[index] != b'<' {
            index += 1;
            continue;
        }
        let end = xml[index..].find('>').map(|offset| index + offset).expect("unterminated XML tag");
        let inner = &xml[index + 1..end];
        index = end + 1;
        if inner.starts_with('?') || inner.starts_with('!') {
            continue;
        }
        if inner.starts_with('/') {
            let name = inner[1..].trim();
            let open = stack.pop().expect("unexpected closing tag");
            assert_eq!(open, name, "mismatched closing tag");
            continue;
        }
        let self_closing = inner.ends_with('/');
        let body = if self_closing { &inner[..inner.len() - 1] } else { inner };
        let name_end = body.find(char::is_whitespace).unwrap_or(body.len());
        let name = &body[..name_end];
        if !self_closing {
            stack.push(name.to_owned());
        }
    }
    assert!(stack.is_empty(), "unclosed XML tags: {:?}", stack);
}

#[test]
fn libreoffice_formula_engine_evaluates_functions_and_errors() {
    let cell = |raw: &str| SheetCell { raw: raw.to_owned(), format: None, bold: false };
    let sheet = Spreadsheet {
        name: "Calc Test".to_owned(),
        columns: vec!["A".to_owned(), "B".to_owned(), "C".to_owned(), "D".to_owned()],
        rows: 12,
        cells: vec![
            ("B2".to_owned(), cell("10")),
            ("B3".to_owned(), cell("20")),
            ("B4".to_owned(), cell("30")),
            ("B5".to_owned(), cell("=SUM(B2:B4)")),
            ("B6".to_owned(), cell("=AVG(B2:B4)")),
            ("B7".to_owned(), cell("=AVERAGE(B2:B4)")),
            ("B8".to_owned(), cell("=MIN(B2:B4)")),
            ("B9".to_owned(), cell("=MAX(B2:B4)")),
            ("B10".to_owned(), cell("=COUNT(B2:B4)")),
            ("B11".to_owned(), cell("=ROUND(B6/3, 1)")),
            ("B12".to_owned(), cell("=ABS(0-B8)")),
            ("C2".to_owned(), cell("=B5-B2")),
            ("C3".to_owned(), cell("=B5/0")),
            ("C4".to_owned(), cell("=UNKNOWN(B2)")),
            ("C5".to_owned(), cell("=SUM(")),
            ("C6".to_owned(), cell("=IF(B2<B3, 1, 0)")),
            ("C7".to_owned(), cell("=IF(B2>B3, \"Yes\", \"No\")")),
            ("C8".to_owned(), cell("=(B2+B3)*2/4")),
            ("C9".to_owned(), cell("=-(B2+B3)+100")),
            ("D2".to_owned(), cell("=E2")),
            ("E2".to_owned(), cell("=D2")),
        ],
    };
    let evaluation = evaluate_spreadsheet(&sheet);
    let display = |reference: &str| evaluation.evaluated.get(reference).map(|cell| cell.display.clone()).unwrap_or_default();
    assert_eq!(display("B5"), "60");
    assert_eq!(display("B6"), "20");
    assert_eq!(display("B7"), "20");
    assert_eq!(display("B8"), "10");
    assert_eq!(display("B9"), "30");
    assert_eq!(display("B10"), "3");
    assert_eq!(display("B11"), "6.7");
    assert_eq!(display("B12"), "10");
    assert_eq!(display("C2"), "50");
    assert_eq!(display("C3"), "#DIV/0!");
    assert_eq!(display("C4"), "#ERROR!");
    assert_eq!(display("C5"), "#ERROR!");
    assert_eq!(display("C6"), "1");
    assert_eq!(display("C7"), "No");
    assert_eq!(display("C8"), "15");
    assert_eq!(display("C9"), "70");
    assert_eq!(display("D2"), "#CYCLE!");
    assert_eq!(display("E2"), "#CYCLE!");
    assert_eq!(evaluation.evaluated.get("C3").unwrap().error.as_deref(), Some("#DIV/0!"));
    assert_eq!(evaluation.evaluated.get("D2").unwrap().error.as_deref(), Some("#CYCLE!"));
    assert_eq!(evaluation.error_count, 5);
    assert_eq!(evaluation.formula_count, 18);
}

#[test]
fn libreoffice_default_spreadsheet_calculates_and_serializes_openformula() {
    let sheet = default_spreadsheet(false);
    let evaluation = evaluate_spreadsheet(&sheet);
    let display = |reference: &str| evaluation.evaluated.get(reference).map(|cell| cell.display.clone()).unwrap_or_default();
    assert_eq!(display("D2"), "$66,000.00");
    assert_eq!(display("E2"), "55%");
    assert_eq!(display("B6"), "$905,000.00");
    assert_eq!(display("C6"), "$364,000.00");
    assert_eq!(display("D6"), "$541,000.00");
    assert_eq!(display("E6"), "59.78%");
    assert_eq!(display("B7"), "$226,250.00");
    assert_eq!(display("D7"), "$135,250.00");
    assert_eq!(display("E7"), "58.8%");
    assert_eq!(display("B8"), "$340,000.00");
    assert_eq!(display("C8"), "$54,000.00");
    assert_eq!(display("D8"), "$212,000.00");
    assert_eq!(display("E8"), "62.35%");
    assert_eq!(display("B9"), "$75,417.00");
    assert_eq!(display("E9"), "4");
    assert_eq!(evaluation.formula_count, 24);
    assert_eq!(evaluation.error_count, 0);

    let fods = serialize_fods(&sheet);
    assert_well_formed_xml(&fods);
    assert!(fods.contains("office:mimetype=\"application/vnd.oasis.opendocument.spreadsheet\""));
    assert!(fods.contains("table:formula=\"of:=SUM([.B2:.B5])\""));
    assert!(fods.contains("table:formula=\"of:=([.D2]/[.B2])*100\""));
    assert!(fods.contains("office:value=\"905000\""));
    assert!(fods.contains("office:value-type=\"float\""));
    assert!(!fods.contains("#FF0000"));

    let csv = serialize_csv(&sheet);
    let csv_lines: Vec<&str> = csv.lines().collect();
    assert_eq!(csv_lines[0], "Quarter,Revenue,Cost,Gross Profit,Margin %");
    assert_eq!(csv_lines[1], "Q1 Launch,\"$120,000.00\",\"$54,000.00\",\"$66,000.00\",55%");
    assert_eq!(csv_lines[5], "Total,\"$905,000.00\",\"$364,000.00\",\"$541,000.00\",59.78%");
    assert_eq!(csv_lines[8], "Monthly Run-Rate,\"$75,417.00\",\"$30,333.00\",\"$45,083.00\",4");
    assert!(csv.ends_with("\r\n"));

    let tr_sheet = default_spreadsheet(true);
    let tr_eval = evaluate_spreadsheet(&tr_sheet);
    assert_eq!(tr_eval.evaluated.get("B6").map(|cell| cell.display.as_str()), Some("$905,000.00"));
    assert_eq!(tr_sheet.columns[0], "Çeyrek");
}

#[test]
fn libreoffice_serializes_valid_fodt_fodp_and_markdown() {
    let doc = default_writer_document(false);
    let fodt = serialize_fodt(&doc);
    assert_well_formed_xml(&fodt);
    assert!(fodt.starts_with("<?xml version=\"1.0\" encoding=\"UTF-8\"?>"));
    assert!(fodt.contains("office:mimetype=\"application/vnd.oasis.opendocument.text\""));
    assert!(fodt.contains("SummaryMetrics"));
    assert!(fodt.contains("fo:color=\"#FF0000\""));
    assert!(fodt.contains("Executive Summary"));
    assert!(fodt.contains("Launch Readiness Checklist"));

    let escaped = serialize_fodt(&WriterDocument {
        title: "A & B <C> \"D\"".to_owned(),
        subtitle: String::new(),
        author: "O'Code".to_owned(),
        date: "2026-12-26".to_owned(),
        metrics: vec![],
        sections: vec![WriterSection {
            heading: "H".to_owned(),
            paragraphs: vec!["x < y && y > z".to_owned()],
            bullets: vec![], callout: None,
        }],
    });
    assert_well_formed_xml(&escaped);
    assert!(escaped.contains("A &amp; B &lt;C&gt; &quot;D&quot;"));
    assert!(escaped.contains("x &lt; y &amp;&amp; y &gt; z"));

    let markdown = serialize_writer_markdown(&doc);
    assert!(markdown.starts_with("# O Code 1.152.0 Production Launch Specification\n"));
    assert!(markdown.contains("| Release Version | 1.152.0 |"));
    assert!(markdown.contains("## Executive Summary"));
    assert!(markdown.contains("> Zero Data Retention is the default"));

    let deck = default_presentation(false);
    assert_eq!(deck.slides.len(), 5);
    let fodp = serialize_fodp(&deck);
    assert_well_formed_xml(&fodp);
    assert!(fodp.contains("office:mimetype=\"application/vnd.oasis.opendocument.presentation\""));
    assert!(fodp.contains("fo:page-width=\"28cm\""));
    assert!(fodp.contains("fo:page-height=\"15.75cm\""));
    assert!(fodp.contains("draw:fill-color=\"#000000\""));
    assert!(fodp.contains("draw:fill-color=\"#FF0000\""));
    assert_eq!(fodp.matches("<draw:page ").count(), 5);
    assert!(fodp.contains("P_MetricValue"));
    assert!(fodp.contains("P_RoadmapStep"));
    assert!(fodp.contains("P_CoverTitleCenter"));
}

#[test]
fn libreoffice_generates_bilingual_prompt_bundles_and_json() {
    let budget = generate_libreoffice("Q1 Launch Budget with 250000 revenue and 110000 cost", None);
    assert_eq!(budget.mode, OfficeMode::Calc);
    assert_eq!(budget.title, "Q1 Launch Budget with 250000 Revenue and 110000 Cost");
    assert_eq!(budget.slug, "q1-launch-budget-with-250000-revenue-and");
    assert_eq!(budget.primary_file, format!("{}.fods", budget.slug));
    assert_eq!(budget.files.len(), 2);
    let evaluation = budget.evaluation.as_ref().unwrap();
    assert_eq!(evaluation.formula_count, 24);
    assert_eq!(evaluation.error_count, 0);
    assert!(budget.file(&budget.primary_file).unwrap().contains("of:=SUM([.B2:.B5])"));
    let json = JsonValue::parse(&budget.to_json().stringify()).unwrap();
    assert_eq!(json.get("engine").and_then(JsonValue::as_str), Some("libreoffice"));
    assert_eq!(json.get("mode").and_then(JsonValue::as_str), Some("calc"));
    assert_eq!(json.get("formulaCount").and_then(JsonValue::as_i64), Some(24));

    let deck = generate_libreoffice("O Code Launch Pitch Deck", None);
    assert_eq!(deck.mode, OfficeMode::Impress);
    assert_eq!(deck.files.len(), 1);
    assert!(deck.primary_file.ends_with(".fodp"));
    assert_eq!(deck.slug, "o-code-launch-pitch-deck");
    assert!(deck.file(&deck.primary_file).unwrap().contains("<draw:page "));
    assert_eq!(deck.to_json().get("mode").and_then(JsonValue::as_str), Some("impress"));

    let brief = generate_libreoffice("Write a production launch specification with metrics 42", None);
    assert_eq!(brief.mode, OfficeMode::Writer);
    assert!(brief.file("write-a-production-launch-specification.fodt").is_some() || brief.primary_file.ends_with(".fodt"));
    assert!(brief.files.iter().any(|(name, _)| name.ends_with(".md")));

    let tr_budget = generate_libreoffice("Üretim lansman bütçesi tablosu hazırla", None);
    assert_eq!(tr_budget.mode, OfficeMode::Calc);
    let tr_fods = tr_budget.files.iter().find(|(name, _)| name.ends_with(".fods")).unwrap();
    assert!(tr_fods.1.contains("Çeyrek"));
    assert!(tr_fods.1.contains("Gelir"));

    let tr_deck = generate_libreoffice("Lansman sunumu hazırla", None);
    assert_eq!(tr_deck.mode, OfficeMode::Impress);
    assert!(tr_deck.files[0].1.contains("Temel Ölçütler"));

    let tr_writer = generate_libreoffice("Toplantı raporu yaz", None);
    assert_eq!(tr_writer.mode, OfficeMode::Writer);
    assert!(tr_writer.files[0].1.contains("Genel Bakış"));

    let forced = generate_libreoffice("Anything", Some(OfficeMode::Impress));
    assert_eq!(forced.mode, OfficeMode::Impress);
    assert_eq!(OfficeMode::parse("writer"), Some(OfficeMode::Writer));
    assert_eq!(OfficeMode::parse("calc"), Some(OfficeMode::Calc));
    assert_eq!(OfficeMode::parse("impress"), Some(OfficeMode::Impress));
    assert_eq!(OfficeMode::parse("bogus"), None);

    assert_eq!(to_open_formula("=IF(D2>0,\"Yes\",\"No\")").as_deref(), Some("of:=IF([.D2]>0;\"Yes\";\"No\")"));
    assert_eq!(to_open_formula("=SUM(B2:B5)").as_deref(), Some("of:=SUM([.B2:.B5])"));
    assert_eq!(to_open_formula("B2+B3"), None);
}
