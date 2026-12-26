// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Debug stack-trace parser and bug pattern analyzer.

use crate::source_util::{
    detect_todo_marker, sanitize_lines, scrub_snippet, truncate_chars, CodeLang,
};
use crate::{score_and_grade, Finding, ModeResult, ScannedFile, Severity};
use ocode_json::JsonValue;
use std::collections::HashSet;

/// A single parsed stack frame.
#[derive(Debug, Clone)]
pub(crate) struct StackFrame {
    pub function: Option<String>,
    pub file: Option<String>,
    pub line: Option<usize>,
    pub column: Option<usize>,
    pub raw: String,
}

/// A parsed stack trace with root error metadata.
#[derive(Debug, Clone, Default)]
pub(crate) struct ParsedStackTrace {
    pub error_type: Option<String>,
    pub message: Option<String>,
    pub error_line: Option<usize>,
    pub error_raw: Option<String>,
    pub frames: Vec<StackFrame>,
}

fn parse_digits_from_right(segment: &str) -> Option<(usize, usize)> {
    // Returns (number, byte_index_of_colon_before_segment).
    if segment.is_empty() || !segment.chars().all(|ch| ch.is_ascii_digit()) {
        return None;
    }
    segment.parse::<usize>().ok().map(|number| (number, segment.len()))
}

pub(crate) fn parse_location(raw: &str) -> Option<(String, usize, Option<usize>)> {
    let mut location = raw.trim();
    while location.ends_with(':') || location.ends_with(')') || location.ends_with(',') {
        location = &location[..location.len() - 1];
    }
    location = location
        .strip_prefix("at ")
        .unwrap_or(location)
        .trim();
    let first_colon = location.rfind(':')?;
    let last_segment = &location[first_colon + 1..];
    let (line, column, file_end) = if let Some((col, _)) = parse_digits_from_right(last_segment) {
        let before_col = &location[..first_colon];
        if let Some(second_colon) = before_col.rfind(':') {
            let line_segment = &before_col[second_colon + 1..];
            if let Some((line_num, _)) = parse_digits_from_right(line_segment) {
                (line_num, Some(col), second_colon)
            } else {
                (col, None, first_colon)
            }
        } else {
            (col, None, first_colon)
        }
    } else {
        return None;
    };
    let file = location[..file_end].trim();
    if file.is_empty() {
        return None;
    }
    Some((file.to_owned(), line, column))
}

fn short_error_type(raw: &str) -> String {
    let cleaned = raw.trim().trim_end_matches(':').trim();
    cleaned
        .rsplit('.')
        .next()
        .unwrap_or(cleaned)
        .to_owned()
}

fn detect_error_line(trimmed: &str, line_no: usize, parsed: &mut ParsedStackTrace) -> bool {
    let candidate = trimmed
        .strip_prefix("Uncaught ")
        .or_else(|| trimmed.strip_prefix("Unhandled "))
        .unwrap_or(trimmed);
    let known_markers = [
        "Error:",
        "Exception:",
        "Exception ",
        "panic:",
        "fatal error:",
        "panicked at ",
    ];
    if let Some(colon_index) = candidate.find("Error:") {
        let prefix = &candidate[..colon_index + "Error".len()];
        if !prefix.contains(' ') || prefix.trim().split_whitespace().last().map_or(true, |w| w.ends_with("Error")) {
            parsed.error_type = Some(short_error_type(prefix));
            parsed.message = Some(candidate[colon_index + "Error:".len()..].trim().to_owned());
            parsed.error_line = Some(line_no);
            parsed.error_raw = Some(trimmed.to_owned());
            return true;
        }
    }
    if let Some(colon_index) = candidate.find("Exception:") {
        let prefix = &candidate[..colon_index + "Exception".len()];
        parsed.error_type = Some(short_error_type(prefix));
        parsed.message = Some(candidate[colon_index + "Exception:".len()..].trim().to_owned());
        parsed.error_line = Some(line_no);
        parsed.error_raw = Some(trimmed.to_owned());
        return true;
    }
    for marker in known_markers {
        if candidate.contains(marker) && candidate.contains(':') {
            let colon = candidate.find(':').unwrap_or(0);
            let kind = candidate[..colon].trim().split_whitespace().last().unwrap_or("Error");
            parsed.error_type = Some(short_error_type(kind));
            let msg = candidate[colon + 1..].trim();
            if !msg.is_empty() {
                parsed.message = Some(msg.to_owned());
            }
            parsed.error_line = Some(line_no);
            parsed.error_raw = Some(trimmed.to_owned());
            return true;
        }
    }
    false
}

