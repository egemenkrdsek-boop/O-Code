// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Godot 4 `.tscn` scene generator and strict parser.

use ocode_json::JsonValue;

/// A parsed Godot scene node.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GodotNode {
    pub name: String,
    pub node_type: String,
    pub parent: Option<String>,
    pub properties: Vec<(String, String)>,
    pub line: usize,
}

/// A parsed Godot `.tscn` scene.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GodotScene {
    pub format: u32,
    pub load_steps: usize,
    /// `(resource_type, path, id)` tuples from `[ext_resource]` sections.
    pub ext_resources: Vec<(String, String, String)>,
    pub nodes: Vec<GodotNode>,
    pub raw: String,
}

impl GodotScene {
    pub fn get_node(&self, name: &str) -> Option<&GodotNode> {
        self.nodes.iter().find(|node| node.name == name)
    }

    pub fn root_node(&self) -> Option<&GodotNode> {
        self.nodes.iter().find(|node| node.parent.is_none())
    }
}

/// Output of the Godot prompt-driven scene generator.
#[derive(Debug, Clone)]
pub struct GodotGeneration {
    pub scene: String,
    pub filename: String,
    pub scene_name: String,
    pub root_type: String,
    pub node_count: usize,
    pub script_path: Option<String>,
    pub script: Option<String>,
}

impl GodotGeneration {
    pub fn to_json(&self) -> JsonValue {
        let mut entries: Vec<(&str, JsonValue)> = vec![
            ("engine", JsonValue::str("godot")),
            ("format", JsonValue::str("tscn")),
            ("filename", JsonValue::str(self.filename.clone())),
            ("sceneName", JsonValue::str(self.scene_name.clone())),
            ("rootType", JsonValue::str(self.root_type.clone())),
            ("nodeCount", JsonValue::int(self.node_count as i64)),
            ("scene", JsonValue::str(self.scene.clone())),
        ];
        if let Some(script_path) = &self.script_path {
            entries.push(("scriptPath", JsonValue::str(script_path.clone())));
        }
        if let Some(script) = &self.script {
            entries.push(("script", JsonValue::str(script.clone())));
        }
        JsonValue::object(entries)
    }
}

struct SceneBuilder {
    ext_resources: Vec<(String, String, String)>,
    sub_resources: Vec<(String, String, Vec<(String, String)>)>,
    nodes: Vec<GodotNode>,
}

impl SceneBuilder {
    fn new() -> Self {
        Self {
            ext_resources: Vec::new(),
            sub_resources: Vec::new(),
            nodes: Vec::new(),
        }
    }

    fn add_ext_resource(&mut self, resource_type: &str, path: &str, id: &str) {
        self.ext_resources
            .push((resource_type.to_owned(), path.to_owned(), id.to_owned()));
    }

    fn add_sub_resource(&mut self, resource_type: &str, id: &str, props: &[(&str, &str)]) -> String {
        self.sub_resources.push((
            resource_type.to_owned(),
            id.to_owned(),
            props
                .iter()
                .map(|(key, value)| ((*key).to_owned(), (*value).to_owned()))
                .collect(),
        ));
        id.to_owned()
    }

    fn add_node(&mut self, name: &str, node_type: &str, parent: Option<&str>, props: Vec<(String, String)>) {
        self.nodes.push(GodotNode {
            name: name.to_owned(),
            node_type: node_type.to_owned(),
            parent: parent.map(str::to_owned),
            properties: props,
            line: 0,
        });
    }

    fn render(&self) -> (String, usize) {
        let load_steps = 1 + self.ext_resources.len() + self.sub_resources.len();
        let mut out = String::new();
        out.push_str(&format!("[gd_scene load_steps={} format=3]\n\n", load_steps));
        for (resource_type, path, id) in &self.ext_resources {
            out.push_str(&format!(
                "[ext_resource type=\"{}\" path=\"{}\" id=\"{}\"]\n",
                resource_type, path, id
            ));
        }
        if !self.ext_resources.is_empty() {
            out.push('\n');
        }
        for (resource_type, id, props) in &self.sub_resources {
            out.push_str(&format!(
                "[sub_resource type=\"{}\" id=\"{}\"]\n",
                resource_type, id
            ));
            for (key, value) in props {
                out.push_str(&format!("{} = {}\n", key, value));
            }
            out.push('\n');
        }
        for node in &self.nodes {
            match &node.parent {
                Some(parent) => out.push_str(&format!(
                    "[node name=\"{}\" type=\"{}\" parent=\"{}\"]\n",
                    node.name, node.node_type, parent
                )),
                None => out.push_str(&format!(
                    "[node name=\"{}\" type=\"{}\"]\n",
                    node.name, node.node_type
                )),
            }
            for (key, value) in &node.properties {
                out.push_str(&format!("{} = {}\n", key, value));
            }
            out.push('\n');
        }
        (out, self.nodes.len())
    }
}

