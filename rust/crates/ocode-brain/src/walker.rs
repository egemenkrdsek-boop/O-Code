// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Parallel workspace Markdown walker built on `std::thread::scope`.

use crate::graph::BrainIndex;
use crate::parser::{parse_note, Note};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const IGNORED_DIRS: [&str; 13] = [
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

const NOTE_EXTENSIONS: [&str; 4] = ["md", "markdown", "mdx", "txt"];
const MAX_NOTE_BYTES: u64 = 2_000_000;
const MAX_WALK_FILES: usize = 10_000;

/// Returns the bounded thread count used for parallel indexing.
pub fn default_thread_count() -> usize {
    std::thread::available_parallelism()
        .map(|count| count.get())
        .unwrap_or(1)
        .clamp(1, 8)
}

fn is_note_file(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
        return false;
    };
    if name.starts_with('.') {
        return false;
    }
    let Some(extension) = path.extension().and_then(|value| value.to_str()) else {
        return false;
    };
    let lower = extension.to_ascii_lowercase();
    NOTE_EXTENSIONS.contains(&lower.as_str())
}

fn walk_note_files(root: &Path, threads: usize) -> Vec<PathBuf> {
    let stack: Mutex<Vec<PathBuf>> = Mutex::new(vec![root.to_path_buf()]);
    let discovered: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

    std::thread::scope(|scope| {
        for _ in 0..threads.max(1) {
            scope.spawn(|| loop {
                let dir = {
                    let mut guard = stack.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                    guard.pop()
                };
                let Some(dir) = dir else {
                    break;
                };
                let Ok(entries) = fs::read_dir(&dir) else {
                    continue;
                };
                let mut local_dirs: Vec<PathBuf> = Vec::new();
                let mut local_files: Vec<PathBuf> = Vec::new();
                for entry in entries.flatten() {
                    let path = entry.path();
                    let Ok(metadata) = fs::symlink_metadata(&path) else {
                        continue;
                    };
                    if metadata.file_type().is_symlink() {
                        continue;
                    }
                    if metadata.is_dir() {
                        let name = path.file_name().and_then(|value| value.to_str()).unwrap_or("");
                        if name.starts_with('.') || IGNORED_DIRS.contains(&name) {
                            continue;
                        }
                        local_dirs.push(path);
                    } else if metadata.is_file()
                        && metadata.len() <= MAX_NOTE_BYTES
                        && is_note_file(&path)
                    {
                        local_files.push(path);
                    }
                }
                if !local_files.is_empty() {
                    let mut guard = discovered.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                    if guard.len() < MAX_WALK_FILES {
                        guard.extend(local_files);
                    }
                }
                if !local_dirs.is_empty() {
                    let mut guard = stack.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                    guard.extend(local_dirs);
                }
            });
        }
    });

    let mut files = discovered.into_inner().unwrap_or_else(|poisoned| poisoned.into_inner());
    files.sort();
    files.dedup();
    files.truncate(MAX_WALK_FILES);
    files
}

fn parse_files_chunk(root: &Path, files: &[PathBuf]) -> Vec<Note> {
    let mut notes = Vec::with_capacity(files.len());
    for file in files {
        let Ok(bytes) = fs::read(file) else {
            continue;
        };
        if bytes.len() as u64 > MAX_NOTE_BYTES || bytes.iter().take(512).any(|&byte| byte == 0) {
            continue;
        }
        let content = String::from_utf8_lossy(&bytes);
        let relative = file
            .strip_prefix(root)
            .unwrap_or(file.as_path())
            .to_string_lossy()
            .replace('\\', "/");
        if relative.is_empty() {
            continue;
        }
        notes.push(parse_note(&relative, &content));
    }
    notes
}

fn parse_files_parallel(root: &Path, files: &[PathBuf], threads: usize) -> Vec<Note> {
    if threads <= 1 || files.len() < 8 {
        return parse_files_chunk(root, files);
    }
    let chunk_size = files.len().div_ceil(threads).max(1);
    let mut notes = Vec::with_capacity(files.len());
    std::thread::scope(|scope| {
        let mut handles = Vec::new();
        for chunk in files.chunks(chunk_size) {
            handles.push(scope.spawn(move || parse_files_chunk(root, chunk)));
        }
        for handle in handles {
            if let Ok(mut chunk_notes) = handle.join() {
                notes.append(&mut chunk_notes);
            }
        }
    });
    notes
}

/// Indexes a Markdown directory (or single Markdown file) using the default thread count.
pub fn index_directory(root: &Path) -> io::Result<BrainIndex> {
    index_directory_with_threads(root, default_thread_count())
}

/// Indexes a Markdown directory (or single Markdown file) with an explicit thread count.
pub fn index_directory_with_threads(root: &Path, threads: usize) -> io::Result<BrainIndex> {
    if !root.exists() {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            format!("path not found: {}", root.display()),
        ));
    }
    let thread_count = threads.clamp(1, 32);
    if root.is_file() {
        let bytes = fs::read(root)?;
        let content = String::from_utf8_lossy(&bytes);
        let relative = root
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("note.md")
            .to_owned();
        let note = parse_note(&relative, &content);
        let mut index = BrainIndex::from_notes(vec![note]);
        index.root = Some(root.to_string_lossy().replace('\\', "/"));
        return Ok(index);
    }

    let files = walk_note_files(root, thread_count);
    let notes = parse_files_parallel(root, &files, thread_count);
    let mut index = BrainIndex::from_notes(notes);
    index.root = Some(root.to_string_lossy().replace('\\', "/"));
    Ok(index)
}
