use super::*;
use ocode_json::JsonValue;
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

fn make_temp_dir(label: &str) -> PathBuf {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "ocode-brain-test-{}-{}-{}",
        label,
        std::process::id(),
        unique
    ));
    fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

fn write_note(path: &std::path::Path, content: &str) {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).expect("create parent dir");
    }
    fs::write(path, content).expect("write note");
}

#[test]
fn parses_frontmatter_links_tags_and_headings() {
    let content = "\u{feff}---\ntitle: O Code Architecture\ntags: [Rust, ZDR, \"#Türkçe\"]\naliases: [Arch, mimari]\nowner: O Code Team\n---\n# Overview\nSee [[Second Brain|Brain Engine]] and [[folder/Deep Note#Section]].\nTags: #second/brain #rust-lang #Türkçe and url https://example.com/#fragment\nInline `[[NotALink]]` and `#notatag` should be ignored.\n```rust\n[[CodeLink]] #codetag\n```\n## Details\n";
    let note = parse_note("docs/architecture.md", content);
    assert_eq!(note.title, "O Code Architecture");
    assert_eq!(note.tags, vec!["rust", "zdr", "türkçe", "second/brain", "rust-lang"]);
    assert_eq!(note.aliases, vec!["Arch", "mimari"]);
    assert_eq!(note.headings, vec!["Overview", "Details"]);
    assert_eq!(note.frontmatter_value("owner"), Some("O Code Team"));
    assert_eq!(note.body_start_line, 6);
    assert_eq!(note.links.len(), 2);
    assert_eq!(note.links[0].target, "second brain");
    assert_eq!(note.links[0].display, "Brain Engine");
    assert_eq!(note.links[0].line, 8);
    assert_eq!(note.links[1].target, "folder/deep note");
    assert_eq!(note.links[1].line, 8);

    let h1_title = parse_note("notes/raw.md", "# Heading From Body\nBody text");
    assert_eq!(h1_title.title, "Heading From Body");

    let stem_title = parse_note("notes/My Fallback Note.md", "Body without heading");
    assert_eq!(stem_title.title, "My Fallback Note");
}

#[test]
fn builds_bidirectional_backlink_graph() {
    let notes = vec![
        parse_note(
            "alpha.md",
            "# Alpha\nLinks to [[Beta]] and [[byname]] and [[missing]] and [[Alpha]].",
        ),
        parse_note(
            "folder/beta.md",
            "---\ntitle: Beta Note\naliases: [byname]\ntags: [rust]\n---\n# Beta\nBack to [[alpha]]",
        ),
        parse_note("gamma.md", "# Gamma\nGoes to [[beta]]"),
        parse_note("lonely.md", "# Lonely\nNo links here."),
    ];
    let index = BrainIndex::from_notes(notes);
    assert_eq!(index.note_count(), 4);
    assert_eq!(index.link_count(), 3);
    assert_eq!(index.unresolved_links.len(), 1);
    assert_eq!(index.unresolved_links[0].source, "alpha.md");
    assert_eq!(index.unresolved_links[0].target, "missing");
    assert_eq!(index.unresolved_links[0].line, 2);

    let alpha = index.by_path["alpha.md"];
    let beta = index.by_path["folder/beta.md"];
    let gamma = index.by_path["gamma.md"];
    let lonely = index.by_path["lonely.md"];

    assert_eq!(index.backlinks[alpha], vec![beta]);
    assert_eq!(index.backlinks[beta], vec![alpha, gamma]);
    assert!(index.backlinks[gamma].is_empty());
    assert_eq!(index.resolved_out[alpha], vec![beta]);
    assert_eq!(index.resolved_out[beta], vec![alpha]);
    assert_eq!(index.orphan_indices(), vec![lonely]);
    assert_eq!(index.tag_index["rust"], vec![beta]);
    let hubs = index.hub_indices(5);
    assert_eq!(hubs[0], (beta, 2));
}

#[test]
fn resolves_turkish_and_case_insensitive_links() {
    let notes = vec![
        parse_note("index.md", "# Index\n[[turkce not]] and [[NOTLAR/TÜRKÇE NOT#Başlık|Bkz]]"),
        parse_note("Notlar/Türkçe Not.md", "# Türkçe Not\nİçerik"),
    ];
    let index = BrainIndex::from_notes(notes);
    assert!(index.unresolved_links.is_empty());
    let target = index.by_path["Notlar/Türkçe Not.md"];
    let source = index.by_path["index.md"];
    assert_eq!(index.resolved_out[source], vec![target]);
    assert_eq!(index.backlinks[target], vec![source]);
}

