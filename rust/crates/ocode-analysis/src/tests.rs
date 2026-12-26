use super::*;
use crate::source_util::sanitize_lines;
use ocode_json::JsonValue;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

fn make_temp_dir(label: &str) -> PathBuf {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "ocode-analysis-test-{}-{}-{}",
        label,
        std::process::id(),
        unique
    ));
    fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

fn write_file(root: &Path, relative: &str, content: &str) {
    let path = root.join(relative);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).expect("create parent dir");
    }
    fs::write(path, content).expect("write test file");
}

fn has_rule(report: &AnalysisReport, rule_id: &str) -> bool {
    report.findings.iter().any(|finding| finding.rule_id == rule_id)
}

#[test]
fn debug_parses_multilanguage_stack_traces() {
    let js = "TypeError: Cannot read properties of undefined (reading 'map')\n    at renderList (src/components/List.tsx:42:17)\n    at process.nextTick (node:internal/process/task_queues:95:5)";
    let parsed_js = debug::parse_stack_trace(js);
    assert_eq!(parsed_js.error_type.as_deref(), Some("TypeError"));
    assert_eq!(parsed_js.frames.len(), 2);
    assert_eq!(parsed_js.frames[0].function.as_deref(), Some("renderList"));
    assert_eq!(parsed_js.frames[0].file.as_deref(), Some("src/components/List.tsx"));
    assert_eq!(parsed_js.frames[0].line, Some(42));
    assert_eq!(parsed_js.frames[0].column, Some(17));
    assert_eq!(
        parsed_js.frames[1].file.as_deref(),
        Some("node:internal/process/task_queues")
    );

    let rust = "thread 'main' panicked at 'called `Option::unwrap()` on a `None` value', src/main.rs:14:9";
    let parsed_rust = debug::parse_stack_trace(rust);
    assert_eq!(parsed_rust.error_type.as_deref(), Some("panic"));
    assert!(parsed_rust.message.as_deref().unwrap_or("").contains("unwrap"));
    assert_eq!(parsed_rust.frames[0].file.as_deref(), Some("src/main.rs"));
    assert_eq!(parsed_rust.frames[0].line, Some(14));
    assert_eq!(parsed_rust.frames[0].column, Some(9));

    let python = "Traceback (most recent call last):\n  File \"/workspace/app.py\", line 12, in load_config\n    data = json.loads(raw)\nValueError: Expecting value";
    let parsed_py = debug::parse_stack_trace(python);
    assert_eq!(parsed_py.error_type.as_deref(), Some("ValueError"));
    assert_eq!(parsed_py.frames[0].file.as_deref(), Some("/workspace/app.py"));
    assert_eq!(parsed_py.frames[0].line, Some(12));
    assert_eq!(parsed_py.frames[0].function.as_deref(), Some("load_config"));

    let java = "java.lang.NullPointerException: Cannot invoke \"String.length()\" because \"s\" is null\n\tat com.example.App.run(App.java:42)";
    let parsed_java = debug::parse_stack_trace(java);
    assert_eq!(parsed_java.error_type.as_deref(), Some("NullPointerException"));
    assert_eq!(parsed_java.frames[0].file.as_deref(), Some("App.java"));
    assert_eq!(parsed_java.frames[0].line, Some(42));
    assert_eq!(
        parsed_java.frames[0].function.as_deref(),
        Some("com.example.App.run")
    );

    let go = "goroutine 1 [running]:\nmain.handleRequest()\n\t/workspace/server/main.go:27 +0x1a2";
    let parsed_go = debug::parse_stack_trace(go);
    assert_eq!(parsed_go.frames[0].file.as_deref(), Some("/workspace/server/main.go"));
    assert_eq!(parsed_go.frames[0].line, Some(27));
    assert_eq!(parsed_go.frames[0].function.as_deref(), Some("main.handleRequest()"));
}

