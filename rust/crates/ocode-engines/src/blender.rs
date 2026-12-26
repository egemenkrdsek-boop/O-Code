// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Procedural 3D geometry, watertight primitives, the 3D extruded O Code logo
//! mesh, and `.obj` / `.stl` / `.bpy` exporters.

use ocode_json::JsonValue;
use std::collections::HashMap;

/// 3D vector.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Vec3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Vec3 {
    pub const fn new(x: f64, y: f64, z: f64) -> Self {
        Self { x, y, z }
    }

    pub fn add(self, other: Vec3) -> Vec3 {
        Vec3::new(self.x + other.x, self.y + other.y, self.z + other.z)
    }

    pub fn sub(self, other: Vec3) -> Vec3 {
        Vec3::new(self.x - other.x, self.y - other.y, self.z - other.z)
    }

    pub fn scale(self, factor: f64) -> Vec3 {
        Vec3::new(self.x * factor, self.y * factor, self.z * factor)
    }

    pub fn dot(self, other: Vec3) -> f64 {
        self.x * other.x + self.y * other.y + self.z * other.z
    }

    pub fn cross(self, other: Vec3) -> Vec3 {
        Vec3::new(
            self.y * other.z - self.z * other.y,
            self.z * other.x - self.x * other.z,
            self.x * other.y - self.y * other.x,
        )
    }

    pub fn length(self) -> f64 {
        self.dot(self).sqrt()
    }

    pub fn normalized(self) -> Vec3 {
        let length = self.length();
        if length < 1e-12 {
            Vec3::new(0.0, 0.0, 0.0)
        } else {
            self.scale(1.0 / length)
        }
    }

    pub fn to_array(self) -> [f64; 3] {
        [self.x, self.y, self.z]
    }
}

/// A triangle mesh.
#[derive(Debug, Clone, PartialEq)]
pub struct Mesh {
    pub name: String,
    pub vertices: Vec<Vec3>,
    pub faces: Vec<[usize; 3]>,
}

impl Mesh {
    pub fn vertex_count(&self) -> usize {
        self.vertices.len()
    }

    pub fn triangle_count(&self) -> usize {
        self.faces.len()
    }

    /// Returns `(unique_edge_count, is_watertight_oriented_manifold)`.
    pub fn edge_analysis(&self) -> (usize, bool) {
        let mut edges: HashMap<(usize, usize), (usize, usize)> = HashMap::new();
        let vertex_count = self.vertices.len();
        for face in &self.faces {
            let [a, b, c] = *face;
            if a >= vertex_count || b >= vertex_count || c >= vertex_count {
                return (edges.len(), false);
            }
            if a == b || b == c || a == c {
                return (edges.len(), false);
            }
            for (from, to) in [(a, b), (b, c), (c, a)] {
                let key = if from < to { (from, to) } else { (to, from) };
                let entry = edges.entry(key).or_insert((0, 0));
                if from < to {
                    entry.0 += 1;
                } else {
                    entry.1 += 1;
                }
            }
        }
        let watertight = !edges.is_empty() && edges.values().all(|&(forward, backward)| forward == 1 && backward == 1);
        (edges.len(), watertight)
    }

    /// Returns `true` when every edge is shared by exactly two oppositely oriented triangles.
    pub fn is_watertight(&self) -> bool {
        self.edge_analysis().1
    }

    /// Euler characteristic `V - E + F` (2 for a sphere, 0 for a torus/ring).
    pub fn euler_characteristic(&self) -> i64 {
        let (edges, _) = self.edge_analysis();
        self.vertices.len() as i64 - edges as i64 + self.faces.len() as i64
    }

    /// Signed volume via the divergence theorem (positive when normals point outward).
    pub fn signed_volume(&self) -> f64 {
        let mut volume = 0.0f64;
        for face in &self.faces {
            let v0 = self.vertices[face[0]];
            let v1 = self.vertices[face[1]];
            let v2 = self.vertices[face[2]];
            volume += v0.dot(v1.cross(v2)) / 6.0;
        }
        volume
    }

    pub fn face_normal(&self, face: &[usize; 3]) -> Vec3 {
        let v0 = self.vertices[face[0]];
        let v1 = self.vertices[face[1]];
        let v2 = self.vertices[face[2]];
        v1.sub(v0).cross(v2.sub(v0)).normalized()
    }