fn prop(key: &str, value: impl Into<String>) -> (String, String) {
    (key.to_owned(), value.into())
}

fn contains_any(lower: &str, needles: &[&str]) -> bool {
    needles.iter().any(|needle| lower.contains(needle))
}

fn generate_player_3d_script() -> &'static str {
    "extends CharacterBody3D\n\n@export var speed: float = 5.0\n@export var jump_velocity: float = 5.5\n\nfunc _physics_process(delta: float) -> void:\n\tvelocity.y -= 9.8 * delta\n\tvar input_dir := Input.get_vector(\"ui_left\", \"ui_right\", \"ui_up\", \"ui_down\")\n\tvelocity.x = input_dir.x * speed\n\tvelocity.z = input_dir.y * speed\n\tmove_and_slide()\n"
}

fn generate_enemy_3d_script() -> &'static str {
    "extends CharacterBody3D\n\n@export var turn_speed: float = 1.5\n\nfunc _physics_process(delta: float) -> void:\n\trotate_y(turn_speed * delta)\n"
}

fn generate_player_2d_script() -> &'static str {
    "extends CharacterBody2D\n\n@export var speed: float = 300.0\n\nfunc _physics_process(_delta: float) -> void:\n\tvar direction := Input.get_axis(\"ui_left\", \"ui_right\")\n\tvelocity.x = direction * speed\n\tmove_and_slide()\n"
}

/// Generates a Godot 4 `.tscn` scene from a natural language prompt.
pub fn generate_tscn(prompt: &str) -> GodotGeneration {
    let lower = prompt.to_lowercase();
    let wants_3d = contains_any(
        &lower,
        &["3d", "fps", "characterbody3d", "camera3d", "light3d", "mesh", "logo", "o code"],
    );
    let wants_2d = contains_any(&lower, &["2d", "platformer", "pixel", "tile", "side-scroller"])
        && !wants_3d;
    let wants_ui = contains_any(
        &lower,
        &["ui", "menu", "hud", "button", "label", "interface", "inventory", "settings screen"],
    ) && !wants_3d
        && !wants_2d;

    if wants_ui {
        generate_ui_scene(&lower)
    } else if wants_2d {
        generate_2d_scene(&lower)
    } else {
        generate_3d_scene(&lower)
    }
}

fn generate_ui_scene(lower: &str) -> GodotGeneration {
    let mut builder = SceneBuilder::new();
    builder.add_node(
        "MainUI",
        "Control",
        None,
        vec![
            prop("anchors_preset", "15"),
            prop("anchor_right", "1.0"),
            prop("anchor_bottom", "1.0"),
            prop("grow_horizontal", "2"),
            prop("grow_vertical", "2"),
        ],
    );
    builder.add_node(
        "Background",
        "ColorRect",
        Some("."),
        vec![
            prop("anchors_preset", "15"),
            prop("anchor_right", "1.0"),
            prop("anchor_bottom", "1.0"),
            prop("grow_horizontal", "2"),
            prop("grow_vertical", "2"),
            prop("color", "Color(0.02, 0.02, 0.02, 1)"),
        ],
    );
    builder.add_node(
        "Menu",
        "VBoxContainer",
        Some("."),
        vec![
            prop("anchors_preset", "8"),
            prop("anchor_left", "0.5"),
            prop("anchor_top", "0.5"),
            prop("anchor_right", "0.5"),
            prop("anchor_bottom", "0.5"),
            prop("offset_left", "-180.0"),
            prop("offset_top", "-140.0"),
            prop("offset_right", "180.0"),
            prop("offset_bottom", "140.0"),
            prop("grow_horizontal", "2"),
            prop("grow_vertical", "2"),
        ],
    );
    builder.add_node(
        "TitleLabel",
        "Label",
        Some("Menu"),
        vec![
            prop("text", "\"O Code\""),
            prop("horizontal_alignment", "1"),
            prop("theme_override_font_sizes/font_size", "36"),
        ],
    );
    builder.add_node(
        "StartButton",
        "Button",
        Some("Menu"),
        vec![
            prop("custom_minimum_size", "Vector2(240, 48)"),
            prop("text", "\"Start\""),
        ],
    );
    if lower.contains("settings") {
        builder.add_node(
            "SettingsButton",
            "Button",
            Some("Menu"),
            vec![
                prop("custom_minimum_size", "Vector2(240, 48)"),
                prop("text", "\"Settings\""),
            ],
        );
    }
    if lower.contains("quit") || lower.contains("exit") || lower.contains("menu") {
        builder.add_node(
            "QuitButton",
            "Button",
            Some("Menu"),
            vec![
                prop("custom_minimum_size", "Vector2(240, 48)"),
                prop("text", "\"Quit\""),
            ],
        );
    }
    let (scene, node_count) = builder.render();
    GodotGeneration {
        scene,
        filename: "main.tscn".to_owned(),
        scene_name: "MainUI".to_owned(),
        root_type: "Control".to_owned(),
        node_count,
        script_path: None,
        script: None,
    }
}

