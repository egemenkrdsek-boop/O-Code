// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Architecture analyzer: import graph, circular dependencies, layer violations,
//! orphans and fan-in/fan-out hub detection.

use crate::source_util::{sanitize_lines, scrub_snippet, CodeLang};
use crate::{score_and_grade, Finding, ModeResult, ScannedFile, Severity};
use ocode_json::JsonValue;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone)]
struct RawImport {
    specifier: String,
    line: usize,
    raw: String,
}

#[derive(Debug, Clone, Copy)]
struct GraphEdge {
    to: usize,
    line: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Layer {
    Common,
    Browser,
    ElectronBrowser,
    Node,
    ElectronMain,
}

impl Layer {
    fn as_str(&self) -> &'static str {
        match self {
            Layer::Common => "common",
            Layer::Browser => "browser",
            Layer::ElectronBrowser => "electron-browser",
            Layer::Node => "node",
            Layer::ElectronMain => "electron-main",
        }
    }
}

fn layer_of(path: &str) -> Option<Layer> {
    let segments: Vec<&str> = path.split('/').collect();
    if segments.contains(&"electron-main") {
        return Some(Layer::ElectronMain);
    }
    if segments.contains(&"electron-browser") {
        return Some(Layer::ElectronBrowser);
    }
    if segments.contains(&"browser") {
        return Some(Layer::Browser);
    }
    if segments.contains(&"node") {
        return Some(Layer::Node);
    }
    if segments.contains(&"common") {
        return Some(Layer::Common);
    }
    None
}

fn is_layer_violation(from: Layer, to: Layer) -> bool {
    use Layer::*;
    match (from, to) {
        (Common, Browser | ElectronBrowser | Node | ElectronMain) => true,
        (Browser, Node | ElectronMain) => true,
        (ElectronBrowser, Node | ElectronMain) => true,
        (Node, Browser | ElectronBrowser) => true,
        (ElectronMain, Browser | ElectronBrowser) => true,
        _ => false,
    }
}

fn is_ident_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'$'
}

fn find_keyword_positions(line: &str, keyword: &str) -> Vec<usize> {
    let bytes = line.as_bytes();
    let key = keyword.as_bytes();
    let mut positions = Vec::new();
    if bytes.len() < key.len() {
        return positions;
    }
    for index in 0..=(bytes.len() - key.len()) {
        if &bytes[index..index + key.len()] == key {
            let before_ok = index == 0 || !is_ident_byte(bytes[index - 1]);
            let after_pos = index + key.len();
            let after_ok = after_pos >= bytes.len() || !is_ident_byte(bytes[after_pos]);
            if before_ok && after_ok {
                positions.push(index);
            }
        }
    }
    positions
}

fn read_quoted_after(line: &str, mut pos: usize) -> Option<String> {
    while let Some(ch) = line[pos..].chars().next() {
        if ch == ' ' || ch == '\t' {
            pos += ch.len_utf8();
        } else {
            break;
        }
    }
    let quote = line[pos..].chars().next()?;
    if quote != '\'' && quote != '"' {
        return None;
    }
    let start = pos + quote.len_utf8();
    let rest = &line[start..];
    let end = rest.find(quote)?;
    let specifier = rest[..end].trim();
    if specifier.is_empty() {
        None
    } else {
        Some(specifier.to_owned())
    }
}

fn extract_js_imports(line: &str, line_no: usize, raw_trimmed: &str, out: &mut Vec<RawImport>) {
    let mut found: Vec<String> = Vec::new();
    for position in find_keyword_positions(line, "from") {
        if let Some(specifier) = read_quoted_after(line, position + 4) {
            found.push(specifier);
        }
    }
    for keyword in ["require", "import"] {
        for position in find_keyword_positions(line, keyword) {
            let after = position + keyword.len();
            let rest = line[after..].trim_start();
            if rest.starts_with('(') {
                let open_offset = line.len() - rest.len() + 1;
                if let Some(specifier) = read_quoted_after(line, open_offset) {
                    found.push(specifier);
                }
            } else if keyword == "import" {
                if let Some(specifier) = read_quoted_after(line, after) {
                    found.push(specifier);
                }
            }
        }
    }
    for specifier in found {
        out.push(RawImport {
            specifier,
            line: line_no,
            raw: raw_trimmed.to_owned(),
        });
    }
}

