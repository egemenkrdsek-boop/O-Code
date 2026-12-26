// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! O Code brand normalization that replaces VS Code brand strings with "O Code"
//! while preserving URLs, file paths, extension identifiers and CSS variables.

#[derive(Clone, Copy, PartialEq, Eq)]
enum BrandKind {
    VisualStudioCode,
    VsCode,
    VSCode,
    CodeOss,
}

pub(crate) fn normalize_ocode_brand(text: &str) -> String {
    if text.is_empty() {
        return String::new();
    }
    let lower = text.to_ascii_lowercase();
    if !(lower.contains("visual") || lower.contains("vscode") || lower.contains("code")) {
        return text.to_owned();
    }
    let mut result = text.to_owned();
    for kind in [
        BrandKind::VisualStudioCode,
        BrandKind::VsCode,
        BrandKind::VSCode,
        BrandKind::CodeOss,
    ] {
        result = replace_brand(&result, kind, "O Code");
    }
    result
}

fn replace_brand(text: &str, kind: BrandKind, replacement: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut last = 0usize;
    let mut index = 0usize;
    while index < text.len() {
        let ch = text[index..].chars().next().unwrap_or('\0');
        if ch.is_ascii() && word_start_ok(text, index) {
            if let Some(end) = match_brand(text, index, kind) {
                if is_protected_brand_match(text, index, end) {
                    index = end;
                    continue;
                }
                out.push_str(&text[last..index]);
                out.push_str(replacement);
                last = end;
                index = end;
                continue;
            }
        }
        index += ch.len_utf8().max(1);
    }
    if last == 0 {
        return text.to_owned();
    }
    out.push_str(&text[last..]);
    out
}

fn word_start_ok(text: &str, index: usize) -> bool {
    match text[..index].chars().next_back() {
        Some(prev) => !(prev.is_ascii_alphanumeric() || prev == '_'),
        None => true,
    }
}

fn is_word_boundary_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_'
}

fn end_boundary_ok(text: &str, end: usize) -> bool {
    match text[end..].chars().next() {
        Some(next) => !is_word_boundary_char(next),
        None => true,
    }
}

fn match_ci(text: &str, pos: usize, needle: &str) -> Option<usize> {
    let end = pos.checked_add(needle.len())?;
    if end > text.len() {
        return None;
    }
    if text.as_bytes()[pos..end].eq_ignore_ascii_case(needle.as_bytes()) {
        Some(end)
    } else {
        None
    }
}

fn skip_ws_plus(text: &str, mut pos: usize) -> Option<usize> {
    let start = pos;
    while let Some(ch) = text[pos..].chars().next() {
        if ch.is_whitespace() {
            pos += ch.len_utf8();
        } else {
            break;
        }
    }
    if pos > start {
        Some(pos)
    } else {
        None
    }
}

fn skip_ws_star(text: &str, mut pos: usize) -> usize {
    while let Some(ch) = text[pos..].chars().next() {
        if ch.is_whitespace() {
            pos += ch.len_utf8();
        } else {
            break;
        }
    }
    pos
}

fn is_dash(ch: char) -> bool {
    matches!(ch, '-' | '\u{2013}' | '\u{2014}')
}

fn match_suffix_modifier(text: &str, pos: usize) -> Option<usize> {
    // Order matters: longer forms first (e.g. "Insiders" before "Insider").
    for modifier in ["Insiders", "Insider", "Exploration", "Desktop", "OSS"] {
        if let Some(end) = match_ci(text, pos, modifier) {
            return Some(end);
        }
    }
    None
}

fn match_optional_suffix(text: &str, pos: usize, allow_exploration: bool) -> usize {
    // Dash-separated suffix: \s*[-–—]\s*(Insiders?|Exploration|Desktop|OSS)
    let ws_before_dash = skip_ws_star(text, pos);
    if let Some(dash_ch) = text[ws_before_dash..].chars().next() {
        if is_dash(dash_ch) {
            let after_dash = skip_ws_star(text, ws_before_dash + dash_ch.len_utf8());
            if let Some(end) = match_suffix_modifier(text, after_dash) {
                if allow_exploration || !match_ci(text, after_dash, "Exploration").map_or(false, |e| e == end) {
                    if end_boundary_ok(text, end) {
                        return end;
                    }
                }
            }
        }
    }
    // Whitespace-separated suffix: \s+(Insiders?|Desktop)
    if let Some(after_ws) = skip_ws_plus(text, pos) {
        for modifier in ["Insiders", "Insider", "Desktop"] {
            if let Some(end) = match_ci(text, after_ws, modifier) {
                if end_boundary_ok(text, end) {
                    return end;
                }
            }
        }
    }
    pos
}