fn generate_2d_scene(lower: &str) -> GodotGeneration {
    let mut builder = SceneBuilder::new();
    builder.add_node("Main2D", "Node2D", None, vec![]);
    builder.add_node(
        "Camera2D",
        "Camera2D",
        Some("."),
        vec![
            prop("position", "Vector2(320, 180)"),
            prop("zoom", "Vector2(1, 1)"),
        ],
    );
    builder.add_node(
        "Background",
        "ColorRect",
        Some("."),
        vec![
            prop("offset_right", "1152.0"),
            prop("offset_bottom", "648.0"),
            prop("color", "Color(0.04, 0.04, 0.06, 1)"),
        ],
    );
    let floor_shape = builder.add_sub_resource(
        "RectangleShape2D",
        "RectangleShape2D_floor",
        &[("size", "Vector2(640, 32)")],
    );
    builder.add_node(
        "Floor",
        "StaticBody2D",
        Some("."),
        vec![prop("position", "Vector2(320, 560)")],
    );
    builder.add_node(
        "FloorCollision",
        "CollisionShape2D",
        Some("Floor"),
        vec![prop("shape", format!("SubResource(\"{}\")", floor_shape))],
    );
    let wants_player = contains_any(
        lower,
        &["player", "character", "platformer", "controller", "hero", "jump"],
    );
    if wants_player || !contains_any(lower, &["floor", "ground", "tile"]) {
        let player_shape = builder.add_sub_resource(
            "RectangleShape2D",
            "RectangleShape2D_player",
            &[("size", "Vector2(32, 48)")],
        );
        let wants_script = contains_any(lower, &["script", "player", "character", "controller", "platformer"]);
        if wants_script {
            builder.add_ext_resource("Script", "res://scripts/player_2d.gd", "1_script");
        }
        let mut player_props = vec![prop("position", "Vector2(160, 320)")];
        if wants_script {
            player_props.push(prop("script", "ExtResource(\"1_script\")"));
        }
        builder.add_node("Player", "CharacterBody2D", Some("."), player_props);
        builder.add_node(
            "CollisionShape2D",
            "CollisionShape2D",
            Some("Player"),
            vec![prop("shape", format!("SubResource(\"{}\")", player_shape))],
        );
        builder.add_node(
            "PlayerVisual",
            "Polygon2D",
            Some("Player"),
            vec![
                prop("polygon", "PackedVector2Array(-16, -24, 16, -24, 16, 24, -16, 24)"),
                prop("color", "Color(0.9, 0.1, 0.1, 1)"),
            ],
        );
    }
    let (scene, node_count) = builder.render();
    let script = if contains_any(lower, &["script", "player", "character", "controller", "platformer"]) {
        Some(generate_player_2d_script().to_owned())
    } else {
        None
    };
    GodotGeneration {
        scene,
        filename: "main.tscn".to_owned(),
        scene_name: "Main2D".to_owned(),
        root_type: "Node2D".to_owned(),
        node_count,
        script_path: script.as_ref().map(|_| "res://scripts/player_2d.gd".to_owned()),
        script,
    }
}

