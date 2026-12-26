use super::*;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

fn make_temp_dir(label: &str) -> PathBuf {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "ocode-core-test-{}-{}-{}",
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
    fs::write(path, content).expect("write file");
}

fn rpc(server: &RpcServer, request: &str) -> JsonValue {
    let line = server.handle_line(request).expect("expected response");
    JsonValue::parse(&line).expect("response must be valid JSON")
}

fn rpc_error_code(response: &JsonValue) -> i64 {
    response
        .get("error")
        .and_then(|error| error.get("code"))
        .and_then(JsonValue::as_i64)
        .expect("expected JSON-RPC error code")
}

fn run_cli_vec(args: &[&str]) -> (i32, String, String) {
    let owned: Vec<String> = args.iter().map(|arg| (*arg).to_owned()).collect();
    let mut out = Vec::new();
    let mut err = Vec::new();
    let code = run_cli(&owned, &mut out, &mut err);
    (
        code,
        String::from_utf8(out).expect("utf8 stdout"),
        String::from_utf8(err).expect("utf8 stderr"),
    )
}

#[test]
fn version_json_matches_contract() {
    let version = version_json();
    assert_eq!(version.get("name").and_then(JsonValue::as_str), Some("ocode-core"));
    assert_eq!(version.get("version").and_then(JsonValue::as_str), Some("1.152.0"));
    assert_eq!(CORE_VERSION, "1.152.0");
    assert_eq!(version.get("rust").and_then(JsonValue::as_bool), Some(true));
    assert_eq!(version.get("memorySafe").and_then(JsonValue::as_bool), Some(true));
    assert_eq!(
        version.get("unsafeCodeForbidden").and_then(JsonValue::as_bool),
        Some(true)
    );
    assert_eq!(
        version.get("zdr").and_then(JsonValue::as_str),
        Some("strict-zero-data-retention")
    );
    let modules = version.get("modules").and_then(JsonValue::as_array).unwrap();
    assert_eq!(modules.len(), 8);
    for expected in CORE_MODULES {
        assert!(modules.iter().any(|module| module.as_str() == Some(expected)));
    }
    assert_eq!(
        version.get("externalDependencies").and_then(JsonValue::as_i64),
        Some(0)
    );
    let parsed = JsonValue::parse(&version.stringify()).unwrap();
    assert_eq!(parsed.get("name").and_then(JsonValue::as_str), Some("ocode-core"));
}

#[test]
fn rpc_ping_version_and_titlecase() {
    let server = RpcServer::new();
    let ping = rpc(&server, r#"{"jsonrpc":"2.0","id":1,"method":"ping","params":{}}"#);
    assert_eq!(ping.get("jsonrpc").and_then(JsonValue::as_str), Some("2.0"));
    assert_eq!(ping.get("id").and_then(JsonValue::as_i64), Some(1));
    let pong = ping.get("result").unwrap();
    assert_eq!(pong.get("pong").and_then(JsonValue::as_bool), Some(true));
    assert_eq!(
        pong.get("zdr").and_then(JsonValue::as_str),
        Some("strict-zero-data-retention")
    );
    assert_eq!(pong.get("zeroDiskState").and_then(JsonValue::as_bool), Some(true));

    let version = rpc(&server, r#"{"jsonrpc":"2.0","id":"v","method":"version"}"#);
    assert_eq!(version.get("id").and_then(JsonValue::as_str), Some("v"));
    assert_eq!(
        version
            .get("result")
            .and_then(|result| result.get("name"))
            .and_then(JsonValue::as_str),
        Some("ocode-core")
    );

    let title = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":3,"method":"titlecase","params":{"text":"open file..."}}"#,
    );
    let result = title.get("result").unwrap();
    assert_eq!(result.get("text").and_then(JsonValue::as_str), Some("Open File..."));
    assert_eq!(result.get("locale").and_then(JsonValue::as_str), Some("en"));
    assert_eq!(result.get("changed").and_then(JsonValue::as_bool), Some(true));

    let turkish = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":4,"method":"titlecase","params":{"text":"dosya ve klasör için ayarlar"}}"#,
    );
    let tr_result = turkish.get("result").unwrap();
    assert_eq!(
        tr_result.get("text").and_then(JsonValue::as_str),
        Some("Dosya ve Klasör için Ayarlar")
    );
    assert_eq!(tr_result.get("locale").and_then(JsonValue::as_str), Some("tr"));
    assert_eq!(tr_result.get("turkish").and_then(JsonValue::as_bool), Some(true));

    let sentence = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":5,"method":"titlecase","params":{"text":"Controls the font size in pixels."}}"#,
    );
    assert_eq!(
        sentence.get("result").and_then(|r| r.get("sentence")).and_then(JsonValue::as_bool),
        Some(true)
    );
}

