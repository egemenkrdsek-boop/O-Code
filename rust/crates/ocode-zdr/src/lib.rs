#![forbid(unsafe_code)]
// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! O Code Strict Zero Data Retention (ZDR) engine.
//!
//! - Pure-Rust SHA-256 implementation (no OpenSSL, no external crates).
//! - Secret / API token scrubber that never echoes raw secret values in findings.
//! - PII detector (email, IPv4, MAC, phone, credit card with Luhn validation,
//!   Turkish national ID checksum, home/user directory paths).
//! - Telemetry / analytics SDK and tracking identifier detector.
//! - ZDR policy JSON + deterministic SHA-256 attestation generator.
//! - Whole-directory ZDR audit with zero retention guarantees.

use ocode_json::JsonValue;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

/// Canonical O Code Zero Data Retention policy identifier.
pub const ZDR_POLICY: &str = "strict-zero-data-retention";

// ---------------------------------------------------------------------------
// Pure-Rust SHA-256 (FIPS 180-4)
// ---------------------------------------------------------------------------

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const SHA256_INITIAL_STATE: [u32; 8] = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

/// Incremental pure-Rust SHA-256 hasher.
#[derive(Debug, Clone)]
pub struct Sha256 {
    state: [u32; 8],
    buffer: [u8; 64],
    buffer_len: usize,
    total_len: u64,
}

impl Default for Sha256 {
    fn default() -> Self {
        Self::new()
    }
}

impl Sha256 {
    pub fn new() -> Self {
        Self {
            state: SHA256_INITIAL_STATE,
            buffer: [0u8; 64],
            buffer_len: 0,
            total_len: 0,
        }
    }

    pub fn update(&mut self, mut data: &[u8]) {
        self.total_len = self.total_len.wrapping_add(data.len() as u64);
        if self.buffer_len > 0 {
            let take = (64 - self.buffer_len).min(data.len());
            self.buffer[self.buffer_len..self.buffer_len + take].copy_from_slice(&data[..take]);
            self.buffer_len += take;
            data = &data[take..];
            if self.buffer_len == 64 {
                let block = self.buffer;
                compress_block(&mut self.state, &block);
                self.buffer_len = 0;
            }
        }
        while data.len() >= 64 {
            let mut block = [0u8; 64];
            block.copy_from_slice(&data[..64]);
            compress_block(&mut self.state, &block);
            data = &data[64..];
        }
        if !data.is_empty() {
            self.buffer[..data.len()].copy_from_slice(data);
            self.buffer_len = data.len();
        }
    }

    pub fn finalize(mut self) -> [u8; 32] {
        let bit_len = self.total_len.wrapping_mul(8);
        let mut padded = [0u8; 128];
        padded[..self.buffer_len].copy_from_slice(&self.buffer[..self.buffer_len]);
        padded[self.buffer_len] = 0x80;
        let total_padded = if self.buffer_len < 56 { 64 } else { 128 };
        padded[total_padded - 8..total_padded].copy_from_slice(&bit_len.to_be_bytes());
        let mut block = [0u8; 64];
        block.copy_from_slice(&padded[..64]);
        compress_block(&mut self.state, &block);
        if total_padded == 128 {
            block.copy_from_slice(&padded[64..128]);
            compress_block(&mut self.state, &block);
        }
        let mut out = [0u8; 32];
        for (index, word) in self.state.iter().enumerate() {
            out[index * 4..index * 4 + 4].copy_from_slice(&word.to_be_bytes());
        }
        out
    }

    pub fn finalize_hex(self) -> String {
        to_hex(&self.finalize())
    }
}

fn compress_block(state: &mut [u32; 8], block: &[u8; 64]) {
    let mut w = [0u32; 64];
    for (index, chunk) in block.chunks_exact(4).enumerate() {
        w[index] = u32::from_be_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
    }
    for index in 16..64 {
        let s0 = w[index - 15].rotate_right(7) ^ w[index - 15].rotate_right(18) ^ (w[index - 15] >> 3);
        let s1 = w[index - 2].rotate_right(17) ^ w[index - 2].rotate_right(19) ^ (w[index - 2] >> 10);
        w[index] = w[index - 16]
            .wrapping_add(s0)
            .wrapping_add(w[index - 7])
            .wrapping_add(s1);
    }
    let mut a = state[0];
    let mut b = state[1];
    let mut c = state[2];
    let mut d = state[3];
    let mut e = state[4];
    let mut f = state[5];
    let mut g = state[6];
    let mut h = state[7];
    for index in 0..64 {
        let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
        let ch = (e & f) ^ ((!e) & g);
        let temp1 = h
            .wrapping_add(s1)
            .wrapping_add(ch)
            .wrapping_add(SHA256_K[index])
            .wrapping_add(w[index]);
        let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
        let maj = (a & b) ^ (a & c) ^ (b & c);
        let temp2 = s0.wrapping_add(maj);
        h = g;
        g = f;
        f = e;
        e = d.wrapping_add(temp1);
        d = c;
        c = b;
        b = a;
        a = temp1.wrapping_add(temp2);
    }
    state[0] = state[0].wrapping_add(a);
    state[1] = state[1].wrapping_add(b);
    state[2] = state[2].wrapping_add(c);
    state[3] = state[3].wrapping_add(d);
    state[4] = state[4].wrapping_add(e);
    state[5] = state[5].wrapping_add(f);
    state[6] = state[6].wrapping_add(g);
    state[7] = state[7].wrapping_add(h);
}

/// Hashes `data` with SHA-256.
pub fn sha256_bytes(data: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hasher.finalize()
}

/// Returns the lowercase hexadecimal SHA-256 digest of `data`.
pub fn sha256_hex(data: &[u8]) -> String {
    to_hex(&sha256_bytes(data))
}

/// Returns the lowercase hexadecimal SHA-256 digest of a string.
pub fn sha256_str(text: &str) -> String {
    sha256_hex(text.as_bytes())
}

/// Streams a file through SHA-256 and returns its lowercase hex digest.
pub fn sha256_file(path: &Path) -> io::Result<String> {
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 8192];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hasher.finalize_hex())
}

fn to_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &byte in bytes {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

// ---------------------------------------------------------------------------
// Secret / token scrubbing
// ---------------------------------------------------------------------------

/// A secret finding. Never contains the raw secret value.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ZdrFinding {
    pub kind: &'static str,
    pub start: usize,
    pub end: usize,
    pub line: usize,
    pub length: usize,
}

/// Result of scrubbing secrets from a text payload.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScrubResult {
    pub text: String,
    pub findings: Vec<ZdrFinding>,
}

impl ScrubResult {
    pub fn redacted_count(&self) -> usize {
        self.findings.len()
    }
}

#[derive(Debug, Clone)]
struct RedactionCandidate {
    kind: &'static str,
    start: usize,
    end: usize,
}

