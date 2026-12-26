// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Security SAST / OWASP / CWE / Secrets / ZDR analyzer.

use crate::source_util::{sanitize_lines, scrub_snippet, CodeLang};
use crate::{score_and_grade, Finding, ModeResult, ScannedFile, Severity};
use ocode_json::JsonValue;
use ocode_zdr::{detect_pii, detect_telemetry, scan_secrets};
use std::collections::{BTreeMap, BTreeSet};

const OWASP_INJECTION: &str = "A03:2021 - Injection";
const OWASP_CRYPTO: &str = "A02:2021 - Cryptographic Failures";
const OWASP_AUTH: &str = "A07:2021 - Identification and Authentication Failures";
const OWASP_ACCESS: &str = "A01:2021 - Broken Access Control";
const OWASP_INTEGRITY: &str = "A08:2021 - Software and Data Integrity Failures";
const OWASP_CONFIG: &str = "A05:2021 - Security Misconfiguration";
const OWASP_DESIGN: &str = "A04:2021 - Insecure Design";
const OWASP_PRIVACY: &str = "Privacy (Zero Data Retention)";

fn contains_any(haystack: &str, needles: &[&str]) -> bool {
    needles.iter().any(|needle| haystack.contains(needle))
}

pub(crate) fn analyze(files: &[ScannedFile]) -> ModeResult {
    let mut findings: Vec<Finding> = Vec::new();
    let mut secrets_found = 0usize;
    let mut telemetry_found = 0usize;
    let mut pii_found = 0usize;
    let mut sast_findings = 0usize;
    let mut code_files = 0usize;

    for file in files {
        // 1) Secrets / tokens (ZDR scrubber): raw secret values are NEVER included.
        for finding in scan_secrets(&file.content) {
            secrets_found += 1;
            findings.push(
                Finding::new(
                    Severity::Critical,
                    "SEC005",
                    "security",
                    format!("Hardcoded {} detected", finding.kind),
                    file.relative_path.clone(),
                    finding.line,
                    format!("[REDACTED:{}]", finding.kind),
                    "Remove the credential from source, rotate it immediately, and load it from a secure secret store or environment variable.",
                )
                .with_cwe("CWE-798")
                .with_owasp(OWASP_AUTH),
            );
        }

        // 2) Telemetry / analytics markers (Strict ZDR policy).
        for finding in detect_telemetry(&file.content) {
            telemetry_found += 1;
            findings.push(
                Finding::new(
                    Severity::High,
                    "ZDR001",
                    "zdr",
                    format!("Telemetry/analytics marker detected: {}", finding.kind),
                    file.relative_path.clone(),
                    finding.line,
                    finding.matched.clone(),
                    "Remove telemetry/analytics SDK usage; O Code Strict Zero Data Retention forbids telemetry, crash reporting and tracking identifiers.",
                )
                .with_owasp(OWASP_PRIVACY),
            );
        }

        // 3) PII in source (masked output only).
        for finding in detect_pii(&file.content) {
            pii_found += 1;
            findings.push(
                Finding::new(
                    Severity::Low,
                    "ZDR002",
                    "zdr",
                    format!("Potential PII in source: {}", finding.kind),
                    file.relative_path.clone(),
                    finding.line,
                    finding.masked.clone(),
                    "Remove or pseudonymize personal data from source files; O Code ZDR policy forbids retaining user data.",
                )
                .with_cwe("CWE-359")
                .with_owasp(OWASP_PRIVACY),
            );
        }

        let Some(lang) = CodeLang::from_path(&file.relative_path) else {
            continue;
        };
        code_files += 1;

        for line in sanitize_lines(&file.content, lang) {
            let code = line.code.trim();
            if code.is_empty() {
                continue;
            }
            let lower_code = code.to_ascii_lowercase();
            let lower_raw = line.raw.trim().to_ascii_lowercase();
            let mut push = |severity: Severity,
                            rule: &'static str,
                            title: &str,
                            cwe: &str,
                            owasp: &str,
                            recommendation: &str| {
                sast_findings += 1;
                findings.push(
                    Finding::new(
                        severity,
                        rule,
                        "security",
                        title.to_owned(),
                        file.relative_path.clone(),
                        line.number,
                        scrub_snippet(&line.raw, 180),
                        recommendation,
                    )
                    .with_cwe(cwe)
                    .with_owasp(owasp),
                );
            };

            // Cross-language SQL injection check (needs string content in raw line).
            let has_sql_verb = contains_any(&lower_raw, &["select ", "insert into", "update ", "delete from"]);
            let has_sql_interpolation = contains_any(
                &lower_raw,
                &["${", "format!(", "f\"", "f'", " + ", "+ \"", "' +", "%s"],
            );
            if has_sql_verb && has_sql_interpolation {
                push(
                    Severity::High,
                    "SEC003",
                    "Potential SQL injection via string interpolation",
                    "CWE-89",
                    OWASP_INJECTION,
                    "Use parameterized queries/prepared statements instead of concatenating or interpolating user input into SQL.",
                );
            }

            match lang {
                CodeLang::JsTs => {
                    if contains_any(&lower_code, &["eval(", "new function("]) {
                        push(
                            Severity::Critical,
                            "SEC001",
                            "Dynamic code execution via eval/new Function",
                            "CWE-95",
                            OWASP_INJECTION,
                            "Avoid dynamic code execution; use safe parsing, dispatch tables or allow-listed logic.",
                        );
                    }
                    if contains_any(&lower_code, &["exec(", "execsync(", "spawnsync("])
                        || (lower_code.contains("spawn(") && lower_raw.contains("shell: true"))
                    {
                        push(
                            Severity::High,
                            "SEC002",
                            "Potential command injection via child process",
                            "CWE-78",
                            OWASP_INJECTION,
                            "Avoid shell execution; pass fixed argument arrays with shell disabled and validate all inputs.",
                        );
                    }
                    if contains_any(
                        &lower_code,
                        &["innerhtml", "outerhtml", "document.write(", "dangerouslysetinnerhtml"],
                    ) {
                        push(
                            Severity::High,
                            "SEC004",
                            "Unsafe DOM HTML sink (XSS)",
                            "CWE-79",
                            OWASP_INJECTION,
                            "Render untrusted data as text or sanitize it with a trusted HTML sanitizer before inserting into the DOM.",
                        );
                    }
                    if contains_any(
                        &lower_raw,
                        &[
                            "createhash('md5')",
                            "createhash(\"md5\")",
                            "createhash('sha1')",
                            "createhash(\"sha1\")",
                        ],
                    ) || contains_any(&lower_code, &["md5(", "sha1("])
                    {
                        push(
                            Severity::Medium,
                            "SEC006",
                            "Weak cryptographic hash (MD5/SHA-1)",
                            "CWE-327",
                            OWASP_CRYPTO,
                            "Use SHA-256 or stronger; for passwords use bcrypt/scrypt/argon2 with a salt.",
                        );
                    }
                    if contains_any(
                        &lower_code,
                        &["path.join(", "path.resolve(", "fs.readfile(", "fs.readfilesync(", "sendfile("],
                    ) && contains_any(
                        &lower_raw,
                        &["req.", "request.", "params.", "query.", "body.", "userinput", "unsanitized"],
                    ) {
                        push(
                            Severity::High,
                            "SEC007",
                            "Potential path traversal with user-controlled input",
                            "CWE-22",
                            OWASP_ACCESS,
                            "Resolve paths against an allow-listed base directory and reject traversal segments (..) before file access.",
                        );
                    }
                    if contains_any(&lower_code, &["unserialize(", "vm.runinnewcontext(", "vm.runinthiscontext("]) {
                        push(
                            Severity::High,
                            "SEC008",
                            "Insecure deserialization or dynamic VM execution",
                            "CWE-502",
                            OWASP_INTEGRITY,
                            "Use JSON with schema validation; never deserialize untrusted data into executable objects or run it in a VM.",
                        );
                    }
                    if contains_any(&lower_raw, &["rejectunauthorized: false", "rejectunauthorized:false"])
                        || contains_any(
                            &lower_raw,
                            &[
                                "node_tls_reject_unauthorized = '0'",
                                "node_tls_reject_unauthorized=\"0\"",
                                "node_tls_reject_unauthorized = \"0\"",
                            ],
                        )
                    {
                        push(
                            Severity::High,
                            "SEC009",
                            "TLS certificate verification disabled",
                            "CWE-295",
                            OWASP_AUTH,
                            "Keep TLS certificate verification enabled; configure a trusted CA bundle instead of disabling checks.",
                        );
                    }
                    if lower_raw.contains("math.random()")
                        && contains_any(
                            &lower_raw,
                            &["token", "secret", "password", "nonce", "uuid", "session", "key", "otp", "salt", "crypto"],
                        )
                    {
                        push(
                            Severity::Medium,
                            "SEC010",
                            "Weak randomness for security-sensitive value",
                            "CWE-338",
                            OWASP_CRYPTO,
                            "Use crypto.randomBytes / crypto.getRandomValues for tokens, keys, nonces and identifiers.",
                        );
                    }
                    if (lower_raw.contains("access-control-allow-origin")
                        && (lower_raw.contains('*') || lower_raw.contains("true")))
                        || (lower_raw.contains("cors(") && lower_raw.contains("origin: true"))
                    {
                        push(
                            Severity::Medium,
                            "SEC011",
                            "Permissive CORS policy",
                            "CWE-942",
                            OWASP_CONFIG,
                            "Restrict Access-Control-Allow-Origin to explicit trusted origins instead of * or reflected origins.",
                        );
                    }
                    if contains_any(&lower_code, &["__proto__", "constructor.prototype"]) {
                        push(
                            Severity::High,
                            "SEC012",
                            "Prototype pollution sink",
                            "CWE-1321",
                            OWASP_INTEGRITY,
                            "Reject __proto__/constructor/prototype keys and sanitize merged objects or use Map/Object.create(null).",
                        );
                    }
                }
                CodeLang::Rust => {
                    if contains_any(
                        &lower_code,
                        &[
                            "unsafe {",
                            "unsafe{",
                            "unsafe fn",
                            "unsafe impl",
                            "unsafe trait",
                            "std::mem::transmute",
                            "std::ptr::",
                        ],
                    ) || lower_raw.contains("allow(unsafe_code)")
                    {
                        push(
                            Severity::High,
                            "SEC013",
                            "Unsafe Rust code violates memory-safety policy",
                            "CWE-119",
                            OWASP_DESIGN,
                            "Remove unsafe code; O Code Rust crates enforce #![forbid(unsafe_code)] and use safe abstractions.",
                        );
                    }
                    if lower_code.contains("command::new(")
                        && contains_any(
                            &lower_raw,
                            &["\"sh\"", "\"bash\"", "\"cmd\"", "cmd.exe", ".arg(\"-c\")"],
                        )
                    {
                        push(
                            Severity::High,
                            "SEC002",
                            "Potential command injection via shell invocation",
                            "CWE-78",
                            OWASP_INJECTION,
                            "Invoke executables directly with fixed argument arrays; never pass user input through a shell.",
                        );
                    }
                }
                CodeLang::Python => {
                    if contains_any(&lower_code, &["eval(", "exec("]) {
                        push(
                            Severity::Critical,
                            "SEC001",
                            "Dynamic code execution via eval/exec",
                            "CWE-95",
                            OWASP_INJECTION,
                            "Avoid eval/exec on untrusted data; use ast.literal_eval or explicit parsing.",
                        );
                    }
                    if lower_code.contains("os.system(")
                        || (lower_code.contains("subprocess.") && lower_raw.contains("shell=true"))
                        || lower_raw.contains("shell=true")
                    {
                        push(
                            Severity::High,
                            "SEC002",
                            "Potential command injection via shell",
                            "CWE-78",
                            OWASP_INJECTION,
                            "Use subprocess with a fixed argument list and shell=False; validate all inputs.",
                        );
                    }
                    if contains_any(&lower_code, &["hashlib.md5", "hashlib.sha1", "md5.new("]) {
                        push(
                            Severity::Medium,
                            "SEC006",
                            "Weak cryptographic hash (MD5/SHA-1)",
                            "CWE-327",
                            OWASP_CRYPTO,
                            "Use SHA-256 or stronger; for passwords use bcrypt/scrypt/argon2.",
                        );
                    }
                    if lower_code.contains("open(")
                        && (lower_raw.contains("input(") || lower_raw.contains("request."))
                    {
                        push(
                            Severity::High,
                            "SEC007",
                            "Potential path traversal in file open",
                            "CWE-22",
                            OWASP_ACCESS,
                            "Validate user-supplied paths against an allow-listed base directory and reject '..' segments.",
                        );
                    }
                    if contains_any(&lower_code, &["pickle.loads(", "pickle.load(", "marshal.loads("])
                        || (lower_code.contains("yaml.load(") && !lower_raw.contains("safeloader"))
                    {
                        push(
                            Severity::High,
                            "SEC008",
                            "Insecure deserialization",
                            "CWE-502",
                            OWASP_INTEGRITY,
                            "Use json with validation, yaml.safe_load, or restricted loaders; never unpickle untrusted data.",
                        );
                    }
                    if lower_raw.contains("verify=false") || lower_raw.contains("verify = false") {
                        push(
                            Severity::High,
                            "SEC009",
                            "TLS certificate verification disabled",
                            "CWE-295",
                            OWASP_AUTH,
                            "Keep TLS verification enabled and configure a trusted CA bundle.",
                        );
                    }
                }
                CodeLang::Go => {
                    if lower_code.contains("exec.command(")
                        && contains_any(&lower_raw, &["\"sh\"", "\"bash\"", "\"cmd\"", ".arg(\"-c\")"])
                    {
                        push(
                            Severity::High,
                            "SEC002",
                            "Potential command injection via shell",
                            "CWE-78",
                            OWASP_INJECTION,
                            "Pass direct binary arguments without invoking sh -c; validate and allow-list input.",
                        );
                    }
                    if contains_any(&lower_raw, &["insecureskipverify: true", "insecureskipverify:true"]) {
                        push(
                            Severity::High,
                            "SEC009",
                            "TLS certificate verification disabled",
                            "CWE-295",
                            OWASP_AUTH,
                            "Use a proper tls.Config with RootCAs instead of InsecureSkipVerify.",
                        );
                    }
                    if lower_code.contains("filepath.join(")
                        && contains_any(&lower_raw, &["r.url.query", "req.url"])
                    {
                        push(
                            Severity::High,
                            "SEC007",
                            "Potential path traversal with request input",
                            "CWE-22",
                            OWASP_ACCESS,
                            "Clean and validate request paths against an allowed directory before joining.",
                        );
                    }
                    if contains_any(&lower_code, &["md5.new(", "md5.sum(", "sha1.new(", "sha1.sum("]) {
                        push(
                            Severity::Medium,
                            "SEC006",
                            "Weak cryptographic hash (MD5/SHA-1)",
                            "CWE-327",
                            OWASP_CRYPTO,
                            "Use crypto/sha256 or stronger.",
                        );
                    }
                }
                CodeLang::Java => {
                    if contains_any(&lower_code, &["objectinputstream", "readobject("]) {
                        push(
                            Severity::High,
                            "SEC008",
                            "Insecure Java deserialization",
                            "CWE-502",
                            OWASP_INTEGRITY,
                            "Use an allow-listing ObjectInputFilter or JSON with schema validation instead of ObjectInputStream.",
                        );
                    }
                    if contains_any(&lower_code, &["runtime.getruntime().exec("]) {
                        push(
                            Severity::High,
                            "SEC002",
                            "Potential command injection via Runtime.exec",
                            "CWE-78",
                            OWASP_INJECTION,
                            "Use ProcessBuilder with a fixed argument list and validate input.",
                        );
                    }
                    if contains_any(&lower_raw, &["messagedigest.getinstance(\"md5\")", "messagedigest.getinstance(\"sha-1\")"]) {
                        push(
                            Severity::Medium,
                            "SEC006",
                            "Weak cryptographic hash (MD5/SHA-1)",
                            "CWE-327",
                            OWASP_CRYPTO,
                            "Use SHA-256 or stronger MessageDigest algorithms.",
                        );
                    }
                }
                _ => {}
            }
        }
    }

    let zdr_compliant = secrets_found == 0 && telemetry_found == 0;
    let (score, grade) = score_and_grade(&findings);

    let mut owasp_set: BTreeSet<&str> = BTreeSet::new();
    let mut rule_counts: BTreeMap<String, usize> = BTreeMap::new();
    for finding in &findings {
        if let Some(owasp) = &finding.owasp {
            owasp_set.insert(owasp.as_str());
        }
        *rule_counts.entry(finding.rule_id.clone()).or_insert(0) += 1;
    }
    let mut rule_list: Vec<(String, usize)> = rule_counts.into_iter().collect();
    rule_list.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| left.0.cmp(&right.0)));
    let rule_counts_json: Vec<JsonValue> = rule_list
        .into_iter()
        .map(|(rule_id, count)| {
            JsonValue::object(vec![
                ("ruleId", JsonValue::str(rule_id)),
                ("count", JsonValue::int(count as i64)),
            ])
        })
        .collect();

    let metrics = JsonValue::object(vec![
        ("totalFiles", JsonValue::int(files.len() as i64)),
        ("codeFiles", JsonValue::int(code_files as i64)),
        ("secretsFound", JsonValue::int(secrets_found as i64)),
        ("telemetryFound", JsonValue::int(telemetry_found as i64)),
        ("piiFound", JsonValue::int(pii_found as i64)),
        ("sastFindings", JsonValue::int(sast_findings as i64)),
        ("zdrCompliant", JsonValue::bool(zdr_compliant)),
        (
            "owaspCategories",
            JsonValue::array(owasp_set.into_iter().map(JsonValue::str)),
        ),
        ("ruleCounts", JsonValue::Array(rule_counts_json)),
    ]);

    ModeResult {
        findings,
        score,
        grade,
        metrics,
    }
}