    pub fn bounds(&self) -> (Vec3, Vec3) {
        if self.vertices.is_empty() {
            return (Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 0.0, 0.0));
        }
        let mut min = Vec3::new(f64::INFINITY, f64::INFINITY, f64::INFINITY);
        let mut max = Vec3::new(f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        for vertex in &self.vertices {
            min.x = min.x.min(vertex.x);
            min.y = min.y.min(vertex.y);
            min.z = min.z.min(vertex.z);
            max.x = max.x.max(vertex.x);
            max.y = max.y.max(vertex.y);
            max.z = max.z.max(vertex.z);
        }
        (min, max)
    }
}

/// Axis-aligned cube centered at the origin.
pub fn cube(name: &str, size: f64) -> Mesh {
    let half = size.abs().max(0.001) / 2.0;
    let vertices = vec![
        Vec3::new(-half, -half, -half),
        Vec3::new(half, -half, -half),
        Vec3::new(half, half, -half),
        Vec3::new(-half, half, -half),
        Vec3::new(-half, -half, half),
        Vec3::new(half, -half, half),
        Vec3::new(half, half, half),
        Vec3::new(-half, half, half),
    ];
    let faces = vec![
        [0, 2, 1], [0, 3, 2], // back (-Z)
        [4, 5, 6], [4, 6, 7], // front (+Z)
        [0, 7, 3], [0, 4, 7], // left (-X)
        [1, 2, 6], [1, 6, 5], // right (+X)
        [0, 1, 5], [0, 5, 4], // bottom (-Y)
        [3, 7, 6], [3, 6, 2], // top (+Y)
    ];
    Mesh {
        name: name.to_owned(),
        vertices,
        faces,
    }
}

/// UV sphere with unique poles and outward-oriented triangles.
pub fn uv_sphere(name: &str, radius: f64, segments: usize, rings: usize) -> Mesh {
    let segments = segments.max(3);
    let rings = rings.max(2);
    let radius = radius.abs().max(0.001);
    let mut vertices = Vec::with_capacity(2 + (rings - 1) * segments);
    vertices.push(Vec3::new(0.0, radius, 0.0)); // north pole
    vertices.push(Vec3::new(0.0, -radius, 0.0)); // south pole
    for ring in 1..rings {
        let phi = std::f64::consts::PI * ring as f64 / rings as f64;
        let y = radius * phi.cos();
        let ring_radius = radius * phi.sin();
        for segment in 0..segments {
            let theta = 2.0 * std::f64::consts::PI * segment as f64 / segments as f64;
            vertices.push(Vec3::new(
                ring_radius * theta.cos(),
                y,
                ring_radius * theta.sin(),
            ));
        }
    }
    let ring_index = |ring: usize, segment: usize| -> usize {
        // ring is 1-based latitude from north; ring in 1..rings maps to index ring-1.
        2 + (ring - 1) * segments + (segment % segments)
    };
    let mut faces = Vec::new();
    let first_ring = 1usize;
    for segment in 0..segments {
        let j0 = ring_index(first_ring, segment);
        let j1 = ring_index(first_ring, segment + 1);
        faces.push([0, j1, j0]);
    }
    for ring in 1..(rings - 1) {
        for segment in 0..segments {
            let a = ring_index(ring, segment);
            let a_next = ring_index(ring, segment + 1);
            let b = ring_index(ring + 1, segment);
            let b_next = ring_index(ring + 1, segment + 1);
            faces.push([a, b_next, b]);
            faces.push([a, a_next, b_next]);
        }
    }
    let last_ring = rings - 1;
    for segment in 0..segments {
        let j0 = ring_index(last_ring, segment);
        let j1 = ring_index(last_ring, segment + 1);
        faces.push([1, j0, j1]);
    }
    Mesh {
        name: name.to_owned(),
        vertices,
        faces,
    }
}

/// Closed cylinder aligned along the Y axis with cap centers.
pub fn cylinder(name: &str, radius: f64, height: f64, segments: usize) -> Mesh {
    let segments = segments.max(3);
    let radius = radius.abs().max(0.001);
    let half_height = height.abs().max(0.001) / 2.0;
    let mut vertices = Vec::with_capacity(2 + 2 * segments);
    vertices.push(Vec3::new(0.0, -half_height, 0.0)); // 0: bottom center
    vertices.push(Vec3::new(0.0, half_height, 0.0)); // 1: top center
    for segment in 0..segments {
        let theta = 2.0 * std::f64::consts::PI * segment as f64 / segments as f64;
        vertices.push(Vec3::new(radius * theta.cos(), -half_height, radius * theta.sin()));
    }
    for segment in 0..segments {
        let theta = 2.0 * std::f64::consts::PI * segment as f64 / segments as f64;
        vertices.push(Vec3::new(radius * theta.cos(), half_height, radius * theta.sin()));
    }
    let bottom = |segment: usize| 2 + segment % segments;
    let top = |segment: usize| 2 + segments + segment % segments;
    let mut faces = Vec::new();
    for segment in 0..segments {
        faces.push([1, top(segment + 1), top(segment)]);
        faces.push([0, bottom(segment), bottom(segment + 1)]);
        faces.push([bottom(segment), top(segment), top(segment + 1)]);
        faces.push([bottom(segment), top(segment + 1), bottom(segment + 1)]);
    }
    Mesh {
        name: name.to_owned(),
        vertices,
        faces,
    }
}