// Secret prefixes are assembled from fragments so that scanning this source
// file never matches a real-looking secret token literal.
const AWS_ACCESS_KEY_PREFIX: &str = concat!("AK", "IA");
const GOOGLE_API_KEY_PREFIX: &str = concat!("AI", "za");
const GITHUB_PAT_PREFIX: &str = concat!("github", "_pat_");
const GITHUB_PREFIXES: [&str; 5] = [
    concat!("gh", "p_"),
    concat!("gh", "o_"),
    concat!("gh", "u_"),
    concat!("gh", "s_"),
    concat!("gh", "r_"),
];
const STRIPE_PREFIXES: [&str; 4] = [
    concat!("sk", "_live_"),
    concat!("rk", "_live_"),
    concat!("sk", "_test_"),
    concat!("rk", "_test_"),
];
const SLACK_PREFIXES: [&str; 4] = [
    concat!("xo", "xb-"),
    concat!("xo", "xp-"),
    concat!("xo", "xa-"),
    concat!("xo", "xr-"),
];
const GENERIC_SK_PREFIX: &str = concat!("sk", "-");
const JWT_PREFIX: &str = concat!("ey", "J");
const BEARER_PREFIX: &[u8] = concat!("Bear", "er ").as_bytes();
const PRIVATE_KEY_MARKERS: [&str; 5] = [
    concat!("-----BEGIN ", "PRIVATE ", "KEY-----"),
    concat!("-----BEGIN ", "RSA PRIVATE ", "KEY-----"),
    concat!("-----BEGIN ", "EC PRIVATE ", "KEY-----"),
    concat!("-----BEGIN ", "OPENSSH PRIVATE ", "KEY-----"),
    concat!("-----BEGIN ", "PGP PRIVATE ", "KEY BLOCK-----"),
];
const PRIVATE_KEY_END_MARKER: &str = concat!("-----END ");

/// Returns the 1-based line number for a byte offset in `input`.
pub fn line_number_at(input: &str, byte_offset: usize) -> usize {
    input.as_bytes()[..byte_offset.min(input.len())]
        .iter()
        .filter(|&&byte| byte == b'\n')
        .count()
        + 1
}

/// Returns the 1-based character column for a byte offset in `input`.
pub fn column_at(input: &str, byte_offset: usize) -> usize {
    let clamped = byte_offset.min(input.len());
    let line_start = input.as_bytes()[..clamped]
        .iter()
        .rposition(|&byte| byte == b'\n')
        .map_or(0, |index| index + 1);
    input[line_start..clamped].chars().count() + 1
}

fn is_ident_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_'
}

fn is_token_tail_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-' | '.' | '~' | '+' | '/' | '=')
}

fn prev_char(input: &str, index: usize) -> Option<char> {
    input[..index].chars().next_back()
}

fn next_char(input: &str, index: usize) -> Option<char> {
    input[index..].chars().next()
}

fn count_while(input: &str, mut index: usize, predicate: impl Fn(char) -> bool) -> usize {
    while let Some(ch) = next_char(input, index) {
        if !predicate(ch) {
            break;
        }
        index += ch.len_utf8();
    }
    index
}

fn starts_with_ignore_ascii_case(input: &str, index: usize, needle: &str) -> bool {
    input
        .as_bytes()
        .get(index..index + needle.len())
        .map(|slice| slice.eq_ignore_ascii_case(needle.as_bytes()))
        .unwrap_or(false)
}

fn match_prefixed_secret(input: &str, index: usize) -> Option<(&'static str, usize)> {
    let prev_ok = prev_char(input, index).map_or(true, |ch| !is_ident_char(ch));

    // Private key PEM blocks.
    for marker in PRIVATE_KEY_MARKERS {
        if input[index..].starts_with(marker) {
            let end = if let Some(relative) = input[index..].find(PRIVATE_KEY_END_MARKER) {
                let end_start = index + relative + PRIVATE_KEY_END_MARKER.len();
                if let Some(dash_relative) = input[end_start..].find("-----") {
                    end_start + dash_relative + 5
                } else {
                    count_while(input, end_start, |ch| ch != '\n' && ch != '\r')
                }
            } else {
                count_while(input, index, |ch| ch != '\n' && ch != '\r')
            };
            return Some(("private-key", end));
        }
    }

    // Bearer tokens.
    if input.as_bytes()[index..].starts_with(BEARER_PREFIX) {
        let start = index + BEARER_PREFIX.len();
        let end = count_while(input, start, is_token_tail_char);
        if end - start >= 16 {
            return Some(("bearer-token", end));
        }
    }

    if !prev_ok {
        return None;
    }

    // AWS access key id: prefix + 16 uppercase alphanumeric characters.
    if input[index..].starts_with(AWS_ACCESS_KEY_PREFIX) {
        let start = index + AWS_ACCESS_KEY_PREFIX.len();
        let end = count_while(input, start, |ch| ch.is_ascii_uppercase() || ch.is_ascii_digit());
        if end - start == 16 && next_char(input, end).map_or(true, |ch| !is_ident_char(ch)) {
            return Some(("aws-access-key", end));
        }
    }

    // Google API key: prefix + 30+ key characters.
    if input[index..].starts_with(GOOGLE_API_KEY_PREFIX) {
        let start = index + GOOGLE_API_KEY_PREFIX.len();
        let end = count_while(input, start, |ch| {
            ch.is_ascii_alphanumeric() || ch == '_' || ch == '-'
        });
        if end - start >= 30 {
            return Some(("google-api-key", end));
        }
    }

    // GitHub fine-grained personal access tokens.
    if input[index..].starts_with(GITHUB_PAT_PREFIX) {
        let start = index + GITHUB_PAT_PREFIX.len();
        let end = count_while(input, start, is_ident_char);
        if end - start >= 22 {
            return Some(("github-token", end));
        }
    }

    // GitHub classic tokens.
    for prefix in GITHUB_PREFIXES {
        if input[index..].starts_with(prefix) {
            let start = index + prefix.len();
            let end = count_while(input, start, |ch| ch.is_ascii_alphanumeric());
            if end - start >= 20 {
                return Some(("github-token", end));
            }
        }
    }

    // Stripe secret/restricted keys.
    for prefix in STRIPE_PREFIXES {
        if input[index..].starts_with(prefix) {
            let start = index + prefix.len();
            let end = count_while(input, start, |ch| ch.is_ascii_alphanumeric());
            if end - start >= 16 {
                return Some(("stripe-key", end));
            }
        }
    }

    // Slack tokens.
    for prefix in SLACK_PREFIXES {
        if input[index..].starts_with(prefix) {
            let start = index + prefix.len();
            let end = count_while(input, start, |ch| ch.is_ascii_alphanumeric() || ch == '-');
            if end - start >= 10 {
                return Some(("slack-token", end));
            }
        }
    }

    // Generic `sk-` style API keys (LLM providers etc.).
    if input[index..].starts_with(GENERIC_SK_PREFIX) {
        let start = index + GENERIC_SK_PREFIX.len();
        let end = count_while(input, start, |ch| {
            ch.is_ascii_alphanumeric() || ch == '_' || ch == '-'
        });
        if end - start >= 20 {
            return Some(("api-key", end));
        }
    }

    // JSON Web Tokens: header.payload.signature.
    if input[index..].starts_with(JWT_PREFIX) {
        let base64_url = |ch: char| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-';
        let header_end = count_while(input, index, base64_url);
        if header_end - index >= 10 && input[header_end..].starts_with('.') {
            let payload_start = header_end + 1;
            let payload_end = count_while(input, payload_start, base64_url);
            if payload_end - payload_start >= 4 && input[payload_end..].starts_with('.') {
                let sig_start = payload_end + 1;
                let sig_end = count_while(input, sig_start, base64_url);
                if sig_end - sig_start >= 8 {
                    return Some(("jwt", sig_end));
                }
            }
        }
    }

    None
}

