// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! CLI subcommand dispatcher for the `ocode-core` binary.

use crate::{titlecase_json, version_json};
use ocode_analysis::{analyze, AnalysisMode};
use ocode_brain::index_directory;
use ocode_engines::{generate_blender, generate_libreoffice, generate_motion, generate_tscn, OfficeMode};
use ocode_json::JsonValue;
use ocode_swarm::{plan, SwarmMode};
use ocode_titlecase::to_ocode_title_case;
use ocode_zdr::{audit_path, policy_json, ZDR_POLICY};
use std::io::Write;
use std::path::Path;

struct ParsedArgs {
    positional: Vec<String>,
    values: Vec<(String, String)>,
    switches: Vec<String>,
}

impl ParsedArgs {
    fn value(&self, name: &str) -> Option<&str> {
        self.values
            .iter()
            .rev()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    }

    fn switch(&self, name: &str) -> bool {
        self.switches.iter().any(|item| item == name)
    }
}

fn parse_args(
    args: &[String],
    value_flags: &[&str],
    bool_flags: &[&str],
) -> Result<ParsedArgs, (i32, String)> {
    let mut parsed = ParsedArgs {
        positional: Vec::new(),
        values: Vec::new(),
        switches: Vec::new(),
    };
    let mut index = 0usize;
    let mut after_separator = false;
    while index < args.len() {
        let arg = &args[index];
        if after_separator {
            parsed.positional.push(arg.clone());
            index += 1;
            continue;
        }
        if arg == "--" {
            after_separator = true;
            index += 1;
            continue;
        }
        if arg.starts_with("--") {
            let (name, inline_value) = match arg.split_once('=') {
                Some((flag, value)) => (flag.to_owned(), Some(value.to_owned())),
                None => (arg.clone(), None),
            };
            if bool_flags.contains(&name.as_str()) {
                if inline_value.is_some() {
                    return Err((2, format!("flag '{name}' does not take a value")));
                }
                parsed.switches.push(name);
                index += 1;
                continue;
            }
            if value_flags.contains(&name.as_str()) {
                let value = if let Some(inline) = inline_value {
                    inline
                } else {
                    index += 1;
                    if index >= args.len() {
                        return Err((2, format!("missing value for {name}")));
                    }
                    args[index].clone()
                };
                parsed.values.push((name, value));
                index += 1;
                continue;
            }
            return Err((2, format!("unknown flag '{name}'")));
        }
        parsed.positional.push(arg.clone());
        index += 1;
    }
    Ok(parsed)
}

fn write_json(out: &mut dyn Write, value: &JsonValue) -> Result<(), (i32, String)> {
    writeln!(out, "{}", value.stringify_pretty())
        .map_err(|error| (1, format!("failed to write output: {error}")))
}

fn usage_text() -> &'static str {
    "O Code native Rust core engine (ocode-core)\n\n\
USAGE:\n\
  ocode-core version\n\
  ocode-core titlecase [--json] <text>\n\
  ocode-core analyze --mode <debug|tech-debt|security|architecture> --path <dir> [--text <text>]\n\
  ocode-core brain-index --path <dir>\n\
  ocode-core brain-search --path <dir> --query <query> [--limit <n>] [--context-pack] [--budget <chars>]\n\
  ocode-core swarm-plan --mode <orchestrator|subagent|swarm> --goal <text>\n\
  ocode-core engine <godot|blender|motion|libreoffice> --prompt <text> [--mode <writer|calc|impress>]\n\
  ocode-core zdr-audit --path <dir>\n\
  ocode-core --rpc\n\n\
RPC METHODS (--rpc, NDJSON JSON-RPC 2.0 over stdio):\n\
  ping, version, titlecase, analyze, brain.index, brain.search,\n\
  swarm.plan, swarm.checkLocks, engines.godot, engines.blender, engines.motion, engines.libreoffice, zdr.audit"
}

/// Runs the CLI dispatcher with `args` (excluding the program name).
/// Returns the process exit code.
pub fn run_cli(args: &[String], out: &mut dyn Write, err: &mut dyn Write) -> i32 {
    let Some(command) = args.first().map(String::as_str) else {
        let _ = writeln!(err, "{}", usage_text());
        return 2;
    };
    let rest = &args[1..];
    let result: Result<(), (i32, String)> = match command {
        "help" | "--help" | "-h" => {
            let _ = writeln!(out, "{}", usage_text());
            Ok(())
        }
        "version" | "--version" | "-V" => write_json(out, &version_json()),
        "titlecase" => run_titlecase(rest, out),
        "analyze" => run_analyze(rest, out),
        "brain-index" => run_brain_index(rest, out),
        "brain-search" => run_brain_search(rest, out),
        "swarm-plan" => run_swarm_plan(rest, out),
        "engine" => run_engine(rest, out),
        "zdr-audit" => run_zdr_audit(rest, out),
        other => Err((
            2,
            format!("unknown command '{other}'\n\n{}", usage_text()),
        )),
    };
    match result {
        Ok(()) => 0,
        Err((code, message)) => {
            let _ = writeln!(err, "error: {message}");
            code
        }
    }
}

fn run_titlecase(args: &[String], out: &mut dyn Write) -> Result<(), (i32, String)> {
    let parsed = parse_args(args, &[], &["--json"])?;
    if parsed.positional.is_empty() {
        return Err((2, "usage: ocode-core titlecase [--json] <text>".to_owned()));
    }
    let text = parsed.positional.join(" ");
    if parsed.switch("--json") {
        write_json(out, &titlecase_json(&text))
    } else {
        writeln!(out, "{}", to_ocode_title_case(&text))
            .map_err(|error| (1, format!("failed to write output: {error}")))
    }
}