/// Parses a stack trace from JavaScript/TypeScript, Rust, Python, Java, or Go logs.
pub(crate) fn parse_stack_trace(text: &str) -> ParsedStackTrace {
    let mut parsed = ParsedStackTrace::default();
    let mut pending_function: Option<String> = None;
    for (index, raw_line) in text.split('\n').enumerate() {
        let line_no = index + 1;
        let line = raw_line.trim_end_matches('\r');
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        // Rust panic line: "thread 'main' panicked at 'msg', src/main.rs:10:5" or "panicked at src/main.rs:10:5:"
        if let Some(panic_pos) = trimmed.find("panicked at ") {
            parsed.error_type = Some("panic".to_owned());
            parsed.error_line = Some(line_no);
            parsed.error_raw = Some(trimmed.to_owned());
            let rest = &trimmed[panic_pos + "panicked at ".len()..];
            let mut location_part = rest;
            if let Some(after_quote) = rest.strip_prefix('\'') {
                if let Some(quote_end) = after_quote.find('\'') {
                    parsed.message = Some(after_quote[..quote_end].to_owned());
                    let after = &after_quote[quote_end + 1..];
                    location_part = after.trim_start_matches([',', ' ', ':']).trim();
                }
            }
            let candidate = location_part
                .split_whitespace()
                .next()
                .unwrap_or(location_part)
                .trim_end_matches(':');
            if let Some((file, line_num, column)) = parse_location(candidate) {
                parsed.frames.push(StackFrame {
                    function: None,
                    file: Some(file),
                    line: Some(line_num),
                    column,
                    raw: trimmed.to_owned(),
                });
            }
            continue;
        }

        // Python frame: File "path.py", line 12, in func
        if let Some(rest) = trimmed.strip_prefix("File \"") {
            if let Some(quote_end) = rest.find('"') {
                let file = rest[..quote_end].to_owned();
                let after = &rest[quote_end + 1..];
                if let Some(line_pos) = after.find("line ") {
                    let after_line = &after[line_pos + "line ".len()..];
                    let digits: String = after_line.chars().take_while(|ch| ch.is_ascii_digit()).collect();
                    if let Ok(line_num) = digits.parse::<usize>() {
                        let function = after.find(", in ").map(|pos| {
                            after[pos + ", in ".len()..].trim().to_owned()
                        });
                        parsed.frames.push(StackFrame {
                            function,
                            file: Some(file),
                            line: Some(line_num),
                            column: None,
                            raw: trimmed.to_owned(),
                        });
                        continue;
                    }
                }
            }
        }

        // JavaScript / Java / Rust backtrace frame: "at fn (file:line:col)" or "at file:line:col"
        if let Some(rest) = trimmed.strip_prefix("at ") {
            if rest.ends_with(')') {
                if let Some(paren) = rest.rfind('(') {
                    let function = rest[..paren].trim();
                    let inside = &rest[paren + 1..rest.len() - 1];
                    if inside != "native" && inside != "Unknown Source" && inside != "Native Method" {
                        if let Some((file, line_num, column)) = parse_location(inside) {
                            parsed.frames.push(StackFrame {
                                function: if function.is_empty() { None } else { Some(function.to_owned()) },
                                file: Some(file),
                                line: Some(line_num),
                                column,
                                raw: trimmed.to_owned(),
                            });
                            continue;
                        }
                    }
                }
            } else if let Some((file, line_num, column)) = parse_location(rest) {
                parsed.frames.push(StackFrame {
                    function: None,
                    file: Some(file),
                    line: Some(line_num),
                    column,
                    raw: trimmed.to_owned(),
                });
                continue;
            }
        }

        // Go stack frames: function line followed by "\t/path/file.go:42 +0x1a"
        if let Some(location_start) = trimmed.find(".go:") {
            let mut location = &trimmed[..];
            if let Some(plus) = location.find(" +0x") {
                location = &location[..plus];
            }
            if let Some((file, line_num, column)) = parse_location(location) {
                let _ = location_start;
                let function = pending_function.take();
                parsed.frames.push(StackFrame {
                    function,
                    file: Some(file),
                    line: Some(line_num),
                    column,
                    raw: trimmed.to_owned(),
                });
                continue;
            }
        }
        if trimmed.ends_with(')') && (trimmed.contains('.') || trimmed.contains("main.")) && !trimmed.starts_with("at ") {
            if trimmed.contains('(') && !trimmed.contains("Error") {
                pending_function = Some(trimmed.to_owned());
            }
        }

        if detect_error_line(trimmed, line_no, &mut parsed) {
            continue;
        }

        // Generic location line (e.g. "src/app.ts:42:7").
        if trimmed.contains(':') {
            let looks_like_location = [".ts:", ".tsx:", ".js:", ".jsx:", ".mjs:", ".cjs:", ".rs:", ".py:", ".go:", ".java:", ".c:", ".h:"]
                .iter()
                .any(|needle| trimmed.contains(needle));
            if looks_like_location {
                if let Some((file, line_num, column)) = parse_location(trimmed.split_whitespace().next().unwrap_or(trimmed)) {
                    parsed.frames.push(StackFrame {
                        function: pending_function.take(),
                        file: Some(file),
                        line: Some(line_num),
                        column,
                        raw: trimmed.to_owned(),
                    });
                }
            }
        }
    }
    parsed
}