fn is_sensitive_key_name(key: &str) -> bool {
    let lower = key.to_ascii_lowercase();
    let whole_sensitive = [
        concat!("apikey"),
        concat!("api_key"),
        concat!("api-key"),
        concat!("access_key"),
        concat!("accesskey"),
        concat!("private_key"),
        concat!("privatekey"),
        concat!("secret_key"),
        concat!("secretkey"),
        concat!("auth_key"),
        concat!("signing_key"),
        concat!("encryption_key"),
        concat!("master_key"),
        concat!("client_secret"),
        concat!("clientsecret"),
        concat!("aws_secret_access_key"),
        concat!("bearer_token"),
        concat!("refresh_token"),
        concat!("session_token"),
        concat!("auth_token"),
        concat!("db_password"),
        concat!("database_password"),
        concat!("account_key"),
    ];
    if whole_sensitive.contains(&lower.as_str()) {
        return true;
    }
    let parts: Vec<&str> = lower
        .split(|ch| ch == '_' || ch == '-' || ch == '.')
        .filter(|part| !part.is_empty())
        .collect();
    for part in &parts {
        if [
            concat!("pass", "word"),
            concat!("pass", "wd"),
            concat!("pass", "phrase"),
            concat!("sec", "ret"),
            concat!("tok", "en"),
            concat!("cred", "ential"),
            concat!("cred", "entials"),
        ]
        .contains(part)
        {
            return true;
        }
    }
    if parts.len() >= 2 {
        let last = parts[parts.len() - 1];
        let prefix = &parts[..parts.len() - 1];
        let sensitive_suffix = matches!(
            last,
            concat!("key") | concat!("secret") | concat!("token") | concat!("pass") | concat!("password")
        );
        let sensitive_prefix = prefix.iter().any(|part| {
            matches!(
                *part,
                concat!("api")
                    | concat!("access")
                    | concat!("private")
                    | concat!("auth")
                    | concat!("signing")
                    | concat!("encryption")
                    | concat!("master")
                    | concat!("client")
                    | concat!("session")
                    | concat!("service")
                    | concat!("aws")
            )
        });
        if sensitive_suffix && sensitive_prefix {
            return true;
        }
    }
    false
}

fn is_literal_secret_value(value: &str, quoted: bool) -> bool {
    if value.len() < 12 || value.contains(char::is_whitespace) {
        return false;
    }
    if value.starts_with("[REDACTED:")
        || value.starts_with('$')
        || value.starts_with('<')
        || value.starts_with('{')
        || value.starts_with('%')
        || value.starts_with('@')
        || value.contains("://")
        || value.contains("process.env")
        || value.contains("os.environ")
        || value.contains("ENV[")
    {
        return false;
    }
    if value.starts_with('/') || value.starts_with("./") || value.starts_with("../") || value.starts_with("~/") {
        return false;
    }
    if !value.chars().any(|ch| ch.is_alphanumeric()) {
        return false;
    }
    if quoted {
        return true;
    }
    // Unquoted values must look like a credential token rather than a plain identifier.
    value.chars().any(|ch| ch.is_ascii_digit())
        && value.chars().any(|ch| ch.is_ascii_alphabetic())
}

fn collect_assignment_candidates(input: &str, candidates: &mut Vec<RedactionCandidate>) {
    let bytes = input.as_bytes();
    for line_slice in input.split_inclusive('\n') {
        let line_offset = line_slice.as_ptr() as usize - input.as_ptr() as usize;
        let line = line_slice.trim_end_matches(['\r', '\n']);
        let mut search_from = 0usize;
        while search_from < line.len() {
            let Some(rel_sep) = line[search_from..].find(['=', ':']) else {
                break;
            };
            let sep_index = search_from + rel_sep;
            let sep_byte = bytes[line_offset + sep_index];
            let mut value_cursor = sep_index + 1;
            let next_is_sep = line.as_bytes().get(value_cursor).copied()
                == Some(if sep_byte == b'=' { b'=' } else { b':' });
            if next_is_sep {
                search_from = value_cursor + 1;
                continue;
            }
            // Extract the key immediately preceding the separator (allowing JSON-style quotes).
            let before = &line[..sep_index];
            let mut trimmed_before = before.trim_end();
            if let Some(without_quote) = trimmed_before.strip_suffix(['"', '\'', '`']) {
                trimmed_before = without_quote.trim_end();
            }
            let key_end = trimmed_before.len();
            let mut key_start = key_end;
            for (idx, ch) in trimmed_before.char_indices().rev() {
                if ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-' | '.') {
                    key_start = idx;
                } else {
                    break;
                }
            }
            let key = &trimmed_before[key_start..key_end];
            if key.is_empty() || !is_sensitive_key_name(key) {
                search_from = sep_index + 1;
                continue;
            }
            // Skip whitespace after the separator.
            while let Some(ch) = line[value_cursor..].chars().next() {
                if ch == ' ' || ch == '\t' {
                    value_cursor += ch.len_utf8();
                } else {
                    break;
                }
            }
            let quote = match line[value_cursor..].chars().next() {
                Some(ch @ ('"' | '\'' | '`')) => {
                    value_cursor += ch.len_utf8();
                    Some(ch)
                }
                _ => None,
            };
            let value_start = value_cursor;
            let value_end = if let Some(quote_ch) = quote {
                match line[value_start..].find(quote_ch) {
                    Some(relative) => value_start + relative,
                    None => {
                        search_from = sep_index + 1;
                        continue;
                    }
                }
            } else {
                let mut end = value_start;
                while let Some(ch) = line[end..].chars().next() {
                    if ch.is_whitespace() || matches!(ch, ';' | ',' | '#' | ')' | '}') {
                        break;
                    }
                    end += ch.len_utf8();
                }
                end
            };
            let value = &line[value_start..value_end];
            if is_literal_secret_value(value, quote.is_some()) {
                candidates.push(RedactionCandidate {
                    kind: "secret-assignment",
                    start: line_offset + value_start,
                    end: line_offset + value_end,
                });
                search_from = value_end.max(sep_index + 1);
                continue;
            }
            search_from = sep_index + 1;
        }
    }
}

/// Scans `input` for secret tokens and returns findings without raw secret values.
pub fn scan_secrets(input: &str) -> Vec<ZdrFinding> {
    let mut candidates = Vec::new();
    for (index, _) in input.char_indices() {
        if let Some((kind, end)) = match_prefixed_secret(input, index) {
            candidates.push(RedactionCandidate {
                kind,
                start: index,
                end,
            });
        }
    }
    collect_assignment_candidates(input, &mut candidates);
    candidates.sort_by(|left, right| {
        left.start
            .cmp(&right.start)
            .then_with(|| right.end.cmp(&left.end))
    });
    let mut accepted: Vec<RedactionCandidate> = Vec::new();
    for candidate in candidates {
        if candidate.end <= candidate.start {
            continue;
        }
        if let Some(last) = accepted.last() {
            if candidate.start < last.end {
                continue;
            }
        }
        accepted.push(candidate);
    }
    accepted
        .into_iter()
        .map(|candidate| ZdrFinding {
            kind: candidate.kind,
            start: candidate.start,
            end: candidate.end,
            line: line_number_at(input, candidate.start),
            length: candidate.end - candidate.start,
        })
        .collect()
}