#[test]
fn parallel_directory_walker_skips_ignored_dirs_and_is_deterministic() {
    let dir = make_temp_dir("walk");
    write_note(&dir.join("a.md"), "# A\nFirst note");
    write_note(&dir.join("sub").join("b.md"), "# B\nSecond note about rust");
    write_note(&dir.join("sub").join("nested").join("c.md"), "# C\nThird note");
    write_note(&dir.join("notes.txt"), "Plain text note about memory safety");
    write_note(&dir.join("node_modules").join("x.md"), "# Ignored");
    write_note(&dir.join(".git").join("y.md"), "# Ignored git");
    write_note(&dir.join("target").join("z.md"), "# Ignored target");
    write_note(&dir.join(".hidden").join("h.md"), "# Ignored hidden");
    write_note(&dir.join("image.png"), "not a note");

    let parallel = index_directory_with_threads(&dir, 4).unwrap();
    let sequential = index_directory_with_threads(&dir, 1).unwrap();
    let parallel_paths: Vec<String> = parallel.notes.iter().map(|note| note.path.clone()).collect();
    let sequential_paths: Vec<String> = sequential.notes.iter().map(|note| note.path.clone()).collect();
    assert_eq!(parallel_paths, sequential_paths);
    assert_eq!(
        parallel_paths,
        vec!["a.md", "notes.txt", "sub/b.md", "sub/nested/c.md"]
    );
    assert_eq!(parallel.note_count(), 4);
    assert_eq!(parallel.search("rust", 5)[0].path, "sub/b.md");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn bm25_ranks_terms_with_title_boost_and_idf() {
    let notes = vec![
        parse_note(
            "rust-core.md",
            "---\ntitle: Rust Core Engine\ntags: [rust]\n---\n# Rust Core Engine\nRust zero unsafe rust memory safety.",
        ),
        parse_note("other.md", "# Other\nRust is mentioned once here."),
        parse_note("python.md", "# Python Guide\nPython scripting handbook."),
        parse_note("rare.md", "# Rare\nXylophone quantum telemetry."),
        parse_note("common.md", "# Common\nalpha alpha alpha alpha"),
        parse_note("freq.md", "# Freq\nalpha beta gamma"),
    ];
    let index = BrainIndex::from_notes(notes);
    let rust_hits = index.search("rust", 10);
    assert_eq!(rust_hits.len(), 2);
    assert_eq!(rust_hits[0].path, "rust-core.md");
    assert!(rust_hits[0].score > rust_hits[1].score);
    assert!(rust_hits[0].matched_terms.contains(&"rust".to_owned()));

    let python_hits = index.search("python", 10);
    assert_eq!(python_hits[0].path, "python.md");

    let rare_hits = index.search("xylophone", 10);
    assert_eq!(rare_hits.len(), 1);
    assert_eq!(rare_hits[0].path, "rare.md");

    let alpha_hits = index.search("alpha", 10);
    assert_eq!(alpha_hits[0].path, "common.md");
    assert_eq!(alpha_hits.len(), 2);
    assert!(index.search("", 10).is_empty());
    assert!(index.search("nonexistentterm", 10).is_empty());
}

#[test]
fn bm25_folds_turkish_diacritics() {
    let notes = vec![parse_note(
        "tr.md",
        "---\ntitle: Güvenlik Duvarı\ntags: [güvenlik]\n---\n# Güvenlik Duvarı\nTürkçe güvenlik notları için çok önemli içerik.",
    )];
    let index = BrainIndex::from_notes(notes);
    for query in ["turkce", "guvenlik", "icin", "önemli"] {
        let hits = index.search(query, 5);
        assert_eq!(hits.len(), 1, "expected Turkish-folded hit for {query}");
        assert_eq!(hits[0].path, "tr.md");
    }
    let tag_hits = index.search("#guvenlik", 5);
    assert_eq!(tag_hits.len(), 1);
    assert_eq!(tag_hits[0].path, "tr.md");
}

#[test]
fn search_supports_tag_filters_and_snippets_with_line_numbers() {
    let index = BrainIndex::from_notes(vec![
        parse_note(
            "doc.md",
            "---\ntitle: Doc\ntags: [rust, zdr]\n---\nline one\nline two mentions secret scanning\nline three",
        ),
        parse_note(
            "other.md",
            "---\ntitle: Other\ntags: [docs]\n---\nsecret scanning guide without rust",
        ),
    ]);
    assert_eq!(index.search("#rust", 10).len(), 1);
    assert_eq!(index.search("#rust", 10)[0].path, "doc.md");
    assert_eq!(index.search("#rust scanning", 10)[0].path, "doc.md");
    assert_eq!(index.search("#docs scanning", 10)[0].path, "other.md");
    assert!(index.search("#rust nonexistentterm", 10).is_empty());
    let hits = index.search("scanning", 10);
    assert_eq!(hits.len(), 2);
    let doc_hit = hits.iter().find(|hit| hit.path == "doc.md").unwrap();
    assert_eq!(doc_hit.line, 6);
    assert!(doc_hit.snippet.contains("secret scanning"));
    assert!(index.search("#missingtag", 10).is_empty());
}

#[test]
fn context_pack_includes_backlinks_and_respects_budget() {
    let index = BrainIndex::from_notes(vec![
        parse_note("a.md", "# Note A\nReferences [[b]]."),
        parse_note("c.md", "# Note C\nAlso references [[b]]."),
        parse_note(
            "b.md",
            "---\ntitle: Memory Safety\ntags: [rust, zdr]\n---\n# Memory Safety\nZero unsafe memory safety core.",
        ),
    ]);
    let pack = index.context_pack("memory", 4000, 5);
    assert!(pack.contains("# O Code Second Brain Context Pack"));
    assert!(pack.contains("Query: memory"));
    assert!(pack.contains("Memory Safety"));
    assert!(pack.contains("Tags: #rust #zdr"));
    assert!(pack.contains("### Backlinks"));
    assert!(pack.contains("Note A"));
    assert!(pack.contains("Note C"));
    let tight = index.context_pack("memory", 120, 5);
    assert!(tight.len() <= 120);
    let empty = index.context_pack("nomatchxyz", 4000, 5);
    assert!(empty.contains("No matching notes found."));
}

#[test]
fn index_json_and_search_json_are_valid_deterministic_json() {
    let index = BrainIndex::from_notes(vec![
        parse_note("a.md", "# Alpha\nLinks [[b]]."),
        parse_note("b.md", "---\ntitle: Beta\ntags: [rust]\n---\nRust memory safety [[a]]"),
    ]);
    let json_text = index.to_index_json().stringify();
    let parsed = JsonValue::parse(&json_text).unwrap();
    assert_eq!(parsed.get("noteCount").and_then(JsonValue::as_i64), Some(2));
    assert_eq!(parsed.get("linkCount").and_then(JsonValue::as_i64), Some(2));
    assert_eq!(parsed.get("tagCount").and_then(JsonValue::as_i64), Some(1));
    assert_eq!(
        parsed.get("hubs").and_then(JsonValue::as_array).map(|hubs| hubs.len()),
        Some(2)
    );
    assert_eq!(
        json_text,
        index.to_index_json().stringify(),
        "index JSON must be deterministic"
    );
    let search = index.search_json("rust", 5, true, 2000);
    let parsed_search = JsonValue::parse(&search.stringify()).unwrap();
    assert_eq!(parsed_search.get("totalNotes").and_then(JsonValue::as_i64), Some(2));
    let hits = parsed_search.get("hits").and_then(JsonValue::as_array).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].get("path").and_then(JsonValue::as_str), Some("b.md"));
    assert!(parsed_search.get("contextPack").and_then(JsonValue::as_str).unwrap().contains("Beta"));
}

#[test]
fn index_directory_handles_single_file_and_missing_path() {
    let dir = make_temp_dir("single");
    let file = dir.join("solo.md");
    write_note(&file, "# Solo Note\nMemory safety and [[other]]");
    let index = index_directory(&file).unwrap();
    assert_eq!(index.note_count(), 1);
    assert_eq!(index.notes[0].path, "solo.md");
    assert_eq!(index.notes[0].title, "Solo Note");
    assert!(index_directory(&dir.join("missing")).is_err());
    let _ = fs::remove_dir_all(&dir);
}