fn generate_3d_scene(lower: &str) -> GodotGeneration {
    let mut builder = SceneBuilder::new();
    builder.add_node("Main3D", "Node3D", None, vec![]);
    builder.add_node(
        "Sun",
        "DirectionalLight3D",
        Some("."),
        vec![
            prop(
                "transform",
                "Transform3D(0.866, -0.25, 0.433, 0, 0.866, 0.5, -0.5, -0.433, 0.75, 0, 5, 0)",
            ),
            prop("shadow_enabled", "true"),
        ],
    );
    builder.add_node(
        "Camera3D",
        "Camera3D",
        Some("."),
        vec![
            prop(
                "transform",
                "Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 3, 6)",
            ),
            prop("current", "true"),
        ],
    );

    let wants_player = contains_any(
        lower,
        &["player", "character", "controller", "fps", "platformer", "hero", "controller"],
    );
    let wants_enemy = contains_any(lower, &["enemy", "npc", "monster", "boss"]);
    let wants_floor = contains_any(lower, &["floor", "ground", "platform", "terrain", "platformer"]);
    let wants_sphere = contains_any(lower, &["sphere", "ball", "orb"]);
    let wants_cube = contains_any(lower, &["cube", "box", "logo", "o code", "ocde", "block"]);
    let wants_script = wants_player || wants_enemy || contains_any(lower, &["script", "gdscript"]);
    let has_explicit_content = wants_player || wants_enemy || wants_floor || wants_sphere || wants_cube;
    let wants_cube = wants_cube || !has_explicit_content;

    let mut script_paths: Vec<String> = Vec::new();
    let mut script_source: Option<String> = None;

    if wants_player {
        if wants_script {
            builder.add_ext_resource("Script", "res://scripts/player.gd", "1_script");
            script_paths.push("res://scripts/player.gd".to_owned());
            script_source = Some(generate_player_3d_script().to_owned());
        }
        let player_shape = builder.add_sub_resource(
            "CapsuleShape3D",
            "CapsuleShape3D_player",
            &[("radius", "0.5"), ("height", "1.8")],
        );
        let player_mesh = builder.add_sub_resource(
            "CapsuleMesh",
            "CapsuleMesh_player",
            &[("radius", "0.5"), ("height", "1.8")],
        );
        let mut props = vec![prop(
            "transform",
            "Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0)",
        )];
        if wants_script {
            props.push(prop("script", "ExtResource(\"1_script\")"));
        }
        builder.add_node("Player", "CharacterBody3D", Some("."), props);
        builder.add_node(
            "CollisionShape3D",
            "CollisionShape3D",
            Some("Player"),
            vec![prop("shape", format!("SubResource(\"{}\")", player_shape))],
        );
        builder.add_node(
            "PlayerMesh",
            "MeshInstance3D",
            Some("Player"),
            vec![prop("mesh", format!("SubResource(\"{}\")", player_mesh))],
        );
    }

    if wants_enemy {
        let script_id = if wants_script {
            builder.add_ext_resource("Script", "res://scripts/enemy.gd", "2_enemy_script");
            script_paths.push("res://scripts/enemy.gd".to_owned());
            if script_source.is_none() {
                script_source = Some(generate_enemy_3d_script().to_owned());
            }
            Some("2_enemy_script")
        } else {
            None
        };
        let enemy_shape = builder.add_sub_resource(
            "CapsuleShape3D",
            "CapsuleShape3D_enemy",
            &[("radius", "0.45"), ("height", "1.6")],
        );
        let enemy_mesh = builder.add_sub_resource(
            "CapsuleMesh",
            "CapsuleMesh_enemy",
            &[("radius", "0.45"), ("height", "1.6")],
        );
        let mut props = vec![prop(
            "transform",
            "Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, -3, 0.9, -2)",
        )];
        if let Some(script_id) = script_id {
            props.push(prop("script", format!("ExtResource(\"{}\")", script_id)));
        }
        builder.add_node("Enemy", "CharacterBody3D", Some("."), props);
        builder.add_node(
            "CollisionShape3D",
            "CollisionShape3D",
            Some("Enemy"),
            vec![prop("shape", format!("SubResource(\"{}\")", enemy_shape))],
        );
        builder.add_node(
            "EnemyMesh",
            "MeshInstance3D",
            Some("Enemy"),
            vec![prop("mesh", format!("SubResource(\"{}\")", enemy_mesh))],
        );
    }

    if wants_floor {
        let floor_shape = builder.add_sub_resource(
            "BoxShape3D",
            "BoxShape3D_floor",
            &[("size", "Vector3(20, 0.2, 20)")],
        );
        let floor_mesh = builder.add_sub_resource(
            "BoxMesh",
            "BoxMesh_floor",
            &[("size", "Vector3(20, 0.2, 20)")],
        );
        builder.add_node(
            "Floor",
            "StaticBody3D",
            Some("."),
            vec![prop(
                "transform",
                "Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, -0.1, 0)",
            )],
        );
        builder.add_node(
            "FloorCollision",
            "CollisionShape3D",
            Some("Floor"),
            vec![prop("shape", format!("SubResource(\"{}\")", floor_shape))],
        );
        builder.add_node(
            "FloorMesh",
            "MeshInstance3D",
            Some("Floor"),
            vec![prop("mesh", format!("SubResource(\"{}\")", floor_mesh))],
        );
    }

    if wants_sphere {
        let sphere_mesh = builder.add_sub_resource(
            "SphereMesh",
            "SphereMesh_sphere",
            &[("radius", "0.5"), ("height", "1.0")],
        );
        builder.add_node(
            "Sphere",
            "MeshInstance3D",
            Some("."),
            vec![
                prop(
                    "transform",
                    "Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 0.6, 0)",
                ),
                prop("mesh", format!("SubResource(\"{}\")", sphere_mesh)),
            ],
        );
    }

    if wants_cube {
        let cube_mesh = builder.add_sub_resource(
            "BoxMesh",
            "BoxMesh_cube",
            &[("size", "Vector3(1, 1, 1)")],
        );
        let is_logo = contains_any(lower, &["logo", "o code", "ocde"]);
        let node_name = if is_logo { "OCodeLogo" } else { "Cube" };
        builder.add_node(
            node_name,
            "MeshInstance3D",
            Some("."),
            vec![
                prop(
                    "transform",
                    "Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0.6, 0)",
                ),
                prop("mesh", format!("SubResource(\"{}\")", cube_mesh)),
            ],
        );
    }

    let (scene, node_count) = builder.render();
    GodotGeneration {
        scene,
        filename: "main.tscn".to_owned(),
        scene_name: "Main3D".to_owned(),
        root_type: "Node3D".to_owned(),
        node_count,
        script_path: script_paths.first().cloned(),
        script: script_source,
    }
}

