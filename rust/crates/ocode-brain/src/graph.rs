// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Knowledge graph builder: bidirectional backlinks, tag index, orphans and hubs.

use crate::parser::Note;
use crate::{fold_text, tokenize_text};
use ocode_json::JsonValue;
use std::collections::{BTreeMap, HashMap, HashSet};

/// A wikilink whose target did not match any note.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnresolvedLink {
    pub source: String,
    pub target: String,
    pub line: usize,
}

/// Indexed Second Brain knowledge graph with BM25 search support.
#[derive(Debug, Clone)]
pub struct BrainIndex {
    pub root: Option<String>,
    pub notes: Vec<Note>,
    pub by_path: HashMap<String, usize>,
    /// Link resolution map: folded stem, relative path without extension, and aliases.
    pub by_key: HashMap<String, usize>,
    pub tag_index: BTreeMap<String, Vec<usize>>,
    /// Per-note list of source note indices that link to this note.
    pub backlinks: Vec<Vec<usize>>,
    /// Per-note list of resolved outgoing target note indices (excluding self-links).
    pub resolved_out: Vec<Vec<usize>>,
    pub unresolved_links: Vec<UnresolvedLink>,
    pub document_freq: HashMap<String, usize>,
    pub total_doc_len: usize,
    pub avg_doc_len: f64,
}

fn strip_note_extension(lower_path: &str) -> &str {
    lower_path
        .strip_suffix(".markdown")
        .or_else(|| lower_path.strip_suffix(".mdx"))
        .or_else(|| lower_path.strip_suffix(".txt"))
        .or_else(|| lower_path.strip_suffix(".md"))
        .unwrap_or(lower_path)
}

fn stem_of(lower_path: &str) -> &str {
    let file_name = lower_path.rsplit('/').next().unwrap_or(lower_path);
    strip_note_extension(file_name)
}

impl BrainIndex {
    /// Builds the backlink graph, tag index and BM25 statistics from parsed notes.
    pub fn from_notes(mut notes: Vec<Note>) -> Self {
        notes.sort_by(|left, right| left.path.cmp(&right.path));
        notes.dedup_by(|left, right| left.path == right.path);
        let count = notes.len();

        let mut by_path = HashMap::with_capacity(count);
        let mut by_key = HashMap::with_capacity(count);
        let mut tag_index: BTreeMap<String, Vec<usize>> = BTreeMap::new();
        for (index, note) in notes.iter().enumerate() {
            by_path.insert(note.path.clone(), index);
            let lower_path = note.path.to_lowercase();
            let full_key = fold_text(strip_note_extension(&lower_path));
            if !full_key.is_empty() {
                by_key.entry(full_key).or_insert(index);
            }
            let stem_key = fold_text(stem_of(&lower_path));
            if !stem_key.is_empty() {
                by_key.entry(stem_key).or_insert(index);
            }
            for alias in &note.aliases {
                let alias_key = fold_text(&alias.trim().to_lowercase());
                if !alias_key.is_empty() {
                    by_key.entry(alias_key).or_insert(index);
                }
            }
            for tag in &note.tags {
                tag_index.entry(tag.clone()).or_default().push(index);
            }
        }

        let mut backlinks: Vec<Vec<usize>> = vec![Vec::new(); count];
        let mut resolved_out: Vec<Vec<usize>> = vec![Vec::new(); count];
        let mut unresolved_links = Vec::new();
        for (source_index, note) in notes.iter().enumerate() {
            for link in &note.links {
                match by_key.get(&link.target) {
                    Some(&target_index) if target_index == source_index => {
                        // Self-links are valid references but do not create backlinks.
                    }
                    Some(&target_index) => {
                        resolved_out[source_index].push(target_index);
                        backlinks[target_index].push(source_index);
                    }
                    None => unresolved_links.push(UnresolvedLink {
                        source: note.path.clone(),
                        target: link.target.clone(),
                        line: link.line,
                    }),
                }
            }
            resolved_out[source_index].sort_unstable();
            resolved_out[source_index].dedup();
        }
        for list in &mut backlinks {
            list.sort_unstable();
            list.dedup();
        }

        let mut document_freq: HashMap<String, usize> = HashMap::new();
        let mut total_doc_len = 0usize;
        for note in &notes {
            total_doc_len += note.tokens.len() + note.title_tokens.len();
            let mut unique_terms: HashSet<&str> = HashSet::new();
            for token in &note.tokens {
                unique_terms.insert(token.as_str());
            }
            for token in &note.title_tokens {
                unique_terms.insert(token.as_str());
            }
            for term in unique_terms {
                *document_freq.entry(term.to_owned()).or_insert(0) += 1;
            }
        }
        let avg_doc_len = if count == 0 {
            0.0
        } else {
            total_doc_len as f64 / count as f64
        };

        Self {
            root: None,
            notes,
            by_path,
            by_key,
            tag_index,
            backlinks,
            resolved_out,
            unresolved_links,
            document_freq,
            total_doc_len,
            avg_doc_len,
        }
    }

    /// Returns the number of notes in the index.
    pub fn note_count(&self) -> usize {
        self.notes.len()
    }

    /// Returns the number of resolved outgoing links.
    pub fn link_count(&self) -> usize {
        self.resolved_out.iter().map(Vec::len).sum()
    }

    /// Returns note indices that have neither incoming nor outgoing links.
    pub fn orphan_indices(&self) -> Vec<usize> {
        (0..self.notes.len())
            .filter(|&index| self.backlinks[index].is_empty() && self.resolved_out[index].is_empty())
            .collect()
    }