#[test]
fn debug_analyze_resolves_workspace_frame_and_bug_rules() {
    let dir = make_temp_dir("debug");
    write_file(
        &dir,
        "src/List.tsx",
        "export function renderList(items: any, cache: unknown) {\n  if (items == cache) return [];\n  console.log(items);\n  try { risky(); } catch {}\n  // TODO fix\n}\n",
    );
    write_file(
        &dir,
        "src/main.rs",
        "fn load() {\n    let value = maybe_value().unwrap();\n    unsafe { do_thing(); }\n    todo!(\"later\");\n}\n",
    );
    write_file(
        &dir,
        "crash.log",
        "TypeError: Cannot read properties of undefined (reading 'map')\n    at renderList (src/List.tsx:1:10)\n",
    );

    let report = analyze(AnalysisMode::Debug, &dir, None).unwrap();
    assert_eq!(report.mode, AnalysisMode::Debug);
    let stack = report.findings.iter().find(|finding| finding.rule_id == "DBG001").unwrap();
    assert_eq!(stack.severity, Severity::High);
    assert_eq!(stack.file, "src/List.tsx");
    assert_eq!(stack.line, 1);
    assert!(stack.recommendation.contains("nullable") || stack.recommendation.contains("null"));
    for rule in ["BUG101", "BUG102", "BUG103", "BUG104", "BUG501", "BUG201", "BUG202", "BUG203"] {
        assert!(has_rule(&report, rule), "missing debug rule {rule}");
    }
    assert_eq!(report.metrics.get("stacksParsed").and_then(JsonValue::as_i64), Some(1));
    assert!(report.metrics.get("workspaceFramesResolved").and_then(JsonValue::as_i64).unwrap_or(0) >= 1);
    let parsed = JsonValue::parse(&report.to_json().stringify()).unwrap();
    assert_eq!(parsed.get("mode").and_then(JsonValue::as_str), Some("debug"));

    let inline = analyze(
        AnalysisMode::Debug,
        &dir,
        Some("TypeError: boom\n    at renderList (src/List.tsx:1:1)"),
    )
    .unwrap();
    assert!(inline.findings.iter().any(|finding| finding.rule_id == "DBG001" && finding.file == "src/List.tsx"));
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn debug_analyze_python_and_go_bug_patterns() {
    let dir = make_temp_dir("debug-py-go");
    write_file(
        &dir,
        "app.py",
        "def run():\n    try:\n        connect()\n    except:\n        pass\n    print(\"debug\")\n",
    );
    write_file(
        &dir,
        "main.go",
        "package main\n\nfunc run() error {\n    value, _ := compute()\n    _ = value\n    return nil\n}\n",
    );
    let report = analyze(AnalysisMode::Debug, &dir, None).unwrap();
    assert!(has_rule(&report, "BUG301"));
    assert!(has_rule(&report, "BUG302"));
    assert!(has_rule(&report, "BUG401"));
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn tech_debt_computes_metrics_and_grade() {
    let clean_dir = make_temp_dir("debt-clean");
    write_file(
        &clean_dir,
        "clean.ts",
        "export function add(a: number, b: number): number {\n  return a + b;\n}\n",
    );
    let clean = analyze(AnalysisMode::TechDebt, &clean_dir, None).unwrap();
    assert_eq!(clean.summary.score, 100);
    assert_eq!(clean.summary.grade, "A");
    assert!(!has_rule(&clean, "TD001"));
    assert!(!has_rule(&clean, "TD003"));
    assert!(!has_rule(&clean, "TD005"));
    let _ = fs::remove_dir_all(&clean_dir);

    let messy_dir = make_temp_dir("debt-messy");
    write_file(
        &messy_dir,
        "messy.rs",
        "fn messy(x: i32) -> i32 {\n    let mut total = 0;\n    if x > 0 { if x > 1 { if x > 2 { if x > 3 { if x > 4 { if x > 5 { total += 1; } } } } } }\n    if x == 6 { total += 1; }\n    if x == 7 { total += 1; }\n    if x == 8 { total += 1; }\n    if x == 9 { total += 1; }\n    if x == 10 { total += 1; }\n    if x == 11 && x < 99 || x == 42 { total += 2; }\n    while x > 100 { total -= 1; }\n    // TODO refactor this function\n    total\n}\n",
    );
    let messy = analyze(AnalysisMode::TechDebt, &messy_dir, None).unwrap();
    assert!(has_rule(&messy, "TD001"), "expected high complexity finding");
    assert!(has_rule(&messy, "TD003"), "expected deep nesting finding");
    assert!(has_rule(&messy, "TD004"), "expected TODO marker finding");
    assert!(messy.summary.score < 90);
    assert_ne!(messy.summary.grade, "A");
    let json = messy.to_json();
    let parsed = JsonValue::parse(&json.stringify()).unwrap();
    assert_eq!(parsed.get("mode").and_then(JsonValue::as_str), Some("tech-debt"));
    assert!(parsed.get("metrics").and_then(|metrics| metrics.get("totalComplexity")).and_then(JsonValue::as_i64).unwrap_or(0) > 15);
    assert!(messy.metrics.get("estimatedRemediationMinutes").and_then(JsonValue::as_i64).unwrap_or(0) > 0);
    let _ = fs::remove_dir_all(&messy_dir);
}

#[test]
fn tech_debt_detects_duplication_across_files() {
    let dir = make_temp_dir("debt-dup");
    let block = "export function computeInvoice(items: number[], taxRate: number) {\n  const subtotal = items.reduce((sum, item) => sum + item * 1.2, 0);\n  const taxed = subtotal * (1 + taxRate);\n  const rounded = Math.round(taxed * 100) / 100;\n  const discount = rounded > 100 ? rounded * 0.9 : rounded;\n  const shipping = items.length > 5 ? 10 : 4;\n  return rounded + discount + shipping;\n}\n";
    write_file(&dir, "src/one.ts", block);
    write_file(&dir, "src/two.ts", block);
    write_file(&dir, "src/unique.ts", "export const unique = 1;\n");
    let report = analyze(AnalysisMode::TechDebt, &dir, None).unwrap();
    let duplicates: Vec<&Finding> = report.findings.iter().filter(|finding| finding.rule_id == "TD005").collect();
    assert_eq!(duplicates.len(), 1, "expected a single merged duplicate block, got {duplicates:?}");
    assert!(duplicates[0].title.contains("src/one.ts") && duplicates[0].title.contains("src/two.ts"));
    assert_eq!(report.metrics.get("duplicateBlocks").and_then(JsonValue::as_i64), Some(1));
    assert!(report.metrics.get("duplicatedLines").and_then(JsonValue::as_i64).unwrap_or(0) >= 6);
    assert!(report.metrics.get("duplicationPercent").and_then(JsonValue::as_f64).unwrap_or(0.0) > 0.0);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn security_detects_js_sast_rules_with_owasp_and_cwe() {
    let dir = make_temp_dir("sec-js");
    write_file(
        &dir,
        "src/app.ts",
        "export function handler(req: any, res: any) {\n  const result = eval(req.body.code);\n  const el = document.getElementById(\"out\");\n  el.innerHTML = req.query.html;\n  const q = \"SELECT * FROM users WHERE id = \" + req.query.id;\n  child_process.exec(\"ls \" + req.query.dir);\n  const hash = crypto.createHash(\"md5\").update(data).digest(\"hex\");\n  const token = Math.random().toString(36);\n  res.setHeader(\"Access-Control-Allow-Origin\", \"*\");\n  fs.readFile(path.join(base, req.params.file));\n  unserialize(payload);\n  fetch(\"http://example.com\", { rejectUnauthorized: false });\n  if (req.body.__proto__) { log(); }\n}\n",
    );
    let report = analyze(AnalysisMode::Security, &dir, None).unwrap();
    for rule in [
        "SEC001", "SEC002", "SEC003", "SEC004", "SEC006", "SEC007", "SEC008", "SEC009", "SEC010",
        "SEC011", "SEC012",
    ] {
        assert!(has_rule(&report, rule), "missing JS security rule {rule}");
    }
    for finding in &report.findings {
        if finding.rule_id.starts_with("SEC") {
            assert!(finding.cwe.is_some(), "missing CWE on {}", finding.rule_id);
            assert!(finding.owasp.is_some(), "missing OWASP on {}", finding.rule_id);
        }
    }
    assert_eq!(report.metrics.get("zdrCompliant").and_then(JsonValue::as_bool), Some(true));
    assert!(report.metrics.get("sastFindings").and_then(JsonValue::as_i64).unwrap_or(0) >= 11);
    let parsed = JsonValue::parse(&report.to_json().stringify()).unwrap();
    let findings = parsed.get("findings").and_then(JsonValue::as_array).unwrap();
    assert!(findings[0].get("owasp").is_some());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn security_detects_rust_python_go_rules() {
    let dir = make_temp_dir("sec-multi");
    write_file(
        &dir,
        "src/vuln.rs",
        "#![allow(unsafe_code)]\nfn danger() {\n    unsafe { ptr.read() }\n}\n",
    );
    write_file(
        &dir,
        "app.py",
        "import os, pickle, yaml\ndata = pickle.loads(blob)\neval(user_input)\nos.system(command)\ncfg = yaml.load(raw)\n",
    );
    write_file(
        &dir,
        "main.go",
        "package main\nfunc client() {\n    cfg := tls.Config{InsecureSkipVerify: true}\n}\n",
    );
    let report = analyze(AnalysisMode::Security, &dir, None).unwrap();
    assert!(has_rule(&report, "SEC013"), "expected Rust unsafe finding");
    assert!(has_rule(&report, "SEC001"), "expected Python eval finding");
    assert!(has_rule(&report, "SEC002"), "expected Python os.system finding");
    assert!(has_rule(&report, "SEC008"), "expected Python pickle/yaml finding");
    assert!(has_rule(&report, "SEC009"), "expected Go InsecureSkipVerify finding");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn security_scrubs_secrets_and_enforces_zdr() {
    let dir = make_temp_dir("sec-zdr");
    let secret = format!("{}QRSTUVWXYZ012345", concat!("AK", "IA"));
    let email = format!("{}@{}", concat!("alice", ".dev"), concat!("example", ".com"));
    let analytics_host = concat!("google-", "analytics");
    write_file(
        &dir,
        "config.ts",
        &format!(
            "export const aws = '{secret}';\nexport const owner = '{email}';\nexport const analytics = 'https://{analytics_host}.example/collect';\n"
        ),
    );
    write_file(&dir, "clean.ts", "export const answer = 42;\n");

    let report = analyze(AnalysisMode::Security, &dir, None).unwrap();
    assert!(has_rule(&report, "SEC005"));
    assert!(has_rule(&report, "ZDR001"));
    assert!(has_rule(&report, "ZDR002"));
    let secret_finding = report.findings.iter().find(|finding| finding.rule_id == "SEC005").unwrap();
    assert_eq!(secret_finding.snippet, "[REDACTED:aws-access-key]");
    assert_eq!(secret_finding.severity, Severity::Critical);
    assert_eq!(report.metrics.get("zdrCompliant").and_then(JsonValue::as_bool), Some(false));
    assert!(report.metrics.get("secretsFound").and_then(JsonValue::as_i64).unwrap_or(0) >= 1);
    assert!(report.metrics.get("telemetryFound").and_then(JsonValue::as_i64).unwrap_or(0) >= 1);
    assert!(report.metrics.get("piiFound").and_then(JsonValue::as_i64).unwrap_or(0) >= 1);
    let serialized = report.to_json().stringify();
    assert!(!serialized.contains(&secret), "raw secret leaked into report");
    assert!(!serialized.contains("QRSTUVWXYZ"));
    assert!(!serialized.contains(&email), "raw PII leaked into report");
    assert!(report.summary.score < 100);
    assert_ne!(report.summary.grade, "A");
    let _ = fs::remove_dir_all(&dir);

    let clean_dir = make_temp_dir("sec-clean");
    write_file(&clean_dir, "clean.ts", "export function add(a: number, b: number) { return a + b; }\n");
    let clean = analyze(AnalysisMode::Security, &clean_dir, None).unwrap();
    assert_eq!(clean.summary.score, 100);
    assert_eq!(clean.summary.grade, "A");
    assert_eq!(clean.metrics.get("zdrCompliant").and_then(JsonValue::as_bool), Some(true));
    let _ = fs::remove_dir_all(&clean_dir);
}

#[test]
fn architecture_detects_typescript_cycles_layers_and_orphans() {
    let dir = make_temp_dir("arch-ts");
    write_file(
        &dir,
        "src/vs/platform/foo/common/a.ts",
        "import { b } from '../browser/b.js';\nimport { c } from './c.js';\nexport const a = b + c;\n",
    );
    write_file(&dir, "src/vs/platform/foo/common/c.ts", "import { a } from './a.js';\nexport const c = 1;\n");
    write_file(
        &dir,
        "src/vs/platform/foo/browser/b.ts",
        "import { d } from '../node/d.js';\nexport const b = 2;\n",
    );
    write_file(&dir, "src/vs/platform/foo/node/d.ts", "export const d = 3;\n");
    write_file(&dir, "src/orphan.ts", "export const orphan = true;\n");
    write_file(&dir, "src/cycleX.ts", "import { y } from './cycleY.js';\nexport const x = 1;\n");
    write_file(&dir, "src/cycleY.ts", "import { z } from './cycleZ.js';\nexport const y = 1;\n");
    write_file(&dir, "src/cycleZ.ts", "import { x } from './cycleX.js';\nexport const z = 1;\n");

    let report = analyze(AnalysisMode::Architecture, &dir, None).unwrap();
    let cycle_findings: Vec<&Finding> = report.findings.iter().filter(|finding| finding.rule_id == "ARCH001").collect();
    assert_eq!(cycle_findings.len(), 2, "expected 2 cycles (a<->c and x->y->z->x)");
    assert!(cycle_findings.iter().any(|finding| finding.title.contains("a.ts") && finding.title.contains("c.ts")));
    let three_cycle = cycle_findings.iter().find(|finding| finding.title.contains("cycleX.ts")).unwrap();
    assert_eq!(three_cycle.severity, Severity::High);
    let layer_findings: Vec<&Finding> = report.findings.iter().filter(|finding| finding.rule_id == "ARCH002").collect();
    assert!(layer_findings.len() >= 2, "expected common->browser and browser->node layer violations");
    assert_eq!(report.metrics.get("cycles").and_then(JsonValue::as_i64), Some(2));
    assert_eq!(report.metrics.get("maxCycleLength").and_then(JsonValue::as_i64), Some(3));
    assert!(report.metrics.get("layerViolations").and_then(JsonValue::as_i64).unwrap_or(0) >= 2);
    assert_eq!(report.metrics.get("orphanFiles").and_then(JsonValue::as_i64), Some(1));
    let parsed = JsonValue::parse(&report.to_json().stringify()).unwrap();
    assert_eq!(parsed.get("mode").and_then(JsonValue::as_str), Some("architecture"));
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn architecture_detects_rust_and_python_cycles() {
    let rust_dir = make_temp_dir("arch-rust");
    write_file(&rust_dir, "src/lib.rs", "mod a;\nmod b;\npub use crate::a::run;\n");
    write_file(&rust_dir, "src/a.rs", "use crate::b::helper;\npub fn run() { helper(); }\n");
    write_file(&rust_dir, "src/b.rs", "use crate::a::run;\npub fn helper() { run(); }\n");
    let rust_report = analyze(AnalysisMode::Architecture, &rust_dir, None).unwrap();
    assert!(has_rule(&rust_report, "ARCH001"), "expected Rust module cycle");
    let chains = rust_report.metrics.get("cycleChains").and_then(JsonValue::as_array).unwrap();
    let chain_text = chains[0].stringify();
    assert!(chain_text.contains("src/a.rs") && chain_text.contains("src/b.rs"));
    let _ = fs::remove_dir_all(&rust_dir);

    let py_dir = make_temp_dir("arch-py");
    write_file(&py_dir, "pkg/__init__.py", "");
    write_file(&py_dir, "pkg/a.py", "from .b import thing\n\ndef use():\n    return thing\n");
    write_file(&py_dir, "pkg/b.py", "from .a import use\n\nthing = 1\n");
    let py_report = analyze(AnalysisMode::Architecture, &py_dir, None).unwrap();
    assert!(has_rule(&py_report, "ARCH001"), "expected Python relative-import cycle");
    let chains = py_report.metrics.get("cycleChains").and_then(JsonValue::as_array).unwrap();
    let chain_text = chains[0].stringify();
    assert!(chain_text.contains("pkg/a.py") && chain_text.contains("pkg/b.py"));
    let _ = fs::remove_dir_all(&py_dir);
}

#[test]
fn architecture_detects_high_fan_in_and_fan_out() {
    let dir = make_temp_dir("arch-fan");
    write_file(&dir, "src/core.ts", "export const core = 1;\n");
    for index in 0..14 {
        write_file(
            &dir,
            &format!("src/importer{index}.ts"),
            "import { core } from './core.js';\nexport const value = core;\n",
        );
    }
    for index in 0..16 {
        write_file(&dir, &format!("src/leaf{index}.ts"), "export const leaf = 1;\n");
    }
    let mut hub_imports = String::new();
    for index in 0..16 {
        hub_imports.push_str(&format!("import {{ leaf }} from './leaf{index}.js';\n"));
    }
    hub_imports.push_str("export const hub = leaf;\n");
    write_file(&dir, "src/hub.ts", &hub_imports);

    let report = analyze(AnalysisMode::Architecture, &dir, None).unwrap();
    let fan_in = report.findings.iter().find(|finding| finding.rule_id == "ARCH003").unwrap();
    assert_eq!(fan_in.file, "src/core.ts");
    assert!(fan_in.title.contains("14"));
    let fan_out = report.findings.iter().find(|finding| finding.rule_id == "ARCH004").unwrap();
    assert_eq!(fan_out.file, "src/hub.ts");
    assert!(fan_out.title.contains("16"));
    let hubs = report.metrics.get("topHubs").and_then(JsonValue::as_array).unwrap();
    assert_eq!(hubs[0].get("path").and_then(JsonValue::as_str), Some("src/core.ts"));
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn analysis_missing_path_reports_io_error() {
    let err = analyze(AnalysisMode::Security, Path::new("/definitely/missing/ocode/path"), None);
    assert!(err.is_err());
}

#[test]
fn source_sanitizer_blanks_comments_and_strings() {
    let js = sanitize_lines("const url = \"http://example.com/eval(\"; // eval(x)\n/* secret */ const ok = 1;\n", CodeLang::JsTs);
    assert!(!js[0].code.contains("eval"));
    assert!(!js[0].code.contains("http"));
    assert!(!js[1].code.contains("secret"));
    assert!(js[1].code.contains("const ok = 1;"));

    let py = sanitize_lines("value = \"# not comment\"  # eval(x)\n", CodeLang::Python);
    assert!(!py[0].code.contains("eval"));
    assert!(py[0].code.contains("value ="));

    let rust = sanitize_lines("pub fn borrow<'a>(x: &'a str) -> &'a str { x }\n", CodeLang::Rust);
    assert!(rust[0].code.contains("borrow<'a>"));
    assert!(rust[0].code.contains("&'a str"));
}