#[test]
fn rpc_errors_follow_json_rpc_2_0() {
    let server = RpcServer::new();

    let parse_error_line = server.handle_line("{not json").expect("parse error response");
    let parse_error = JsonValue::parse(&parse_error_line).unwrap();
    assert_eq!(rpc_error_code(&parse_error), -32700);
    assert!(parse_error.get("id").unwrap().is_null());

    let unknown = rpc(&server, r#"{"jsonrpc":"2.0","id":1,"method":"nope"}"#);
    assert_eq!(rpc_error_code(&unknown), -32601);

    let missing_param = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":2,"method":"titlecase","params":{}}"#,
    );
    assert_eq!(rpc_error_code(&missing_param), -32602);

    let bad_params_type = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":3,"method":"ping","params":[1,2]}"#,
    );
    assert_eq!(rpc_error_code(&bad_params_type), -32602);

    let bad_version = rpc(&server, r#"{"jsonrpc":"1.0","id":4,"method":"ping"}"#);
    assert_eq!(rpc_error_code(&bad_version), -32600);

    let non_object = rpc(&server, "[1, 2, 3]");
    assert_eq!(rpc_error_code(&non_object), -32600);
    assert!(non_object.get("id").unwrap().is_null());

    let missing_method = rpc(&server, r#"{"jsonrpc":"2.0","id":5}"#);
    assert_eq!(rpc_error_code(&missing_method), -32600);

    // Notifications (no id) produce no response; empty lines produce no response.
    assert!(server
        .handle_line(r#"{"jsonrpc":"2.0","method":"ping","params":{}}"#)
        .is_none());
    assert!(server.handle_line("   ").is_none());

    // Explicit null id is echoed.
    let null_id = rpc(&server, r#"{"jsonrpc":"2.0","id":null,"method":"ping"}"#);
    assert!(null_id.get("id").unwrap().is_null());
    assert!(null_id.get("result").and_then(|r| r.get("pong")).and_then(JsonValue::as_bool).is_some());
}

#[test]
fn rpc_analyze_all_modes() {
    let dir = make_temp_dir("rpc-analyze");
    write_file(
        &dir,
        "src/clean.ts",
        "export function add(a: number, b: number): number {\n  return a + b;\n}\n",
    );
    write_file(
        &dir,
        "src/debt.rs",
        "fn messy(x: i32) -> i32 {\n    if x > 0 { if x > 1 { if x > 2 { if x > 3 { if x > 4 { if x > 5 { return 1; } } } } } }\n    // TODO cleanup\n    x\n}\n",
    );
    write_file(
        &dir,
        "crash.log",
        "TypeError: Cannot read properties of undefined\n    at add (src/clean.ts:1:1)\n",
    );
    let path_json = JsonValue::str(dir.to_string_lossy().to_string()).stringify();
    let server = RpcServer::new();
    for mode in ["debug", "tech-debt", "security", "architecture"] {
        let request = format!(
            r#"{{"jsonrpc":"2.0","id":1,"method":"analyze","params":{{"mode":"{mode}","path":{path_json}}}}}"#
        );
        let response = rpc(&server, &request);
        let result = response.get("result").unwrap_or_else(|| panic!("missing result for {mode}: {response:?}"));
        assert_eq!(result.get("mode").and_then(JsonValue::as_str), Some(mode));
        assert!(result.get("findings").and_then(JsonValue::as_array).is_some());
        assert!(result.get("summary").and_then(|s| s.get("grade")).and_then(JsonValue::as_str).is_some());
        assert!(result.get("metrics").is_some());
        assert!(result.get("filesScanned").and_then(JsonValue::as_i64).unwrap_or(0) >= 2);
    }
    let debug_response = rpc(
        &server,
        &format!(
            r#"{{"jsonrpc":"2.0","id":2,"method":"analyze","params":{{"mode":"debug","path":{path_json},"text":"TypeError: boom\n    at add (src/clean.ts:1:1)"}}}}"#
        ),
    );
    assert!(debug_response
        .get("result")
        .and_then(|r| r.get("findings"))
        .and_then(JsonValue::as_array)
        .unwrap()
        .iter()
        .any(|finding| finding.get("ruleId").and_then(JsonValue::as_str) == Some("DBG001")));

    let invalid_mode = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":3,"method":"analyze","params":{"mode":"bogus","path":"."}}"#,
    );
    assert_eq!(rpc_error_code(&invalid_mode), -32602);

    let missing_path = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":4,"method":"analyze","params":{"mode":"security","path":"/definitely/missing/ocode-dir"}}"#,
    );
    assert_eq!(rpc_error_code(&missing_path), -32000);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn rpc_brain_index_and_search() {
    let dir = make_temp_dir("rpc-brain");
    write_file(
        &dir,
        "notes/rust.md",
        "---\ntitle: Rust Core\ntags: [rust]\n---\n# Rust Core\nMemory safety with [[ZDR]] and BM25 search.\n",
    );
    write_file(
        &dir,
        "notes/zdr.md",
        "---\ntitle: ZDR Policy\ntags: [zdr, güvenlik]\n---\n# ZDR Policy\nStrict zero data retention for [[rust]].\n",
    );
    let path_json = JsonValue::str(dir.to_string_lossy().to_string()).stringify();
    let server = RpcServer::new();
    let index = rpc(
        &server,
        &format!(
            r#"{{"jsonrpc":"2.0","id":1,"method":"brain.index","params":{{"path":{path_json}}}}}"#
        ),
    );
    let index_result = index.get("result").unwrap();
    assert_eq!(index_result.get("noteCount").and_then(JsonValue::as_i64), Some(2));
    assert_eq!(index_result.get("orphanCount").and_then(JsonValue::as_i64), Some(0));

    let search = rpc(
        &server,
        &format!(
            r#"{{"jsonrpc":"2.0","id":2,"method":"brain.search","params":{{"path":{path_json},"query":"retention","limit":3,"contextPack":true}}}}"#
        ),
    );
    let search_result = search.get("result").unwrap();
    let hits = search_result.get("hits").and_then(JsonValue::as_array).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].get("path").and_then(JsonValue::as_str), Some("notes/zdr.md"));
    let pack = search_result.get("contextPack").and_then(JsonValue::as_str).unwrap();
    assert!(pack.contains("ZDR Policy"));
    assert!(pack.contains("Backlinks"));
    assert!(pack.contains("Rust Core"));

    let turkish_search = rpc(
        &server,
        &format!(
            r#"{{"jsonrpc":"2.0","id":3,"method":"brain.search","params":{{"path":{path_json},"query":"guvenlik"}}}}"#
        ),
    );
    assert_eq!(
        turkish_search
            .get("result")
            .and_then(|r| r.get("hits"))
            .and_then(JsonValue::as_array)
            .map(|h| h.len()),
        Some(1)
    );

    let missing_query = rpc(
        &server,
        &format!(r#"{{"jsonrpc":"2.0","id":4,"method":"brain.search","params":{{"path":{path_json}}}}}"#),
    );
    assert_eq!(rpc_error_code(&missing_query), -32602);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn rpc_swarm_plan_and_check_locks() {
    let server = RpcServer::new();
    let plan = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":1,"method":"swarm.plan","params":{"mode":"swarm","goal":"build rust core with tests"}}"#,
    );
    let result = plan.get("result").unwrap();
    assert_eq!(result.get("mode").and_then(JsonValue::as_str), Some("swarm"));
    assert_eq!(result.get("tasks").and_then(JsonValue::as_array).map(|t| t.len()), Some(6));
    assert_eq!(result.get("locks").and_then(JsonValue::as_array).map(|l| l.len()), Some(4));
    assert_eq!(result.get("zdr").and_then(JsonValue::as_str), Some("strict-zero-data-retention"));

    let safe = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":2,"method":"swarm.checkLocks","params":{"locks":[{"agentId":"a","pattern":"rust/crates/**"},{"agentId":"b","paths":["src/vs/platform/ocode/**"]}]}}"#,
    );
    let safe_result = safe.get("result").unwrap();
    assert_eq!(safe_result.get("safe").and_then(JsonValue::as_bool), Some(true));
    assert_eq!(safe_result.get("conflictCount").and_then(JsonValue::as_i64), Some(0));
    assert_eq!(safe_result.get("lockCount").and_then(JsonValue::as_i64), Some(2));

    let conflict = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":3,"method":"swarm.checkLocks","params":{"locks":[{"agentId":"a","pattern":"src/**"},{"agentId":"b","pattern":"src/vs/a.ts"}]}}"#,
    );
    let conflict_result = conflict.get("result").unwrap();
    assert_eq!(conflict_result.get("safe").and_then(JsonValue::as_bool), Some(false));
    assert_eq!(conflict_result.get("conflictCount").and_then(JsonValue::as_i64), Some(1));
    let conflicts = conflict_result.get("conflicts").and_then(JsonValue::as_array).unwrap();
    assert_eq!(conflicts[0].get("agentA").and_then(JsonValue::as_str), Some("a"));
    assert_eq!(conflicts[0].get("patternB").and_then(JsonValue::as_str), Some("src/vs/a.ts"));

    let bad_entry = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":4,"method":"swarm.checkLocks","params":{"locks":[{"pattern":"src/**"}]}}"#,
    );
    assert_eq!(rpc_error_code(&bad_entry), -32602);
    let missing_locks = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":5,"method":"swarm.checkLocks","params":{}}"#,
    );
    assert_eq!(rpc_error_code(&missing_locks), -32602);
}

#[test]
fn rpc_engines_godot_blender_motion() {
    let server = RpcServer::new();
    let godot = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":1,"method":"engines.godot","params":{"prompt":"3d platformer with player and floor"}}"#,
    );
    let godot_result = godot.get("result").unwrap();
    assert_eq!(godot_result.get("engine").and_then(JsonValue::as_str), Some("godot"));
    assert_eq!(godot_result.get("rootType").and_then(JsonValue::as_str), Some("Node3D"));
    assert!(godot_result.get("scene").and_then(JsonValue::as_str).unwrap().contains("[gd_scene"));

    let blender = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":2,"method":"engines.blender","params":{"prompt":"O Code logo"}}"#,
    );
    let blender_result = blender.get("result").unwrap();
    assert_eq!(blender_result.get("engine").and_then(JsonValue::as_str), Some("blender"));
    assert_eq!(blender_result.get("shape").and_then(JsonValue::as_str), Some("ocode-logo"));
    assert_eq!(
        blender_result
            .get("stats")
            .and_then(|stats| stats.get("watertight"))
            .and_then(JsonValue::as_bool),
        Some(true)
    );
    assert!(blender_result.get("bpy").and_then(JsonValue::as_str).unwrap().contains("from_pydata"));

    let motion = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":3,"method":"engines.motion","params":{"prompt":"fade slide spring"}}"#,
    );
    let motion_result = motion.get("result").unwrap();
    assert_eq!(motion_result.get("engine").and_then(JsonValue::as_str), Some("motion"));
    assert!(motion_result.get("css").and_then(JsonValue::as_str).unwrap().contains("@keyframes"));
    assert!(motion_result.get("spring").map(|s| !s.is_null()).unwrap_or(false));

    let missing = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":4,"method":"engines.godot","params":{}}"#,
    );
    assert_eq!(rpc_error_code(&missing), -32602);
}

#[test]
fn rpc_zdr_audit_with_secret_and_inline_text() {
    let dir = make_temp_dir("rpc-zdr");
    let secret = format!("{}QRSTUVWXYZ012345", concat!("AK", "IA"));
    let email = format!("{}@{}", concat!("alice", ".dev"), concat!("example", ".com"));
    write_file(
        &dir,
        "config.ts",
        &format!(
            "export const aws = '{secret}';\nexport const owner = '{email}';\nexport const analytics = 'https://{}.example/collect';\n",
            concat!("google-", "analytics")
        ),
    );
    let path_json = JsonValue::str(dir.to_string_lossy().to_string()).stringify();
    let server = RpcServer::new();
    let inline_secret = format!("{}ABCDEFGHIJKLMNOP", concat!("AK", "IA"));
    let request = format!(
        r#"{{"jsonrpc":"2.0","id":1,"method":"zdr.audit","params":{{"path":{path_json},"text":"token {inline_secret} email bob@example.org"}}}}"#
    );
    let response = rpc(&server, &request);
    let result = response.get("result").unwrap();
    let report = result.get("report").unwrap();
    assert_eq!(report.get("secretsFound").and_then(JsonValue::as_i64), Some(1));
    assert!(report.get("telemetryFound").and_then(JsonValue::as_i64).unwrap_or(0) >= 1);
    assert!(report.get("piiFound").and_then(JsonValue::as_i64).unwrap_or(0) >= 1);
    assert_eq!(
        report.get("attestation").and_then(JsonValue::as_str).map(str::len),
        Some(64)
    );
    assert_eq!(
        result.get("policy").and_then(|p| p.get("policy")).and_then(JsonValue::as_str),
        Some("strict-zero-data-retention")
    );
    assert_eq!(result.get("zdr").and_then(JsonValue::as_str), Some("strict-zero-data-retention"));
    let inline = result.get("inline").unwrap();
    assert_eq!(inline.get("secretsRedacted").and_then(JsonValue::as_i64), Some(1));
    assert!(!inline.get("scrubbed").and_then(JsonValue::as_str).unwrap().contains(&inline_secret));
    let serialized = response.stringify();
    assert!(!serialized.contains(&secret));
    assert!(!serialized.contains(&email));
    assert!(!serialized.contains(&inline_secret));

    let missing = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":2,"method":"zdr.audit","params":{"path":"/definitely/missing/ocode-zdr"}}"#,
    );
    assert_eq!(rpc_error_code(&missing), -32000);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn run_rpc_stream_handles_pipeline_notifications_and_invalid_utf8() {
    let mut input: Vec<u8> = Vec::new();
    input.extend_from_slice(b"\n");
    input.extend_from_slice(b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n");
    input.extend_from_slice(b"{\"jsonrpc\":\"2.0\",\"method\":\"ping\"}\n");
    input.extend_from_slice(&[0xff, 0xfe, b'\n']);
    input.extend_from_slice(
        b"{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"titlecase\",\"params\":{\"text\":\"open file...\"}}\n",
    );
    input.extend_from_slice(b"not json\n");
    input.extend_from_slice(b"{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"version\"}");
    let mut output: Vec<u8> = Vec::new();
    run_rpc(Cursor::new(input), &mut output).expect("rpc stream");
    let text = String::from_utf8(output).expect("utf8 output");
    let lines: Vec<&str> = text.lines().collect();
    assert_eq!(lines.len(), 5, "expected 5 responses, got: {text}");
    let responses: Vec<JsonValue> = lines
        .iter()
        .map(|line| JsonValue::parse(line).expect("valid response JSON"))
        .collect();
    assert_eq!(responses[0].get("id").and_then(JsonValue::as_i64), Some(1));
    assert_eq!(rpc_error_code(&responses[1]), -32700);
    assert_eq!(responses[2].get("id").and_then(JsonValue::as_i64), Some(2));
    assert_eq!(
        responses[2].get("result").and_then(|r| r.get("text")).and_then(JsonValue::as_str),
        Some("Open File...")
    );
    assert_eq!(rpc_error_code(&responses[3]), -32700);
    assert_eq!(responses[4].get("id").and_then(JsonValue::as_i64), Some(3));
    assert_eq!(
        responses[4]
            .get("result")
            .and_then(|r| r.get("version"))
            .and_then(JsonValue::as_str),
        Some("1.152.0")
    );
}

#[test]
fn run_cli_handles_commands_and_errors() {
    let dir = make_temp_dir("cli");
    write_file(
        &dir,
        "notes/rust.md",
        "---\ntitle: Rust Note\ntags: [rust]\n---\nRust memory safety for [[ZDR]].\n",
    );
    write_file(&dir, "notes/zdr.md", "# ZDR\nZero data retention with [[Rust Note]].\n");
    write_file(&dir, "src/app.ts", "export function add(a: number, b: number) { return a + b; }\n");
    let dir_str = dir.to_string_lossy().to_string();

    let (code, out, _) = run_cli_vec(&["help"]);
    assert_eq!(code, 0);
    assert!(out.contains("USAGE:"));
    let (code, _, err) = run_cli_vec(&[]);
    assert_eq!(code, 2);
    assert!(err.contains("USAGE:"));
    let (code, _, err) = run_cli_vec(&["unknown-cmd"]);
    assert_eq!(code, 2);
    assert!(err.contains("unknown command"));

    let (code, out, _) = run_cli_vec(&["version"]);
    assert_eq!(code, 0);
    let version = JsonValue::parse(out.trim()).unwrap();
    assert_eq!(version.get("name").and_then(JsonValue::as_str), Some("ocode-core"));
    assert_eq!(version.get("version").and_then(JsonValue::as_str), Some("1.152.0"));

    let (code, out, _) = run_cli_vec(&["titlecase", "find", "and", "replace", "in", "files"]);
    assert_eq!(code, 0);
    assert_eq!(out.trim(), "Find and Replace in Files");

    let (code, out, _) = run_cli_vec(&["titlecase", "--json", "dosya ve klasör için ayarlar"]);
    assert_eq!(code, 0);
    let title_json = JsonValue::parse(out.trim()).unwrap();
    assert_eq!(
        title_json.get("text").and_then(JsonValue::as_str),
        Some("Dosya ve Klasör için Ayarlar")
    );
    assert_eq!(title_json.get("locale").and_then(JsonValue::as_str), Some("tr"));

    let (code, _, err) = run_cli_vec(&["titlecase"]);
    assert_eq!(code, 2);
    assert!(err.contains("titlecase"));

    let (code, out, _) = run_cli_vec(&["analyze", "--mode", "tech-debt", "--path", &dir_str]);
    assert_eq!(code, 0);
    let analyze = JsonValue::parse(out.trim()).unwrap();
    assert_eq!(analyze.get("mode").and_then(JsonValue::as_str), Some("tech-debt"));
    let (code, _, err) = run_cli_vec(&["analyze", "--mode", "bogus", "--path", &dir_str]);
    assert_eq!(code, 2);
    assert!(err.contains("invalid mode"));
    let (code, _, err) = run_cli_vec(&["analyze", "--mode", "security", "--path", "/missing/ocode"]);
    assert_eq!(code, 1);
    assert!(err.contains("analyze failed"));

    let (code, out, _) = run_cli_vec(&["brain-index", "--path", &dir_str]);
    assert_eq!(code, 0);
    let index = JsonValue::parse(out.trim()).unwrap();
    assert_eq!(index.get("noteCount").and_then(JsonValue::as_i64), Some(2));

    let (code, out, _) = run_cli_vec(&[
        "brain-search",
        "--path",
        &dir_str,
        "--query",
        "retention",
        "--limit",
        "3",
        "--context-pack",
    ]);
    assert_eq!(code, 0);
    let search = JsonValue::parse(out.trim()).unwrap();
    assert_eq!(search.get("hits").and_then(JsonValue::as_array).map(|h| h.len()), Some(1));
    assert!(search.get("contextPack").and_then(JsonValue::as_str).unwrap().contains("ZDR"));

    let (code, out, _) = run_cli_vec(&["swarm-plan", "--mode", "swarm", "--goal", "build rust core"]);
    assert_eq!(code, 0);
    let plan = JsonValue::parse(out.trim()).unwrap();
    assert_eq!(plan.get("mode").and_then(JsonValue::as_str), Some("swarm"));
    assert_eq!(plan.get("tasks").and_then(JsonValue::as_array).map(|t| t.len()), Some(6));

    for (engine, prompt) in [
        ("godot", "3d platformer with player"),
        ("blender", "O Code logo"),
        ("motion", "fade slide spring"),
    ] {
        let (code, out, _) = run_cli_vec(&["engine", engine, "--prompt", prompt]);
        assert_eq!(code, 0, "engine {engine} failed");
        let payload = JsonValue::parse(out.trim()).unwrap();
        assert_eq!(payload.get("engine").and_then(JsonValue::as_str), Some(engine));
    }
    let (code, _, err) = run_cli_vec(&["engine", "unknown", "--prompt", "x"]);
    assert_eq!(code, 2);
    assert!(err.contains("unknown engine"));
    let (code, _, err) = run_cli_vec(&["engine", "godot"]);
    assert_eq!(code, 2);
    assert!(err.contains("--prompt"));

    let (code, out, _) = run_cli_vec(&["zdr-audit", "--path", &dir_str]);
    assert_eq!(code, 0);
    let audit = JsonValue::parse(out.trim()).unwrap();
    assert_eq!(audit.get("zdr").and_then(JsonValue::as_str), Some("strict-zero-data-retention"));
    assert_eq!(
        audit.get("attestation").and_then(JsonValue::as_str).map(str::len),
        Some(64)
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn rpc_engines_libreoffice_writer_calc_impress() {
    let server = RpcServer::new();
    let budget = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":1,"method":"engines.libreoffice","params":{"prompt":"Q1 Launch Budget"}}"#,
    );
    let budget_result = budget.get("result").unwrap_or_else(|| panic!("missing result: {budget:?}"));
    assert_eq!(budget_result.get("engine").and_then(JsonValue::as_str), Some("libreoffice"));
    assert_eq!(budget_result.get("mode").and_then(JsonValue::as_str), Some("calc"));
    assert_eq!(budget_result.get("primaryFile").and_then(JsonValue::as_str), Some("q1-launch-budget.fods"));
    assert_eq!(budget_result.get("formulaCount").and_then(JsonValue::as_i64), Some(24));
    assert_eq!(budget_result.get("errorCount").and_then(JsonValue::as_i64), Some(0));
    let files = budget_result.get("files").unwrap();
    let fods = files.get("q1-launch-budget.fods").and_then(JsonValue::as_str).unwrap();
    assert!(fods.contains("office:mimetype=\"application/vnd.oasis.opendocument.spreadsheet\""));
    assert!(fods.contains("table:formula=\"of:=SUM([.B2:.B5])\""));
    assert!(fods.contains("office:value=\"708000\""));
    let csv = files.get("q1-launch-budget.csv").and_then(JsonValue::as_str).unwrap();
    assert!(csv.contains("\"$708,000.00\""));
    let evaluated = budget_result.get("evaluated").unwrap();
    assert_eq!(
        evaluated.get("B6").and_then(|cell| cell.get("display")).and_then(JsonValue::as_str),
        Some("$708,000.00")
    );

    let deck = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":2,"method":"engines.libreoffice","params":{"prompt":"O Code Launch Pitch Deck","mode":"impress"}}"#,
    );
    let deck_result = deck.get("result").unwrap();
    assert_eq!(deck_result.get("engine").and_then(JsonValue::as_str), Some("libreoffice"));
    assert_eq!(deck_result.get("mode").and_then(JsonValue::as_str), Some("impress"));
    let deck_file = deck_result.get("primaryFile").and_then(JsonValue::as_str).unwrap();
    assert!(deck_file.ends_with(".fodp"));
    let fodp = deck_result.get("files").and_then(|files| files.get(deck_file)).and_then(JsonValue::as_str).unwrap();
    assert!(fodp.contains("office:mimetype=\"application/vnd.oasis.opendocument.presentation\""));
    assert_eq!(fodp.matches("<draw:page ").count(), 5);

    let writer = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":3,"method":"engines.libreoffice","params":{"prompt":"Launch Specification","mode":"writer"}}"#,
    );
    let writer_result = writer.get("result").unwrap();
    assert_eq!(writer_result.get("mode").and_then(JsonValue::as_str), Some("writer"));
    let writer_file = writer_result.get("primaryFile").and_then(JsonValue::as_str).unwrap();
    assert!(writer_file.ends_with(".fodt"));
    let fodt = writer_result.get("files").and_then(|files| files.get(writer_file)).and_then(JsonValue::as_str).unwrap();
    assert!(fodt.contains("office:mimetype=\"application/vnd.oasis.opendocument.text\""));
    assert!(writer_result.get("files").and_then(|files| files.get("launch-specification.md")).is_some());

    let tr = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":4,"method":"engines.libreoffice","params":{"prompt":"Üretim lansman bütçesi tablosu hazırla"}}"#,
    );
    let tr_result = tr.get("result").unwrap();
    assert_eq!(tr_result.get("mode").and_then(JsonValue::as_str), Some("calc"));
    let tr_file = tr_result.get("primaryFile").and_then(JsonValue::as_str).unwrap();
    let tr_fods = tr_result.get("files").and_then(|files| files.get(tr_file)).and_then(JsonValue::as_str).unwrap();
    assert!(tr_fods.contains("Çeyrek"));
    assert!(tr_fods.contains("Gelir"));

    let bad_mode = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":5,"method":"engines.libreoffice","params":{"prompt":"x","mode":"bogus"}}"#,
    );
    assert_eq!(rpc_error_code(&bad_mode), -32602);
    let missing_prompt = rpc(
        &server,
        r#"{"jsonrpc":"2.0","id":6,"method":"engines.libreoffice","params":{}}"#,
    );
    assert_eq!(rpc_error_code(&missing_prompt), -32602);
}

#[test]
fn cli_engine_libreoffice_supports_prompt_and_mode() {
    let (code, out, _) = run_cli_vec(&["engine", "libreoffice", "--prompt", "Q1 Launch Budget"]);
    assert_eq!(code, 0);
    let payload = JsonValue::parse(out.trim()).unwrap();
    assert_eq!(payload.get("engine").and_then(JsonValue::as_str), Some("libreoffice"));
    assert_eq!(payload.get("mode").and_then(JsonValue::as_str), Some("calc"));
    assert!(payload.get("files").and_then(|files| files.get("q1-launch-budget.fods")).is_some());

    let (code, out, _) = run_cli_vec(&[
        "engine", "libreoffice", "--prompt", "O Code Launch Pitch Deck", "--mode", "impress",
    ]);
    assert_eq!(code, 0);
    let deck = JsonValue::parse(out.trim()).unwrap();
    assert_eq!(deck.get("mode").and_then(JsonValue::as_str), Some("impress"));
    assert!(deck.get("primaryFile").and_then(JsonValue::as_str).unwrap().ends_with(".fodp"));

    let (code, out, _) = run_cli_vec(&[
        "engine", "libreoffice", "--prompt", "Meeting Brief", "--mode", "writer",
    ]);
    assert_eq!(code, 0);
    let brief = JsonValue::parse(out.trim()).unwrap();
    assert_eq!(brief.get("mode").and_then(JsonValue::as_str), Some("writer"));

    let (code, _, err) = run_cli_vec(&["engine", "libreoffice", "--prompt", "x", "--mode", "bogus"]);
    assert_eq!(code, 2);
    assert!(err.contains("invalid mode"));
}
