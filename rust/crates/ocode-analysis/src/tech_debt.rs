// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Technical Debt analyzer: complexity, nesting depth, duplication, TODOs and grade.

use crate::source_util::{detect_todo_marker, sanitize_lines, scrub_snippet, CodeLang};
use crate::{grade_for, Finding, ModeResult, ScannedFile, Severity};
use ocode_json::JsonValue;
use std::collections::{HashMap, HashSet};

const DUPLICATION_WINDOW: usize = 5;
const MAX_DUPLICATE_FINDINGS: usize = 50;

struct FileDebt {
    path: String,
    total_lines: usize,
    code_lines: usize,
    comment_lines: usize,
    blank_lines: usize,
    functions: usize,
    complexity: usize,
    max_nesting: usize,
}

struct NormalizedLine {
    orig_line: usize,
    text: String,
}

#[derive(Clone, Copy)]
struct WindowOccurrence {
    file: usize,
    seq_pos: usize,
    orig_line: usize,
}

fn count_complexity(code: &str, lang: CodeLang) -> usize {
    let mut decisions = 0usize;
    let bytes = code.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        let byte = bytes[i];
        if byte.is_ascii_alphabetic() || byte == b'_' {
            let start = i;
            while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_') {
                i += 1;
            }
            let word = &code[start..i];
            match word {
                "if" | "for" | "while" | "case" | "catch" | "elif" | "except" | "when" => decisions += 1,
                "match" if lang == CodeLang::Rust => decisions += 1,
                "and" | "or" if lang == CodeLang::Python => decisions += 1,
                _ => {}
            }
            continue;
        }
        if byte == b'&' && bytes.get(i + 1) == Some(&b'&') {
            decisions += 1;
            i += 2;
            continue;
        }
        if byte == b'|' && bytes.get(i + 1) == Some(&b'|') {
            decisions += 1;
            i += 2;
            continue;
        }
        if byte == b'?' && matches!(lang, CodeLang::JsTs | CodeLang::Rust | CodeLang::Java | CodeLang::CLike) {
            let prev = if i > 0 { bytes[i - 1] } else { 0 };
            let next = bytes.get(i + 1).copied().unwrap_or(0);
            if prev != b'?' && next != b'?' && next != b'.' {
                decisions += 1;
            }
        }
        if byte < 0x80 {
            i += 1;
        } else {
            i += 1;
            while i < bytes.len() && (bytes[i] & 0xc0) == 0x80 {
                i += 1;
            }
        }
    }
    decisions
}

fn count_functions(code: &str, lang: CodeLang) -> usize {
    let mut count = 0usize;
    let bytes = code.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i].is_ascii_alphabetic() || bytes[i] == b'_' {
            let start = i;
            while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_') {
                i += 1;
            }
            let word = &code[start..i];
            let keyword = match lang {
                CodeLang::JsTs => word == "function",
                CodeLang::Rust => word == "fn",
                CodeLang::Python => word == "def",
                CodeLang::Go => word == "func",
                _ => false,
            };
            if keyword {
                count += 1;
            }
            continue;
        }
        if lang == CodeLang::JsTs && bytes[i] == b'=' && bytes.get(i + 1) == Some(&b'>') {
            count += 1;
            i += 2;
            continue;
        }
        if bytes[i] < 0x80 {
            i += 1;
        } else {
            i += 1;
            while i < bytes.len() && (bytes[i] & 0xc0) == 0x80 {
                i += 1;
            }
        }
    }
    count
}