fn parse_attributes(input: &str) -> Result<Vec<(String, String)>, String> {
    let chars: Vec<char> = input.chars().collect();
    let mut attrs = Vec::new();
    let mut i = 0usize;
    while i < chars.len() {
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        if i >= chars.len() {
            break;
        }
        let key_start = i;
        while i < chars.len() && chars[i] != '=' && !chars[i].is_whitespace() {
            i += 1;
        }
        let key: String = chars[key_start..i].iter().collect();
        if key.is_empty() {
            return Err("malformed attribute: expected key".to_owned());
        }
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        if chars.get(i) != Some(&'=') {
            return Err(format!("malformed attribute '{}': expected '='", key));
        }
        i += 1;
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        let value = if chars.get(i) == Some(&'"') {
            i += 1;
            let mut value = String::new();
            let mut closed = false;
            while i < chars.len() {
                if chars[i] == '\\' && i + 1 < chars.len() {
                    value.push(chars[i + 1]);
                    i += 2;
                    continue;
                }
                if chars[i] == '"' {
                    closed = true;
                    i += 1;
                    break;
                }
                value.push(chars[i]);
                i += 1;
            }
            if !closed {
                return Err(format!("unterminated quoted value for attribute '{}'", key));
            }
            value
        } else {
            let value_start = i;
            while i < chars.len() && !chars[i].is_whitespace() {
                i += 1;
            }
            chars[value_start..i].iter().collect()
        };
        attrs.push((key, value));
    }
    Ok(attrs)
}

fn split_section_header(line: &str) -> Result<(String, String), String> {
    let inner = line
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
        .ok_or_else(|| format!("malformed section header: {}", line))?;
    let trimmed = inner.trim();
    if trimmed.is_empty() {
        return Err("empty section header".to_owned());
    }
    let split = trimmed
        .find(char::is_whitespace)
        .unwrap_or(trimmed.len());
    let tag = trimmed[..split].to_owned();
    let rest = trimmed[split..].trim().to_owned();
    Ok((tag, rest))
}

