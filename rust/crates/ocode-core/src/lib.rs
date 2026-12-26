#![forbid(unsafe_code)]
// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! O Code memory-safe native Rust core engine (`ocode-core`).
//!
//! Provides:
//! - Persistent NDJSON JSON-RPC 2.0 stdio daemon (`--rpc`).
//! - CLI subcommands (`version`, `analyze`, `brain-index`, `brain-search`,
//!   `swarm-plan`, `titlecase`, `engine`, `zdr-audit`).

mod cli;
#[cfg(test)]
mod tests;

use ocode_analysis::AnalysisMode;
use ocode_json::JsonValue;
use ocode_swarm::{FileLockManager, SwarmMode};
use ocode_zdr::ZDR_POLICY;
use std::io::{self, BufRead, Write};
use std::path::Path;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

pub use cli::run_cli;

/// Core engine version (matches the O Code product version).
pub const CORE_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Loaded native Rust modules in workspace dependency order.
pub const CORE_MODULES: [&str; 8] = [
    "ocode-json",
    "ocode-zdr",
    "ocode-titlecase",
    "ocode-brain",
    "ocode-analysis",
    "ocode-swarm",
    "ocode-engines",
    "ocode-core",
];

// Re-export sub-crate entry points for library consumers and tests.
pub use ocode_analysis;
pub use ocode_brain;
pub use ocode_engines;
pub use ocode_json;
pub use ocode_swarm;
pub use ocode_titlecase;
pub use ocode_zdr;

/// Returns the `version` JSON payload shared by CLI and RPC.
pub fn version_json() -> JsonValue {
    let profile = if cfg!(debug_assertions) { "debug" } else { "release" };
    JsonValue::object(vec![
        ("name", JsonValue::str("ocode-core")),
        ("version", JsonValue::str(CORE_VERSION)),
        ("rust", JsonValue::bool(true)),
        ("memorySafe", JsonValue::bool(true)),
        ("unsafeCodeForbidden", JsonValue::bool(true)),
        ("zdr", JsonValue::str(ZDR_POLICY)),
        (
            "modules",
            JsonValue::array(CORE_MODULES.iter().map(|module| JsonValue::str(*module))),
        ),
        (
            "build",
            JsonValue::object(vec![
                ("profile", JsonValue::str(profile)),
                ("os", JsonValue::str(std::env::consts::OS)),
                ("arch", JsonValue::str(std::env::consts::ARCH)),
            ]),
        ),
        ("externalDependencies", JsonValue::int(0)),
        ("diskState", JsonValue::str("none")),
        ("rpc", JsonValue::str("JSON-RPC 2.0 over NDJSON stdio (--rpc)")),
    ])
}

/// JSON-RPC 2.0 error object.
#[derive(Debug, Clone)]
pub struct RpcError {
    pub code: i32,
    pub message: String,
    pub data: Option<JsonValue>,
}

impl RpcError {
    pub fn parse_error(message: impl Into<String>) -> Self {
        Self {
            code: -32700,
            message: message.into(),
            data: None,
        }
    }

    pub fn invalid_request(message: impl Into<String>) -> Self {
        Self {
            code: -32600,
            message: message.into(),
            data: None,
        }
    }

    pub fn method_not_found(method: &str) -> Self {
        Self {
            code: -32601,
            message: format!("Method not found: {method}"),
            data: None,
        }
    }

    pub fn invalid_params(message: impl Into<String>) -> Self {
        Self {
            code: -32602,
            message: message.into(),
            data: None,
        }
    }

    pub fn server(message: impl Into<String>) -> Self {
        Self {
            code: -32000,
            message: message.into(),
            data: None,
        }
    }

    fn to_json(&self) -> JsonValue {
        let mut entries: Vec<(&str, JsonValue)> = vec![
            ("code", JsonValue::int(self.code as i64)),
            ("message", JsonValue::str(self.message.clone())),
        ];
        if let Some(data) = &self.data {
            entries.push(("data", data.clone()));
        }
        JsonValue::object(entries)
    }
}

fn error_response(id: JsonValue, code: i32, message: &str) -> JsonValue {
    JsonValue::object(vec![
        ("jsonrpc", JsonValue::str("2.0")),
        ("id", id),
        (
            "error",
            JsonValue::object(vec![
                ("code", JsonValue::int(code as i64)),
                ("message", JsonValue::str(message)),
            ]),
        ),
    ])
}

/// A JSON-RPC 2.0 dispatcher for the persistent `ocode-core --rpc` daemon.
pub struct RpcServer {
    started: Instant,
}