    /// Returns `(note_index, backlink_count)` pairs sorted by hub weight descending.
    pub fn hub_indices(&self, limit: usize) -> Vec<(usize, usize)> {
        let mut hubs: Vec<(usize, usize)> = self
            .backlinks
            .iter()
            .enumerate()
            .filter(|(_, links)| !links.is_empty())
            .map(|(index, links)| (index, links.len()))
            .collect();
        hubs.sort_by(|left, right| {
            right
                .1
                .cmp(&left.1)
                .then_with(|| self.notes[left.0].path.cmp(&self.notes[right.0].path))
        });
        hubs.truncate(limit);
        hubs
    }

    /// Serializes the complete index summary and knowledge graph to JSON.
    pub fn to_index_json(&self) -> JsonValue {
        let notes_json: Vec<JsonValue> = self
            .notes
            .iter()
            .enumerate()
            .map(|(index, note)| {
                let links = note
                    .links
                    .iter()
                    .map(|link| JsonValue::str(link.target.clone()))
                    .collect::<Vec<_>>();
                let backlinks = self.backlinks[index]
                    .iter()
                    .filter_map(|&source| self.notes.get(source))
                    .map(|source| JsonValue::str(source.path.clone()))
                    .collect::<Vec<_>>();
                JsonValue::object(vec![
                    ("path", JsonValue::str(note.path.clone())),
                    ("title", JsonValue::str(note.title.clone())),
                    (
                        "tags",
                        JsonValue::array(note.tags.iter().map(|tag| JsonValue::str(tag.clone()))),
                    ),
                    (
                        "aliases",
                        JsonValue::array(note.aliases.iter().map(|alias| JsonValue::str(alias.clone()))),
                    ),
                    ("links", JsonValue::Array(links)),
                    ("backlinks", JsonValue::Array(backlinks)),
                    (
                        "headings",
                        JsonValue::array(note.headings.iter().map(|heading| JsonValue::str(heading.clone()))),
                    ),
                    ("wordCount", JsonValue::int(note.word_count as i64)),
                ])
            })
            .collect();

        let unresolved: Vec<JsonValue> = self
            .unresolved_links
            .iter()
            .map(|link| {
                JsonValue::object(vec![
                    ("source", JsonValue::str(link.source.clone())),
                    ("target", JsonValue::str(link.target.clone())),
                    ("line", JsonValue::int(link.line as i64)),
                ])
            })
            .collect();

        let orphans: Vec<JsonValue> = self
            .orphan_indices()
            .into_iter()
            .filter_map(|index| self.notes.get(index))
            .map(|note| JsonValue::str(note.path.clone()))
            .collect();

        let hubs: Vec<JsonValue> = self
            .hub_indices(10)
            .into_iter()
            .filter_map(|(index, count)| self.notes.get(index).map(|note| (note, count)))
            .map(|(note, count)| {
                JsonValue::object(vec![
                    ("path", JsonValue::str(note.path.clone())),
                    ("title", JsonValue::str(note.title.clone())),
                    ("backlinks", JsonValue::int(count as i64)),
                ])
            })
            .collect();

        let mut tag_counts: Vec<(String, usize)> = self
            .tag_index
            .iter()
            .map(|(tag, notes)| (tag.clone(), notes.len()))
            .collect();
        tag_counts.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| left.0.cmp(&right.0)));
        let tags_json: Vec<JsonValue> = tag_counts
            .into_iter()
            .map(|(tag, count)| {
                JsonValue::object(vec![
                    ("tag", JsonValue::str(tag)),
                    ("count", JsonValue::int(count as i64)),
                ])
            })
            .collect();

        let total_words: usize = self.notes.iter().map(|note| note.word_count).sum();
        let mut object_entries: Vec<(String, JsonValue)> = Vec::new();
        if let Some(root) = &self.root {
            object_entries.push(("root".to_owned(), JsonValue::str(root.clone())));
        }
        object_entries.extend(vec![
            ("noteCount".to_owned(), JsonValue::int(self.note_count() as i64)),
            ("totalWords".to_owned(), JsonValue::int(total_words as i64)),
            ("linkCount".to_owned(), JsonValue::int(self.link_count() as i64)),
            (
                "unresolvedCount".to_owned(),
                JsonValue::int(self.unresolved_links.len() as i64),
            ),
            ("tagCount".to_owned(), JsonValue::int(self.tag_index.len() as i64)),
            ("orphanCount".to_owned(), JsonValue::int(orphans.len() as i64)),
            ("tags".to_owned(), JsonValue::Array(tags_json)),
            ("hubs".to_owned(), JsonValue::Array(hubs)),
            ("orphans".to_owned(), JsonValue::Array(orphans)),
            ("unresolvedLinks".to_owned(), JsonValue::Array(unresolved)),
            ("notes".to_owned(), JsonValue::Array(notes_json)),
        ]);
        JsonValue::Object(object_entries)
    }
}

/// Rebinds an index's `root` label (used by directory indexers).
pub(crate) fn fold_query_tag(raw: &str) -> String {
    fold_text(&raw.trim().trim_start_matches('#').trim().to_lowercase())
}

/// Builds BM25 tokens for a tag (used for tag boost scoring).
pub(crate) fn tag_tokens(tag: &str) -> Vec<String> {
    tokenize_text(tag)
}