fn run_analyze(args: &[String], out: &mut dyn Write) -> Result<(), (i32, String)> {
    let parsed = parse_args(args, &["--mode", "--path", "--text"], &[])?;
    let mode_raw = parsed.value("--mode").ok_or_else(|| {
        (
            2,
            "missing required --mode <debug|tech-debt|security|architecture>".to_owned(),
        )
    })?;
    let mode = AnalysisMode::parse(mode_raw)
        .ok_or_else(|| (2, format!("invalid mode '{mode_raw}'")))?;
    let path = parsed
        .value("--path")
        .ok_or_else(|| (2, "missing required --path <dir>".to_owned()))?;
    let report = analyze(mode, Path::new(path), parsed.value("--text"))
        .map_err(|error| (1, format!("analyze failed: {error}")))?;
    write_json(out, &report.to_json())
}

fn run_brain_index(args: &[String], out: &mut dyn Write) -> Result<(), (i32, String)> {
    let parsed = parse_args(args, &["--path"], &[])?;
    let path = parsed
        .value("--path")
        .ok_or_else(|| (2, "missing required --path <dir>".to_owned()))?;
    let index = index_directory(Path::new(path))
        .map_err(|error| (1, format!("brain-index failed: {error}")))?;
    write_json(out, &index.to_index_json())
}

fn run_brain_search(args: &[String], out: &mut dyn Write) -> Result<(), (i32, String)> {
    let parsed = parse_args(
        args,
        &["--path", "--query", "--limit", "--budget"],
        &["--context-pack"],
    )?;
    let path = parsed
        .value("--path")
        .ok_or_else(|| (2, "missing required --path <dir>".to_owned()))?;
    let query = parsed
        .value("--query")
        .ok_or_else(|| (2, "missing required --query <query>".to_owned()))?;
    let limit = match parsed.value("--limit") {
        Some(value) => value
            .parse::<usize>()
            .map_err(|_| (2, format!("invalid --limit value '{value}'")))?,
        None => 10,
    };
    let budget = match parsed.value("--budget") {
        Some(value) => value
            .parse::<usize>()
            .map_err(|_| (2, format!("invalid --budget value '{value}'")))?,
        None => 4000,
    };
    let index = index_directory(Path::new(path))
        .map_err(|error| (1, format!("brain-search failed: {error}")))?;
    write_json(
        out,
        &index.search_json(query, limit, parsed.switch("--context-pack"), budget),
    )
}

fn run_swarm_plan(args: &[String], out: &mut dyn Write) -> Result<(), (i32, String)> {
    let parsed = parse_args(args, &["--mode", "--goal"], &[])?;
    let mode_raw = parsed
        .value("--mode")
        .ok_or_else(|| (2, "missing required --mode <orchestrator|subagent|swarm>".to_owned()))?;
    let mode = SwarmMode::parse(mode_raw)
        .ok_or_else(|| (2, format!("invalid mode '{mode_raw}'")))?;
    let goal = parsed
        .value("--goal")
        .ok_or_else(|| (2, "missing required --goal <text>".to_owned()))?;
    write_json(out, &plan(mode, goal).to_json())
}

fn run_engine(args: &[String], out: &mut dyn Write) -> Result<(), (i32, String)> {
    let parsed = parse_args(args, &["--prompt", "--mode"], &[])?;
    let Some(kind) = parsed.positional.first().map(String::as_str) else {
        return Err((
            2,
            "usage: ocode-core engine <godot|blender|motion|libreoffice> --prompt <text> [--mode <writer|calc|impress>]".to_owned(),
        ));
    };
    let prompt = parsed
        .value("--prompt")
        .ok_or_else(|| (2, "missing required --prompt <text>".to_owned()))?;
    let payload = match kind {
        "godot" => generate_tscn(prompt).to_json(),
        "blender" => generate_blender(prompt).to_json(),
        "motion" => generate_motion(prompt).to_json(),
        "libreoffice" => {
            let mode = match parsed.value("--mode") {
                Some(raw) => Some(OfficeMode::parse(raw).ok_or_else(|| {
                    (2, format!("invalid mode '{raw}'; expected writer, calc or impress"))
                })?),
                None => None,
            };
            generate_libreoffice(prompt, mode).to_json()
        }
        other => {
            return Err((2, format!("unknown engine '{other}'; expected godot, blender, motion or libreoffice")));
        }
    };
    write_json(out, &payload)
}

fn run_zdr_audit(args: &[String], out: &mut dyn Write) -> Result<(), (i32, String)> {
    let parsed = parse_args(args, &["--path"], &[])?;
    let path = parsed
        .value("--path")
        .ok_or_else(|| (2, "missing required --path <dir>".to_owned()))?;
    let report = audit_path(Path::new(path))
        .map_err(|error| (1, format!("zdr-audit failed: {error}")))?;
    let payload = JsonValue::object(vec![
        ("report", report.to_json()),
        ("policy", policy_json()),
        ("attestation", JsonValue::str(report.attestation.clone())),
        ("subjectDigest", JsonValue::str(report.subject_digest.clone())),
        ("zdr", JsonValue::str(ZDR_POLICY)),
    ]);
    write_json(out, &payload)
}