/// Torus around the Y axis.
pub fn torus(
    name: &str,
    major_radius: f64,
    minor_radius: f64,
    major_segments: usize,
    minor_segments: usize,
) -> Mesh {
    let major_segments = major_segments.max(3);
    let minor_segments = minor_segments.max(3);
    let major_radius = major_radius.abs().max(0.01);
    let minor_radius = minor_radius.abs().max(0.001);
    let mut vertices = Vec::with_capacity(major_segments * minor_segments);
    for major in 0..major_segments {
        let u = 2.0 * std::f64::consts::PI * major as f64 / major_segments as f64;
        for minor in 0..minor_segments {
            let v = 2.0 * std::f64::consts::PI * minor as f64 / minor_segments as f64;
            let ring = major_radius + minor_radius * v.cos();
            vertices.push(Vec3::new(ring * u.cos(), minor_radius * v.sin(), ring * u.sin()));
        }
    }
    let index = |major: usize, minor: usize| -> usize {
        (major % major_segments) * minor_segments + (minor % minor_segments)
    };
    let mut faces = Vec::new();
    for major in 0..major_segments {
        for minor in 0..minor_segments {
            let a = index(major, minor);
            let b = index(major, minor + 1);
            let c = index(major + 1, minor + 1);
            let d = index(major + 1, minor);
            faces.push([a, b, c]);
            faces.push([a, c, d]);
        }
    }
    Mesh {
        name: name.to_owned(),
        vertices,
        faces,
    }
}

/// Extrudes an annular 2D ring (outer radius / inner radius) along the Z axis.
/// Used to build the 3D extruded O Code logo mesh (a bold, watertight letter "O").
pub fn extrude_ring(
    name: &str,
    outer_radius: f64,
    inner_radius: f64,
    depth: f64,
    segments: usize,
) -> Mesh {
    let segments = segments.max(3);
    let outer = outer_radius.abs().max(0.02);
    let inner = inner_radius.abs().min(outer * 0.95).max(0.005);
    let half_depth = depth.abs().max(0.001) / 2.0;
    let mut vertices = Vec::with_capacity(4 * segments);
    // Front (+Z) outer, front inner, back (-Z) outer, back inner.
    for segment in 0..segments {
        let theta = 2.0 * std::f64::consts::PI * segment as f64 / segments as f64;
        vertices.push(Vec3::new(outer * theta.cos(), outer * theta.sin(), half_depth));
    }
    for segment in 0..segments {
        let theta = 2.0 * std::f64::consts::PI * segment as f64 / segments as f64;
        vertices.push(Vec3::new(inner * theta.cos(), inner * theta.sin(), half_depth));
    }
    for segment in 0..segments {
        let theta = 2.0 * std::f64::consts::PI * segment as f64 / segments as f64;
        vertices.push(Vec3::new(outer * theta.cos(), outer * theta.sin(), -half_depth));
    }
    for segment in 0..segments {
        let theta = 2.0 * std::f64::consts::PI * segment as f64 / segments as f64;
        vertices.push(Vec3::new(inner * theta.cos(), inner * theta.sin(), -half_depth));
    }
    let front_outer = |j: usize| j % segments;
    let front_inner = |j: usize| segments + j % segments;
    let back_outer = |j: usize| 2 * segments + j % segments;
    let back_inner = |j: usize| 3 * segments + j % segments;
    let mut faces = Vec::with_capacity(8 * segments);
    for segment in 0..segments {
        let j0 = segment;
        let j1 = segment + 1;
        let (fo0, fo1) = (front_outer(j0), front_outer(j1));
        let (fi0, fi1) = (front_inner(j0), front_inner(j1));
        let (bo0, bo1) = (back_outer(j0), back_outer(j1));
        let (bi0, bi1) = (back_inner(j0), back_inner(j1));
        // Front cap (+Z)
        faces.push([fo0, fo1, fi1]);
        faces.push([fo0, fi1, fi0]);
        // Back cap (-Z)
        faces.push([bo0, bi1, bo1]);
        faces.push([bo0, bi0, bi1]);
        // Outer wall
        faces.push([fo0, bo0, bo1]);
        faces.push([fo0, bo1, fo1]);
        // Inner wall
        faces.push([fi0, fi1, bi1]);
        faces.push([fi0, bi1, bi0]);
    }
    Mesh {
        name: name.to_owned(),
        vertices,
        faces,
    }
}

