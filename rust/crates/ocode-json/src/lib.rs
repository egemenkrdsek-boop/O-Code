#![forbid(unsafe_code)]
// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Strict, zero-dependency RFC 8259 JSON parser and serializer.
//!
//! Designed for the O Code native Rust core:
//! - No external crates and no `unsafe` code.
//! - Full Unicode `\uXXXX` escape support including UTF-16 surrogate pairs.
//! - Strict validation (trailing commas, leading zeros, lone surrogates, unescaped
//!   control characters, excessive nesting depth and non-finite numbers are rejected).
//! - Deterministic object key ordering (insertion order is preserved).

use std::fmt;

/// Maximum JSON nesting depth accepted by the parser.
pub const MAX_NESTING_DEPTH: usize = 256;

/// A JSON value.
#[derive(Debug, Clone, PartialEq)]
pub enum JsonValue {
    Null,
    Bool(bool),
    Number(f64),
    String(String),
    Array(Vec<JsonValue>),
    /// Object entries are stored in insertion order for deterministic serialization.
    Object(Vec<(String, JsonValue)>),
}

/// Error produced by the strict JSON parser.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JsonError {
    pub message: String,
    pub offset: usize,
}

impl fmt::Display for JsonError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "JSON parse error at byte {}: {}", self.offset, self.message)
    }
}

impl std::error::Error for JsonError {}

impl JsonValue {
    /// Parses a strict RFC 8259 JSON document.
    pub fn parse(input: &str) -> Result<JsonValue, JsonError> {
        let mut parser = Parser::new(input);
        let value = parser.parse_value()?;
        parser.skip_whitespace();
        if parser.pos < parser.bytes.len() {
            return Err(parser.error("trailing characters after JSON value"));
        }
        Ok(value)
    }

    /// Serializes this value to compact JSON.
    pub fn stringify(&self) -> String {
        let mut out = String::new();
        self.write_compact(&mut out);
        out
    }

    /// Serializes this value to pretty-printed JSON using two-space indentation.
    pub fn stringify_pretty(&self) -> String {
        let mut out = String::new();
        self.write_pretty(&mut out, 0);
        out
    }

    /// Writes compact JSON into `out`.
    pub fn write_compact(&self, out: &mut String) {
        match self {
            JsonValue::Null => out.push_str("null"),
            JsonValue::Bool(true) => out.push_str("true"),
            JsonValue::Bool(false) => out.push_str("false"),
            JsonValue::Number(number) => write_number(*number, out),
            JsonValue::String(text) => write_escaped_string(text, out),
            JsonValue::Array(items) => {
                out.push('[');
                for (index, item) in items.iter().enumerate() {
                    if index > 0 {
                        out.push(',');
                    }
                    item.write_compact(out);
                }
                out.push(']');
            }
            JsonValue::Object(entries) => {
                out.push('{');
                for (index, (key, value)) in entries.iter().enumerate() {
                    if index > 0 {
                        out.push(',');
                    }
                    write_escaped_string(key, out);
                    out.push(':');
                    value.write_compact(out);
                }
                out.push('}');
            }
        }
    }

    fn write_pretty(&self, out: &mut String, indent: usize) {
        match self {
            JsonValue::Array(items) if !items.is_empty() => {
                out.push_str("[\n");
                for (index, item) in items.iter().enumerate() {
                    push_indent(out, indent + 1);
                    item.write_pretty(out, indent + 1);
                    if index + 1 < items.len() {
                        out.push(',');
                    }
                    out.push('\n');
                }
                push_indent(out, indent);
                out.push(']');
            }
            JsonValue::Object(entries) if !entries.is_empty() => {
                out.push_str("{\n");
                for (index, (key, value)) in entries.iter().enumerate() {
                    push_indent(out, indent + 1);
                    write_escaped_string(key, out);
                    out.push_str(": ");
                    value.write_pretty(out, indent + 1);
                    if index + 1 < entries.len() {
                        out.push(',');
                    }
                    out.push('\n');
                }
                push_indent(out, indent);
                out.push('}');
            }
            _ => self.write_compact(out),
        }
    }

    /// Returns the value for `key` when this value is an object.
    pub fn get(&self, key: &str) -> Option<&JsonValue> {
        match self {
            JsonValue::Object(entries) => entries
                .iter()
                .find(|(entry_key, _)| entry_key == key)
                .map(|(_, value)| value),
            _ => None,
        }
    }

