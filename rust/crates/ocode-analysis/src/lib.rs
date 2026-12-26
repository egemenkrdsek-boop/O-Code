#![forbid(unsafe_code)]
// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Native Rust code analysis engine for O Code: Debug, Technical Debt,
//! Security SAST/OWASP/CWE/ZDR, and Architecture analyzers.

mod architecture;
mod debug;
mod security;
mod source_util;
mod tech_debt;
#[cfg(test)]
mod tests;

use ocode_json::JsonValue;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::Instant;

pub use source_util::CodeLang;

/// Analysis mode selected by `--mode`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnalysisMode {
    Debug,
    TechDebt,
    Security,
    Architecture,
}

impl AnalysisMode {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "debug" => Some(AnalysisMode::Debug),
            "tech-debt" | "techdebt" | "debt" => Some(AnalysisMode::TechDebt),
            "security" | "sast" => Some(AnalysisMode::Security),
            "architecture" | "arch" => Some(AnalysisMode::Architecture),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            AnalysisMode::Debug => "debug",
            AnalysisMode::TechDebt => "tech-debt",
            AnalysisMode::Security => "security",
            AnalysisMode::Architecture => "architecture",
        }
    }
}

/// Finding severity.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Severity {
    Info,
    Low,
    Medium,
    High,
    Critical,
}

impl Severity {
    pub fn as_str(&self) -> &'static str {
        match self {
            Severity::Info => "info",
            Severity::Low => "low",
            Severity::Medium => "medium",
            Severity::High => "high",
            Severity::Critical => "critical",
        }
    }

    fn penalty(&self) -> u32 {
        match self {
            Severity::Critical => 25,
            Severity::High => 15,
            Severity::Medium => 7,
            Severity::Low => 3,
            Severity::Info => 1,
        }
    }
}

/// A single analysis finding.
#[derive(Debug, Clone)]
pub struct Finding {
    pub severity: Severity,
    pub rule_id: String,
    pub category: &'static str,
    pub title: String,
    pub file: String,
    pub line: usize,
    pub snippet: String,
    pub recommendation: String,
    pub cwe: Option<String>,
    pub owasp: Option<String>,
}

impl Finding {
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn new(
        severity: Severity,
        rule_id: impl Into<String>,
        category: &'static str,
        title: impl Into<String>,
        file: impl Into<String>,
        line: usize,
        snippet: impl Into<String>,
        recommendation: impl Into<String>,
    ) -> Self {
        Self {
            severity,
            rule_id: rule_id.into(),
            category,
            title: title.into(),
            file: file.into(),
            line: line.max(1),
            snippet: snippet.into(),
            recommendation: recommendation.into(),
            cwe: None,
            owasp: None,
        }
    }

    pub(crate) fn with_cwe(mut self, cwe: &str) -> Self {
        self.cwe = Some(cwe.to_owned());
        self
    }

    pub(crate) fn with_owasp(mut self, owasp: &str) -> Self {
        self.owasp = Some(owasp.to_owned());
        self
    }

    pub fn to_json(&self) -> JsonValue {
        let mut entries: Vec<(String, JsonValue)> = vec![
            ("severity".to_owned(), JsonValue::str(self.severity.as_str())),
            ("ruleId".to_owned(), JsonValue::str(self.rule_id.clone())),
            ("category".to_owned(), JsonValue::str(self.category)),
            ("title".to_owned(), JsonValue::str(self.title.clone())),
            ("file".to_owned(), JsonValue::str(self.file.clone())),
            ("line".to_owned(), JsonValue::int(self.line as i64)),
            ("snippet".to_owned(), JsonValue::str(self.snippet.clone())),
            ("recommendation".to_owned(), JsonValue::str(self.recommendation.clone())),
        ];
        if let Some(cwe) = &self.cwe {
            entries.push(("cwe".to_owned(), JsonValue::str(cwe.clone())));
        }
        if let Some(owasp) = &self.owasp {
            entries.push(("owasp".to_owned(), JsonValue::str(owasp.clone())));
        }
        JsonValue::Object(entries)
    }
}

/// Summary counts and grade for a report.
#[derive(Debug, Clone)]
pub struct Summary {
    pub grade: String,
    pub score: u32,
    pub total: usize,
    pub critical: usize,
    pub high: usize,
    pub medium: usize,
    pub low: usize,
    pub info: usize,
}