/// Replaces detected secrets in `input` with `[REDACTED:<kind>]` markers.
pub fn scrub_secrets(input: &str) -> ScrubResult {
    let findings = scan_secrets(input);
    if findings.is_empty() {
        return ScrubResult {
            text: input.to_owned(),
            findings,
        };
    }
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0usize;
    for finding in &findings {
        if finding.start < cursor || finding.end > input.len() {
            continue;
        }
        out.push_str(&input[cursor..finding.start]);
        out.push_str("[REDACTED:");
        out.push_str(finding.kind);
        out.push(']');
        cursor = finding.end;
    }
    out.push_str(&input[cursor..]);
    ScrubResult {
        text: out,
        findings,
    }
}

/// Replaces detected PII in `input` with `[REDACTED:<kind>]` markers.
/// Returns the redacted text and the number of redacted items.
pub fn scrub_pii(input: &str) -> (String, usize) {
    let findings = detect_pii(input);
    if findings.is_empty() {
        return (input.to_owned(), 0);
    }
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0usize;
    let mut redacted = 0usize;
    for finding in &findings {
        if finding.start < cursor || finding.end > input.len() || finding.end <= finding.start {
            continue;
        }
        out.push_str(&input[cursor..finding.start]);
        out.push_str("[REDACTED:");
        out.push_str(finding.kind);
        out.push(']');
        cursor = finding.end;
        redacted += 1;
    }
    out.push_str(&input[cursor..]);
    (out, redacted)
}

/// Result of combined secret + PII sanitization for ZDR-safe in-memory channels.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ZdrSanitizeResult {
    pub text: String,
    pub secrets_redacted: usize,
    pub pii_redacted: usize,
}

/// Sanitizes text by redacting secrets first, then PII, never retaining raw values.
pub fn sanitize_text(input: &str) -> ZdrSanitizeResult {
    let secrets = scrub_secrets(input);
    let secrets_redacted = secrets.findings.len();
    let (text, pii_redacted) = scrub_pii(&secrets.text);
    ZdrSanitizeResult {
        text,
        secrets_redacted,
        pii_redacted,
    }
}

// ---------------------------------------------------------------------------
// PII detection
// ---------------------------------------------------------------------------

/// A PII finding with a masked preview. Never contains the raw PII value.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PiiFinding {
    pub kind: &'static str,
    pub start: usize,
    pub end: usize,
    pub line: usize,
    pub column: usize,
    pub masked: String,
}

/// Detects PII patterns in `input` and returns masked findings.
pub fn detect_pii(input: &str) -> Vec<PiiFinding> {
    let mut findings = Vec::new();
    detect_home_paths(input, &mut findings);
    detect_emails(input, &mut findings);
    detect_mac_addresses(input, &mut findings);
    detect_ipv4_and_numbers(input, &mut findings);
    findings.sort_by(|left, right| {
        left.line
            .cmp(&right.line)
            .then_with(|| left.column.cmp(&right.column))
            .then_with(|| left.kind.cmp(right.kind))
    });
    findings
}

fn push_pii(
    findings: &mut Vec<PiiFinding>,
    input: &str,
    index: usize,
    end: usize,
    kind: &'static str,
    masked: &str,
) {
    findings.push(PiiFinding {
        kind,
        start: index,
        end,
        line: line_number_at(input, index),
        column: column_at(input, index),
        masked: masked.to_owned(),
    });
}

fn detect_home_paths(input: &str, findings: &mut Vec<PiiFinding>) {
    let path_prefixes: [(&str, &str); 5] = [
        ("/home/", "/home/***"),
        ("/Users/", "/Users/***"),
        ("C:\\Users\\", "C:\\Users\\***"),
        ("c:\\Users\\", "c:\\Users\\***"),
        ("C:/Users/", "C:/Users/***"),
    ];
    for (index, _) in input.char_indices() {
        for (prefix, masked) in path_prefixes {
            if input[index..].starts_with(prefix) {
                let name_start = index + prefix.len();
                let name_end = count_while(input, name_start, |ch| {
                    !matches!(ch, '/' | '\\' | ' ' | '\t' | '\r' | '\n' | '"' | '\'' | ')' | ']')
                });
                if name_end > name_start && name_end - name_start <= 64 {
                    push_pii(findings, input, index, name_end, "home-path", masked);
                }
            }
        }
    }
}

fn is_email_local_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '%' | '+' | '-')
}

fn is_email_domain_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '.' || ch == '-'
}

fn detect_emails(input: &str, findings: &mut Vec<PiiFinding>) {
    let mut cursor = 0usize;
    for (index, ch) in input.char_indices() {
        if index < cursor || !is_email_local_char(ch) {
            continue;
        }
        if prev_char(input, index).map_or(false, is_email_local_char) {
            continue;
        }
        let local_end = count_while(input, index, is_email_local_char);
        if local_end >= input.len() || input.as_bytes().get(local_end) != Some(&b'@') {
            continue;
        }
        let domain_start = local_end + 1;
        let domain_end = count_while(input, domain_start, is_email_domain_char);
        let domain = &input[domain_start..domain_end];
        if !domain.contains('.') || domain.starts_with('.') || domain.ends_with('.') || domain.contains("..") {
            continue;
        }
        let Some(last_dot) = domain.rfind('.') else {
            continue;
        };
        let tld = &domain[last_dot + 1..];
        if tld.len() < 2 || !tld.chars().all(|c| c.is_ascii_alphabetic()) {
            continue;
        }
        if next_char(input, domain_end).map_or(false, |c| is_email_local_char(c) || c == '@') {
            continue;
        }
        if local_end - index > 64 || domain.len() > 253 {
            continue;
        }
        push_pii(findings, input, index, domain_end, "email", "***@***.***");
        cursor = domain_end;
    }
}

fn detect_mac_addresses(input: &str, findings: &mut Vec<PiiFinding>) {
    let bytes = input.as_bytes();
    let mut cursor = 0usize;
    for (index, _) in input.char_indices() {
        if index < cursor {
            continue;
        }
        let Some(sep) = bytes.get(index + 2).copied() else {
            continue;
        };
        if sep != b':' && sep != b'-' {
            continue;
        }
        let mut pos = index;
        let mut ok = true;
        for pair_index in 0..6 {
            let hi = bytes.get(pos).copied().unwrap_or(0);
            let lo = bytes.get(pos + 1).copied().unwrap_or(0);
            if !hi.is_ascii_hexdigit() || !lo.is_ascii_hexdigit() {
                ok = false;
                break;
            }
            pos += 2;
            if pair_index < 5 {
                if bytes.get(pos).copied() != Some(sep) {
                    ok = false;
                    break;
                }
                pos += 1;
            }
        }
        if !ok {
            continue;
        }
        if next_char(input, pos).map_or(false, |c| c.is_ascii_alphanumeric()) {
            continue;
        }
        if prev_char(input, index).map_or(false, |c| c.is_ascii_alphanumeric() || c == ':' || c == '-') {
            continue;
        }
        push_pii(findings, input, index, pos, "mac-address", "**:**:**:**:**:**");
        cursor = pos;
    }
}

