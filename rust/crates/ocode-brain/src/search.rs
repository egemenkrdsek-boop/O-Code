// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Native BM25 search, snippet extraction and context-pack generation.

use crate::graph::{fold_query_tag, tag_tokens, BrainIndex};
use crate::parser::Note;
use crate::{count_occurrences, fold_text, tokenize_text, truncate_chars};
use ocode_json::JsonValue;

const BM25_K1: f64 = 1.5;
const BM25_B: f64 = 0.75;
const SNIPPET_MAX_CHARS: usize = 180;

/// A single BM25 search result.
#[derive(Debug, Clone)]
pub struct BrainSearchHit {
    pub path: String,
    pub title: String,
    pub score: f64,
    pub snippet: String,
    pub line: usize,
    pub matched_terms: Vec<String>,
    pub tags: Vec<String>,
    pub backlinks: usize,
}

impl BrainSearchHit {
    pub fn to_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("path", JsonValue::str(self.path.clone())),
            ("title", JsonValue::str(self.title.clone())),
            ("score", JsonValue::Number((self.score * 10_000.0).round() / 10_000.0)),
            ("snippet", JsonValue::str(self.snippet.clone())),
            ("line", JsonValue::int(self.line as i64)),
            (
                "matchedTerms",
                JsonValue::array(self.matched_terms.iter().map(|term| JsonValue::str(term.clone()))),
            ),
            (
                "tags",
                JsonValue::array(self.tags.iter().map(|tag| JsonValue::str(tag.clone()))),
            ),
            ("backlinks", JsonValue::int(self.backlinks as i64)),
        ])
    }
}

fn tag_matches(note_tag: &str, query_tag: &str) -> bool {
    let folded = fold_text(note_tag);
    folded == query_tag || folded.starts_with(&format!("{query_tag}/"))
}

impl BrainIndex {
    /// Runs a BM25 search with title/tag boosts and optional `#tag` filters.
    pub fn search(&self, query: &str, limit: usize) -> Vec<BrainSearchHit> {
        let limit = if limit == 0 { 10 } else { limit.min(100) };
        let mut tag_filters: Vec<String> = Vec::new();
        let mut text_parts: Vec<&str> = Vec::new();
        for part in query.split_whitespace() {
            if let Some(tag) = part.strip_prefix('#') {
                let normalized = fold_query_tag(tag);
                if !normalized.is_empty() && !tag_filters.contains(&normalized) {
                    tag_filters.push(normalized);
                }
            } else {
                text_parts.push(part);
            }
        }
        let mut query_terms: Vec<String> = Vec::new();
        for term in tokenize_text(&text_parts.join(" ")) {
            if !query_terms.contains(&term) {
                query_terms.push(term);
            }
        }
        if query_terms.is_empty() && tag_filters.is_empty() {
            return Vec::new();
        }

        let total_docs = self.notes.len() as f64;
        let avg_doc_len = if self.avg_doc_len > 0.0 {
            self.avg_doc_len
        } else {
            1.0
        };
        let tag_only = query_terms.is_empty();

        let mut hits = Vec::new();
        for (index, note) in self.notes.iter().enumerate() {
            if !tag_filters.is_empty()
                && !tag_filters
                    .iter()
                    .all(|filter| note.tags.iter().any(|tag| tag_matches(tag, filter)))
            {
                continue;
            }
            let doc_len = (note.tokens.len() + note.title_tokens.len()) as f64;
            let mut score = 0.0f64;
            let mut matched_terms: Vec<String> = Vec::new();
            if tag_only {
                score = 1.0 + 0.25 * self.backlinks[index].len() as f64;
                matched_terms = tag_filters.iter().map(|tag| format!("#{tag}")).collect();
            } else {
                for term in &query_terms {
                    let body_tf = count_occurrences(&note.tokens, term) as f64;
                    let title_tf = count_occurrences(&note.title_tokens, term) as f64;
                    let tag_tf = note
                        .tags
                        .iter()
                        .filter(|tag| tag_tokens(tag).iter().any(|token| token == term))
                        .count() as f64;
                    let effective_tf = body_tf + 2.0 * title_tf + tag_tf;
                    if effective_tf <= 0.0 {
                        continue;
                    }
                    let doc_freq = *self.document_freq.get(term).unwrap_or(&0) as f64;
                    let idf = (1.0 + (total_docs - doc_freq + 0.5) / (doc_freq + 0.5)).ln();
                    let denominator =
                        effective_tf + BM25_K1 * (1.0 - BM25_B + BM25_B * doc_len / avg_doc_len);
                    score += idf * (effective_tf * (BM25_K1 + 1.0)) / denominator.max(1e-9);
                    matched_terms.push(term.clone());
                }
            }
            if score <= 0.0 {
                continue;
            }
            let (snippet, line) = build_snippet(note, &query_terms, &tag_filters);
            hits.push(BrainSearchHit {
                path: note.path.clone(),
                title: note.title.clone(),
                score,
                snippet,
                line,
                matched_terms,
                tags: note.tags.clone(),
                backlinks: self.backlinks[index].len(),
            });
        }
        hits.sort_by(|left, right| {
            right
                .score
                .total_cmp(&left.score)
                .then_with(|| left.path.cmp(&right.path))
        });
        hits.truncate(limit);
        hits
    }