fn parse_rust_use(expr: &str, line_no: usize, raw_trimmed: &str, out: &mut Vec<RawImport>) {
    let mut expression = expr.trim().trim_end_matches(';').trim();
    if let Some(index) = expression.find(" as ") {
        expression = expression[..index].trim();
    }
    if let Some(open) = expression.find('{') {
        if let Some(close) = expression.rfind('}') {
            let prefix = expression[..open].trim().trim_end_matches("::");
            let inside = &expression[open + 1..close];
            for item in inside.split(',') {
                let item = item.trim();
                if item.is_empty() || item.contains('{') || item == "self" {
                    continue;
                }
                let item = item.split(" as ").next().unwrap_or(item).trim();
                let full = if prefix.is_empty() {
                    item.to_owned()
                } else if prefix.ends_with(':') {
                    format!("{prefix}{item}")
                } else {
                    format!("{prefix}::{item}")
                };
                push_rust_use_specifier(&full, line_no, raw_trimmed, out);
            }
        }
        return;
    }
    push_rust_use_specifier(expression, line_no, raw_trimmed, out);
}

fn push_rust_use_specifier(specifier: &str, line_no: usize, raw_trimmed: &str, out: &mut Vec<RawImport>) {
    let cleaned = specifier.trim().trim_start_matches("::");
    if cleaned.starts_with("crate::") || cleaned.starts_with("self::") || cleaned.starts_with("super::") {
        out.push(RawImport {
            specifier: cleaned.to_owned(),
            line: line_no,
            raw: raw_trimmed.to_owned(),
        });
    }
}

fn extract_rust_imports(content: &str, out: &mut Vec<RawImport>) {
    for line in sanitize_lines(content, CodeLang::Rust) {
        let code = line.code.as_str();
        let trimmed = code.trim();
        if trimmed.is_empty() {
            continue;
        }
        let raw_trimmed = line.raw.trim();
        if let Some(use_pos) = find_keyword_positions(code, "use").first().copied() {
            if let Some(semi) = code[use_pos..].find(';') {
                let expr = &code[use_pos + 4..use_pos + semi];
                parse_rust_use(expr, line.number, raw_trimmed, out);
            } else {
                let expr = &code[use_pos + 4..];
                parse_rust_use(expr, line.number, raw_trimmed, out);
            }
        }
        for mod_pos in find_keyword_positions(code, "mod") {
            let rest = code[mod_pos + 3..].trim_start();
            let name: String = rest
                .chars()
                .take_while(|ch| ch.is_ascii_alphanumeric() || *ch == '_')
                .collect();
            if !name.is_empty() && rest[name.len()..].trim_start().starts_with(';') {
                out.push(RawImport {
                    specifier: format!("./{name}"),
                    line: line.number,
                    raw: raw_trimmed.to_owned(),
                });
            }
        }
    }
}

fn extract_python_imports(content: &str, out: &mut Vec<RawImport>) {
    for line in sanitize_lines(content, CodeLang::Python) {
        let code = line.code.as_str();
        let trimmed = code.trim();
        if trimmed.is_empty() {
            continue;
        }
        let raw_trimmed = line.raw.trim();
        if let Some(rest) = trimmed.strip_prefix("from ") {
            if let Some((module_part, imported)) = rest.split_once(" import ") {
                let module = module_part.trim();
                let only_dots = module.chars().all(|ch| ch == '.');
                if only_dots && !module.is_empty() {
                    for name in imported.split(',') {
                        let name = name.trim().split(" as ").next().unwrap_or("").trim();
                        if !name.is_empty() && name != "*" && name != "(" && name != ")" {
                            out.push(RawImport {
                                specifier: format!("{module}{name}"),
                                line: line.number,
                                raw: raw_trimmed.to_owned(),
                            });
                        }
                    }
                } else if !module.is_empty() {
                    out.push(RawImport {
                        specifier: module.to_owned(),
                        line: line.number,
                        raw: raw_trimmed.to_owned(),
                    });
                }
            }
        } else if let Some(rest) = trimmed.strip_prefix("import ") {
            for item in rest.split(',') {
                let name = item.trim().split(" as ").next().unwrap_or("").trim();
                if !name.is_empty() {
                    out.push(RawImport {
                        specifier: name.to_owned(),
                        line: line.number,
                        raw: raw_trimmed.to_owned(),
                    });
                }
            }
        }
    }
}