fn is_ipv4_at(input: &str, index: usize) -> Option<usize> {
    let bytes = input.as_bytes();
    if index > 0 && (bytes[index - 1].is_ascii_digit() || bytes[index - 1] == b'.') {
        return None;
    }
    let mut pos = index;
    let mut parts = 0;
    loop {
        let part_start = pos;
        while pos < bytes.len() && bytes[pos].is_ascii_digit() {
            pos += 1;
        }
        let len = pos - part_start;
        if len == 0 || len > 3 {
            return None;
        }
        if len > 1 && bytes[part_start] == b'0' {
            return None;
        }
        let value: u16 = input[part_start..pos].parse().ok()?;
        if value > 255 {
            return None;
        }
        parts += 1;
        if parts == 4 {
            break;
        }
        if bytes.get(pos).copied() != Some(b'.') {
            return None;
        }
        pos += 1;
    }
    if pos < bytes.len() && (bytes[pos].is_ascii_digit() || bytes[pos] == b'.') {
        return None;
    }
    Some(pos)
}

fn luhn_valid(digits: &[u8]) -> bool {
    if digits.len() < 13 || digits.len() > 19 {
        return false;
    }
    let mut sum = 0u32;
    let parity = digits.len() % 2;
    for (index, &digit) in digits.iter().enumerate() {
        let mut value = (digit - b'0') as u32;
        if index % 2 == parity {
            value *= 2;
            if value > 9 {
                value -= 9;
            }
        }
        sum += value;
    }
    sum % 10 == 0
}

fn tckn_valid(digits: &[u8]) -> bool {
    if digits.len() != 11 || digits[0] == b'0' {
        return false;
    }
    let mut odd_sum = 0u32;
    let mut even_sum = 0u32;
    for (index, &digit) in digits[..9].iter().enumerate() {
        let value = (digit - b'0') as u32;
        if index % 2 == 0 {
            odd_sum += value;
        } else {
            even_sum += value;
        }
    }
    let tenth = ((odd_sum * 7) as i32 - even_sum as i32).rem_euclid(10) as u8;
    if tenth != digits[9] - b'0' {
        return false;
    }
    let first_ten_sum: u32 = digits[..10].iter().map(|&digit| (digit - b'0') as u32).sum();
    (first_ten_sum % 10) as u8 == digits[10] - b'0'
}