impl Summary {
    pub fn to_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("grade", JsonValue::str(self.grade.clone())),
            ("score", JsonValue::int(self.score as i64)),
            ("total", JsonValue::int(self.total as i64)),
            ("critical", JsonValue::int(self.critical as i64)),
            ("high", JsonValue::int(self.high as i64)),
            ("medium", JsonValue::int(self.medium as i64)),
            ("low", JsonValue::int(self.low as i64)),
            ("info", JsonValue::int(self.info as i64)),
        ])
    }
}

/// Complete analysis report serialized as JSON-RPC result.
#[derive(Debug, Clone)]
pub struct AnalysisReport {
    pub mode: AnalysisMode,
    pub root: String,
    pub files_scanned: usize,
    pub bytes_scanned: usize,
    pub duration_ms: usize,
    pub findings: Vec<Finding>,
    pub summary: Summary,
    pub metrics: JsonValue,
}

impl AnalysisReport {
    pub fn to_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("mode", JsonValue::str(self.mode.as_str())),
            ("root", JsonValue::str(self.root.clone())),
            ("filesScanned", JsonValue::int(self.files_scanned as i64)),
            ("bytesScanned", JsonValue::int(self.bytes_scanned as i64)),
            ("durationMs", JsonValue::int(self.duration_ms as i64)),
            ("summary", self.summary.to_json()),
            (
                "findings",
                JsonValue::Array(self.findings.iter().map(Finding::to_json).collect()),
            ),
            ("metrics", self.metrics.clone()),
        ])
    }
}

pub(crate) struct ScannedFile {
    pub relative_path: String,
    pub content: String,
    pub bytes: usize,
}

pub(crate) struct ModeResult {
    pub findings: Vec<Finding>,
    pub score: u32,
    pub grade: String,
    pub metrics: JsonValue,
}

pub(crate) fn grade_for(score: u32) -> &'static str {
    match score {
        90..=100 => "A",
        80..=89 => "B",
        70..=79 => "C",
        60..=69 => "D",
        _ => "F",
    }
}

pub(crate) fn score_and_grade(findings: &[Finding]) -> (u32, String) {
    let mut score: i32 = 100;
    for finding in findings {
        score -= finding.severity.penalty() as i32;
    }
    let clamped = score.clamp(0, 100) as u32;
    (clamped, grade_for(clamped).to_owned())
}

const SKIPPED_DIRS: [&str; 13] = [
    ".git",
    "node_modules",
    "target",
    "dist",
    "out",
    "out-vscode-min",
    ".build",
    "vendor",
    ".next",
    "coverage",
    ".venv",
    "__pycache__",
    ".cache",
];
const MAX_FILE_BYTES: u64 = 1_000_000;
const MAX_FILES: usize = 5_000;

fn is_relevant_file(path: &Path, mode: AnalysisMode) -> bool {
    let Some(file_name) = path.file_name().and_then(|value| value.to_str()) else {
        return false;
    };
    let is_security = mode == AnalysisMode::Security;
    if is_security
        && (file_name.starts_with(".env")
            || matches!(file_name, "Dockerfile" | "Makefile" | "Procfile" | "docker-compose.yml"))
    {
        return true;
    }
    let Some(extension) = path.extension().and_then(|value| value.to_str()) else {
        return false;
    };
    let lower = extension.to_ascii_lowercase();
    match mode {
        AnalysisMode::TechDebt | AnalysisMode::Architecture => CodeLang::is_code_extension(&lower),
        AnalysisMode::Debug => {
            CodeLang::is_code_extension(&lower)
                || matches!(lower.as_str(), "log" | "stacktrace" | "trace" | "txt" | "out" | "err")
        }
        AnalysisMode::Security => {
            CodeLang::is_code_extension(&lower)
                || matches!(
                    lower.as_str(),
                    "json" | "jsonc" | "yml" | "yaml" | "toml" | "env" | "ini" | "cfg" | "conf"
                        | "md" | "html" | "css" | "scss" | "xml" | "properties" | "sql"
                )
        }
    }
}