fn extract_quoted_strings(line: &str) -> Vec<String> {
    let mut results = Vec::new();
    let chars: Vec<char> = line.chars().collect();
    let mut i = 0usize;
    while i < chars.len() {
        if chars[i] == '"' {
            let mut j = i + 1;
            let mut value = String::new();
            let mut closed = false;
            while j < chars.len() {
                if chars[j] == '"' {
                    closed = true;
                    break;
                }
                value.push(chars[j]);
                j += 1;
            }
            if closed && !value.is_empty() {
                results.push(value);
                i = j + 1;
                continue;
            }
        }
        i += 1;
    }
    results
}

fn extract_go_imports(content: &str, out: &mut Vec<RawImport>) {
    let mut in_block = false;
    for (index, raw_line) in content.split('\n').enumerate() {
        let line_no = index + 1;
        let line = raw_line.trim_end_matches('\r');
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("//") {
            continue;
        }
        if trimmed.starts_with("import (") || trimmed == "import(" {
            in_block = true;
            continue;
        }
        if in_block && trimmed == ")" {
            in_block = false;
            continue;
        }
        let is_import_line = in_block || trimmed.starts_with("import ");
        if !is_import_line {
            continue;
        }
        for specifier in extract_quoted_strings(line) {
            out.push(RawImport {
                specifier,
                line: line_no,
                raw: trimmed.to_owned(),
            });
        }
    }
}

fn extract_imports(relative_path: &str, content: &str) -> Vec<RawImport> {
    let mut imports = Vec::new();
    match CodeLang::from_path(relative_path) {
        Some(CodeLang::JsTs) => {
            for line in sanitize_lines(content, CodeLang::JsTs) {
                let code = line.code.trim();
                if code.is_empty() {
                    continue;
                }
                extract_js_imports(&line.raw, line.number, line.raw.trim(), &mut imports);
            }
        }
        Some(CodeLang::Rust) => extract_rust_imports(content, &mut imports),
        Some(CodeLang::Python) => extract_python_imports(content, &mut imports),
        Some(CodeLang::Go) => extract_go_imports(content, &mut imports),
        _ => {}
    }
    imports
}

fn dir_of(path: &str) -> &str {
    match path.rfind('/') {
        Some(index) => &path[..index],
        None => "",
    }
}

fn normalize_join(base_dir: &str, specifier: &str) -> String {
    let mut segments: Vec<&str> = Vec::new();
    if !specifier.starts_with('/') {
        for segment in base_dir.split('/') {
            if !segment.is_empty() {
                segments.push(segment);
            }
        }
    }
    for segment in specifier.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                segments.pop();
            }
            other => segments.push(other),
        }
    }
    segments.join("/")
}

fn strip_js_extension(path: &str) -> Option<&str> {
    [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".markdown"]
        .iter()
        .find_map(|extension| path.strip_suffix(extension))
}

fn resolve_js_specifier(from_path: &str, specifier: &str, path_map: &HashMap<String, usize>) -> Option<usize> {
    if !(specifier.starts_with("./") || specifier.starts_with("../") || specifier.starts_with('/')) {
        return None;
    }
    let normalized = normalize_join(dir_of(from_path), specifier);
    if let Some(&index) = path_map.get(&normalized) {
        return Some(index);
    }
    let extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
    if strip_js_extension(&normalized).is_none() {
        for extension in extensions {
            if let Some(&index) = path_map.get(&format!("{normalized}{extension}")) {
                return Some(index);
            }
            if let Some(&index) = path_map.get(&format!("{normalized}/index{extension}")) {
                return Some(index);
            }
        }
    } else if let Some(without) = strip_js_extension(&normalized) {
        for extension in [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"] {
            if let Some(&index) = path_map.get(&format!("{without}{extension}")) {
                return Some(index);
            }
        }
    }
    None
}