fn root_cause_hint(error_type: Option<&str>, message: Option<&str>) -> (&'static str, &'static str) {
    let kind = error_type.unwrap_or("");
    let msg = message.unwrap_or("").to_ascii_lowercase();
    if kind.contains("TypeError") || msg.contains("cannot read propert") || msg.contains("is not a function") {
        (
            "Guard nullable/undefined values and validate external data shapes before property access; add a regression test on the failing frame.",
            "null-safety",
        )
    } else if kind.contains("NullPointerException") || msg.contains("null pointer") {
        (
            "Add explicit null checks or Optional handling before dereferencing the object.",
            "null-safety",
        )
    } else if kind == "panic" || msg.contains("unwrap") || msg.contains("called `result::unwrap()`") {
        (
            "Replace unwrap()/expect() with explicit error handling (match / `?` propagation) on production paths.",
            "rust-panic",
        )
    } else if kind.contains("ReferenceError") {
        (
            "Verify imports, variable bindings and initialization order before the first use.",
            "binding",
        )
    } else if kind.contains("SyntaxError") {
        (
            "Inspect the reported source line for malformed syntax or invalid JSON/template input.",
            "syntax",
        )
    } else if msg.contains("out of memory") || msg.contains("stack overflow") || msg.contains("sigsegv") {
        (
            "Inspect recursion depth, allocations and memory ownership/bounds before retrying.",
            "memory",
        )
    } else if msg.contains("enoent") || msg.contains("eacces") || kind.contains("IOError") || kind.contains("FileNotFound") {
        (
            "Validate file paths, existence and permissions before performing I/O.",
            "io",
        )
    } else {
        (
            "Reproduce with the failing input, inspect the top workspace frame, and add a regression test.",
            "general",
        )
    }
}

fn is_ignored_frame_file(file: &str) -> bool {
    let lower = file.replace('\\', "/").to_ascii_lowercase();
    lower.starts_with("node:") || lower.contains("node_modules") || lower.contains("site-packages")
        || lower.contains("/usr/lib") || lower.contains("rustc/") || lower.starts_with("<")
}

fn match_workspace_frame<'a>(file: &str, workspace: &'a HashSet<String>) -> Option<&'a String> {
    let normalized = file.replace('\\', "/");
    let cleaned = normalized.trim_start_matches("./");
    if workspace.contains(cleaned) {
        return workspace.get(cleaned);
    }
    workspace
        .iter()
        .find(|path| cleaned.ends_with(&format!("/{}", path)))
}

struct DebugAccumulator {
    stacks_parsed: usize,
    frames_parsed: usize,
    workspace_frames_resolved: usize,
    bug_findings: usize,
    stack_findings: usize,
    error_types: Vec<String>,
}