fn match_brand(text: &str, index: usize, kind: BrandKind) -> Option<usize> {
    match kind {
        BrandKind::VSCode => {
            let end = match_ci(text, index, "VSCode")?;
            if text[index..].starts_with("VSCode") && end_boundary_ok(text, end) {
                Some(end)
            } else {
                None
            }
        }
        BrandKind::VisualStudioCode => {
            let after_visual = match_ci(text, index, "Visual")?;
            let after_ws1 = skip_ws_plus(text, after_visual)?;
            let after_studio = match_ci(text, after_ws1, "Studio")?;
            let after_ws2 = skip_ws_plus(text, after_studio)?;
            let after_code = match_ci(text, after_ws2, "Code")?;
            let end = match_optional_suffix(text, after_code, true);
            if end_boundary_ok(text, end) {
                Some(end)
            } else {
                None
            }
        }
        BrandKind::VsCode => {
            let after_vs = match_ci(text, index, "VS")?;
            let after_ws = skip_ws_plus(text, after_vs)?;
            let after_code = match_ci(text, after_ws, "Code")?;
            let end = match_optional_suffix(text, after_code, true);
            if end_boundary_ok(text, end) {
                Some(end)
            } else {
                None
            }
        }
        BrandKind::CodeOss => {
            let after_code = match_ci(text, index, "Code")?;
            // Try "Code - OSS" then "Code OSS".
            let mut after_oss = None;
            let after_ws = skip_ws_plus(text, after_code);
            if let Some(ws_pos) = after_ws {
                if let Some(dash_ch) = text[ws_pos..].chars().next() {
                    if is_dash(dash_ch) {
                        if let Some(after_dash_ws) = skip_ws_plus(text, ws_pos + dash_ch.len_utf8()) {
                            if let Some(end) = match_ci(text, after_dash_ws, "OSS") {
                                after_oss = Some(end);
                            }
                        }
                    }
                }
                if after_oss.is_none() {
                    if let Some(end) = match_ci(text, ws_pos, "OSS") {
                        after_oss = Some(end);
                    }
                }
            }
            let mut end = after_oss?;
            // Optional "\s+Dev".
            if let Some(after_dev_ws) = skip_ws_plus(text, end) {
                if let Some(after_dev) = match_ci(text, after_dev_ws, "Dev") {
                    if end_boundary_ok(text, after_dev) {
                        end = after_dev;
                    }
                }
            }
            if end_boundary_ok(text, end) {
                Some(end)
            } else {
                None
            }
        }
    }
}

fn has_known_scheme_prefix(url_token: &str) -> bool {
    let Some((scheme, rest)) = url_token.split_once(':') else {
        return false;
    };
    if !["mailto", "command", "vscode", "file", "data"]
        .iter()
        .any(|candidate| scheme.eq_ignore_ascii_case(candidate))
    {
        return false;
    }
    rest.chars().next().map_or(false, |ch| !ch.is_whitespace())
}

fn has_windows_or_relative_path(clause: &str) -> bool {
    for (index, ch) in clause.char_indices() {
        let at_boundary = if index == 0 {
            true
        } else {
            clause[..index]
                .chars()
                .next_back()
                .map_or(false, |prev| prev.is_whitespace())
        };
        if !at_boundary {
            continue;
        }
        let rest = &clause[index..];
        let bytes = rest.as_bytes();
        if bytes.len() >= 3
            && bytes[0].is_ascii_alphabetic()
            && bytes[1] == b':'
            && (bytes[2] == b'\\' || bytes[2] == b'/')
        {
            return true;
        }
        if rest.starts_with("./") || rest.starts_with(".\\")
            || rest.starts_with("../") || rest.starts_with("..\\")
            || rest.starts_with("~/") || rest.starts_with("~\\")
            || rest.starts_with("\\\\")
        {
            return true;
        }
        let _ = ch;
    }
    false
}

fn ends_with_unix_path(clause: &str) -> bool {
    let trimmed = clause.trim_end();
    if trimmed.is_empty() {
        return false;
    }
    let token = match trimmed.rfind(char::is_whitespace) {
        Some(index) => &trimmed[index..].trim_start(),
        None => trimmed,
    };
    let Some(rest) = token.strip_prefix('/') else {
        return false;
    };
    let parts: Vec<&str> = rest.split('/').collect();
    if parts.len() < 2 {
        return false;
    }
    for (index, part) in parts.iter().enumerate() {
        let is_last = index + 1 == parts.len();
        if !is_last && part.is_empty() {
            return false;
        }
        if !part
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '~' | '@' | '-'))
        {
            return false;
        }
    }
    true
}

fn is_protected_brand_match(text: &str, start: usize, end: usize) -> bool {
    let before = &text[..start];
    let after = &text[end..];

    // Inside a URL or URI scheme based on the immediately preceding token.
    let last_space = before.rfind(|ch: char| matches!(ch, ' ' | '\t' | '\n'));
    let url_token = match last_space {
        Some(index) => &before[index + 1..],
        None => before,
    };
    if url_token.contains("://") || has_known_scheme_prefix(url_token) {
        return true;
    }

    // Inside a file path.
    let last_delim = before.rfind(|ch: char| matches!(ch, '\n' | '"' | '\'' | '`' | '(' | '[' | '<'));
    let clause = match last_delim {
        Some(index) => &before[index + 1..],
        None => before,
    };
    if has_windows_or_relative_path(clause) || ends_with_unix_path(clause) {
        return true;
    }
    if before.ends_with('/') || before.ends_with('\\') {
        return true;
    }
    if after.starts_with('/') || after.starts_with('\\') {
        return true;
    }

    // File extension immediately after the brand name (e.g. "Visual Studio Code.app").
    if let Some(rest) = after.strip_prefix('.') {
        if rest.chars().next().map_or(false, |ch| ch.is_ascii_alphanumeric()) {
            return true;
        }
    }
    if after.starts_with("://") {
        return true;
    }

    // Identifier / extension-id context.
    if let Some(prev) = before.chars().next_back() {
        if prev.is_ascii_alphanumeric()
            || matches!(prev, '_' | '$' | '.' | '/' | '\\' | '@' | ':' | '-')
        {
            return true;
        }
    }
    if let Some(next) = after.chars().next() {
        if next.is_ascii_alphanumeric() || matches!(next, '_' | '$' | '/' | '\\') {
            return true;
        }
    }
    false
}