fn resolve_rust_mod(from_path: &str, name: &str, path_map: &HashMap<String, usize>) -> Option<usize> {
    let base = dir_of(from_path);
    let candidate = normalize_join(base, name);
    for path in [format!("{candidate}.rs"), format!("{candidate}/mod.rs")] {
        if let Some(&index) = path_map.get(&path) {
            return Some(index);
        }
    }
    None
}

fn find_crate_root_dir(path_map: &HashMap<String, usize>) -> String {
    let mut roots: Vec<String> = path_map
        .keys()
        .filter(|path| path.ends_with("lib.rs") || path.ends_with("main.rs"))
        .map(|path| dir_of(path).to_owned())
        .collect();
    roots.sort_by_key(|root| root.len());
    roots
        .into_iter()
        .next()
        .unwrap_or_else(|| "src".to_owned())
}

fn resolve_rust_use(
    from_path: &str,
    specifier: &str,
    path_map: &HashMap<String, usize>,
    crate_root: &str,
) -> Option<usize> {
    let (base_dir, rest) = if let Some(rest) = specifier.strip_prefix("crate::") {
        (crate_root.to_owned(), rest)
    } else if let Some(rest) = specifier.strip_prefix("self::") {
        (dir_of(from_path).to_owned(), rest)
    } else if let Some(rest) = specifier.strip_prefix("super::") {
        let parent = dir_of(dir_of(from_path));
        (parent.to_owned(), rest)
    } else {
        return None;
    };
    let segments: Vec<&str> = rest.split("::").filter(|segment| !segment.is_empty()).collect();
    if segments.is_empty() {
        return None;
    }
    for take in (1..=segments.len()).rev() {
        let joined = segments[..take].join("/");
        let candidate = if base_dir.is_empty() {
            joined
        } else {
            format!("{base_dir}/{joined}")
        };
        for path in [format!("{candidate}.rs"), format!("{candidate}/mod.rs")] {
            if let Some(&index) = path_map.get(&path) {
                return Some(index);
            }
        }
    }
    None
}

fn resolve_python_specifier(from_path: &str, specifier: &str, py_paths: &[String], path_map: &HashMap<String, usize>) -> Option<usize> {
    if specifier.starts_with('.') {
        let dots = specifier.chars().take_while(|ch| *ch == '.').count();
        let remainder = specifier[dots..].replace('.', "/");
        let mut base = dir_of(from_path).to_owned();
        for _ in 1..dots {
            base = dir_of(&base).to_owned();
        }
        let candidates = if remainder.is_empty() {
            vec![format!("{base}/__init__.py")]
        } else {
            let joined = if base.is_empty() { remainder.clone() } else { format!("{base}/{remainder}") };
            vec![format!("{joined}.py"), format!("{joined}/__init__.py")]
        };
        for candidate in candidates {
            if let Some(&index) = path_map.get(&candidate) {
                return Some(index);
            }
        }
        return None;
    }
    let rel = specifier.replace('.', "/");
    for suffix in [format!("{rel}.py"), format!("{rel}/__init__.py")] {
        for path in py_paths {
            if path == &suffix || path.ends_with(&format!("/{suffix}")) {
                if let Some(&index) = path_map.get(path) {
                    return Some(index);
                }
            }
        }
    }
    None
}

fn resolve_go_specifier(from_path: &str, specifier: &str, go_paths: &[String], path_map: &HashMap<String, usize>) -> Vec<usize> {
    let from_dir = dir_of(from_path);
    let mut out = Vec::new();
    for path in go_paths {
        let dir = dir_of(path);
        if dir == from_dir {
            continue;
        }
        if dir == specifier || dir.ends_with(&format!("/{specifier}")) {
            if let Some(&index) = path_map.get(path) {
                out.push(index);
            }
        }
    }
    out
}