fn collect_candidate_files(root: &Path, mode: AnalysisMode) -> Vec<PathBuf> {
    if root.is_file() {
        return vec![root.to_path_buf()];
    }
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        if out.len() >= MAX_FILES {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        let mut paths: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();
        paths.sort();
        for path in paths {
            if out.len() >= MAX_FILES {
                break;
            }
            let Ok(metadata) = fs::symlink_metadata(&path) else {
                continue;
            };
            if metadata.file_type().is_symlink() {
                continue;
            }
            if metadata.is_dir() {
                let name = path.file_name().and_then(|value| value.to_str()).unwrap_or("");
                if name.starts_with('.') || SKIPPED_DIRS.contains(&name) {
                    continue;
                }
                stack.push(path);
            } else if metadata.is_file()
                && metadata.len() <= MAX_FILE_BYTES
                && is_relevant_file(&path, mode)
            {
                out.push(path);
            }
        }
    }
    out.sort();
    out.dedup();
    out
}

fn read_files_chunk(root: &Path, paths: &[PathBuf]) -> Vec<ScannedFile> {
    let mut files = Vec::with_capacity(paths.len());
    for path in paths {
        let Ok(bytes) = fs::read(path) else {
            continue;
        };
        if bytes.len() as u64 > MAX_FILE_BYTES || bytes.iter().take(512).any(|&byte| byte == 0) {
            continue;
        }
        let content = String::from_utf8_lossy(&bytes).into_owned();
        let relative_path = if root.is_file() {
            path.file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("file")
                .to_owned()
        } else {
            path.strip_prefix(root)
                .unwrap_or(path.as_path())
                .to_string_lossy()
                .replace('\\', "/")
        };
        files.push(ScannedFile {
            relative_path,
            content,
            bytes: bytes.len(),
        });
    }
    files
}

fn read_files_parallel(root: &Path, paths: &[PathBuf], threads: usize) -> Vec<ScannedFile> {
    if paths.len() < 8 || threads <= 1 {
        return read_files_chunk(root, paths);
    }
    let chunk_size = paths.len().div_ceil(threads).max(1);
    let mut files = Vec::with_capacity(paths.len());
    std::thread::scope(|scope| {
        let mut handles = Vec::new();
        for chunk in paths.chunks(chunk_size) {
            handles.push(scope.spawn(move || read_files_chunk(root, chunk)));
        }
        for handle in handles {
            if let Ok(mut chunk_files) = handle.join() {
                files.append(&mut chunk_files);
            }
        }
    });
    files
}

/// Runs the selected analyzer over `path` (a file or whole directory).
pub fn analyze(mode: AnalysisMode, path: &Path, text: Option<&str>) -> io::Result<AnalysisReport> {
    if !path.exists() {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            format!("path not found: {}", path.display()),
        ));
    }
    let started = Instant::now();
    let threads = std::thread::available_parallelism()
        .map(|count| count.get())
        .unwrap_or(1)
        .clamp(1, 8);
    let candidate_paths = collect_candidate_files(path, mode);
    let files = read_files_parallel(path, &candidate_paths, threads);
    let files_scanned = files.len();
    let bytes_scanned: usize = files.iter().map(|file| file.bytes).sum();

    let bound = String::new();
    let inline_text = text.map(|value| value.to_owned()).unwrap_or(bound);
    let result = match mode {
        AnalysisMode::Debug => debug::analyze(&files, if inline_text.is_empty() { None } else { Some(&inline_text) }),
        AnalysisMode::TechDebt => tech_debt::analyze(&files),
        AnalysisMode::Security => security::analyze(&files),
        AnalysisMode::Architecture => architecture::analyze(&files),
    };

    let mut findings = result.findings;
    findings.sort_by(|left, right| {
        right
            .severity
            .cmp(&left.severity)
            .then_with(|| left.file.cmp(&right.file))
            .then_with(|| left.line.cmp(&right.line))
            .then_with(|| left.rule_id.cmp(&right.rule_id))
    });

    let mut summary = Summary {
        grade: result.grade,
        score: result.score,
        total: findings.len(),
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        info: 0,
    };
    for finding in &findings {
        match finding.severity {
            Severity::Critical => summary.critical += 1,
            Severity::High => summary.high += 1,
            Severity::Medium => summary.medium += 1,
            Severity::Low => summary.low += 1,
            Severity::Info => summary.info += 1,
        }
    }

    Ok(AnalysisReport {
        mode,
        root: path.to_string_lossy().replace('\\', "/"),
        files_scanned,
        bytes_scanned,
        duration_ms: started.elapsed().as_millis() as usize,
        findings,
        summary,
        metrics: result.metrics,
    })
}