/// Builds the 3D extruded O Code logo mesh: a bold watertight "O" ring extruded along Z.
pub fn generate_ocode_logo_mesh() -> Mesh {
    extrude_ring("OCodeLogo", 1.0, 0.55, 0.35, 64)
}

fn fmt_num(value: f64) -> String {
    if !value.is_finite() || value.abs() < 5e-7 {
        "0.000000".to_owned()
    } else {
        format!("{:.6}", value)
    }
}

/// Exports a mesh as Wavefront OBJ text.
pub fn to_obj(mesh: &Mesh) -> String {
    let mut out = String::new();
    out.push_str("# O Code Blender Engine - Wavefront OBJ\n");
    out.push_str(&format!("# Mesh: {}\n", mesh.name));
    out.push_str(&format!(
        "# Vertices: {} | Triangles: {}\n",
        mesh.vertex_count(),
        mesh.triangle_count()
    ));
    out.push_str(&format!("o {}\n", mesh.name));
    for vertex in &mesh.vertices {
        out.push_str(&format!(
            "v {} {} {}\n",
            fmt_num(vertex.x),
            fmt_num(vertex.y),
            fmt_num(vertex.z)
        ));
    }
    for face in &mesh.faces {
        out.push_str(&format!("f {} {} {}\n", face[0] + 1, face[1] + 1, face[2] + 1));
    }
    out
}

/// Exports a mesh as ASCII STL text.
pub fn to_stl(mesh: &Mesh) -> String {
    let mut out = String::new();
    out.push_str(&format!("solid ocode_{}\n", mesh.name));
    for face in &mesh.faces {
        let normal = mesh.face_normal(face);
        out.push_str(&format!(
            "  facet normal {} {} {}\n",
            fmt_num(normal.x),
            fmt_num(normal.y),
            fmt_num(normal.z)
        ));
        out.push_str("    outer loop\n");
        for &index in face {
            let vertex = mesh.vertices[index];
            out.push_str(&format!(
                "      vertex {} {} {}\n",
                fmt_num(vertex.x),
                fmt_num(vertex.y),
                fmt_num(vertex.z)
            ));
        }
        out.push_str("    endloop\n");
        out.push_str("  endfacet\n");
    }
    out.push_str(&format!("endsolid ocode_{}\n", mesh.name));
    out
}

/// Generates a complete Blender Python (`bpy`) script embedding the mesh.
pub fn to_bpy(mesh: &Mesh, material_name: &str) -> String {
    let mut out = String::new();
    out.push_str("# O Code Blender Engine - procedural mesh generator\n");
    out.push_str("# Generated with zero external dependencies (memory-safe native Rust core)\n");
    out.push_str("import bpy\n\n");
    out.push_str(&format!("MESH_NAME = \"{}\"\n", mesh.name));
    out.push_str(&format!("MATERIAL_NAME = \"{}\"\n", material_name));
    out.push_str("MATERIAL_COLOR = (0.0, 0.0, 0.0, 1.0)  # O Code black\n");
    out.push_str("ACCENT_COLOR = (1.0, 1.0, 1.0, 1.0)    # O Code white\n\n");
    out.push_str("VERTICES = [\n");
    for vertex in &mesh.vertices {
        out.push_str(&format!(
            "    ({}, {}, {}),\n",
            fmt_num(vertex.x),
            fmt_num(vertex.y),
            fmt_num(vertex.z)
        ));
    }
    out.push_str("]\n\nFACES = [\n");
    for face in &mesh.faces {
        out.push_str(&format!("    ({}, {}, {}),\n", face[0], face[1], face[2]));
    }
    out.push_str("]\n\n");
    out.push_str(
        "def clear_existing():\n    existing = bpy.data.objects.get(MESH_NAME)\n    if existing is not None:\n        bpy.data.objects.remove(existing, do_unlink=True)\n\n\ndef create_mesh():\n    mesh = bpy.data.meshes.new(MESH_NAME + \"Mesh\")\n    mesh.from_pydata(VERTICES, [], FACES)\n    mesh.update()\n    obj = bpy.data.objects.new(MESH_NAME, mesh)\n    bpy.context.collection.objects.link(obj)\n    for polygon in mesh.polygons:\n        polygon.use_smooth = True\n    mat = bpy.data.materials.new(MATERIAL_NAME)\n    mat.use_nodes = True\n    bsdf = mat.node_tree.nodes.get(\"Principled BSDF\") if mat.node_tree else None\n    if bsdf is not None:\n        bsdf.inputs[\"Base Color\"].default_value = MATERIAL_COLOR\n        bsdf.inputs[\"Metallic\"].default_value = 0.35\n        bsdf.inputs[\"Roughness\"].default_value = 0.25\n    mesh.materials.append(mat)\n    bevel = obj.modifiers.new(name=\"EdgeBevel\", type='BEVEL')\n    bevel.width = 0.015\n    bevel.segments = 2\n    return obj\n\n\ndef export_meshes(obj):\n    bpy.ops.object.select_all(action='DESELECT')\n    obj.select_set(True)\n    bpy.context.view_layer.objects.active = obj\n    if hasattr(bpy.ops.wm, \"obj_export\"):\n        bpy.ops.wm.obj_export(filepath=\"ocode_model.obj\")\n    else:\n        bpy.ops.export_scene.obj(filepath=\"ocode_model.obj\")\n    if hasattr(bpy.ops.wm, \"stl_export\"):\n        bpy.ops.wm.stl_export(filepath=\"ocode_model.stl\")\n\n\nif __name__ == \"__main__\":\n    clear_existing()\n    target = create_mesh()\n    export_meshes(target)\n",
    );
    out
}

