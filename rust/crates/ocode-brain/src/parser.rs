// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Markdown note parser: frontmatter, headings, `[[wikilinks]]` and `#tags`.

use crate::{fold_text, tokenize_text};
use std::collections::HashSet;

/// A parsed `[[wikilink]]` reference.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WikiLink {
    /// Folded, lowercase target without `.md` extension or `#heading` suffix.
    pub target: String,
    /// Display text (alias after `|`, or the original target).
    pub display: String,
    /// 1-based line number in the source file.
    pub line: usize,
}

/// A parsed Second Brain Markdown note.
#[derive(Debug, Clone)]
pub struct Note {
    pub path: String,
    pub title: String,
    pub frontmatter: Vec<(String, String)>,
    pub tags: Vec<String>,
    pub aliases: Vec<String>,
    pub links: Vec<WikiLink>,
    pub headings: Vec<String>,
    pub body: String,
    /// Number of frontmatter lines; first body line is `body_start_line + 1`.
    pub body_start_line: usize,
    pub word_count: usize,
    pub tokens: Vec<String>,
    pub title_tokens: Vec<String>,
}

impl Note {
    pub fn frontmatter_value(&self, key: &str) -> Option<&str> {
        self.frontmatter
            .iter()
            .find(|(entry_key, _)| entry_key == key)
            .map(|(_, value)| value.as_str())
    }
}

pub(crate) fn normalize_link_target(raw: &str) -> String {
    let trimmed = raw.trim().trim_start_matches("./").replace('\\', "/");
    let lower = trimmed.to_lowercase();
    let without_ext = lower
        .strip_suffix(".markdown")
        .or_else(|| lower.strip_suffix(".mdx"))
        .or_else(|| lower.strip_suffix(".txt"))
        .or_else(|| lower.strip_suffix(".md"))
        .unwrap_or(&lower);
    fold_text(without_ext.trim())
}

fn strip_quotes(value: &str) -> &str {
    let trimmed = value.trim();
    if trimmed.len() >= 2 {
        let bytes = trimmed.as_bytes();
        if (bytes[0] == b'"' && bytes[trimmed.len() - 1] == b'"')
            || (bytes[0] == b'\'' && bytes[trimmed.len() - 1] == b'\'')
        {
            return &trimmed[1..trimmed.len() - 1];
        }
    }
    trimmed
}

fn split_frontmatter(content: &str) -> (Vec<(String, String)>, &str, usize) {
    let normalized = content.strip_prefix('\u{feff}').unwrap_or(content);
    let mut lines = normalized.split_inclusive('\n');
    let Some(first) = lines.next() else {
        return (Vec::new(), normalized, 0);
    };
    if first.trim_end_matches(['\r', '\n']).trim() != "---" {
        return (Vec::new(), normalized, 0);
    }
    let first_len = first.len();
    let rest = &normalized[first_len..];
    let mut pairs = Vec::new();
    let mut consumed_lines = first.matches('\n').count().max(1);
    let mut offset = first_len;
    for line in rest.split_inclusive('\n') {
        let trimmed_line = line.trim_end_matches(['\r', '\n']);
        if trimmed_line.trim() == "---" || trimmed_line.trim() == "..." {
            offset += line.len();
            consumed_lines += 1;
            return (pairs, &normalized[offset..], consumed_lines);
        }
        if let Some((key, value)) = trimmed_line.split_once(':') {
            let key = key.trim().to_ascii_lowercase();
            let value = strip_quotes(value.trim());
            if !key.is_empty() {
                pairs.push((key, value.to_owned()));
            }
        }
        offset += line.len();
        consumed_lines += 1;
    }
    (Vec::new(), normalized, 0)
}

fn parse_list(value: &str) -> Vec<String> {
    let trimmed = value.trim();
    let inner = trimmed
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
        .unwrap_or(trimmed);
    inner
        .split(',')
        .map(|part| strip_quotes(part.trim()).trim().to_owned())
        .filter(|part| !part.is_empty())
        .collect()
}

fn dedupe_tags(tags: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in tags {
        let cleaned = raw.trim().trim_start_matches('#').trim().to_lowercase();
        if !cleaned.is_empty() && seen.insert(cleaned.clone()) {
            out.push(cleaned);
        }
    }
    out
}

fn parse_heading(trimmed_line: &str) -> Option<(usize, &str)> {
    let hashes = trimmed_line.chars().take_while(|&ch| ch == '#').count();
    if hashes == 0 || hashes > 6 {
        return None;
    }
    let rest = &trimmed_line[hashes..];
    let first = rest.chars().next()?;
    if first != ' ' && first != '\t' {
        return None;
    }
    let text = rest.trim();
    if text.is_empty() {
        None
    } else {
        Some((hashes, text))
    }
}