fn analyze_stack_text(
    text: &str,
    source_label: &str,
    workspace: &HashSet<String>,
    findings: &mut Vec<Finding>,
    acc: &mut DebugAccumulator,
) {
    let parsed = parse_stack_trace(text);
    if parsed.frames.is_empty() && parsed.error_type.is_none() {
        return;
    }
    acc.stacks_parsed += 1;
    acc.frames_parsed += parsed.frames.len();
    if let Some(error_type) = &parsed.error_type {
        if !acc.error_types.contains(error_type) {
            acc.error_types.push(error_type.clone());
        }
    }

    let mut resolved_frame: Option<(&StackFrame, &String)> = None;
    let mut missing_local: Option<String> = None;
    for frame in &parsed.frames {
        let Some(file) = &frame.file else {
            continue;
        };
        if is_ignored_frame_file(file) {
            continue;
        }
        if let Some(workspace_path) = match_workspace_frame(file, workspace) {
            acc.workspace_frames_resolved += 1;
            if resolved_frame.is_none() {
                resolved_frame = Some((frame, workspace_path));
            }
        } else if missing_local.is_none() {
            let normalized = file.replace('\\', "/");
            let looks_local = normalized.starts_with("./")
                || normalized.starts_with("../")
                || normalized.starts_with("src/")
                || normalized.contains("/src/")
                || normalized.contains("/app/");
            if looks_local {
                missing_local = Some(normalized);
            }
        }
    }

    let error_type = parsed.error_type.as_deref().unwrap_or("RuntimeError");
    let message = parsed.message.as_deref().unwrap_or("");
    let (hint, cause_kind) = root_cause_hint(parsed.error_type.as_deref(), parsed.message.as_deref());
    let location_desc = match resolved_frame {
        Some((frame, workspace_path)) => format!(
            "{}:{}",
            workspace_path,
            frame.line.unwrap_or(1)
        ),
        None => parsed
            .frames
            .first()
            .and_then(|frame| frame.file.as_ref().map(|file| format!("{}:{}", file, frame.line.unwrap_or(1))))
            .unwrap_or_else(|| source_label.to_owned()),
    };
    let title = format!(
        "{}: {} ({})",
        error_type,
        truncate_chars(message, 90),
        location_desc
    );
    let target_file = resolved_frame
        .map(|(_, workspace_path)| workspace_path.clone())
        .unwrap_or_else(|| source_label.to_owned());
    let target_line = resolved_frame
        .and_then(|(frame, _)| frame.line)
        .or(parsed.error_line)
        .unwrap_or(1);
    let snippet_raw = parsed
        .error_raw
        .as_deref()
        .or_else(|| parsed.frames.first().map(|frame| frame.raw.as_str()))
        .unwrap_or("");
    let severity = if resolved_frame.is_some() {
        Severity::High
    } else {
        Severity::Medium
    };
    let mut recommendation = format!("{} [cause: {}]", hint, cause_kind);
    if let Some((frame, workspace_path)) = resolved_frame {
        if let Some(function) = &frame.function {
            let location = match frame.column {
                Some(column) => format!("{}:{}:{}", workspace_path, frame.line.unwrap_or(1), column),
                None => format!("{}:{}", workspace_path, frame.line.unwrap_or(1)),
            };
            recommendation.push_str(&format!(
                " Top workspace frame: {} in {}.",
                function, location
            ));
        }
    }
    findings.push(
        Finding::new(
            severity,
            "DBG001",
            "debug",
            title,
            target_file,
            target_line,
            scrub_snippet(snippet_raw, 180),
            recommendation,
        )
        .with_cwe("CWE-755"),
    );
    acc.stack_findings += 1;

    if let Some(missing) = missing_local {
        findings.push(Finding::new(
            Severity::Low,
            "DBG002",
            "debug",
            format!("Stack frame points to missing workspace source: {}", truncate_chars(&missing, 90)),
            source_label,
            parsed.error_line.unwrap_or(1),
            scrub_snippet(parsed.error_raw.as_deref().unwrap_or(source_label), 180),
            "Verify source maps, build output, and that the referenced module exists in the workspace.",
        ));
        acc.stack_findings += 1;
    }
}