fn detect_ipv4_and_numbers(input: &str, findings: &mut Vec<PiiFinding>) {
    let mut cursor = 0usize;
    for (index, ch) in input.char_indices() {
        if index < cursor {
            continue;
        }
        if ch.is_ascii_digit() {
            if let Some(end) = is_ipv4_at(input, index) {
                push_pii(findings, input, index, end, "ipv4-address", "***.***.***.***");
                cursor = end;
                continue;
            }
        }
        // Phone number starting with `+`.
        if ch == '+' && prev_char(input, index).map_or(true, |c| !c.is_ascii_alphanumeric()) {
            let end = count_while(input, index + 1, |c| {
                c.is_ascii_digit() || matches!(c, ' ' | '-' | '(' | ')' | '.')
            });
            let digit_count = input[index + 1..end].chars().filter(|c| c.is_ascii_digit()).count();
            if (10..=15).contains(&digit_count) && end <= input.len() {
                push_pii(findings, input, index, end, "phone-number", "+*** *** *** ***");
                cursor = end;
                continue;
            }
        }
        // Turkish mobile numbers: 05xx xxx xx xx (11 digits).
        if ch == '0' && input[index..].starts_with("05") && prev_char(input, index).map_or(true, |c| !c.is_ascii_digit()) {
            let end = count_while(input, index, |c| c.is_ascii_digit() || matches!(c, ' ' | '-'));
            let digit_count = input[index..end].chars().filter(|c| c.is_ascii_digit()).count();
            if digit_count == 11 {
                push_pii(findings, input, index, end, "phone-number", "0*** *** ** **");
                cursor = end;
                continue;
            }
        }
        // Credit card (13-19 digits, Luhn validated) or TCKN (11 digits, checksum).
        if ch.is_ascii_digit() && prev_char(input, index).map_or(true, |c| !c.is_ascii_digit()) {
            let end = count_while(input, index, |c| c.is_ascii_digit() || c == ' ' || c == '-');
            let group = input[index..end].trim_end_matches([' ', '-']);
            let digits: Vec<u8> = group.bytes().filter(|b| b.is_ascii_digit()).collect();
            let only_card_chars = group
                .chars()
                .all(|c| c.is_ascii_digit() || c == ' ' || c == '-');
            if only_card_chars && digits.len() >= 13 && luhn_valid(&digits) {
                push_pii(
                    findings,
                    input,
                    index,
                    index + group.len(),
                    "credit-card",
                    "**** **** **** ****",
                );
                cursor = index + group.len();
                continue;
            }
            if only_card_chars && digits.len() == 11 && tckn_valid(&digits) && !group.contains([' ', '-']) {
                push_pii(
                    findings,
                    input,
                    index,
                    index + group.len(),
                    "turkish-national-id",
                    "***********",
                );
                cursor = index + group.len();
                continue;
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Telemetry detection
// ---------------------------------------------------------------------------

/// A telemetry / analytics finding.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TelemetryFinding {
    pub kind: &'static str,
    pub line: usize,
    pub column: usize,
    pub matched: String,
}

const TELEMETRY_PATTERNS: [(&str, &str); 22] = [
    (concat!("google-", "analytics"), "analytics-sdk"),
    (concat!("googletag", "manager"), "analytics-sdk"),
    (concat!("segment.", "io"), "analytics-endpoint"),
    (concat!("mixpanel.", "com"), "analytics-endpoint"),
    (concat!("posthog.", "com"), "analytics-endpoint"),
    (concat!("sentry.", "io"), "crash-reporting"),
    (concat!("ingest.", "sentry.io"), "crash-reporting"),
    (concat!("application", "insights"), "crash-reporting"),
    (concat!("telemetry.", "microsoft.com"), "telemetry-endpoint"),
    (concat!("dc.services.", "visualstudio.com"), "telemetry-endpoint"),
    (concat!("crash", "lytics"), "crash-reporting"),
    (concat!("amplitude.", "com"), "analytics-endpoint"),
    (concat!("datadog", "hq.com"), "telemetry-endpoint"),
    (concat!("sendTelemetry", "Event"), "telemetry-call"),
    (concat!("track", "Event("), "analytics-call"),
    (concat!("analytics.", "track("), "analytics-call"),
    (concat!("analytics.", "identify("), "analytics-call"),
    (concat!("machine", "Id"), "tracking-id"),
    (concat!("device", "Id"), "tracking-id"),
    (concat!("session", "Id"), "tracking-id"),
    (concat!("installation", "Id"), "tracking-id"),
    (concat!("anonymous", "Id"), "tracking-id"),
];

/// Detects telemetry endpoints, analytics SDK calls and tracking identifiers.
pub fn detect_telemetry(input: &str) -> Vec<TelemetryFinding> {
    let mut findings = Vec::new();
    for (index, _) in input.char_indices() {
        for (needle, kind) in TELEMETRY_PATTERNS {
            if starts_with_ignore_ascii_case(input, index, needle) {
                findings.push(TelemetryFinding {
                    kind,
                    line: line_number_at(input, index),
                    column: column_at(input, index),
                    matched: needle.to_owned(),
                });
            }
        }
    }
    findings.sort_by(|left, right| {
        left.line
            .cmp(&right.line)
            .then_with(|| left.column.cmp(&right.column))
            .then_with(|| left.matched.cmp(&right.matched))
    });
    findings.dedup_by(|left, right| left.line == right.line && left.column == right.column && left.matched == right.matched);
    findings
}

// ---------------------------------------------------------------------------
// ZDR policy attestation
// ---------------------------------------------------------------------------

/// Returns the immutable ZDR policy JSON object.
pub fn policy_json() -> JsonValue {
    JsonValue::object(vec![
        ("policy", JsonValue::str(ZDR_POLICY)),
        ("telemetryEnabled", JsonValue::bool(false)),
        ("crashReportingEnabled", JsonValue::bool(false)),
        ("crashDumpUploadEnabled", JsonValue::bool(false)),
        ("promptRetentionEnabled", JsonValue::bool(false)),
        ("codeRetentionEnabled", JsonValue::bool(false)),
        ("userAnalyticsEnabled", JsonValue::bool(false)),
        ("dataStored", JsonValue::bool(false)),
        ("backendMode", JsonValue::str("stateless-zero-retention")),
        ("extensionsGallery", JsonValue::str("open-vsx")),
        ("extensionAutoUpdates", JsonValue::bool(true)),
        ("hashAlgorithm", JsonValue::str("sha256")),
        ("secretScrubbing", JsonValue::str("enabled")),
        ("diskState", JsonValue::str("none")),
    ])
}

/// Generates a deterministic SHA-256 attestation binding the ZDR policy to a subject digest.
pub fn generate_attestation(subject_digest: &str, findings_count: usize) -> String {
    let statement = format!(
        "O-CODE-ZDR-ATTESTATION|v1|{}|{}|{}",
        subject_digest,
        findings_count,
        policy_json().stringify()
    );
    sha256_str(&statement)
}

/// A single sanitized finding in a directory ZDR audit (never contains raw secrets or PII).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ZdrAuditFinding {
    pub category: &'static str,
    pub kind: &'static str,
    pub file: String,
    pub line: usize,
    pub masked: String,
}

/// Full directory ZDR audit report.
#[derive(Debug, Clone)]
pub struct ZdrAuditReport {
    pub root: String,
    pub files_scanned: usize,
    pub bytes_scanned: usize,
    pub secrets_found: usize,
    pub pii_found: usize,
    pub telemetry_found: usize,
    pub findings: Vec<ZdrAuditFinding>,
    pub subject_digest: String,
    pub attestation: String,
}

impl ZdrAuditReport {
    pub fn to_json(&self) -> JsonValue {
        let findings = self
            .findings
            .iter()
            .map(|finding| {
                JsonValue::object(vec![
                    ("category", JsonValue::str(finding.category)),
                    ("kind", JsonValue::str(finding.kind)),
                    ("file", JsonValue::str(finding.file.clone())),
                    ("line", JsonValue::int(finding.line as i64)),
                    ("masked", JsonValue::str(finding.masked.clone())),
                ])
            })
            .collect::<Vec<_>>();
        JsonValue::object(vec![
            ("root", JsonValue::str(self.root.clone())),
            ("filesScanned", JsonValue::int(self.files_scanned as i64)),
            ("bytesScanned", JsonValue::int(self.bytes_scanned as i64)),
            ("secretsFound", JsonValue::int(self.secrets_found as i64)),
            ("piiFound", JsonValue::int(self.pii_found as i64)),
            ("telemetryFound", JsonValue::int(self.telemetry_found as i64)),
            ("findings", JsonValue::Array(findings)),
            ("policy", policy_json()),
            ("subjectDigest", JsonValue::str(self.subject_digest.clone())),
            ("attestation", JsonValue::str(self.attestation.clone())),
        ])
    }
}

/// Audits a single text payload without retaining any data.
#[derive(Debug, Clone)]
pub struct ZdrTextAudit {
    pub scrub: ScrubResult,
    pub pii: Vec<PiiFinding>,
    pub telemetry: Vec<TelemetryFinding>,
}

/// Runs secret scrubbing, PII detection and telemetry detection on text.
pub fn audit_text(text: &str) -> ZdrTextAudit {
    ZdrTextAudit {
        scrub: scrub_secrets(text),
        pii: detect_pii(text),
        telemetry: detect_telemetry(text),
    }
}

const SKIPPED_DIRECTORIES: [&str; 13] = [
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

const AUDITED_EXTENSIONS: [&str; 33] = [
    "ts", "tsx", "js", "jsx", "mjs", "cjs", "rs", "py", "go", "java", "c", "h", "cpp", "hpp", "cs",
    "rb", "php", "sh", "ps1", "yml", "yaml", "toml", "json", "jsonc", "md", "txt", "env", "ini",
    "cfg", "conf", "html", "css", "sql",
];

const MAX_AUDIT_FILE_BYTES: u64 = 1_000_000;
const MAX_AUDIT_FILES: usize = 2_000;

fn is_auditable_file(path: &Path) -> bool {
    let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
        return false;
    };
    if file_name.starts_with(".env")
        || matches!(
            file_name,
            "Dockerfile" | "Makefile" | "Procfile" | "LICENSE" | "README"
        )
    {
        return true;
    }
    let Some(extension) = path.extension().and_then(|ext| ext.to_str()) else {
        return false;
    };
    let lower = extension.to_ascii_lowercase();
    AUDITED_EXTENSIONS.contains(&lower.as_str())
}

fn walk_auditable_files(root: &Path, dir: &Path, out: &mut Vec<PathBuf>) {
    if out.len() >= MAX_AUDIT_FILES {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .collect();
    paths.sort();
    for path in paths {
        if out.len() >= MAX_AUDIT_FILES {
            return;
        }
        let Ok(metadata) = fs::symlink_metadata(&path) else {
            continue;
        };
        if metadata.file_type().is_symlink() {
            continue;
        }
        if metadata.is_dir() {
            let name = path.file_name().and_then(|name| name.to_str()).unwrap_or("");
            if SKIPPED_DIRECTORIES.contains(&name) {
                continue;
            }
            walk_auditable_files(root, &path, out);
        } else if metadata.is_file() && metadata.len() <= MAX_AUDIT_FILE_BYTES && is_auditable_file(&path) {
            out.push(path);
        }
    }
}

fn relative_label(root: &Path, file: &Path) -> String {
    let display = if root.is_dir() {
        file.strip_prefix(root).unwrap_or(file)
    } else {
        file
    };
    display
        .to_string_lossy()
        .replace('\\', "/")
}

/// Runs a Zero Data Retention audit over a file or directory tree.
///
/// Secrets, PII and telemetry markers are detected and sanitized; the raw
/// sensitive values are never included in the report. The subject tree is
/// hashed with SHA-256 and bound into a deterministic ZDR attestation.
pub fn audit_path(path: &Path) -> io::Result<ZdrAuditReport> {
    if !path.exists() {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            format!("path not found: {}", path.display()),
        ));
    }
    let is_dir = path.is_dir();
    let mut files = Vec::new();
    if is_dir {
        walk_auditable_files(path, path, &mut files);
        files.sort();
    } else if is_auditable_file(path) || path.is_file() {
        files.push(path.to_path_buf());
    }

    let mut report = ZdrAuditReport {
        root: path.to_string_lossy().replace('\\', "/"),
        files_scanned: 0,
        bytes_scanned: 0,
        secrets_found: 0,
        pii_found: 0,
        telemetry_found: 0,
        findings: Vec::new(),
        subject_digest: String::new(),
        attestation: String::new(),
    };

    let mut subject_hasher = Sha256::new();
    for file in files {
        let Ok(metadata) = fs::metadata(&file) else {
            continue;
        };
        if !metadata.is_file() || metadata.len() > MAX_AUDIT_FILE_BYTES {
            continue;
        }
        let Ok(bytes) = fs::read(&file) else {
            continue;
        };
        if bytes.iter().take(1024).any(|&byte| byte == 0) {
            continue; // Skip binary files.
        }
        let Ok(text) = std::str::from_utf8(&bytes) else {
            continue;
        };
        let label = relative_label(path, &file);
        report.files_scanned += 1;
        report.bytes_scanned += bytes.len();
        subject_hasher.update(label.as_bytes());
        subject_hasher.update(&[0]);
        subject_hasher.update(sha256_hex(&bytes).as_bytes());
        subject_hasher.update(b"\n");

        for finding in scan_secrets(text) {
            report.secrets_found += 1;
            report.findings.push(ZdrAuditFinding {
                category: "secret",
                kind: finding.kind,
                file: label.clone(),
                line: finding.line,
                masked: format!("[REDACTED:{}]", finding.kind),
            });
        }
        for finding in detect_pii(text) {
            report.pii_found += 1;
            report.findings.push(ZdrAuditFinding {
                category: "pii",
                kind: finding.kind,
                file: label.clone(),
                line: finding.line,
                masked: finding.masked,
            });
        }
        for finding in detect_telemetry(text) {
            report.telemetry_found += 1;
            report.findings.push(ZdrAuditFinding {
                category: "telemetry",
                kind: finding.kind,
                file: label.clone(),
                line: finding.line,
                masked: finding.matched,
            });
        }
    }

    report.subject_digest = subject_hasher.finalize_hex();
    let total_findings = report.secrets_found + report.pii_found + report.telemetry_found;
    report.attestation = generate_attestation(&report.subject_digest, total_findings);
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("ocode-zdr-test-{}-{}-{}", label, std::process::id(), unique));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn sha256_matches_fips_vectors() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256_hex(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
    }

    #[test]
    fn sha256_incremental_matches_oneshot() {
        let payload: Vec<u8> = (0..5000u32).map(|value| (value * 31 % 251) as u8).collect();
        let oneshot = sha256_hex(&payload);
        let mut hasher = Sha256::new();
        for chunk in payload.chunks(37) {
            hasher.update(chunk);
        }
        assert_eq!(hasher.finalize_hex(), oneshot);
        assert_eq!(sha256_str("Öz Türkçe"), sha256_hex("Öz Türkçe".as_bytes()));
    }

    #[test]
    fn sha256_file_streams_matching_digest() {
        let dir = make_temp_dir("sha-file");
        let file = dir.join("sample.txt");
        fs::write(&file, b"O Code ZDR attestation payload").unwrap();
        assert_eq!(
            sha256_file(&file).unwrap(),
            sha256_hex(b"O Code ZDR attestation payload")
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn scrubs_cloud_and_git_tokens_without_leaking_values() {
        let aws = format!("{}ABCDEFGHIJKLMNOP", AWS_ACCESS_KEY_PREFIX);
        let gh = format!("{}abcdefghijklmnopqrstuvwxyz012345", concat!("gh", "p_"));
        let google = format!("{}AbCdEfGhIjKlMnOpQrStUvWxYz012345678", GOOGLE_API_KEY_PREFIX);
        let stripe = format!("{}AbCdEfGhIjKlMnOpQrStUv", concat!("sk", "_live_"));
        let slack = format!("{}0123456789-abcdefABCDEF", concat!("xo", "xb-"));
        let generic_sk = format!("{}AbCdEfGhIjKlMnOpQrStUvWxYz012345", concat!("sk", "-"));
        let input = format!(
            "aws={aws}\ngh={gh}\ngoogle={google}\nstripe={stripe}\nslack={slack}\nllm={generic_sk}\nplain=hello"
        );
        let result = scrub_secrets(&input);
        assert_eq!(result.findings.len(), 6);
        let kinds: Vec<&str> = result.findings.iter().map(|finding| finding.kind).collect();
        assert_eq!(
            kinds,
            vec![
                "aws-access-key",
                "github-token",
                "google-api-key",
                "stripe-key",
                "slack-token",
                "api-key"
            ]
        );
        for raw in [&aws, &gh, &google, &stripe, &slack, &generic_sk] {
            assert!(!result.text.contains(raw.as_str()));
        }
        assert!(result.text.contains("[REDACTED:aws-access-key]"));
        assert!(result.text.contains("plain=hello"));
    }

    #[test]
    fn scrubs_jwt_bearer_and_private_key_block() {
        let jwt = format!(
            "{}.{}.{}",
            concat!("ey", "JhbGciOiJIUzI1NiJ9"),
            concat!("ey", "JzdWIiOiIxMjM0NTY3ODkwIn0"),
            concat!("SflKxwRJSMe", "KKF2QT4fwpMeJf36POk6yJV_adQssw5c")
        );
        let bearer_body = concat!("tok_", "0123456789abcdefABCDEF");
        let begin = concat!("-----BEGIN ", "PRIVATE ", "KEY-----");
        let end = concat!("-----END ", "PRIVATE ", "KEY-----");
        let pem = format!("{begin}\nfake-key-material-for-test-only\n{end}");
        let input = format!("Authorization: Bearer {bearer_body}\njwt={jwt}\n{pem}");
        let result = scrub_secrets(&input);
        assert_eq!(result.findings.len(), 3);
        assert!(!result.text.contains(jwt.as_str()));
        assert!(!result.text.contains(bearer_body));
        assert!(!result.text.contains("fake-key-material-for-test-only"));
        assert!(result.text.contains("[REDACTED:bearer-token]"));
        assert!(result.text.contains("[REDACTED:jwt]"));
        assert!(result.text.contains("[REDACTED:private-key]"));
    }

    #[test]
    fn scrubs_generic_secret_assignment_and_keeps_placeholders() {
        let secret_value = concat!("S3cr3tV4lu3", "XyZ98765");
        let key = concat!("api_", "key");
        let password_key = concat!("data", "base_", "pass", "word");
        let input = format!(
            "{key} = \"{secret_value}\"\n{password_key}: 'AnotherSecretValue123'\ntoken = process.env.TOKEN_VALUE_PLACEHOLDER\npassword = \"${{ENV_PASSWORD}}\""
        );
        let result = scrub_secrets(&input);
        assert_eq!(result.findings.len(), 2);
        assert!(result.findings.iter().all(|finding| finding.kind == "secret-assignment"));
        assert!(!result.text.contains(secret_value));
        assert!(!result.text.contains("AnotherSecretValue123"));
        assert!(result.text.contains("process.env.TOKEN_VALUE_PLACEHOLDER"));
        assert!(result.text.contains("${ENV_PASSWORD}"));
        let targets = scrub_secrets("refactor tokenizer configuration for readability");
        assert!(targets.findings.is_empty());
        assert_eq!(targets.text, "refactor tokenizer configuration for readability");
    }

    #[test]
    fn findings_never_include_raw_secret_substrings() {
        let aws = format!("{}QRSTUVWXYZ012345", AWS_ACCESS_KEY_PREFIX);
        let input = format!("export key={aws}");
        let findings = scan_secrets(&input);
        assert_eq!(findings.len(), 1);
        let debug = format!("{:?}", findings);
        assert!(!debug.contains(&aws));
        assert!(!debug.contains("QRSTUVWXYZ"));
        assert_eq!(findings[0].line, 1);
        assert_eq!(findings[0].length, aws.len());
    }

    #[test]
    fn detects_pii_kinds_with_masked_output() {
        let email = format!("{}@{}", concat!("alice", ".dev"), concat!("example", ".com"));
        let ip = concat!("192.168.", "10.42");
        let mac = concat!("00:1A:", "2B:3C:4D:5E");
        let home = concat!("/home/", "demo-user/project/src/main.rs");
        let win_home = concat!("C:\\Users\\", "JaneDoe\\Documents");
        // Generate a Luhn-valid 16-digit card dynamically.
        let mut card_digits: Vec<u8> = vec![
            b'4', b'2', b'4', b'2', b'4', b'2', b'4', b'2', b'4', b'2', b'4', b'2', b'4', b'2', b'4',
            b'0',
        ];
        for candidate in 0u8..10 {
            card_digits[15] = b'0' + candidate;
            if luhn_valid(&card_digits) {
                break;
            }
        }
        let card = String::from_utf8(card_digits).unwrap();
        // Generate a checksum-valid Turkish national ID dynamically.
        let mut tckn: Vec<u8> = vec![
            b'1', b'0', b'0', b'0', b'0', b'0', b'0', b'0', b'1', b'0', b'0',
        ];
        let odd_sum: u32 = [0usize, 2, 4, 6, 8]
            .iter()
            .map(|&i| (tckn[i] - b'0') as u32)
            .sum();
        let even_sum: u32 = [1usize, 3, 5, 7]
            .iter()
            .map(|&i| (tckn[i] - b'0') as u32)
            .sum();
        tckn[9] = b'0' + ((odd_sum * 7) as i32 - even_sum as i32).rem_euclid(10) as u8;
        let sum_first_ten: u32 = tckn[..10].iter().map(|&d| (d - b'0') as u32).sum();
        tckn[10] = b'0' + (sum_first_ten % 10) as u8;
        let tckn_str = String::from_utf8(tckn).unwrap();
        let phone = concat!("+90 532 ", "123 45 67");
        let tr_mobile = concat!("0532 ", "987 65 43");

        let input = format!(
            "contact: {email}\nserver: {ip}\nmac: {mac}\npath: {home}\nwin: {win_home}\ncard: {card}\ntckn: {tckn_str}\nphone: {phone}\nmobile: {tr_mobile}"
        );
        let findings = detect_pii(&input);
        let kinds: Vec<&str> = findings.iter().map(|finding| finding.kind).collect();
        for expected in [
            "email",
            "ipv4-address",
            "mac-address",
            "home-path",
            "credit-card",
            "turkish-national-id",
            "phone-number",
        ] {
            assert!(kinds.contains(&expected), "missing {expected} in {kinds:?}");
        }
        let serialized = format!("{findings:?}");
        for raw in [email.as_str(), card.as_str(), tckn_str.as_str(), "demo-user", "JaneDoe", "192.168.10.42"] {
            assert!(!serialized.contains(raw), "PII leaked: {raw}");
        }
        assert_eq!(detect_pii("version 1.152.0 and 3.14").len(), 0);
    }

    #[test]
    fn detects_telemetry_and_tracking_identifiers() {
        let endpoint = format!("https://{}/collect", concat!("google-", "analytics.com"));
        let sentry = format!("https://{}", concat!("ingest.", "sentry.io"));
        let call = concat!("sendTelemetry", "Event('open')\n");
        let id_line = format!("const {} = getOrCreate();", concat!("machine", "Id"));
        let input = format!("{endpoint}\n{sentry}\n{call}{id_line}");
        let findings = detect_telemetry(&input);
        let kinds: Vec<&str> = findings.iter().map(|f| f.kind).collect();
        assert!(kinds.contains(&"analytics-sdk"));
        assert!(kinds.contains(&"crash-reporting"));
        assert!(kinds.contains(&"telemetry-call"));
        assert!(kinds.contains(&"tracking-id"));
        assert!(detect_telemetry("const color = 'blue'; // zero data retained").is_empty());
    }

    #[test]
    fn sanitize_text_redacts_secrets_and_pii() {
        let token = format!("{}ABCDEFGHIJKLMNOP", AWS_ACCESS_KEY_PREFIX);
        let email = format!("{}@{}", "carol", "example.net");
        let input = format!("deploy with {token} and notify {email}");
        let result = sanitize_text(&input);
        assert_eq!(result.secrets_redacted, 1);
        assert!(result.pii_redacted >= 1);
        assert!(!result.text.contains(&token));
        assert!(!result.text.contains(&email));
        assert!(result.text.contains("[REDACTED:aws-access-key]"));
        assert!(result.text.contains("[REDACTED:email]"));
    }

    #[test]
    fn policy_and_attestation_are_deterministic() {
        let policy = policy_json();
        assert_eq!(policy.get("policy").and_then(JsonValue::as_str), Some(ZDR_POLICY));
        assert_eq!(policy.get("dataStored").and_then(JsonValue::as_bool), Some(false));
        assert_eq!(policy.get("telemetryEnabled").and_then(JsonValue::as_bool), Some(false));
        let first = generate_attestation("abc123", 2);
        let second = generate_attestation("abc123", 2);
        let different = generate_attestation("abc123", 3);
        assert_eq!(first, second);
        assert_ne!(first, different);
        assert_eq!(first.len(), 64);
        assert!(first.chars().all(|ch| ch.is_ascii_hexdigit()));
    }

    #[test]
    fn audit_path_reports_sanitized_findings_and_attestation() {
        let dir = make_temp_dir("audit");
        fs::create_dir_all(dir.join("node_modules")).unwrap();
        fs::write(
            dir.join("node_modules").join("ignored.js"),
            format!("const {} = 'placeholder';", concat!("api_", "key")),
        )
        .unwrap();
        let secret = format!("{}MNBVCXZLKJHGFDSQ", AWS_ACCESS_KEY_PREFIX);
        let email = format!("{}@{}", "bob", "example.org");
        fs::write(
            dir.join("config.ts"),
            format!(
                "const aws = '{secret}';\nconst contact = '{email}';\nfetch('https://{}/collect');\n",
                concat!("google-", "analytics.com")
            ),
        )
        .unwrap();
        fs::write(dir.join("clean.md"), "# Clean Note\nZero retention keeps no telemetry data.\n").unwrap();

        let report = audit_path(&dir).unwrap();
        assert_eq!(report.files_scanned, 2);
        assert_eq!(report.secrets_found, 1);
        assert_eq!(report.pii_found, 1);
        assert_eq!(report.telemetry_found, 1);
        assert_eq!(report.subject_digest.len(), 64);
        assert_eq!(report.attestation.len(), 64);
        let json = report.to_json().stringify();
        assert!(!json.contains(&secret));
        assert!(!json.contains(&email));
        assert!(json.contains("[REDACTED:aws-access-key]"));
        assert!(report.findings.iter().all(|finding| finding.file != "node_modules/ignored.js"));
        let missing = audit_path(&dir.join("does-not-exist"));
        assert!(missing.is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