fn find_cycle_in_component(
    start: usize,
    adjacency: &[Vec<GraphEdge>],
    component: &HashSet<usize>,
) -> Option<Vec<usize>> {
    let mut parent: HashMap<usize, usize> = HashMap::new();
    let mut visited: HashSet<usize> = HashSet::new();
    let mut stack = vec![start];
    visited.insert(start);
    while let Some(node) = stack.pop() {
        for edge in &adjacency[node] {
            if !component.contains(&edge.to) {
                continue;
            }
            if edge.to == start {
                let mut path = vec![node];
                let mut current = node;
                let mut guard = 0usize;
                while current != start && guard <= component.len() + 1 {
                    current = *parent.get(&current)?;
                    path.push(current);
                    guard += 1;
                }
                path.reverse();
                return Some(path);
            }
            if visited.insert(edge.to) {
                parent.insert(edge.to, node);
                stack.push(edge.to);
            }
        }
    }
    None
}

fn kosaraju_sccs(adjacency: &[Vec<GraphEdge>], reverse: &[Vec<usize>]) -> Vec<Vec<usize>> {
    let count = adjacency.len();
    let mut visited = vec![false; count];
    let mut order = Vec::with_capacity(count);
    for start in 0..count {
        if visited[start] {
            continue;
        }
        let mut stack: Vec<(usize, usize)> = vec![(start, 0)];
        visited[start] = true;
        while let Some((node, edge_index)) = stack.last_mut() {
            if *edge_index < adjacency[*node].len() {
                let next = adjacency[*node][*edge_index].to;
                *edge_index += 1;
                if !visited[next] {
                    visited[next] = true;
                    stack.push((next, 0));
                }
            } else {
                if let Some((finished, _)) = stack.pop() {
                    order.push(finished);
                }
            }
        }
    }
    let mut assigned = vec![false; count];
    let mut components = Vec::new();
    for &start in order.iter().rev() {
        if assigned[start] {
            continue;
        }
        let mut component = Vec::new();
        let mut stack = vec![start];
        assigned[start] = true;
        while let Some(node) = stack.pop() {
            component.push(node);
            for &source in &reverse[node] {
                if !assigned[source] {
                    assigned[source] = true;
                    stack.push(source);
                }
            }
        }
        component.sort_unstable();
        components.push(component);
    }
    components.sort_by_key(|component| component[0]);
    components
}