/// Complete Blender generation output containing mesh plus all exports.
#[derive(Debug, Clone)]
pub struct BlenderBundle {
    pub shape: &'static str,
    pub mesh: Mesh,
    pub obj: String,
    pub stl: String,
    pub bpy: String,
}

impl BlenderBundle {
    pub fn to_json(&self) -> JsonValue {
        let (edges, watertight) = self.mesh.edge_analysis();
        let (min, max) = self.mesh.bounds();
        let volume = self.mesh.signed_volume();
        JsonValue::object(vec![
            ("engine", JsonValue::str("blender")),
            ("shape", JsonValue::str(self.shape)),
            (
                "stats",
                JsonValue::object(vec![
                    ("vertices", JsonValue::int(self.mesh.vertex_count() as i64)),
                    ("faces", JsonValue::int(self.mesh.triangle_count() as i64)),
                    ("edges", JsonValue::int(edges as i64)),
                    (
                        "eulerCharacteristic",
                        JsonValue::int(self.mesh.euler_characteristic()),
                    ),
                    ("watertight", JsonValue::bool(watertight)),
                    (
                        "signedVolume",
                        JsonValue::Number((volume * 1000.0).round() / 1000.0),
                    ),
                    (
                        "bounds",
                        JsonValue::object(vec![
                            (
                                "min",
                                JsonValue::array(min.to_array().iter().map(|v| JsonValue::Number((*v * 1000.0).round() / 1000.0))),
                            ),
                            (
                                "max",
                                JsonValue::array(max.to_array().iter().map(|v| JsonValue::Number((*v * 1000.0).round() / 1000.0))),
                            ),
                        ]),
                    ),
                ]),
            ),
            ("obj", JsonValue::str(self.obj.clone())),
            ("stl", JsonValue::str(self.stl.clone())),
            ("bpy", JsonValue::str(self.bpy.clone())),
        ])
    }
}

/// Generates a procedural Blender asset bundle from a natural language prompt.
/// Requests mentioning logo / O Code produce the 3D extruded O Code logo mesh.
pub fn generate_blender(prompt: &str) -> BlenderBundle {
    let lower = prompt.to_lowercase();
    let contains = |words: &[&str]| words.iter().any(|word| lower.contains(word));
    let (shape, mesh) = if contains(&["logo", "o code", "ocde", "o-code", "emblem"]) {
        ("ocode-logo", generate_ocode_logo_mesh())
    } else if contains(&["torus", "donut", "doughnut"]) {
        ("torus", torus("Torus", 1.0, 0.35, 32, 16))
    } else if contains(&["sphere", "ball", "orb"]) {
        ("sphere", uv_sphere("Sphere", 1.0, 32, 16))
    } else if contains(&["cylinder", "tube", "pillar"]) {
        ("cylinder", cylinder("Cylinder", 0.75, 2.0, 32))
    } else if contains(&["cube", "box", "block"]) {
        ("cube", cube("Cube", 1.0))
    } else {
        ("ocode-logo", generate_ocode_logo_mesh())
    };
    let obj = to_obj(&mesh);
    let stl = to_stl(&mesh);
    let bpy = to_bpy(&mesh, "OCodeMaterial");
    BlenderBundle {
        shape,
        mesh,
        obj,
        stl,
        bpy,
    }
}
