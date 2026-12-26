// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

use ocode_json::JsonValue;
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

fn binary() -> &'static str {
    env!("CARGO_BIN_EXE_ocode-core")
}

fn make_temp_dir(label: &str) -> PathBuf {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "ocode-core-it-{}-{}-{}",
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

fn json_string(value: &str) -> String {
    JsonValue::str(value).stringify()
}

fn list_files_snapshot(root: &Path) -> Vec<String> {
    fn walk(root: &Path, dir: &Path, out: &mut Vec<String>) {
        let mut entries: Vec<PathBuf> = fs::read_dir(dir)
            .map(|iter| iter.flatten().map(|entry| entry.path()).collect())
            .unwrap_or_default();
        entries.sort();
        for path in entries {
            if path.is_dir() {
                walk(root, &path, out);
            } else {
                out.push(
                    path.strip_prefix(root)
                        .unwrap_or(&path)
                        .to_string_lossy()
                        .replace('\\', "/"),
                );
            }
        }
    }
    let mut out = Vec::new();
    walk(root, root, &mut out);
    out.sort();
    out
}

#[test]
fn binary_version_subcommand_outputs_valid_json() {
    let output = Command::new(binary())
        .arg("version")
        .output()
        .expect("run ocode-core version");
    assert!(output.status.success());
    let stdout = String::from_utf8(output.stdout).expect("utf8");
    let version = JsonValue::parse(stdout.trim()).expect("version must be JSON");
    assert_eq!(version.get("name").and_then(JsonValue::as_str), Some("ocode-core"));
    assert_eq!(version.get("version").and_then(JsonValue::as_str), Some("1.152.0"));
    assert_eq!(version.get("rust").and_then(JsonValue::as_bool), Some(true));
    assert_eq!(version.get("memorySafe").and_then(JsonValue::as_bool), Some(true));
    assert_eq!(
        version.get("zdr").and_then(JsonValue::as_str),
        Some("strict-zero-data-retention")
    );
    let modules = version.get("modules").and_then(JsonValue::as_array).unwrap();
    assert_eq!(modules.len(), 8);
}

#[test]
fn binary_persistent_rpc_pipeline_handles_all_methods() {
    let dir = make_temp_dir("pipeline");
    write_file(
        &dir,
        "notes/rust.md",
        "---\ntitle: Rust Core\ntags: [rust]\n---\nMemory safety with [[ZDR]] and BM25.\n",
    );
    write_file(
        &dir,
        "notes/zdr.md",
        "---\ntitle: ZDR Policy\ntags: [zdr]\n---\nStrict zero data retention for [[rust]].\n",
    );
    write_file(
        &dir,
        "src/app.ts",
        "export function add(a: number, b: number): number {\n  return a + b;\n}\n",
    );
    let before = list_files_snapshot(&dir);
    let path_json = json_string(&dir.to_string_lossy());

    let mut requests: Vec<String> = vec![
        r#"{"jsonrpc":"2.0","id":1,"method":"ping","params":{}}"#.to_owned(),
        r#"{"jsonrpc":"2.0","id":"v","method":"version"}"#.to_owned(),
        r#"{"jsonrpc":"2.0","id":2,"method":"titlecase","params":{"text":"open file..."}}"#.to_owned(),
        r#"{"jsonrpc":"2.0","id":3,"method":"titlecase","params":{"text":"dosya ve klasör için ayarlar"}}"#.to_owned(),
        r#"{"jsonrpc":"2.0","id":4,"method":"swarm.plan","params":{"mode":"swarm","goal":"build rust core with tests"}}"#.to_owned(),
        r#"{"jsonrpc":"2.0","id":5,"method":"swarm.checkLocks","params":{"locks":[{"agentId":"a","pattern":"rust/crates/**"},{"agentId":"b","paths":["src/**"]}]}}"#.to_owned(),
        r#"{"jsonrpc":"2.0","id":6,"method":"engines.godot","params":{"prompt":"3d platformer with player and floor"}}"#.to_owned(),
        r#"{"jsonrpc":"2.0","id":7,"method":"engines.blender","params":{"prompt":"O Code logo"}}"#.to_owned(),
        r#"{"jsonrpc":"2.0","id":8,"method":"engines.motion","params":{"prompt":"fade slide spring"}}"#.to_owned(),
        format!(
            r#"{{"jsonrpc":"2.0","id":9,"method":"analyze","params":{{"mode":"tech-debt","path":{path_json}}}}}"#
        ),
        format!(
            r#"{{"jsonrpc":"2.0","id":10,"method":"brain.index","params":{{"path":{path_json}}}}}"#
        ),
        format!(
            r#"{{"jsonrpc":"2.0","id":11,"method":"brain.search","params":{{"path":{path_json},"query":"retention","limit":3,"contextPack":true}}}}"#
        ),
        format!(
            r#"{{"jsonrpc":"2.0","id":12,"method":"zdr.audit","params":{{"path":{path_json}}}}}"#
        ),
        // Notification (no id): must not produce a response.
        r#"{"jsonrpc":"2.0","method":"ping"}"#.to_owned(),
        r#"{"jsonrpc":"2.0","id":13,"method":"unknown.method","params":{}}"#.to_owned(),
        "this is not json".to_owned(),
        r#"{"jsonrpc":"2.0","id":14,"method":"titlecase","params":{}}"#.to_owned(),
    ];
    requests.retain(|line| !line.is_empty());
    let input = format!("{}\n", requests.join("\n"));

    let mut child = Command::new(binary())
        .arg("--rpc")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn ocode-core --rpc");
    {
        let stdin = child.stdin.as_mut().expect("stdin");
        stdin.write_all(input.as_bytes()).expect("write requests");
        stdin.flush().expect("flush requests");
    }
    drop(child.stdin.take());
    let output = child.wait_with_output().expect("wait for daemon");
    assert!(
        output.status.success(),
        "daemon failed: stderr={}",
        String::from_utf8_lossy(&output.stderr)
    );
    let stdout = String::from_utf8(output.stdout).expect("utf8 stdout");
    let lines: Vec<&str> = stdout.lines().collect();
    assert_eq!(
        lines.len(),
        16,
        "expected 16 responses (notification suppressed), got {}:\n{}",
        lines.len(),
        stdout
    );
    let responses: Vec<JsonValue> = lines
        .iter()
        .map(|line| JsonValue::parse(line).expect("each response must be JSON"))
        .collect();

    let mut by_number: HashMap<i64, &JsonValue> = HashMap::new();
    let mut string_ids: HashMap<String, &JsonValue> = HashMap::new();
    let mut null_errors: Vec<&JsonValue> = Vec::new();
    for response in &responses {
        assert_eq!(response.get("jsonrpc").and_then(JsonValue::as_str), Some("2.0"));
        let id = response.get("id").expect("response id");
        if let Some(number) = id.as_i64() {
            by_number.insert(number, response);
        } else if let Some(text) = id.as_str() {
            string_ids.insert(text.to_owned(), response);
        } else {
            null_errors.push(response);
        }
    }
    assert_eq!(null_errors.len(), 1, "only the parse error should have null id");
    assert_eq!(
        null_errors[0]
            .get("error")
            .and_then(|error| error.get("code"))
            .and_then(JsonValue::as_i64),
        Some(-32700)
    );

    assert_eq!(
        by_number[&1]
            .get("result")
            .and_then(|r| r.get("pong"))
            .and_then(JsonValue::as_bool),
        Some(true)
    );
    assert_eq!(
        string_ids["v"]
            .get("result")
            .and_then(|r| r.get("version"))
            .and_then(JsonValue::as_str),
        Some("1.152.0")
    );
    assert_eq!(
        by_number[&2]
            .get("result")
            .and_then(|r| r.get("text"))
            .and_then(JsonValue::as_str),
        Some("Open File...")
    );
    assert_eq!(
        by_number[&3]
            .get("result")
            .and_then(|r| r.get("text"))
            .and_then(JsonValue::as_str),
        Some("Dosya ve Klasör için Ayarlar")
    );
    let plan = by_number[&4].get("result").unwrap();
    assert_eq!(plan.get("tasks").and_then(JsonValue::as_array).map(|t| t.len()), Some(6));
    assert_eq!(plan.get("locks").and_then(JsonValue::as_array).map(|l| l.len()), Some(4));
    let locks = by_number[&5].get("result").unwrap();
    assert_eq!(locks.get("safe").and_then(JsonValue::as_bool), Some(true));
    assert_eq!(locks.get("lockCount").and_then(JsonValue::as_i64), Some(2));

    let godot = by_number[&6].get("result").unwrap();
    assert_eq!(godot.get("engine").and_then(JsonValue::as_str), Some("godot"));
    assert!(godot.get("scene").and_then(JsonValue::as_str).unwrap().contains("name=\"Player\""));
    let blender = by_number[&7].get("result").unwrap();
    assert_eq!(blender.get("shape").and_then(JsonValue::as_str), Some("ocode-logo"));
    assert_eq!(
        blender
            .get("stats")
            .and_then(|stats| stats.get("watertight"))
            .and_then(JsonValue::as_bool),
        Some(true)
    );
    let motion = by_number[&8].get("result").unwrap();
    assert!(motion.get("css").and_then(JsonValue::as_str).unwrap().contains("@keyframes ocode-fade-slide-spring"));
    assert_eq!(
        by_number[&9].get("result").and_then(|r| r.get("mode")).and_then(JsonValue::as_str),
        Some("tech-debt")
    );
    assert_eq!(
        by_number[&10]
            .get("result")
            .and_then(|r| r.get("noteCount"))
            .and_then(JsonValue::as_i64),
        Some(2)
    );
    let search = by_number[&11].get("result").unwrap();
    assert_eq!(search.get("hits").and_then(JsonValue::as_array).map(|h| h.len()), Some(1));
    assert!(search.get("contextPack").and_then(JsonValue::as_str).unwrap().contains("Backlinks"));
    let audit = by_number[&12].get("result").unwrap();
    assert_eq!(
        audit.get("attestation").and_then(JsonValue::as_str).map(str::len),
        Some(64)
    );

    assert_eq!(
        by_number[&13]
            .get("error")
            .and_then(|error| error.get("code"))
            .and_then(JsonValue::as_i64),
        Some(-32601)
    );
    assert_eq!(
        by_number[&14]
            .get("error")
            .and_then(|error| error.get("code"))
            .and_then(JsonValue::as_i64),
        Some(-32602)
    );

    // Zero disk state: the daemon must not create or modify files.
    let after = list_files_snapshot(&dir);
    assert_eq!(before, after, "ocode-core --rpc must keep zero disk state");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn binary_interactive_rpc_round_trips_have_low_latency() {
    let mut child = Command::new(binary())
        .arg("--rpc")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn ocode-core --rpc");
    let mut stdin = child.stdin.take().expect("stdin");
    let stdout = child.stdout.take().expect("stdout");
    let mut reader = BufReader::new(stdout);

    let started = Instant::now();
    writeln!(stdin, r#"{{"jsonrpc":"2.0","id":1,"method":"ping","params":{{}}}}"#).unwrap();
    stdin.flush().unwrap();
    let mut line = String::new();
    reader.read_line(&mut line).unwrap();
    let first_rtt = started.elapsed();
    let first = JsonValue::parse(line.trim()).expect("ping response");
    assert_eq!(
        first.get("result").and_then(|r| r.get("pong")).and_then(JsonValue::as_bool),
        Some(true)
    );
    assert!(first_rtt < Duration::from_secs(5), "first ping RTT too high: {first_rtt:?}");

    let warm_started = Instant::now();
    writeln!(
        stdin,
        r#"{{"jsonrpc":"2.0","id":2,"method":"titlecase","params":{{"text":"find and replace in files"}}}}"#
    )
    .unwrap();
    stdin.flush().unwrap();
    line.clear();
    reader.read_line(&mut line).unwrap();
    let warm_rtt = warm_started.elapsed();
    let second = JsonValue::parse(line.trim()).expect("titlecase response");
    assert_eq!(
        second
            .get("result")
            .and_then(|r| r.get("text"))
            .and_then(JsonValue::as_str),
        Some("Find and Replace in Files")
    );
    assert!(warm_rtt < Duration::from_secs(1), "warm RTT too high: {warm_rtt:?}");
    eprintln!("interactive RTT: first={first_rtt:?} warm={warm_rtt:?}");

    drop(stdin);
    let status = child.wait().expect("wait child");
    assert!(status.success());
}

#[test]
fn binary_cli_subcommands_work_end_to_end() {
    let title = Command::new(binary())
        .args(["titlecase", "open", "file..."])
        .output()
        .expect("titlecase");
    assert!(title.status.success());
    assert_eq!(String::from_utf8(title.stdout).unwrap().trim(), "Open File...");

    let dir = make_temp_dir("cli-e2e");
    write_file(
        &dir,
        "src/app.ts",
        "export function add(a: number, b: number) { return a + b; }\n",
    );
    let analyze = Command::new(binary())
        .args(["analyze", "--mode", "security", "--path", &dir.to_string_lossy()])
        .output()
        .expect("analyze");
    assert!(analyze.status.success());
    let report = JsonValue::parse(String::from_utf8(analyze.stdout).unwrap().trim()).unwrap();
    assert_eq!(report.get("mode").and_then(JsonValue::as_str), Some("security"));
    assert_eq!(
        report
            .get("metrics")
            .and_then(|metrics| metrics.get("zdrCompliant"))
            .and_then(JsonValue::as_bool),
        Some(true)
    );

    let blender = Command::new(binary())
        .args(["engine", "blender", "--prompt", "Generate the O Code logo"])
        .output()
        .expect("blender");
    assert!(blender.status.success());
    let bundle = JsonValue::parse(String::from_utf8(blender.stdout).unwrap().trim()).unwrap();
    assert_eq!(bundle.get("shape").and_then(JsonValue::as_str), Some("ocode-logo"));
    assert_eq!(
        bundle
            .get("stats")
            .and_then(|stats| stats.get("watertight"))
            .and_then(JsonValue::as_bool),
        Some(true)
    );

    let audit = Command::new(binary())
        .args(["zdr-audit", "--path", &dir.to_string_lossy()])
        .output()
        .expect("zdr-audit");
    assert!(audit.status.success());
    let audit_json = JsonValue::parse(String::from_utf8(audit.stdout).unwrap().trim()).unwrap();
    assert_eq!(
        audit_json.get("zdr").and_then(JsonValue::as_str),
        Some("strict-zero-data-retention")
    );
    let _ = fs::remove_dir_all(&dir);
}