/// Parses a Godot 4 `.tscn` document into a structured scene.
pub fn parse_tscn(text: &str) -> Result<GodotScene, String> {
    let mut seen_header = false;
    let mut format = 3u32;
    let mut load_steps = 1usize;
    let mut ext_resources = Vec::new();
    let mut nodes: Vec<GodotNode> = Vec::new();
    let mut current_node: Option<usize> = None;

    for (index, raw_line) in text.split('\n').enumerate() {
        let line_no = index + 1;
        let line = raw_line.trim_end_matches('\r');
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with(';') {
            continue;
        }
        if trimmed.starts_with('[') {
            if !trimmed.ends_with(']') {
                return Err(format!("line {}: malformed section header", line_no));
            }
            let (tag, rest) = split_section_header(trimmed)
                .map_err(|error| format!("line {}: {}", line_no, error))?;
            let attrs = parse_attributes(&rest)
                .map_err(|error| format!("line {}: {}", line_no, error))?;
            match tag.as_str() {
                "gd_scene" => {
                    if seen_header {
                        return Err(format!("line {}: duplicate [gd_scene] header", line_no));
                    }
                    seen_header = true;
                    for (key, value) in attrs {
                        match key.as_str() {
                            "format" => {
                                format = value
                                    .parse::<u32>()
                                    .map_err(|_| format!("line {}: invalid format value", line_no))?;
                            }
                            "load_steps" => {
                                load_steps = value
                                    .parse::<usize>()
                                    .map_err(|_| format!("line {}: invalid load_steps value", line_no))?;
                            }
                            _ => {}
                        }
                    }
                    current_node = None;
                }
                "ext_resource" => {
                    if !seen_header {
                        return Err(format!("line {}: ext_resource before gd_scene header", line_no));
                    }
                    let mut resource_type = String::new();
                    let mut path = String::new();
                    let mut id = String::new();
                    for (key, value) in attrs {
                        match key.as_str() {
                            "type" => resource_type = value,
                            "path" => path = value,
                            "id" => id = value,
                            _ => {}
                        }
                    }
                    if resource_type.is_empty() || path.is_empty() || id.is_empty() {
                        return Err(format!("line {}: ext_resource requires type, path and id", line_no));
                    }
                    ext_resources.push((resource_type, path, id));
                    current_node = None;
                }
                "sub_resource" => {
                    if !seen_header {
                        return Err(format!("line {}: sub_resource before gd_scene header", line_no));
                    }
                    current_node = None;
                }
                "node" => {
                    if !seen_header {
                        return Err(format!("line {}: node before gd_scene header", line_no));
                    }
                    let mut name = None;
                    let mut node_type = None;
                    let mut parent = None;
                    for (key, value) in attrs {
                        match key.as_str() {
                            "name" => name = Some(value),
                            "type" => node_type = Some(value),
                            "parent" => parent = Some(value),
                            _ => {}
                        }
                    }
                    let name = name.ok_or_else(|| format!("line {}: node missing name", line_no))?;
                    let node_type =
                        node_type.ok_or_else(|| format!("line {}: node '{}' missing type", line_no, name))?;
                    nodes.push(GodotNode {
                        name,
                        node_type,
                        parent,
                        properties: Vec::new(),
                        line: line_no,
                    });
                    current_node = Some(nodes.len() - 1);
                }
                other => {
                    return Err(format!("line {}: unsupported section [{}]", line_no, other));
                }
            }
            continue;
        }
        if !seen_header {
            return Err(format!("line {}: content before [gd_scene] header", line_no));
        }
        let Some(eq) = trimmed.find('=') else {
            return Err(format!("line {}: expected property assignment 'key = value'", line_no));
        };
        let key = trimmed[..eq].trim();
        let value = trimmed[eq + 1..].trim();
        if key.is_empty() || value.is_empty() {
            return Err(format!("line {}: malformed property assignment", line_no));
        }
        if let Some(node_index) = current_node {
            nodes[node_index]
                .properties
                .push((key.to_owned(), value.to_owned()));
        }
    }

    if !seen_header {
        return Err("missing [gd_scene] header".to_owned());
    }
    Ok(GodotScene {
        format,
        load_steps,
        ext_resources,
        nodes,
        raw: text.to_owned(),
    })
}