impl Default for RpcServer {
    fn default() -> Self {
        Self::new()
    }
}

impl RpcServer {
    pub fn new() -> Self {
        Self {
            started: Instant::now(),
        }
    }

    fn ping_result(&self) -> JsonValue {
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_millis() as u64)
            .unwrap_or(0);
        let uptime_ms = self.started.elapsed().as_millis() as u64;
        JsonValue::object(vec![
            ("pong", JsonValue::bool(true)),
            ("timestampMs", JsonValue::int(now_ms as i64)),
            ("uptimeMs", JsonValue::int(uptime_ms as i64)),
            ("zdr", JsonValue::str(ZDR_POLICY)),
            ("zeroDiskState", JsonValue::bool(true)),
            ("memorySafe", JsonValue::bool(true)),
        ])
    }

    /// Handles a single NDJSON line. Returns `None` for empty lines and notifications.
    pub fn handle_line(&self, line: &str) -> Option<String> {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            return None;
        }
        match JsonValue::parse(trimmed) {
            Ok(value) => self.handle_value(value).map(|response| response.stringify()),
            Err(error) => Some(
                error_response(
                    JsonValue::Null,
                    -32700,
                    &format!("Parse error: {}", error.message),
                )
                .stringify(),
            ),
        }
    }

    /// Handles a parsed JSON-RPC 2.0 request value.
    pub fn handle_value(&self, request: JsonValue) -> Option<JsonValue> {
        if request.as_object().is_none() {
            return Some(error_response(
                JsonValue::Null,
                -32600,
                "Invalid Request: expected a JSON object",
            ));
        }
        let (id, has_id) = match request.get("id") {
            Some(value) => (value.clone(), true),
            None => (JsonValue::Null, false),
        };
        if request.get("jsonrpc").and_then(JsonValue::as_str) != Some("2.0") {
            return Some(error_response(
                id,
                -32600,
                "Invalid Request: jsonrpc must be '2.0'",
            ));
        }
        let Some(method) = request.get("method").and_then(JsonValue::as_str) else {
            return Some(error_response(
                id,
                -32600,
                "Invalid Request: method must be a string",
            ));
        };
        let params = request.get("params");
        if let Some(params_value) = params {
            if params_value.as_object().is_none() && !params_value.is_null() {
                return if has_id {
                    Some(error_response(
                        id,
                        -32602,
                        "Invalid params: params must be an object or null",
                    ))
                } else {
                    None
                };
            }
        }
        let outcome = self.call_method(method, params);
        if !has_id {
            return None;
        }
        Some(match outcome {
            Ok(result) => JsonValue::object(vec![
                ("jsonrpc", JsonValue::str("2.0")),
                ("id", id),
                ("result", result),
            ]),
            Err(error) => JsonValue::object(vec![
                ("jsonrpc", JsonValue::str("2.0")),
                ("id", id),
                ("error", error.to_json()),
            ]),
        })
    }

    fn call_method(&self, method: &str, params: Option<&JsonValue>) -> Result<JsonValue, RpcError> {
        match method {
            "ping" => Ok(self.ping_result()),
            "version" => Ok(version_json()),
            "titlecase" => {
                let text = require_string(params, "text")?;
                Ok(titlecase_json(text))
            }
            "analyze" => {
                let mode_raw = require_string(params, "mode")?;
                let mode = AnalysisMode::parse(mode_raw).ok_or_else(|| {
                    RpcError::invalid_params(format!(
                        "invalid mode '{mode_raw}'; expected debug, tech-debt, security or architecture"
                    ))
                })?;
                let path = require_string(params, "path")?;
                let text = optional_string(params, "text")?;
                let report = ocode_analysis::analyze(mode, Path::new(path), text)
                    .map_err(|error| RpcError::server(format!("analyze failed: {error}")))?;
                Ok(report.to_json())
            }
            "brain.index" => {
                let path = require_string(params, "path")?;
                let index = ocode_brain::index_directory(Path::new(path))
                    .map_err(|error| RpcError::server(format!("brain.index failed: {error}")))?;
                Ok(index.to_index_json())
            }
            "brain.search" => {
                let path = require_string(params, "path")?;
                let query = require_string(params, "query")?;
                let limit = optional_usize(params, "limit", 10)?;
                let include_context_pack = optional_bool(params, "contextPack", false)?;
                let budget_chars = optional_usize(params, "budgetChars", 4000)?;
                let index = ocode_brain::index_directory(Path::new(path))
                    .map_err(|error| RpcError::server(format!("brain.search failed: {error}")))?;
                Ok(index.search_json(query, limit, include_context_pack, budget_chars))
            }
            "swarm.plan" => {
                let mode_raw = require_string(params, "mode")?;
                let mode = SwarmMode::parse(mode_raw).ok_or_else(|| {
                    RpcError::invalid_params(format!(
                        "invalid mode '{mode_raw}'; expected orchestrator, subagent or swarm"
                    ))
                })?;
                let goal = require_string(params, "goal")?;
                Ok(ocode_swarm::plan(mode, goal).to_json())
            }
            "swarm.checkLocks" => check_locks(params),
            "engines.godot" => {
                let prompt = require_string(params, "prompt")?;
                Ok(ocode_engines::generate_tscn(prompt).to_json())
            }
            "engines.blender" => {
                let prompt = require_string(params, "prompt")?;
                Ok(ocode_engines::generate_blender(prompt).to_json())
            }
            "engines.motion" => {
                let prompt = require_string(params, "prompt")?;
                Ok(ocode_engines::generate_motion(prompt).to_json())
            }
            "engines.libreoffice" => {
                let prompt = require_string(params, "prompt")?;
                let mode = match optional_string(params, "mode")? {
                    Some(raw) => Some(ocode_engines::OfficeMode::parse(raw).ok_or_else(|| {
                        RpcError::invalid_params(format!(
                            "invalid mode '{raw}'; expected writer, calc or impress"
                        ))
                    })?),
                    None => None,
                };
                Ok(ocode_engines::generate_libreoffice(prompt, mode).to_json())
            }
            "zdr.audit" => zdr_audit(params),
            _ => Err(RpcError::method_not_found(method)),
        }
    }
}