fn find_loose_equality(code: &str) -> Option<(usize, &'static str)> {
    let bytes = code.as_bytes();
    let mut i = 0usize;
    while i + 1 < bytes.len() {
        if bytes[i] == b'=' && bytes[i + 1] == b'=' {
            let prev = if i > 0 { bytes[i - 1] } else { 0 };
            let next = bytes.get(i + 2).copied().unwrap_or(0);
            if !matches!(prev, b'=' | b'!' | b'<' | b'>') && next != b'=' {
                let rest = code[i + 2..].trim_start();
                if !rest.starts_with("null") && !rest.starts_with("undefined") {
                    return Some((i, "=="));
                }
            }
            i += 2;
            continue;
        }
        if bytes[i] == b'!' && bytes[i + 1] == b'=' {
            let next = bytes.get(i + 2).copied().unwrap_or(0);
            if next != b'=' {
                let rest = code[i + 2..].trim_start();
                if !rest.starts_with("null") && !rest.starts_with("undefined") {
                    return Some((i, "!="));
                }
            }
            i += 2;
            continue;
        }
        i += 1;
    }
    None
}

fn has_empty_catch(code: &str) -> bool {
    let Some(catch_pos) = code.find("catch") else {
        return false;
    };
    let rest = &code[catch_pos + "catch".len()..];
    let Some(open) = rest.find('{') else {
        return false;
    };
    let body = &rest[open + 1..];
    if let Some(close) = body.find('}') {
        body[..close].trim().is_empty()
    } else {
        false
    }
}

fn is_test_file(path: &str) -> bool {
    let lower = path.replace('\\', "/").to_ascii_lowercase();
    lower.contains("/tests/")
        || lower.contains("/test/")
        || lower.ends_with("_test.rs")
        || lower.ends_with(".test.ts")
        || lower.ends_with(".test.js")
        || lower.ends_with("_test.py")
        || lower.ends_with("_test.go")
}

fn scan_bug_patterns(file: &ScannedFile, lang: CodeLang, findings: &mut Vec<Finding>, acc: &mut DebugAccumulator) {
    let lines = sanitize_lines(&file.content, lang);
    let test_file = is_test_file(&file.relative_path);
    for line in &lines {
        let code = line.code.as_str();
        let trimmed_code = code.trim();
        if let Some(marker) = detect_todo_marker(&line.raw) {
            findings.push(Finding::new(
                Severity::Info,
                "BUG501",
                "bug",
                format!("{marker} comment marker"),
                file.relative_path.clone(),
                line.number,
                scrub_snippet(&line.raw, 160),
                "Track the work item in an issue tracker and resolve it before release.",
            ));
            acc.bug_findings += 1;
        }
        if trimmed_code.is_empty() {
            continue;
        }
        let mut push = |severity: Severity, rule: &'static str, title: String, recommendation: &'static str| {
            findings.push(Finding::new(
                severity,
                rule,
                "bug",
                title,
                file.relative_path.clone(),
                line.number,
                scrub_snippet(&line.raw, 160),
                recommendation,
            ));
            acc.bug_findings += 1;
        };

        match lang {
            CodeLang::JsTs => {
                if let Some((_, op)) = find_loose_equality(code) {
                    push(
                        Severity::Medium,
                        "BUG101",
                        format!("Loose equality operator '{}'", op),
                        "Use strict equality (=== / !==) or explicit type coercion.",
                    );
                }
                if code.contains("console.log(") || code.contains("console.debug(") {
                    push(
                        Severity::Info,
                        "BUG102",
                        "Leftover console logging".to_owned(),
                        "Remove debug logging or route diagnostics through a structured logger.",
                    );
                }
                if has_empty_catch(code) {
                    push(
                        Severity::Low,
                        "BUG103",
                        "Empty catch block swallows errors".to_owned(),
                        "Handle or log the caught error instead of silently ignoring it.",
                    );
                }
                if code.contains(": any") || code.contains("as any") || code.contains("<any>") {
                    push(
                        Severity::Low,
                        "BUG104",
                        "Explicit any type".to_owned(),
                        "Replace any with a precise type; use unknown plus narrowing when needed.",
                    );
                }
                if line.raw.contains("@ts-ignore") || line.raw.contains("@ts-nocheck") {
                    push(
                        Severity::Low,
                        "BUG105",
                        "TypeScript suppression comment".to_owned(),
                        "Fix the underlying type error instead of suppressing diagnostics.",
                    );
                }
            }
            CodeLang::Rust => {
                if !test_file && (code.contains(".unwrap()") || code.contains(".expect(")) {
                    push(
                        Severity::Medium,
                        "BUG201",
                        "Panicking unwrap/expect in Rust production code".to_owned(),
                        "Propagate errors with the `?` operator or handle Result/Option explicitly.",
                    );
                }
                if code.contains("panic!(") || code.contains("unreachable!(") {
                    push(
                        Severity::Medium,
                        "BUG202",
                        "Explicit panic macro".to_owned(),
                        "Prefer returning a typed error or documenting the invariant with a safe fallback.",
                    );
                } else if code.contains("todo!(") || code.contains("unimplemented!(") {
                    push(
                        Severity::Low,
                        "BUG202",
                        "Unimplemented todo macro".to_owned(),
                        "Implement the branch or return a typed NotImplemented error.",
                    );
                }
                if code.contains("unsafe {") || code.contains("unsafe{") || code.contains("unsafe fn")
                    || code.contains("unsafe impl") || code.contains("unsafe trait")
                {
                    push(
                        Severity::Medium,
                        "BUG203",
                        "Unsafe Rust code block".to_owned(),
                        "Eliminate unsafe code; O Code Rust crates enforce #![forbid(unsafe_code)].",
                    );
                }
            }
            CodeLang::Python => {
                if trimmed_code.starts_with("except:") || trimmed_code.starts_with("except :") {
                    push(
                        Severity::Medium,
                        "BUG301",
                        "Bare except clause".to_owned(),
                        "Catch specific exception classes (e.g. ValueError) instead of bare except.",
                    );
                }
                if code.contains("print(") {
                    push(
                        Severity::Info,
                        "BUG302",
                        "Debug print statement".to_owned(),
                        "Use the logging module or remove debug prints.",
                    );
                }
            }
            CodeLang::Go => {
                if code.contains(", _ :=") || code.contains(", _ =") {
                    push(
                        Severity::Low,
                        "BUG401",
                        "Discarded return value".to_owned(),
                        "Check returned errors explicitly before continuing.",
                    );
                }
            }
            _ => {}
        }
    }
}

