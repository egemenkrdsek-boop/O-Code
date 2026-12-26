#![forbid(unsafe_code)]
// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Native Rust creative and office engines for O Code:
//! - Godot `.tscn` scene generator and parser.
//! - Blender procedural 3D geometry (`Vec3`/`Mesh`), `.obj`/`.stl`/`.bpy` exporters,
//!   including the 3D extruded O Code logo mesh.
//! - Motion keyframe, cubic-bezier easing and damped-spring physics evaluator.
//! - LibreOffice Document Core: OpenDocument `.fodt`/`.fods`/`.fodp` generators,
//!   CSV/Markdown exports, offline Calc formula evaluator and bilingual prompt
//!   generation for Writer, Calc and Impress.

mod blender;
mod godot;
mod libreoffice;
mod motion;
#[cfg(test)]
mod tests;

pub use blender::{
    cube, cylinder, extrude_ring, generate_blender, generate_ocode_logo_mesh, to_bpy, to_obj,
    to_stl, torus, uv_sphere, BlenderBundle, Mesh, Vec3,
};
pub use godot::{generate_tscn, parse_tscn, GodotGeneration, GodotNode, GodotScene};
pub use libreoffice::{
    default_presentation, default_spreadsheet, default_writer_document, evaluate_spreadsheet,
    generate_libreoffice, serialize_csv, serialize_fodp, serialize_fods, serialize_fodt,
    serialize_writer_markdown, to_open_formula, CellFormat, EvaluatedCell, LibreOfficeGeneration,
    OfficeMode, Presentation, PresentationSlide, SheetCell, Spreadsheet, SpreadsheetEvaluation,
    WriterDocument, WriterSection,
};
pub use motion::{
    generate_motion, spring_curve, spring_evaluate, spring_settling_time_ms, Easing,
    Keyframe, MotionGeneration, SpringParams, SpringStep, Track,
};