pub(crate) fn analyze(files: &[ScannedFile]) -> ModeResult {
    let mut findings: Vec<Finding> = Vec::new();
    let mut code_files: Vec<&ScannedFile> = files
        .iter()
        .filter(|file| {
            matches!(
                CodeLang::from_path(&file.relative_path),
                Some(CodeLang::JsTs | CodeLang::Rust | CodeLang::Python | CodeLang::Go | CodeLang::Java)
            )
        })
        .collect();
    code_files.sort_by(|left, right| left.relative_path.cmp(&right.relative_path));

    let mut path_map: HashMap<String, usize> = HashMap::new();
    for (index, file) in code_files.iter().enumerate() {
        path_map.insert(file.relative_path.clone(), index);
    }
    let py_paths: Vec<String> = path_map
        .keys()
        .filter(|path| matches!(CodeLang::from_path(path), Some(CodeLang::Python)))
        .cloned()
        .collect();
    let go_paths: Vec<String> = path_map
        .keys()
        .filter(|path| matches!(CodeLang::from_path(path), Some(CodeLang::Go)))
        .cloned()
        .collect();
    let crate_root = find_crate_root_dir(&path_map);

    let mut raw_imports_per_node: Vec<Vec<RawImport>> = Vec::with_capacity(code_files.len());
    let mut adjacency: Vec<Vec<GraphEdge>> = vec![Vec::new(); code_files.len()];

    for (index, file) in code_files.iter().enumerate() {
        let raw_imports = extract_imports(&file.relative_path, &file.content);
        for import in &raw_imports {
            let mut targets: Vec<usize> = Vec::new();
            match CodeLang::from_path(&file.relative_path) {
                Some(CodeLang::JsTs) => {
                    if let Some(target) = resolve_js_specifier(&file.relative_path, &import.specifier, &path_map) {
                        targets.push(target);
                    }
                }
                Some(CodeLang::Rust) => {
                    if let Some(name) = import.specifier.strip_prefix("./") {
                        if let Some(target) = resolve_rust_mod(&file.relative_path, name, &path_map) {
                            targets.push(target);
                        }
                    } else if let Some(target) =
                        resolve_rust_use(&file.relative_path, &import.specifier, &path_map, &crate_root)
                    {
                        targets.push(target);
                    }
                }
                Some(CodeLang::Python) => {
                    if let Some(target) =
                        resolve_python_specifier(&file.relative_path, &import.specifier, &py_paths, &path_map)
                    {
                        targets.push(target);
                    }
                }
                Some(CodeLang::Go) => {
                    targets.extend(resolve_go_specifier(&file.relative_path, &import.specifier, &go_paths, &path_map));
                }
                _ => {}
            }
            for target in targets {
                if target == index {
                    continue;
                }
                let already = adjacency[index].iter().any(|edge| edge.to == target);
                if !already {
                    adjacency[index].push(GraphEdge {
                        to: target,
                        line: import.line,
                    });
                }
            }
        }
        raw_imports_per_node.push(raw_imports);
    }

    let mut reverse: Vec<Vec<usize>> = vec![Vec::new(); code_files.len()];
    for (from, edges) in adjacency.iter().enumerate() {
        for edge in edges {
            reverse[edge.to].push(from);
        }
    }
    for sources in &mut reverse {
        sources.sort_unstable();
        sources.dedup();
    }

    // Circular dependencies via strongly connected components.
    let components = kosaraju_sccs(&adjacency, &reverse);
    let mut cycles = 0usize;
    let mut max_cycle_length = 0usize;
    let mut cycle_chains: Vec<JsonValue> = Vec::new();
    for component in components {
        let has_self_loop = component.len() == 1
            && adjacency[component[0]].iter().any(|edge| edge.to == component[0]);
        if component.len() < 2 && !has_self_loop {
            continue;
        }
        let component_set: HashSet<usize> = component.iter().copied().collect();
        let Some(cycle) = find_cycle_in_component(component[0], &adjacency, &component_set) else {
            continue;
        };
        if cycle.len() < 2 && !has_self_loop {
            continue;
        }
        cycles += 1;
        max_cycle_length = max_cycle_length.max(cycle.len());
        let mut chain = cycle.clone();
        if let Some(first) = cycle.first() {
            chain.push(*first);
        }
        let chain_names: Vec<String> = chain
            .iter()
            .filter_map(|&node| code_files.get(node).map(|file| file.relative_path.clone()))
            .collect();
        cycle_chains.push(JsonValue::array(
            chain_names.iter().map(|name| JsonValue::str(name.clone())),
        ));
        let display: Vec<String> = chain_names
            .iter()
            .enumerate()
            .map(|(position, name)| {
                if position >= 6 {
                    format!("... (+{})", chain_names.len().saturating_sub(6))
                } else {
                    name.clone()
                }
            })
            .collect();
        let severity = if cycle.len() >= 3 || component.len() >= 3 {
            Severity::High
        } else {
            Severity::Medium
        };
        let first_node = cycle[0];
        let second_node = cycle.get(1).copied().unwrap_or(first_node);
        let line = adjacency[first_node]
            .iter()
            .find(|edge| edge.to == second_node)
            .map(|edge| edge.line)
            .unwrap_or(1);
        let raw_line = raw_imports_per_node
            .get(first_node)
            .and_then(|imports| imports.iter().find(|import| import.line == line))
            .map(|import| import.raw.as_str())
            .unwrap_or("");
        findings.push(Finding::new(
            severity,
            "ARCH001",
            "architecture",
            format!("Circular import cycle ({} files): {}", cycle.len(), display.join(" -> ")),
            code_files[first_node].relative_path.clone(),
            line,
            scrub_snippet(raw_line, 160),
            "Break the cycle by extracting shared types/contracts into a lower-level module or inverting the dependency.",
        ));
    }

    // Layer violations and fan-in/fan-out.
    let mut layer_violations = 0usize;
    let mut edges_total = 0usize;
    for (from, edges) in adjacency.iter().enumerate() {
        let from_path = &code_files[from].relative_path;
        let from_layer = layer_of(from_path);
        edges_total += edges.len();
        for edge in edges {
            let to_path = &code_files[edge.to].relative_path;
            if let (Some(from_layer), Some(to_layer)) = (from_layer, layer_of(to_path)) {
                if is_layer_violation(from_layer, to_layer) {
                    layer_violations += 1;
                    let raw_line = raw_imports_per_node
                        .get(from)
                        .and_then(|imports| imports.iter().find(|import| import.line == edge.line))
                        .map(|import| import.raw.as_str())
                        .unwrap_or("");
                    findings.push(Finding::new(
                        Severity::Medium,
                        "ARCH002",
                        "architecture",
                        format!(
                            "Layer violation: {} module imports {} module ({})",
                            from_layer.as_str(),
                            to_layer.as_str(),
                            to_path
                        ),
                        from_path.clone(),
                        edge.line,
                        scrub_snippet(raw_line, 160),
                        "Respect layered architecture: common stays platform-agnostic; browser/electron-browser must not import node/electron-main modules.",
                    ));
                }
            }
        }
    }

    let mut total_fan_out = 0usize;
    let mut total_fan_in = 0usize;
    let mut orphan_paths: Vec<String> = Vec::new();
    for (index, file) in code_files.iter().enumerate() {
        let fan_in = reverse[index].len();
        let fan_out = adjacency[index].len();
        total_fan_out += fan_out;
        total_fan_in += fan_in;
        if fan_in == 0 && fan_out == 0 {
            orphan_paths.push(file.relative_path.clone());
        }
        if fan_in > 12 {
            let severity = if fan_in > 20 { Severity::Low } else { Severity::Info };
            findings.push(Finding::new(
                severity,
                "ARCH003",
                "architecture",
                format!("High fan-in module ({} dependents)", fan_in),
                file.relative_path.clone(),
                1,
                format!("{} modules import this file", fan_in),
                "Consider splitting responsibilities or exposing a narrower facade/interface.",
            ));
        }
        if fan_out > 15 {
            findings.push(Finding::new(
                Severity::Low,
                "ARCH004",
                "architecture",
                format!("High fan-out module ({} dependencies)", fan_out),
                file.relative_path.clone(),
                1,
                format!("{} local imports", fan_out),
                "Break the module into focused collaborators to reduce coupling.",
            ));
        }
    }

    let mut hubs: Vec<(usize, usize)> = reverse
        .iter()
        .enumerate()
        .filter(|(_, sources)| !sources.is_empty())
        .map(|(index, sources)| (index, sources.len()))
        .collect();
    hubs.sort_by(|left, right| {
        right
            .1
            .cmp(&left.1)
            .then_with(|| code_files[left.0].relative_path.cmp(&code_files[right.0].relative_path))
    });
    let hubs_json: Vec<JsonValue> = hubs
        .iter()
        .take(10)
        .map(|(index, fan_in)| {
            JsonValue::object(vec![
                ("path", JsonValue::str(code_files[*index].relative_path.clone())),
                ("fanIn", JsonValue::int(*fan_in as i64)),
            ])
        })
        .collect();

    let file_count = code_files.len();
    let avg_fan_out = if file_count == 0 { 0.0 } else { total_fan_out as f64 / file_count as f64 };
    let avg_fan_in = if file_count == 0 { 0.0 } else { total_fan_in as f64 / file_count as f64 };
    let orphan_count = orphan_paths.len();
    orphan_paths.truncate(50);

    let (score, grade) = score_and_grade(&findings);
    let metrics = JsonValue::object(vec![
        ("filesAnalyzed", JsonValue::int(file_count as i64)),
        ("totalScanned", JsonValue::int(files.len() as i64)),
        ("edges", JsonValue::int(edges_total as i64)),
        ("cycles", JsonValue::int(cycles as i64)),
        ("maxCycleLength", JsonValue::int(max_cycle_length as i64)),
        ("layerViolations", JsonValue::int(layer_violations as i64)),
        ("orphanFiles", JsonValue::int(orphan_count as i64)),
        (
            "orphanPaths",
            JsonValue::array(orphan_paths.into_iter().map(JsonValue::str)),
        ),
        ("avgFanOut", JsonValue::Number((avg_fan_out * 100.0).round() / 100.0)),
        ("avgFanIn", JsonValue::Number((avg_fan_in * 100.0).round() / 100.0)),
        ("topHubs", JsonValue::Array(hubs_json)),
        ("cycleChains", JsonValue::Array(cycle_chains)),
    ]);

    ModeResult {
        findings,
        score,
        grade,
        metrics,
    }
}