    /// Inserts or replaces `key` on an object value. Non-objects are replaced by a new object.
    pub fn set(&mut self, key: impl Into<String>, value: JsonValue) {
        let key = key.into();
        match self {
            JsonValue::Object(entries) => {
                if let Some(existing) = entries.iter_mut().find(|(entry_key, _)| *entry_key == key) {
                    existing.1 = value;
                } else {
                    entries.push((key, value));
                }
            }
            other => {
                *other = JsonValue::Object(vec![(key, value)]);
            }
        }
    }

    pub fn is_null(&self) -> bool {
        matches!(self, JsonValue::Null)
    }

    pub fn as_bool(&self) -> Option<bool> {
        match self {
            JsonValue::Bool(value) => Some(*value),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            JsonValue::String(value) => Some(value),
            _ => None,
        }
    }

    pub fn as_f64(&self) -> Option<f64> {
        match self {
            JsonValue::Number(value) => Some(*value),
            _ => None,
        }
    }

    pub fn as_i64(&self) -> Option<i64> {
        match self {
            JsonValue::Number(value)
                if value.is_finite()
                    && value.fract() == 0.0
                    && *value >= -9_007_199_254_740_992.0
                    && *value <= 9_007_199_254_740_992.0 =>
            {
                Some(*value as i64)
            }
            _ => None,
        }
    }

    pub fn as_usize(&self) -> Option<usize> {
        self.as_i64().and_then(|value| usize::try_from(value).ok())
    }

    pub fn as_array(&self) -> Option<&[JsonValue]> {
        match self {
            JsonValue::Array(items) => Some(items),
            _ => None,
        }
    }

    pub fn as_object(&self) -> Option<&[(String, JsonValue)]> {
        match self {
            JsonValue::Object(entries) => Some(entries),
            _ => None,
        }
    }

    /// Convenience constructor for a JSON string.
    pub fn str(value: impl Into<String>) -> JsonValue {
        JsonValue::String(value.into())
    }

    /// Convenience constructor for a JSON integer.
    pub fn int(value: i64) -> JsonValue {
        JsonValue::Number(value as f64)
    }

    /// Convenience constructor for a JSON boolean.
    pub fn bool(value: bool) -> JsonValue {
        JsonValue::Bool(value)
    }

    /// Convenience constructor for a JSON array.
    pub fn array(items: impl IntoIterator<Item = JsonValue>) -> JsonValue {
        JsonValue::Array(items.into_iter().collect())
    }

    /// Convenience constructor for a JSON object from an iterator of key/value pairs.
    pub fn object<I, K>(entries: I) -> JsonValue
    where
        I: IntoIterator<Item = (K, JsonValue)>,
        K: Into<String>,
    {
        JsonValue::Object(
            entries
                .into_iter()
                .map(|(key, value)| (key.into(), value))
                .collect(),
        )
    }
}

impl From<&str> for JsonValue {
    fn from(value: &str) -> Self {
        JsonValue::String(value.to_owned())
    }
}

impl From<String> for JsonValue {
    fn from(value: String) -> Self {
        JsonValue::String(value)
    }
}

impl From<bool> for JsonValue {
    fn from(value: bool) -> Self {
        JsonValue::Bool(value)
    }
}

impl From<i64> for JsonValue {
    fn from(value: i64) -> Self {
        JsonValue::Number(value as f64)
    }
}

impl From<usize> for JsonValue {
    fn from(value: usize) -> Self {
        JsonValue::Number(value as f64)
    }
}

impl From<f64> for JsonValue {
    fn from(value: f64) -> Self {
        JsonValue::Number(value)
    }
}

impl From<Vec<JsonValue>> for JsonValue {
    fn from(value: Vec<JsonValue>) -> Self {
        JsonValue::Array(value)
    }
}

impl From<Vec<(&str, JsonValue)>> for JsonValue {
    fn from(value: Vec<(&str, JsonValue)>) -> Self {
        JsonValue::object(value)
    }
}

impl From<Vec<(String, JsonValue)>> for JsonValue {
    fn from(value: Vec<(String, JsonValue)>) -> Self {
        JsonValue::Object(value)
    }
}

fn push_indent(out: &mut String, level: usize) {
    for _ in 0..level {
        out.push_str("  ");
    }
}