fn require_string<'a>(params: Option<&'a JsonValue>, key: &str) -> Result<&'a str, RpcError> {
    params
        .and_then(|value| value.get(key))
        .and_then(JsonValue::as_str)
        .ok_or_else(|| RpcError::invalid_params(format!("missing required string param '{key}'")))
}

fn optional_string<'a>(params: Option<&'a JsonValue>, key: &str) -> Result<Option<&'a str>, RpcError> {
    match params.and_then(|value| value.get(key)) {
        None | Some(JsonValue::Null) => Ok(None),
        Some(value) => value
            .as_str()
            .map(Some)
            .ok_or_else(|| RpcError::invalid_params(format!("param '{key}' must be a string"))),
    }
}

fn optional_usize(params: Option<&JsonValue>, key: &str, default: usize) -> Result<usize, RpcError> {
    match params.and_then(|value| value.get(key)) {
        None | Some(JsonValue::Null) => Ok(default),
        Some(value) => value.as_usize().ok_or_else(|| {
            RpcError::invalid_params(format!("param '{key}' must be a non-negative integer"))
        }),
    }
}

fn optional_bool(params: Option<&JsonValue>, key: &str, default: bool) -> Result<bool, RpcError> {
    match params.and_then(|value| value.get(key)) {
        None | Some(JsonValue::Null) => Ok(default),
        Some(value) => value
            .as_bool()
            .ok_or_else(|| RpcError::invalid_params(format!("param '{key}' must be a boolean"))),
    }
}

pub(crate) fn titlecase_json(text: &str) -> JsonValue {
    let converted = ocode_titlecase::to_ocode_title_case(text);
    let turkish = ocode_titlecase::is_turkish_context(text);
    JsonValue::object(vec![
        ("text", JsonValue::str(converted.clone())),
        ("original", JsonValue::str(text)),
        ("locale", JsonValue::str(if turkish { "tr" } else { "en" })),
        ("turkish", JsonValue::bool(turkish)),
        ("changed", JsonValue::bool(converted != text)),
        ("sentence", JsonValue::bool(ocode_titlecase::is_sentence(text))),
        (
            "technical",
            JsonValue::bool(ocode_titlecase::is_non_prose_technical_string(text)),
        ),
    ])
}