fn extract_links_and_tags(line: &str, line_no: usize, links: &mut Vec<WikiLink>, tags: &mut Vec<String>) {
    let chars: Vec<char> = line.chars().collect();
    let mut i = 0usize;
    let mut in_inline_code = false;
    while i < chars.len() {
        let ch = chars[i];
        if ch == '`' {
            in_inline_code = !in_inline_code;
            i += 1;
            continue;
        }
        if in_inline_code {
            i += 1;
            continue;
        }
        if ch == '[' && chars.get(i + 1) == Some(&'[') {
            let mut j = i + 2;
            let mut close = None;
            while j + 1 < chars.len() {
                if chars[j] == ']' && chars[j + 1] == ']' {
                    close = Some(j);
                    break;
                }
                j += 1;
            }
            if let Some(close_index) = close {
                let inner: String = chars[i + 2..close_index].iter().collect();
                let (target_part, display_part) = match inner.split_once('|') {
                    Some((target, display)) => (target, display.trim()),
                    None => (inner.as_str(), inner.trim()),
                };
                let target_before_heading = target_part.split('#').next().unwrap_or("").trim();
                let target = normalize_link_target(target_before_heading);
                if !target.is_empty() {
                    links.push(WikiLink {
                        target,
                        display: display_part.to_owned(),
                        line: line_no,
                    });
                }
                i = close_index + 2;
                continue;
            }
        }
        if ch == '#' {
            let prev_ok = if i == 0 {
                true
            } else {
                let prev = chars[i - 1];
                prev.is_whitespace()
                    || matches!(prev, '(' | '[' | '{' | ',' | '.' | ';' | ':' | '"' | '\'')
            };
            if prev_ok {
                let mut j = i + 1;
                while j < chars.len() {
                    let candidate = chars[j];
                    if candidate.is_alphanumeric() || matches!(candidate, '_' | '-' | '/') {
                        j += 1;
                    } else {
                        break;
                    }
                }
                let raw_tag: String = chars[i + 1..j].iter().collect();
                let trimmed = raw_tag.trim_matches(|c| c == '-' || c == '/').to_lowercase();
                if !trimmed.is_empty() && trimmed.chars().any(|c| c.is_alphabetic()) {
                    tags.push(trimmed);
                }
                if j > i + 1 {
                    i = j;
                    continue;
                }
            }
        }
        i += 1;
    }
}

fn fallback_title(relative_path: &str) -> String {
    let file_name = relative_path.rsplit('/').next().unwrap_or(relative_path);
    let stem = match file_name.rfind('.') {
        Some(index) if index > 0 => &file_name[..index],
        _ => file_name,
    };
    if stem.trim().is_empty() {
        relative_path.to_owned()
    } else {
        stem.to_owned()
    }
}

/// Parses a Markdown note from its relative path and raw content.
pub fn parse_note(relative_path: &str, content: &str) -> Note {
    let normalized_path = relative_path.replace('\\', "/");
    let (frontmatter, body, body_start_line) = split_frontmatter(content);

    let mut frontmatter_tags = Vec::new();
    let mut aliases = Vec::new();
    for (key, value) in &frontmatter {
        match key.as_str() {
            "tags" | "tag" => frontmatter_tags.extend(parse_list(value)),
            "aliases" | "alias" => aliases.extend(parse_list(value)),
            _ => {}
        }
    }

    let mut links = Vec::new();
    let mut tags = frontmatter_tags;
    let mut headings = Vec::new();
    let mut in_fence = false;
    for (line_index, raw_line) in body.split('\n').enumerate() {
        let line_no = body_start_line + 1 + line_index;
        let line = raw_line.trim_end_matches('\r');
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence {
            continue;
        }
        if let Some((_, heading)) = parse_heading(trimmed) {
            headings.push(heading.to_owned());
        }
        extract_links_and_tags(line, line_no, &mut links, &mut tags);
    }
    let tags = dedupe_tags(tags);

    let title = frontmatter
        .iter()
        .find(|(key, value)| key == "title" && !value.trim().is_empty())
        .map(|(_, value)| value.trim().to_owned())
        .or_else(|| headings.first().cloned())
        .unwrap_or_else(|| fallback_title(&normalized_path));

    let title_tokens = tokenize_text(&title);
    let mut tokens = tokenize_text(&body);
    for tag in &tags {
        tokens.extend(tokenize_text(tag));
    }
    let word_count = body.split_whitespace().count();

    Note {
        path: normalized_path,
        title,
        frontmatter,
        tags,
        aliases,
        links,
        headings,
        body: body.to_owned(),
        body_start_line,
        word_count,
        tokens,
        title_tokens,
    }
}