fn write_number(number: f64, out: &mut String) {
    if !number.is_finite() {
        out.push_str("null");
        return;
    }
    if number == 0.0 {
        out.push('0');
        return;
    }
    if number.fract() == 0.0 && number.abs() <= 9_007_199_254_740_992.0 {
        out.push_str(&(number as i64).to_string());
        return;
    }
    use std::fmt::Write as _;
    let _ = write!(out, "{}", number);
}

fn write_escaped_string(text: &str, out: &mut String) {
    out.push('"');
    for ch in text.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{0008}' => out.push_str("\\b"),
            '\u{000c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                use std::fmt::Write as _;
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

struct Parser<'a> {
    input: &'a str,
    bytes: &'a [u8],
    pos: usize,
    depth: usize,
}

impl<'a> Parser<'a> {
    fn new(input: &'a str) -> Self {
        Self {
            input,
            bytes: input.as_bytes(),
            pos: 0,
            depth: 0,
        }
    }

    fn error(&self, message: impl Into<String>) -> JsonError {
        JsonError {
            message: message.into(),
            offset: self.pos,
        }
    }

    fn error_at(&self, offset: usize, message: impl Into<String>) -> JsonError {
        JsonError {
            message: message.into(),
            offset,
        }
    }

    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.pos).copied()
    }

    fn skip_whitespace(&mut self) {
        while let Some(byte) = self.peek() {
            match byte {
                b' ' | b'\n' | b'\r' | b'\t' => self.pos += 1,
                _ => break,
            }
        }
    }

    fn parse_value(&mut self) -> Result<JsonValue, JsonError> {
        self.skip_whitespace();
        let byte = self
            .peek()
            .ok_or_else(|| self.error("unexpected end of input"))?;
        match byte {
            b'n' => {
                self.expect_literal("null")?;
                Ok(JsonValue::Null)
            }
            b't' => {
                self.expect_literal("true")?;
                Ok(JsonValue::Bool(true))
            }
            b'f' => {
                self.expect_literal("false")?;
                Ok(JsonValue::Bool(false))
            }
            b'"' => self.parse_string().map(JsonValue::String),
            b'[' => self.parse_array(),
            b'{' => self.parse_object(),
            b'-' | b'0'..=b'9' => self.parse_number(),
            _ => Err(self.error("unexpected character")),
        }
    }

    fn expect_literal(&mut self, literal: &str) -> Result<(), JsonError> {
        if self.bytes[self.pos..].starts_with(literal.as_bytes()) {
            self.pos += literal.len();
            Ok(())
        } else {
            Err(self.error(format!("expected '{literal}'")))
        }
    }

    fn enter_container(&mut self) -> Result<(), JsonError> {
        if self.depth >= MAX_NESTING_DEPTH {
            return Err(self.error("maximum JSON nesting depth exceeded"));
        }
        self.depth += 1;
        self.pos += 1;
        Ok(())
    }

    fn parse_array(&mut self) -> Result<JsonValue, JsonError> {
        self.enter_container()?;
        let mut items = Vec::new();
        self.skip_whitespace();
        if self.peek() == Some(b']') {
            self.pos += 1;
            self.depth -= 1;
            return Ok(JsonValue::Array(items));
        }
        loop {
            let value = self.parse_value()?;
            items.push(value);
            self.skip_whitespace();
            match self.peek() {
                Some(b',') => {
                    self.pos += 1;
                    self.skip_whitespace();
                    if self.peek() == Some(b']') {
                        return Err(self.error("trailing comma in array"));
                    }
                }
                Some(b']') => {
                    self.pos += 1;
                    self.depth -= 1;
                    return Ok(JsonValue::Array(items));
                }
                Some(_) => return Err(self.error("expected ',' or ']' in array")),
                None => return Err(self.error("unterminated array")),
            }
        }
    }

    fn parse_object(&mut self) -> Result<JsonValue, JsonError> {
        self.enter_container()?;
        let mut entries = Vec::new();
        self.skip_whitespace();
        if self.peek() == Some(b'}') {
            self.pos += 1;
            self.depth -= 1;
            return Ok(JsonValue::Object(entries));
        }
        loop {
            self.skip_whitespace();
            if self.peek() != Some(b'"') {
                return Err(self.error("expected string key in object"));
            }
            let key = self.parse_string()?;
            self.skip_whitespace();
            if self.peek() != Some(b':') {
                return Err(self.error("expected ':' after object key"));
            }
            self.pos += 1;
            let value = self.parse_value()?;
            entries.push((key, value));
            self.skip_whitespace();
            match self.peek() {
                Some(b',') => {
                    self.pos += 1;
                    self.skip_whitespace();
                    if self.peek() == Some(b'}') {
                        return Err(self.error("trailing comma in object"));
                    }
                }
                Some(b'}') => {
                    self.pos += 1;
                    self.depth -= 1;
                    return Ok(JsonValue::Object(entries));
                }
                Some(_) => return Err(self.error("expected ',' or '}' in object")),
                None => return Err(self.error("unterminated object")),
            }
        }
    }

    fn parse_string(&mut self) -> Result<String, JsonError> {
        debug_assert_eq!(self.peek(), Some(b'"'));
        self.pos += 1;
        let mut out = String::new();
        loop {
            let byte = self
                .peek()
                .ok_or_else(|| self.error("unterminated string"))?;
            match byte {
                b'"' => {
                    self.pos += 1;
                    return Ok(out);
                }
                b'\\' => {
                    self.pos += 1;
                    let escape = self
                        .peek()
                        .ok_or_else(|| self.error("unterminated escape sequence"))?;
                    self.pos += 1;
                    match escape {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{0008}'),
                        b'f' => out.push('\u{000c}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => {
                            let ch = self.parse_unicode_escape()?;
                            out.push(ch);
                        }
                        _ => return Err(self.error("invalid escape character in string")),
                    }
                }
                0x00..=0x1f => {
                    return Err(self.error("unescaped control character in string"));
                }
                b if b < 0x80 => {
                    out.push(b as char);
                    self.pos += 1;
                }
                _ => {
                    let ch = self.input[self.pos..]
                        .chars()
                        .next()
                        .ok_or_else(|| self.error("invalid UTF-8 in string"))?;
                    out.push(ch);
                    self.pos += ch.len_utf8();
                }
            }
        }
    }

    fn parse_hex_quad(&mut self) -> Result<u16, JsonError> {
        if self.pos + 4 > self.bytes.len() {
            return Err(self.error("incomplete unicode escape sequence"));
        }
        let mut value: u16 = 0;
        for offset in 0..4 {
            let byte = self.bytes[self.pos + offset];
            let digit = match byte {
                b'0'..=b'9' => (byte - b'0') as u16,
                b'a'..=b'f' => (byte - b'a' + 10) as u16,
                b'A'..=b'F' => (byte - b'A' + 10) as u16,
                _ => return Err(self.error("invalid hex digit in unicode escape")),
            };
            value = (value << 4) | digit;
        }
        self.pos += 4;
        Ok(value)
    }

    fn parse_unicode_escape(&mut self) -> Result<char, JsonError> {
        let code_unit = self.parse_hex_quad()?;
        if (0xd800..=0xdbff).contains(&code_unit) {
            if !self.bytes[self.pos..].starts_with(b"\\u") {
                return Err(self.error("high surrogate must be followed by a low surrogate"));
            }
            self.pos += 2;
            let low = self.parse_hex_quad()?;
            if !(0xdc00..=0xdfff).contains(&low) {
                return Err(self.error("invalid low surrogate in unicode escape pair"));
            }
            let scalar = 0x10000
                + (((code_unit as u32) - 0xd800) << 10)
                + ((low as u32) - 0xdc00);
            char::from_u32(scalar)
                .ok_or_else(|| self.error("invalid unicode surrogate pair scalar value"))
        } else if (0xdc00..=0xdfff).contains(&code_unit) {
            Err(self.error("lone low surrogate in unicode escape"))
        } else {
            char::from_u32(code_unit as u32)
                .ok_or_else(|| self.error("invalid unicode escape code point"))
        }
    }

    fn parse_number(&mut self) -> Result<JsonValue, JsonError> {
        let start = self.pos;
        if self.peek() == Some(b'-') {
            self.pos += 1;
        }
        match self.peek() {
            Some(b'0') => {
                self.pos += 1;
                if matches!(self.peek(), Some(b'0'..=b'9')) {
                    return Err(self.error("leading zeros are not allowed in JSON numbers"));
                }
            }
            Some(b'1'..=b'9') => {
                self.pos += 1;
                while matches!(self.peek(), Some(b'0'..=b'9')) {
                    self.pos += 1;
                }
            }
            _ => return Err(self.error("invalid number")),
        }
        if self.peek() == Some(b'.') {
            self.pos += 1;
            if !matches!(self.peek(), Some(b'0'..=b'9')) {
                return Err(self.error("expected digit after decimal point"));
            }
            while matches!(self.peek(), Some(b'0'..=b'9')) {
                self.pos += 1;
            }
        }
        if matches!(self.peek(), Some(b'e') | Some(b'E')) {
            self.pos += 1;
            if matches!(self.peek(), Some(b'+') | Some(b'-')) {
                self.pos += 1;
            }
            if !matches!(self.peek(), Some(b'0'..=b'9')) {
                return Err(self.error("expected digit in exponent"));
            }
            while matches!(self.peek(), Some(b'0'..=b'9')) {
                self.pos += 1;
            }
        }
        let slice = &self.input[start..self.pos];
        let number = slice
            .parse::<f64>()
            .map_err(|_| self.error_at(start, "invalid number"))?;
        if !number.is_finite() {
            return Err(self.error_at(start, "number out of finite range"));
        }
        Ok(JsonValue::Number(number))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_primitives_and_whitespace() {
        assert_eq!(JsonValue::parse("null").unwrap(), JsonValue::Null);
        assert_eq!(JsonValue::parse(" true ").unwrap(), JsonValue::Bool(true));
        assert_eq!(JsonValue::parse("\tfalse\n").unwrap(), JsonValue::Bool(false));
        assert_eq!(JsonValue::parse("42").unwrap(), JsonValue::Number(42.0));
        assert_eq!(JsonValue::parse("-0").unwrap(), JsonValue::Number(-0.0));
        assert_eq!(JsonValue::parse("3.14159").unwrap(), JsonValue::Number(3.14159));
        assert_eq!(JsonValue::parse("1.5e3").unwrap(), JsonValue::Number(1500.0));
        assert_eq!(JsonValue::parse("-2.5E-2").unwrap(), JsonValue::Number(-0.025));
        assert_eq!(JsonValue::parse("0.0").unwrap(), JsonValue::Number(0.0));
    }

    #[test]
    fn parses_strings_with_escapes_and_unicode() {
        let parsed = JsonValue::parse(r#""a\"b\\c\/d\b\f\n\r\t""#).unwrap();
        assert_eq!(parsed.as_str(), Some("a\"b\\c/d\u{0008}\u{000c}\n\r\t"));

        let turkish = JsonValue::parse(r#""\u00d6z T\u00fcrk\u00e7e""#).unwrap();
        assert_eq!(turkish.as_str(), Some("Öz Türkçe"));

        let rocket = JsonValue::parse(r#""Launch \ud83d\ude80 now""#).unwrap();
        assert_eq!(rocket.as_str(), Some("Launch 🚀 now"));

        let raw = JsonValue::parse("\"Merhaba dünya ğışçöü\"\n".trim()).unwrap();
        assert_eq!(raw.as_str(), Some("Merhaba dünya ğışçöü"));
    }

    #[test]
    fn parses_nested_arrays_and_objects_preserving_order() {
        let input = r#"{"name":"O Code","version":1.152,"modules":["json","zdr","titlecase"],"meta":{"active":true,"notes":null}}"#;
        let value = JsonValue::parse(input).unwrap();
        assert_eq!(value.get("name").and_then(JsonValue::as_str), Some("O Code"));
        assert_eq!(value.get("version").and_then(JsonValue::as_f64), Some(1.152));
        let modules = value.get("modules").unwrap().as_array().unwrap();
        assert_eq!(
            modules.iter().filter_map(JsonValue::as_str).collect::<Vec<_>>(),
            vec!["json", "zdr", "titlecase"]
        );
        assert_eq!(
            value.get("meta").and_then(|meta| meta.get("active")).and_then(JsonValue::as_bool),
            Some(true)
        );
        assert!(value.get("meta").and_then(|meta| meta.get("notes")).unwrap().is_null());
        let object = value.as_object().unwrap();
        assert_eq!(object[0].0, "name");
        assert_eq!(object[3].0, "meta");
    }

    #[test]
    fn rejects_trailing_commas_and_malformed_containers() {
        for bad in ["[1,]", r#"{"a":1,}"#, "[1 2]", r#"{"a" 1}"#, r#"{a:1}"#, "[1,", "{\"a\":"] {
            assert!(JsonValue::parse(bad).is_err(), "expected error for {bad}");
        }
    }

    #[test]
    fn rejects_trailing_garbage_and_single_quotes() {
        for bad in ["true false", "{} x", "1.2.3", "'hello'", "{'a': 1}", "", "   "] {
            let err = JsonValue::parse(bad).unwrap_err();
            assert!(err.to_string().contains("JSON parse error at byte"));
        }
    }

    #[test]
    fn rejects_invalid_numbers() {
        for bad in ["01", "-01", "+1", ".5", "1.", "1e", "1e+", "NaN", "Infinity", "-", "1e999"] {
            assert!(JsonValue::parse(bad).is_err(), "expected error for {bad}");
        }
    }

    #[test]
    fn rejects_invalid_string_escapes_and_surrogates() {
        let cases = [
            "\"bad\\xescape\"",
            "\"line\nbreak\"",
            "\"tab\there\"",
            "\"\\ud83d\"",
            "\"\\ude80\"",
            "\"\\ud83d\\u0041\"",
            "\"\\u12\"",
            "\"\\uZZZZ\"",
            "\"unterminated",
        ];
        for bad in cases {
            assert!(JsonValue::parse(bad).is_err(), "expected error for {bad:?}");
        }
    }

    #[test]
    fn enforces_nesting_depth_limit() {
        let ok = format!("{}1{}", "[".repeat(64), "]".repeat(64));
        assert!(JsonValue::parse(&ok).is_ok());
        let too_deep = format!("{}1{}", "[".repeat(MAX_NESTING_DEPTH + 1), "]".repeat(MAX_NESTING_DEPTH + 1));
        let err = JsonValue::parse(&too_deep).unwrap_err();
        assert!(err.message.contains("maximum JSON nesting depth"));
    }

    #[test]
    fn stringify_round_trips_unicode_and_control_chars() {
        let original = "Öz Türkçe \"quoted\" \\ slash \n \r \t \u{0001} 🚀";
        let value = JsonValue::String(original.to_owned());
        let encoded = value.stringify();
        assert!(encoded.contains("\\n"));
        assert!(encoded.contains("\\u0001"));
        assert!(encoded.contains("Öz Türkçe"));
        let decoded = JsonValue::parse(&encoded).unwrap();
        assert_eq!(decoded.as_str(), Some(original));
    }

    #[test]
    fn serializes_numbers_deterministically() {
        assert_eq!(JsonValue::Number(42.0).stringify(), "42");
        assert_eq!(JsonValue::Number(-7.0).stringify(), "-7");
        assert_eq!(JsonValue::Number(0.0).stringify(), "0");
        assert_eq!(JsonValue::Number(-0.0).stringify(), "0");
        assert_eq!(JsonValue::Number(1.5).stringify(), "1.5");
        assert_eq!(JsonValue::Number(f64::NAN).stringify(), "null");
        assert_eq!(JsonValue::Number(f64::INFINITY).stringify(), "null");
    }

    #[test]
    fn pretty_prints_objects_and_arrays_and_round_trips() {
        let value = JsonValue::object(vec![
            ("name", JsonValue::str("O Code")),
            (
                "modules",
                JsonValue::array(vec![JsonValue::str("json"), JsonValue::str("zdr")]),
            ),
            ("empty", JsonValue::object(Vec::<(String, JsonValue)>::new())),
        ]);
        let pretty = value.stringify_pretty();
        assert!(pretty.contains("  \"name\": \"O Code\""));
        assert!(pretty.contains("    \"json\",\n    \"zdr\""));
        assert!(pretty.contains("\"empty\": {}"));
        assert_eq!(JsonValue::parse(&pretty).unwrap(), value);
        assert_eq!(JsonValue::parse(&value.stringify()).unwrap(), value);
    }

    #[test]
    fn accessors_constructors_and_set_work() {
        let mut value = JsonValue::object(vec![("count", JsonValue::int(3))]);
        value.set("count", JsonValue::int(4));
        value.set("ok", JsonValue::Bool(true));
        value.set("label", JsonValue::from("O Code"));
        assert_eq!(value.get("count").and_then(JsonValue::as_i64), Some(4));
        assert_eq!(value.get("count").and_then(JsonValue::as_usize), Some(4));
        assert_eq!(value.get("ok").and_then(JsonValue::as_bool), Some(true));
        assert_eq!(value.get("label").and_then(JsonValue::as_str), Some("O Code"));
        assert_eq!(value.get("missing"), None);
        assert_eq!(JsonValue::from(7usize).as_i64(), Some(7));

        let mut scalar = JsonValue::Null;
        scalar.set("key", JsonValue::str("value"));
        assert_eq!(scalar.get("key").and_then(JsonValue::as_str), Some("value"));
    }
}
