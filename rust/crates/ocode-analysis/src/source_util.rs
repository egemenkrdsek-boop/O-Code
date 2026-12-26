// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Shared source language detection and comment/string sanitization helpers.

/// Source language classification.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CodeLang {
    JsTs,
    Rust,
    Python,
    Go,
    Java,
    CLike,
    Shell,
    Other,
}

impl CodeLang {
    pub fn from_path(path: &str) -> Option<Self> {
        let file_name = path.rsplit('/').next().unwrap_or(path);
        let dot = file_name.rfind('.')?;
        if dot == 0 {
            return None;
        }
        Self::from_extension(&file_name[dot + 1..].to_ascii_lowercase())
    }

    pub fn from_extension(ext: &str) -> Option<Self> {
        match ext {
            "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" => Some(Self::JsTs),
            "rs" => Some(Self::Rust),
            "py" => Some(Self::Python),
            "go" => Some(Self::Go),
            "java" | "kt" | "cs" => Some(Self::Java),
            "c" | "h" | "cpp" | "hpp" | "cc" => Some(Self::CLike),
            "sh" | "bash" | "zsh" | "ps1" => Some(Self::Shell),
            "rb" | "php" | "swift" | "scala" => Some(Self::Other),
            _ => None,
        }
    }

    pub fn is_code_extension(ext: &str) -> bool {
        Self::from_extension(ext).is_some()
    }

    pub(crate) fn is_hash_comment(&self) -> bool {
        matches!(self, Self::Python | Self::Shell | Self::Other)
    }

    pub(crate) fn supports_block_comments(&self) -> bool {
        !matches!(self, Self::Python | Self::Shell)
    }
}

/// A source line with its original text and a comment/string-blanked code view
/// preserving character positions for pattern matching.
pub(crate) struct SanitizedLine {
    pub number: usize,
    pub raw: String,
    pub code: String,
}

fn is_rust_char_literal(chars: &[char], start: usize) -> bool {
    let Some(&next) = chars.get(start + 1) else {
        return false;
    };
    if next == '\\' {
        for &ch in chars.iter().take(chars.len().min(start + 14)).skip(start + 2) {
            if ch == '\'' {
                return true;
            }
            if ch == ' ' {
                return false;
            }
        }
        false
    } else {
        chars.get(start + 2) == Some(&'\'')
    }
}

/// Strips comments and string literal interiors (replacing them with spaces)
/// so rules do not trigger on comments or plain string content.
pub(crate) fn sanitize_lines(content: &str, lang: CodeLang) -> Vec<SanitizedLine> {
    let mut out = Vec::new();
    let mut in_block_comment = false;
    let mut triple_quote: Option<char> = None;

    for (index, raw_line) in content.split('\n').enumerate() {
        let raw = raw_line.trim_end_matches('\r').to_owned();
        let chars: Vec<char> = raw.chars().collect();
        let mut code = String::with_capacity(raw.len());
        let mut i = 0usize;
        while i < chars.len() {
            let ch = chars[i];
            if let Some(quote) = triple_quote {
                if ch == quote && chars.get(i + 1) == Some(&quote) && chars.get(i + 2) == Some(&quote) {
                    triple_quote = None;
                    code.push_str("   ");
                    i += 3;
                } else {
                    code.push(' ');
                    i += 1;
                }
                continue;
            }
            if in_block_comment {
                if ch == '*' && chars.get(i + 1) == Some(&'/') {
                    in_block_comment = false;
                    code.push_str("  ");
                    i += 2;
                } else {
                    code.push(' ');
                    i += 1;
                }
                continue;
            }
            if lang.is_hash_comment() && ch == '#' {
                while i < chars.len() {
                    code.push(' ');
                    i += 1;
                }
                break;
            }
            if !lang.is_hash_comment() && ch == '/' && chars.get(i + 1) == Some(&'/') {
                while i < chars.len() {
                    code.push(' ');
                    i += 1;
                }
                break;
            }
            if lang.supports_block_comments() && ch == '/' && chars.get(i + 1) == Some(&'*') {
                in_block_comment = true;
                code.push_str("  ");
                i += 2;
                continue;
            }
            if lang == CodeLang::Python
                && (ch == '"' || ch == '\'')
                && chars.get(i + 1) == Some(&ch)
                && chars.get(i + 2) == Some(&ch)
            {
                triple_quote = Some(ch);
                code.push_str("   ");
                i += 3;
                continue;
            }
            if ch == '"' || ch == '\'' || (lang == CodeLang::JsTs && ch == '`') {
                if lang == CodeLang::Rust && ch == '\'' && !is_rust_char_literal(&chars, i) {
                    code.push(ch);
                    i += 1;
                    continue;
                }
                let quote = ch;
                code.push(' ');
                i += 1;
                while i < chars.len() {
                    let c = chars[i];
                    if c == '\\' {
                        code.push(' ');
                        i += 1;
                        if i < chars.len() {
                            code.push(' ');
                            i += 1;
                        }
                        continue;
                    }
                    if c == quote {
                        code.push(' ');
                        i += 1;
                        break;
                    }
                    code.push(' ');
                    i += 1;
                }
                continue;
            }
            code.push(ch);
            i += 1;
        }
        out.push(SanitizedLine {
            number: index + 1,
            raw,
            code,
        });
    }
    out
}

/// Detects uppercase debt markers (TODO / FIXME / HACK / XXX) as standalone tokens.
pub(crate) fn detect_todo_marker(line: &str) -> Option<&'static str> {
    for marker in ["TODO", "FIXME", "HACK", "XXX"] {
        let mut search = 0usize;
        while let Some(relative) = line[search..].find(marker) {
            let index = search + relative;
            let before_ok = index == 0
                || !line[..index]
                    .chars()
                    .next_back()
                    .map_or(false, |ch| ch.is_alphanumeric() || ch == '_');
            let after_index = index + marker.len();
            let after_ok = after_index >= line.len()
                || !line[after_index..]
                    .chars()
                    .next()
                    .map_or(false, |ch| ch.is_alphanumeric() || ch == '_');
            if before_ok && after_ok {
                return Some(marker);
            }
            search = index + 1;
            if search >= line.len() {
                break;
            }
        }
    }
    None
}

pub(crate) fn truncate_chars(text: &str, max_chars: usize) -> String {
    if max_chars == 0 {
        return String::new();
    }
    if text.chars().count() <= max_chars {
        return text.to_owned();
    }
    if max_chars <= 3 {
        return text.chars().take(max_chars).collect();
    }
    let mut out: String = text.chars().take(max_chars - 3).collect();
    out.push_str("...");
    out
}

/// Returns a secret-scrubbed, truncated single-line snippet safe for reports.
pub(crate) fn scrub_snippet(line: &str, max_chars: usize) -> String {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let scrubbed = ocode_zdr::scrub_secrets(trimmed).text;
    truncate_chars(&scrubbed, max_chars)
}