    /// Generates a Markdown context pack for a query within a character budget.
    pub fn context_pack(&self, query: &str, budget_chars: usize, limit: usize) -> String {
        let budget = if budget_chars == 0 { 4000 } else { budget_chars };
        let hits = self.search(query, if limit == 0 { 5 } else { limit });
        let mut out = String::new();
        out.push_str("# O Code Second Brain Context Pack\n");
        out.push_str(&format!("Query: {}\n", query.trim()));
        out.push_str(&format!(
            "Notes indexed: {} | Matches: {}\n\n",
            self.notes.len(),
            hits.len()
        ));
        if hits.is_empty() {
            out.push_str("No matching notes found.\n");
            return truncate_to_budget(&out, budget);
        }

        for (rank, hit) in hits.iter().enumerate() {
            let mut section = String::new();
            section.push_str(&format!("## {}. {} (`{}`)\n", rank + 1, hit.title, hit.path));
            section.push_str(&format!(
                "Score: {:.3} | Backlinks: {}\n",
                hit.score, hit.backlinks
            ));
            if !hit.tags.is_empty() {
                let tags: Vec<String> = hit.tags.iter().map(|tag| format!("#{tag}")).collect();
                section.push_str(&format!("Tags: {}\n", tags.join(" ")));
            }
            if !hit.matched_terms.is_empty() {
                section.push_str(&format!("Matched: {}\n", hit.matched_terms.join(", ")));
            }
            if !hit.snippet.is_empty() {
                section.push_str(&format!("> {}\n", hit.snippet));
            }
            if let Some(&note_index) = self.by_path.get(&hit.path) {
                let backlinks: Vec<String> = self.backlinks[note_index]
                    .iter()
                    .filter_map(|&source| self.notes.get(source))
                    .map(|source| format!("- {} (`{}`)", source.title, source.path))
                    .collect();
                if !backlinks.is_empty() {
                    section.push_str("### Backlinks\n");
                    for item in backlinks {
                        section.push_str(&item);
                        section.push('\n');
                    }
                }
                let outgoing: Vec<String> = self.resolved_out[note_index]
                    .iter()
                    .filter_map(|&target| self.notes.get(target))
                    .map(|target| format!("- {} (`{}`)", target.title, target.path))
                    .collect();
                if !outgoing.is_empty() {
                    section.push_str("### Outgoing Links\n");
                    for item in outgoing {
                        section.push_str(&item);
                        section.push('\n');
                    }
                }
            }
            section.push('\n');
            if out.len() + section.len() > budget {
                break;
            }
            out.push_str(&section);
        }
        truncate_to_budget(&out, budget)
    }

    /// Serializes search results (and optional context pack) to JSON.
    pub fn search_json(
        &self,
        query: &str,
        limit: usize,
        include_context_pack: bool,
        budget_chars: usize,
    ) -> JsonValue {
        let hits = self.search(query, limit);
        let mut entries: Vec<(String, JsonValue)> = vec![
            ("query".to_owned(), JsonValue::str(query.to_owned())),
            ("totalNotes".to_owned(), JsonValue::int(self.notes.len() as i64)),
            (
                "hits".to_owned(),
                JsonValue::Array(hits.iter().map(BrainSearchHit::to_json).collect()),
            ),
        ];
        if include_context_pack {
            entries.push((
                "contextPack".to_owned(),
                JsonValue::str(self.context_pack(query, budget_chars, limit)),
            ));
        }
        JsonValue::Object(entries)
    }
}

fn build_snippet(note: &Note, query_terms: &[String], tag_filters: &[String]) -> (String, usize) {
    let mut first_non_empty: Option<(String, usize)> = None;
    for (line_index, raw_line) in note.body.split('\n').enumerate() {
        let line_no = note.body_start_line + 1 + line_index;
        let line = raw_line.trim_end_matches('\r');
        let trimmed = line.trim();
        if first_non_empty.is_none() && !trimmed.is_empty() {
            first_non_empty = Some((truncate_chars(trimmed, SNIPPET_MAX_CHARS), line_no));
        }
        if trimmed.is_empty() {
            continue;
        }
        let folded_line = fold_text(line);
        let term_match = query_terms
            .iter()
            .any(|term| !term.is_empty() && folded_line.contains(term.as_str()));
        let tag_match = tag_filters.iter().any(|tag| {
            folded_line.contains(&format!("#{tag}")) || folded_line.contains(tag.as_str())
        });
        let hash_tag_match = !tag_filters.is_empty() && tag_filters.iter().any(|tag| {
            let needle = format!("#{tag}");
            folded_line.contains(&needle)
        });
        if term_match || tag_match || hash_tag_match {
            return (truncate_chars(trimmed, SNIPPET_MAX_CHARS), line_no);
        }
    }
    first_non_empty.unwrap_or_else(|| (String::new(), note.body_start_line + 1))
}

fn truncate_to_budget(text: &str, budget_chars: usize) -> String {
    if text.len() <= budget_chars {
        return text.to_owned();
    }
    let mut out = String::new();
    for ch in text.chars() {
        if out.len() + ch.len_utf8() > budget_chars {
            break;
        }
        out.push(ch);
    }
    out
}
