#![forbid(unsafe_code)]
// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Native Rust Second Brain engine for O Code.
//!
//! - Parallel workspace Markdown walker (`std::thread::scope`, zero external crates).
//! - YAML-style frontmatter, `[[wikilink]]`, `#tag` and heading parser.
//! - Bidirectional backlink knowledge graph builder with alias and Turkish-aware resolution.
//! - Native BM25 search with title/tag boosts and context-pack generator.

mod graph;
mod parser;
mod search;
mod walker;
#[cfg(test)]
mod tests;

pub use graph::{BrainIndex, UnresolvedLink};
pub use parser::{parse_note, Note, WikiLink};
pub use search::BrainSearchHit;
pub use walker::{default_thread_count, index_directory, index_directory_with_threads};

/// Folds a character for Turkish-aware search: lowercase ASCII + Turkish diacritics.
fn fold_char(ch: char) -> Option<char> {
    match ch {
        'ç' | 'Ç' => Some('c'),
        'ğ' | 'Ğ' => Some('g'),
        'ı' | 'İ' => Some('i'),
        'ö' | 'Ö' => Some('o'),
        'ş' | 'Ş' => Some('s'),
        'ü' | 'Ü' => Some('u'),
        '\u{0307}' => None,
        _ => None,
    }
}

/// Folds text for case/diacritic-insensitive matching while preserving structure.
pub(crate) fn fold_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        if let Some(folded) = fold_char(ch) {
            out.push(folded);
        } else if ch == '\u{0307}' {
            continue;
        } else if ch.is_alphanumeric() {
            out.push(ch.to_lowercase().next().unwrap_or(ch));
        } else {
            out.push(ch.to_ascii_lowercase());
        }
    }
    out
}

/// Tokenizes text for BM25 indexing and querying with Turkish diacritic folding.
pub(crate) fn tokenize_text(text: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    for ch in text.chars() {
        if let Some(folded) = fold_char(ch) {
            current.push(folded);
            continue;
        }
        if ch == '\u{0307}' {
            continue;
        }
        if ch.is_alphanumeric() {
            for lowered in ch.to_lowercase() {
                if lowered != '\u{0307}' && lowered.is_alphanumeric() {
                    current.push(lowered);
                }
            }
        } else if !current.is_empty() {
            if current.chars().count() >= 2 {
                tokens.push(std::mem::take(&mut current));
            } else {
                current.clear();
            }
        }
    }
    if !current.is_empty() && current.chars().count() >= 2 {
        tokens.push(current);
    }
    tokens
}

pub(crate) fn count_occurrences(tokens: &[String], term: &str) -> usize {
    tokens.iter().filter(|token| token.as_str() == term).count()
}

pub(crate) fn truncate_chars(text: &str, max_chars: usize) -> String {
    if max_chars == 0 {
        return String::new();
    }
    let count = text.chars().count();
    if count <= max_chars {
        return text.to_owned();
    }
    if max_chars <= 3 {
        return text.chars().take(max_chars).collect();
    }
    let mut out: String = text.chars().take(max_chars - 3).collect();
    out.push_str("...");
    out
}