fn collapse_whitespace(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn is_trivial_normalized_line(text: &str) -> bool {
    if text.len() < 12 {
        return true;
    }
    if !text.chars().any(|ch| ch.is_alphanumeric()) {
        return true;
    }
    let lower = text.to_ascii_lowercase();
    if lower.starts_with("import ")
        || lower.starts_with("export ")
        || lower.starts_with("from ")
        || lower.starts_with("use ")
        || lower.starts_with("package ")
        || lower.starts_with("#include")
        || lower.starts_with("require(")
        || lower == "else {"
        || lower == "try {"
        || lower == "finally {"
        || lower == "} else {"
        || lower == "};"
    {
        return true;
    }
    false
}

fn build_windows_key(lines: &[NormalizedLine], start: usize) -> String {
    let mut key = String::new();
    for offset in 0..DUPLICATION_WINDOW {
        if offset > 0 {
            key.push('\n');
        }
        key.push_str(&lines[start + offset].text);
    }
    key
}

pub(crate) fn analyze(files: &[ScannedFile]) -> ModeResult {
    let mut findings = Vec::new();
    let mut file_debts: Vec<FileDebt> = Vec::new();
    let mut normalized_per_file: Vec<Vec<NormalizedLine>> = Vec::new();
    let mut todo_count = 0usize;

    for file in files {
        let Some(lang) = CodeLang::from_path(&file.relative_path) else {
            normalized_per_file.push(Vec::new());
            continue;
        };
        let lines = sanitize_lines(&file.content, lang);
        let total_lines = lines.len();
        let mut blank_lines = 0usize;
        let mut comment_lines = 0usize;
        let mut code_lines = 0usize;
        let mut functions = 0usize;
        let mut complexity = 1usize;
        let mut max_nesting = 0usize;
        let mut brace_depth = 0usize;
        let mut normalized: Vec<NormalizedLine> = Vec::new();

        for line in &lines {
            let raw_trimmed = line.raw.trim();
            let code_trimmed = line.code.trim();
            if raw_trimmed.is_empty() {
                blank_lines += 1;
            } else if code_trimmed.is_empty() {
                comment_lines += 1;
            } else {
                code_lines += 1;
            }
            if !code_trimmed.is_empty() {
                complexity += count_complexity(&line.code, lang);
                functions += count_functions(&line.code, lang);
                if matches!(lang, CodeLang::Python | CodeLang::Shell | CodeLang::Other) {
                    let indent: usize = line
                        .raw
                        .chars()
                        .take_while(|ch| *ch == ' ' || *ch == '\t')
                        .map(|ch| if ch == '\t' { 4 } else { 1 })
                        .sum();
                    max_nesting = max_nesting.max(indent / 4);
                } else {
                    for ch in line.code.chars() {
                        if ch == '{' {
                            brace_depth += 1;
                            max_nesting = max_nesting.max(brace_depth);
                        } else if ch == '}' {
                            brace_depth = brace_depth.saturating_sub(1);
                        }
                    }
                }
                let collapsed = collapse_whitespace(code_trimmed);
                if !is_trivial_normalized_line(&collapsed) {
                    normalized.push(NormalizedLine {
                        orig_line: line.number,
                        text: collapsed,
                    });
                }
            }
            if let Some(marker) = detect_todo_marker(&line.raw) {
                todo_count += 1;
                findings.push(Finding::new(
                    Severity::Low,
                    "TD004",
                    "tech-debt",
                    format!("{marker} technical debt marker"),
                    file.relative_path.clone(),
                    line.number,
                    scrub_snippet(&line.raw, 140),
                    "Resolve or schedule this work item and track it in an issue tracker.",
                ));
            }
        }

        // File-level health findings.
        if total_lines > 1000 {
            findings.push(Finding::new(
                Severity::Medium,
                "TD002",
                "tech-debt",
                format!("Long file ({} lines)", total_lines),
                file.relative_path.clone(),
                1,
                format!("{} lines, {} code lines", total_lines, code_lines),
                "Split the module into smaller focused files and helpers.",
            ));
        } else if total_lines > 500 {
            findings.push(Finding::new(
                Severity::Low,
                "TD002",
                "tech-debt",
                format!("Long file ({} lines)", total_lines),
                file.relative_path.clone(),
                1,
                format!("{} lines, {} code lines", total_lines, code_lines),
                "Consider splitting the module into smaller focused files.",
            ));
        }
        if complexity > 25 {
            findings.push(Finding::new(
                Severity::High,
                "TD001",
                "tech-debt",
                format!("High cyclomatic complexity ({})", complexity),
                file.relative_path.clone(),
                1,
                format!("{} decision paths across {} functions", complexity.saturating_sub(1), functions),
                "Decompose branching logic into smaller functions and use early returns or table-driven dispatch.",
            ));
        } else if complexity > 15 {
            findings.push(Finding::new(
                Severity::Medium,
                "TD001",
                "tech-debt",
                format!("Elevated cyclomatic complexity ({})", complexity),
                file.relative_path.clone(),
                1,
                format!("{} decision paths across {} functions", complexity.saturating_sub(1), functions),
                "Reduce branching by extracting focused helper functions and early returns.",
            ));
        }
        if max_nesting > 6 {
            findings.push(Finding::new(
                Severity::High,
                "TD003",
                "tech-debt",
                format!("Deep nesting ({} levels)", max_nesting),
                file.relative_path.clone(),
                1,
                format!("maximum block nesting depth {}", max_nesting),
                "Flatten control flow with early returns, guard clauses and extracted helpers.",
            ));
        } else if max_nesting > 4 {
            findings.push(Finding::new(
                Severity::Medium,
                "TD003",
                "tech-debt",
                format!("Deep nesting ({} levels)", max_nesting),
                file.relative_path.clone(),
                1,
                format!("maximum block nesting depth {}", max_nesting),
                "Flatten control flow with early returns, guard clauses and extracted helpers.",
            ));
        }
        if code_lines > 200 && comment_lines == 0 {
            findings.push(Finding::new(
                Severity::Info,
                "TD006",
                "tech-debt",
                "Large module without comments".to_owned(),
                file.relative_path.clone(),
                1,
                format!("{} code lines, 0 comment lines", code_lines),
                "Document public interfaces and non-obvious invariants.",
            ));
        }

        file_debts.push(FileDebt {
            path: file.relative_path.clone(),
            total_lines,
            code_lines,
            comment_lines,
            blank_lines,
            functions,
            complexity,
            max_nesting,
        });
        normalized_per_file.push(normalized);
    }

    // Cross-file duplication detection using normalized K-line windows.
    let mut windows: HashMap<String, Vec<WindowOccurrence>> = HashMap::new();
    for (file_index, lines) in normalized_per_file.iter().enumerate() {
        if lines.len() < DUPLICATION_WINDOW {
            continue;
        }
        for start in 0..=(lines.len() - DUPLICATION_WINDOW) {
            let key = build_windows_key(lines, start);
            windows.entry(key).or_default().push(WindowOccurrence {
                file: file_index,
                seq_pos: start,
                orig_line: lines[start].orig_line,
            });
        }
    }

    let mut duplicate_blocks = 0usize;
    let mut duplicated_lines = 0usize;
    let mut duplicate_seen: HashSet<(usize, usize, usize, usize)> = HashSet::new();
    for (key, occurrences) in &windows {
        if duplicate_blocks >= MAX_DUPLICATE_FINDINGS || occurrences.len() < 2 {
            continue;
        }
        let first = occurrences[0];
        let Some(second) = occurrences[1..]
            .iter()
            .copied()
            .find(|candidate| candidate.file != first.file || candidate.seq_pos >= first.seq_pos + DUPLICATION_WINDOW)
        else {
            continue;
        };
        // Skip continuation windows that are part of an already reported block.
        if first.seq_pos > 0 && second.seq_pos > 0 {
            let prev_key_a = build_windows_key(&normalized_per_file[first.file], first.seq_pos - 1);
            let prev_key_b = build_windows_key(&normalized_per_file[second.file], second.seq_pos - 1);
            if prev_key_a == prev_key_b {
                if let Some(previous_occurrences) = windows.get(&prev_key_a) {
                    if previous_occurrences.len() >= 2 {
                        continue;
                    }
                }
            }
        }
        let file_a = first.file;
        let file_b = second.file;
        let lines_a = &normalized_per_file[file_a];
        let lines_b = &normalized_per_file[file_b];
        let mut block_len = DUPLICATION_WINDOW;
        while first.seq_pos + block_len < lines_a.len()
            && second.seq_pos + block_len < lines_b.len()
            && lines_a[first.seq_pos + block_len].text == lines_b[second.seq_pos + block_len].text
        {
            block_len += 1;
        }
        let dedup_key = (file_a, first.orig_line, file_b, second.orig_line);
        if !duplicate_seen.insert(dedup_key) {
            continue;
        }
        duplicate_blocks += 1;
        duplicated_lines += block_len;
        let path_a = &file_debts[file_a].path;
        let path_b = &file_debts[file_b].path;
        let severity = if block_len >= 10 { Severity::Medium } else { Severity::Low };
        findings.push(Finding::new(
            severity,
            "TD005",
            "tech-debt",
            format!(
                "Duplicated block of {} lines between {}:{} and {}:{}",
                block_len, path_a, first.orig_line, path_b, second.orig_line
            ),
            path_a.clone(),
            first.orig_line,
            scrub_snippet(&key.lines().next().unwrap_or(""), 140),
            "Extract the duplicated block into a shared helper, module or component and reuse it.",
        ));
    }

    let total_lines: usize = file_debts.iter().map(|file| file.total_lines).sum();
    let total_code_lines: usize = file_debts.iter().map(|file| file.code_lines).sum();
    let total_comment_lines: usize = file_debts.iter().map(|file| file.comment_lines).sum();
    let total_blank_lines: usize = file_debts.iter().map(|file| file.blank_lines).sum();
    let total_functions: usize = file_debts.iter().map(|file| file.functions).sum();
    let total_complexity: usize = file_debts.iter().map(|file| file.complexity).sum();
    let avg_complexity = if file_debts.is_empty() {
        0.0
    } else {
        total_complexity as f64 / file_debts.len() as f64
    };
    let (max_complexity, max_complexity_file) = file_debts
        .iter()
        .max_by(|left, right| left.complexity.cmp(&right.complexity).then_with(|| right.path.cmp(&left.path)))
        .map(|file| (file.complexity, file.path.clone()))
        .unwrap_or((0, String::new()));
    let max_nesting_depth = file_debts.iter().map(|file| file.max_nesting).max().unwrap_or(0);
    let duplicate_percent = if total_code_lines == 0 {
        0.0
    } else {
        ((duplicated_lines as f64 / total_code_lines as f64) * 100.0).min(100.0)
    };

    // Maintainability score and grade.
    let mut score = 100.0f64;
    let mut high_complexity_excess = 0usize;
    let mut long_file_count = 0usize;
    let mut deep_nesting_count = 0usize;
    for file in &file_debts {
        if file.complexity > 10 {
            let excess = file.complexity - 10;
            high_complexity_excess += excess;
            score -= (excess as f64).min(30.0) * 1.2;
        }
        if file.max_nesting > 4 {
            let excess = file.max_nesting - 4;
            deep_nesting_count += 1;
            score -= (excess as f64).min(6.0) * 2.0;
        }
        if file.total_lines > 500 {
            long_file_count += 1;
            score -= 8.0;
        }
        if file.total_lines > 1000 {
            score -= 7.0;
        }
    }
    score -= (duplicate_percent * 0.6).min(25.0);
    score -= (todo_count as f64 * 0.8).min(15.0);
    let score = score.clamp(0.0, 100.0).round() as u32;
    let grade = grade_for(score).to_owned();
    let estimated_remediation_minutes = (high_complexity_excess * 6
        + deep_nesting_count * 15
        + long_file_count * 20
        + todo_count * 5
        + duplicate_blocks * 30)
        .min(10_000);

    let files_json: Vec<JsonValue> = file_debts
        .iter()
        .take(200)
        .map(|file| {
            JsonValue::object(vec![
                ("path", JsonValue::str(file.path.clone())),
                ("totalLines", JsonValue::int(file.total_lines as i64)),
                ("codeLines", JsonValue::int(file.code_lines as i64)),
                ("commentLines", JsonValue::int(file.comment_lines as i64)),
                ("blankLines", JsonValue::int(file.blank_lines as i64)),
                ("functions", JsonValue::int(file.functions as i64)),
                ("complexity", JsonValue::int(file.complexity as i64)),
                ("maxNesting", JsonValue::int(file.max_nesting as i64)),
            ])
        })
        .collect();

    let metrics = JsonValue::object(vec![
        ("totalFiles", JsonValue::int(file_debts.len() as i64)),
        ("totalLines", JsonValue::int(total_lines as i64)),
        ("codeLines", JsonValue::int(total_code_lines as i64)),
        ("commentLines", JsonValue::int(total_comment_lines as i64)),
        ("blankLines", JsonValue::int(total_blank_lines as i64)),
        ("totalFunctions", JsonValue::int(total_functions as i64)),
        ("totalComplexity", JsonValue::int(total_complexity as i64)),
        ("avgComplexity", JsonValue::Number((avg_complexity * 100.0).round() / 100.0)),
        ("maxComplexity", JsonValue::int(max_complexity as i64)),
        ("maxComplexityFile", JsonValue::str(max_complexity_file)),
        ("maxNestingDepth", JsonValue::int(max_nesting_depth as i64)),
        ("duplicateBlocks", JsonValue::int(duplicate_blocks as i64)),
        ("duplicatedLines", JsonValue::int(duplicated_lines as i64)),
        ("duplicationPercent", JsonValue::Number((duplicate_percent * 10.0).round() / 10.0)),
        ("todoCount", JsonValue::int(todo_count as i64)),
        (
            "estimatedRemediationMinutes",
            JsonValue::int(estimated_remediation_minutes as i64),
        ),
        ("files", JsonValue::Array(files_json)),
    ]);

    ModeResult {
        findings,
        score,
        grade,
        metrics,
    }
}