fn check_locks(params: Option<&JsonValue>) -> Result<JsonValue, RpcError> {
    let locks_value = params
        .and_then(|value| value.get("locks"))
        .ok_or_else(|| RpcError::invalid_params("missing required array param 'locks'"))?;
    let locks = locks_value
        .as_array()
        .ok_or_else(|| RpcError::invalid_params("param 'locks' must be an array"))?;
    let mut specs: Vec<(String, Vec<String>)> = Vec::new();
    let mut lock_count = 0usize;
    for (index, entry) in locks.iter().enumerate() {
        let agent_id = entry
            .get("agentId")
            .and_then(JsonValue::as_str)
            .filter(|value| !value.trim().is_empty())
            .ok_or_else(|| {
                RpcError::invalid_params(format!("locks[{index}].agentId must be a non-empty string"))
            })?;
        let mut paths: Vec<String> = Vec::new();
        match entry.get("paths") {
            None | Some(JsonValue::Null) => {}
            Some(JsonValue::Array(items)) => {
                for item in items {
                    let path = item.as_str().ok_or_else(|| {
                        RpcError::invalid_params(format!("locks[{index}].paths must contain strings"))
                    })?;
                    if !path.trim().is_empty() {
                        paths.push(path.to_owned());
                    }
                }
            }
            Some(_) => {
                return Err(RpcError::invalid_params(format!(
                    "locks[{index}].paths must be an array of strings"
                )));
            }
        }
        match entry.get("pattern") {
            None | Some(JsonValue::Null) => {}
            Some(JsonValue::String(pattern)) => {
                if !pattern.trim().is_empty() {
                    paths.push(pattern.clone());
                }
            }
            Some(_) => {
                return Err(RpcError::invalid_params(format!(
                    "locks[{index}].pattern must be a string"
                )));
            }
        }
        if paths.is_empty() {
            return Err(RpcError::invalid_params(format!(
                "locks[{index}] must specify pattern or paths"
            )));
        }
        lock_count += paths.len();
        specs.push((agent_id.to_owned(), paths));
    }
    let conflicts = FileLockManager::check_specs(&specs);
    Ok(JsonValue::object(vec![
        ("safe", JsonValue::bool(conflicts.is_empty())),
        (
            "conflicts",
            JsonValue::array(conflicts.iter().map(|conflict| conflict.to_json())),
        ),
        ("conflictCount", JsonValue::int(conflicts.len() as i64)),
        ("lockCount", JsonValue::int(lock_count as i64)),
        ("agentCount", JsonValue::int(specs.len() as i64)),
        ("zdr", JsonValue::str(ZDR_POLICY)),
    ]))
}

fn zdr_audit(params: Option<&JsonValue>) -> Result<JsonValue, RpcError> {
    let path = require_string(params, "path")?;
    let report = ocode_zdr::audit_path(Path::new(path))
        .map_err(|error| RpcError::server(format!("zdr.audit failed: {error}")))?;
    let mut entries: Vec<(&str, JsonValue)> = vec![
        ("report", report.to_json()),
        ("policy", ocode_zdr::policy_json()),
        ("attestation", JsonValue::str(report.attestation.clone())),
        ("subjectDigest", JsonValue::str(report.subject_digest.clone())),
        ("zdr", JsonValue::str(ZDR_POLICY)),
    ];
    if let Some(text) = optional_string(params, "text")? {
        let audit = ocode_zdr::audit_text(text);
        entries.push((
            "inline",
            JsonValue::object(vec![
                ("scrubbed", JsonValue::str(audit.scrub.text)),
                (
                    "secretsRedacted",
                    JsonValue::int(audit.scrub.findings.len() as i64),
                ),
                ("piiFound", JsonValue::int(audit.pii.len() as i64)),
                ("telemetryFound", JsonValue::int(audit.telemetry.len() as i64)),
            ]),
        ));
    }
    Ok(JsonValue::object(entries))
}

/// Runs the persistent NDJSON JSON-RPC 2.0 daemon over `reader` / `writer`.
/// Each non-empty stdin line produces at most one JSON response line, flushed immediately.
pub fn run_rpc<R: BufRead, W: Write>(mut reader: R, mut writer: W) -> io::Result<()> {
    let server = RpcServer::new();
    let mut buffer: Vec<u8> = Vec::new();
    loop {
        buffer.clear();
        let read = reader.read_until(b'\n', &mut buffer)?;
        if read == 0 {
            break;
        }
        let line = match std::str::from_utf8(&buffer) {
            Ok(text) => text,
            Err(_) => {
                let response = error_response(
                    JsonValue::Null,
                    -32700,
                    "Parse error: invalid UTF-8 input",
                );
                writeln!(writer, "{}", response.stringify())?;
                writer.flush()?;
                continue;
            }
        };
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.trim().is_empty() {
            continue;
        }
        if let Some(response) = server.handle_line(trimmed) {
            writeln!(writer, "{}", response)?;
            writer.flush()?;
        }
    }
    Ok(())
}