pub(crate) fn analyze(files: &[ScannedFile], inline_text: Option<&str>) -> ModeResult {
    let mut findings = Vec::new();
    let mut acc = DebugAccumulator {
        stacks_parsed: 0,
        frames_parsed: 0,
        workspace_frames_resolved: 0,
        bug_findings: 0,
        stack_findings: 0,
        error_types: Vec::new(),
    };

    let workspace: HashSet<String> = files
        .iter()
        .filter(|file| CodeLang::from_path(&file.relative_path).is_some())
        .map(|file| file.relative_path.clone())
        .collect();

    for file in files {
        if let Some(lang) = CodeLang::from_path(&file.relative_path) {
            scan_bug_patterns(file, lang, &mut findings, &mut acc);
        }
        let lower_name = file.relative_path.to_ascii_lowercase();
        let is_log_like = [".log", ".stacktrace", ".trace", ".txt", ".out", ".err"]
            .iter()
            .any(|extension| lower_name.ends_with(extension));
        let has_trace_markers = file.content.contains("panicked at ")
            || file.content.contains("Traceback (most recent call last)")
            || file.content.contains("\n    at ")
            || file.content.starts_with("at ")
            || file.content.contains("\tat ")
            || file.content.contains("Exception in thread")
            || file.content.contains("goroutine ");
        if is_log_like || has_trace_markers {
            analyze_stack_text(&file.content, &file.relative_path, &workspace, &mut findings, &mut acc);
        }
    }
    if let Some(inline) = inline_text {
        analyze_stack_text(inline, "<inline>", &workspace, &mut findings, &mut acc);
    }

    let (score, grade) = score_and_grade(&findings);
    let metrics = JsonValue::object(vec![
        ("stacksParsed", JsonValue::int(acc.stacks_parsed as i64)),
        ("framesParsed", JsonValue::int(acc.frames_parsed as i64)),
        (
            "workspaceFramesResolved",
            JsonValue::int(acc.workspace_frames_resolved as i64),
        ),
        ("bugFindings", JsonValue::int(acc.bug_findings as i64)),
        ("stackFindings", JsonValue::int(acc.stack_findings as i64)),
        (
            "errorTypes",
            JsonValue::array(acc.error_types.iter().map(|value| JsonValue::str(value.clone()))),
        ),
        ("workspaceCodeFiles", JsonValue::int(workspace.len() as i64)),
    ]);
    ModeResult {
        findings,
        score,
        grade,
        metrics,
    }
}
