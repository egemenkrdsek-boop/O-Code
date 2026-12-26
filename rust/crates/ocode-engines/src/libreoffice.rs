// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! LibreOffice Document Core (native Rust, zero external dependencies).
//!
//! - OASIS OpenDocument 1.2 Flat XML generators (`.fodt`, `.fods`, `.fodp`)
//! - RFC 4180 CSV and Markdown exports
//! - Pure offline Calc formula evaluator (`SUM`, `AVG`/`AVERAGE`, `MIN`, `MAX`,
//!   `COUNT`, `ROUND`, `ABS`, `IF`, cell references, ranges and arithmetic)
//! - Deterministic bilingual (English + Turkish) prompt-to-office generator

use ocode_json::JsonValue;
use std::collections::{BTreeMap, HashMap};

/// Target LibreOffice application mode.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OfficeMode {
    Writer,
    Calc,
    Impress,
}

impl OfficeMode {
    pub fn parse(raw: &str) -> Option<OfficeMode> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "writer" | "yazici" | "yazıcı" => Some(OfficeMode::Writer),
            "calc" | "spreadsheet" | "hesap" => Some(OfficeMode::Calc),
            "impress" | "presentation" | "sunum" => Some(OfficeMode::Impress),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            OfficeMode::Writer => "writer",
            OfficeMode::Calc => "calc",
            OfficeMode::Impress => "impress",
        }
    }
}

/// Spreadsheet cell number display format.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CellFormat {
    Text,
    Number,
    Currency,
    Percent,
}

/// A single spreadsheet cell.
#[derive(Debug, Clone, PartialEq)]
pub struct SheetCell {
    pub raw: String,
    pub format: Option<CellFormat>,
    pub bold: bool,
}

impl SheetCell {
    pub fn text(raw: impl Into<String>) -> Self {
        Self { raw: raw.into(), format: Some(CellFormat::Text), bold: false }
    }

    pub fn number(value: f64, format: CellFormat) -> Self {
        Self { raw: format_number(value, 2, true).replace(',', ""), format: Some(format), bold: false }
    }

    pub fn formula(formula: impl Into<String>, format: CellFormat) -> Self {
        Self { raw: formula.into(), format: Some(format), bold: false }
    }

    pub fn bold(mut self) -> Self {
        self.bold = true;
        self
    }
}

/// A sparse spreadsheet model keyed by A1-style references.
#[derive(Debug, Clone, PartialEq)]
pub struct Spreadsheet {
    pub name: String,
    pub columns: Vec<String>,
    pub rows: usize,
    pub cells: Vec<(String, SheetCell)>,
}

impl Spreadsheet {
    fn cell(&self, reference: &str) -> Option<&SheetCell> {
        self.cells
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(reference))
            .map(|(_, cell)| cell)
    }
}

/// Evaluated spreadsheet cell.
#[derive(Debug, Clone, PartialEq)]
pub struct EvaluatedCell {
    pub numeric: Option<f64>,
    pub text: String,
    pub display: String,
    pub error: Option<String>,
}

impl EvaluatedCell {
    pub fn to_json(&self) -> JsonValue {
        let value = match self.numeric {
            Some(number) => JsonValue::Number(number),
            None => JsonValue::str(self.text.clone()),
        };
        let mut entries = vec![
            ("value", value),
            ("display", JsonValue::str(self.display.clone())),
        ];
        if let Some(error) = &self.error {
            entries.push(("error", JsonValue::str(error.clone())));
        }
        JsonValue::object(entries)
    }
}

/// Result of evaluating every cell in a spreadsheet.
#[derive(Debug, Clone, PartialEq)]
pub struct SpreadsheetEvaluation {
    pub evaluated: BTreeMap<String, EvaluatedCell>,
    pub formula_count: usize,
    pub error_count: usize,
}

pub fn escape_xml(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            c if (c as u32) < 0x20 && c != '\t' && c != '\n' && c != '\r' => {}
            c => out.push(c),
        }
    }
    out
}

fn column_index_to_letters(index: usize) -> String {
    let mut remaining = index;
    let mut letters = String::new();
    loop {
        letters.insert(0, (b'A' + (remaining % 26) as u8) as char);
        if remaining < 26 {
            break;
        }
        remaining = remaining / 26 - 1;
    }
    letters
}

fn column_letters_to_index(letters: &str) -> usize {
    let mut index = 0usize;
    for ch in letters.chars() {
        let upper = ch.to_ascii_uppercase() as usize;
        if !(65..=90).contains(&upper) {
            return usize::MAX;
        }
        index = index * 26 + (upper - 64);
    }
    index.saturating_sub(1)
}

/// Parses an A1 reference into 1-based row and zero-based column.
pub fn parse_cell_reference(reference: &str) -> Option<(usize, usize, String)> {
    let trimmed = reference.trim();
    let split = trimmed.find(|ch: char| ch.is_ascii_digit())?;
    if split == 0 || split > 3 {
        return None;
    }
    let letters = &trimmed[..split];
    let digits = &trimmed[split..];
    if !letters.chars().all(|ch| ch.is_ascii_alphabetic()) || digits.is_empty() || digits.starts_with('0') {
        return None;
    }
    if !digits.chars().all(|ch| ch.is_ascii_digit()) {
        return None;
    }
    let row = digits.parse::<usize>().ok()?;
    if row == 0 {
        return None;
    }
    let col = column_letters_to_index(letters);
    Some((row, col, format!("{}{}", letters.to_ascii_uppercase(), row)))
}

/// Formats a number with thousands grouping and up to `max_decimals` decimals.
pub fn format_number(value: f64, max_decimals: usize, trim_zeros: bool) -> String {
    if !value.is_finite() {
        return "#ERROR!".to_owned();
    }
    let negative = value < 0.0;
    let abs = value.abs();
    let factor = 10f64.powi(max_decimals as i32);
    let rounded = ((abs * factor) + 1e-9).round() / factor;
    let fixed = format!("{:.*}", max_decimals, rounded);
    let (integer_part, fraction_part) = match fixed.split_once('.') {
        Some((integer, fraction)) => (integer.to_owned(), fraction.trim_end_matches('0').to_owned()),
        None => (fixed.clone(), String::new()),
    };
    let mut grouped = String::new();
    for (index, ch) in integer_part.chars().enumerate() {
        if index > 0 && (integer_part.len() - index) % 3 == 0 {
            grouped.push(',');
        }
        grouped.push(ch);
    }
    let body = if !trim_zeros || fraction_part.is_empty() {
        if fraction_part.is_empty() {
            grouped
        } else {
            format!("{}.{}", grouped, fraction_part)
        }
    } else {
        format!("{}.{}", grouped, fraction_part)
    };
    if negative && rounded != 0.0 {
        format!("-{}", body)
    } else {
        body
    }
}

fn format_value(value: &Value, format: Option<CellFormat>) -> EvaluatedCell {
    match value {
        Value::Error(code) => EvaluatedCell {
            numeric: None,
            text: (*code).to_owned(),
            display: (*code).to_owned(),
            error: Some((*code).to_owned()),
        },
        Value::Bool(flag) => EvaluatedCell {
            numeric: None,
            text: if *flag { "TRUE".to_owned() } else { "FALSE".to_owned() },
            display: if *flag { "TRUE".to_owned() } else { "FALSE".to_owned() },
            error: None,
        },
        Value::Text(text) => EvaluatedCell {
            numeric: None,
            text: text.clone(),
            display: text.clone(),
            error: None,
        },
        Value::Number(number) => {
            let display = match format {
                Some(CellFormat::Currency) => {
                    let fixed = format!("{:.*}", 2, number.abs());
                    let (integer_part, fraction_part) = fixed.split_once('.').unwrap_or((&fixed, "00"));
                    let mut grouped = String::new();
                    for (index, ch) in integer_part.chars().enumerate() {
                        if index > 0 && (integer_part.len() - index) % 3 == 0 {
                            grouped.push(',');
                        }
                        grouped.push(ch);
                    }
                    format!("{}${}.{}", if *number < 0.0 { "-" } else { "" }, grouped, fraction_part)
                }
                Some(CellFormat::Percent) => format!("{}%", format_number(*number, 2, true)),
                Some(CellFormat::Text) => {
                    if number.fract() == 0.0 {
                        format!("{}", *number as i64)
                    } else {
                        format_number(*number, 6, true)
                    }
                }
                _ => format_number(*number, 2, true),
            };
            EvaluatedCell {
                numeric: Some(*number),
                text: String::new(),
                display,
                error: None,
            }
        }
    }
}

//#region Formula evaluator

#[derive(Debug, Clone, PartialEq)]
enum Value {
    Number(f64),
    Text(String),
    Bool(bool),
    Error(&'static str),
}

#[derive(Debug, Clone, PartialEq)]
enum Token {
    Number(f64),
    Text(String),
    Identifier(String),
    Op(String),
    LParen,
    RParen,
    Comma,
    Colon,
}

fn tokenize_formula_shape(input: &str) -> Option<Vec<Token>> {
    let chars: Vec<char> = input.chars().collect();
    let mut tokens = Vec::new();
    let mut index = 0usize;
    while index < chars.len() {
        let ch = chars[index];
        if ch.is_whitespace() {
            index += 1;
            continue;
        }
        if ch == '"' {
            let mut text = String::new();
            index += 1;
            let mut closed = false;
            while index < chars.len() {
                if chars[index] == '"' {
                    if index + 1 < chars.len() && chars[index + 1] == '"' {
                        text.push('"');
                        index += 2;
                        continue;
                    }
                    index += 1;
                    closed = true;
                    break;
                }
                text.push(chars[index]);
                index += 1;
            }
            if !closed {
                return None;
            }
            tokens.push(Token::Text(text));
            continue;
        }
        if ch.is_ascii_digit() || (ch == '.' && index + 1 < chars.len() && chars[index + 1].is_ascii_digit()) {
            let start = index;
            while index < chars.len() && (chars[index].is_ascii_digit() || chars[index] == '.') {
                index += 1;
            }
            let text: String = chars[start..index].iter().collect();
            let parsed = text.parse::<f64>().ok()?;
            tokens.push(Token::Number(parsed));
            continue;
        }
        if ch.is_ascii_alphabetic() || ch == '_' || ch == '$' {
            let start = index;
            while index < chars.len()
                && (chars[index].is_ascii_alphanumeric() || chars[index] == '_' || chars[index] == '$' || chars[index] == '.')
            {
                index += 1;
            }
            let text: String = chars[start..index].iter().collect();
            tokens.push(Token::Identifier(text));
            continue;
        }
        if index + 1 < chars.len() {
            let two: String = chars[index..index + 2].iter().collect();
            if two == ">=" || two == "<=" || two == "!=" || two == "<>" {
                tokens.push(Token::Op(two));
                index += 2;
                continue;
            }
        }
        match ch {
            '+' | '-' | '*' | '/' | '=' | '<' | '>' | '&' => tokens.push(Token::Op(ch.to_string())),
            '(' => tokens.push(Token::LParen),
            ')' => tokens.push(Token::RParen),
            ',' => tokens.push(Token::Comma),
            ':' => tokens.push(Token::Colon),
            _ => return None,
        }
        index += 1;
    }
    Some(tokens)
}

#[derive(Debug, Clone)]
enum Node {
    Number(f64),
    Text(String),
    Bool(bool),
    Reference(String),
    Range { start_col: usize, start_row: usize, end_col: usize, end_row: usize },
    Unary(char, Box<Node>),
    Binary(String, Box<Node>, Box<Node>),
    Call(String, Vec<Node>),
    Error(&'static str),
}

struct Parser<'a> {
    tokens: &'a [Token],
    index: usize,
}

impl<'a> Parser<'a> {
    fn new(tokens: &'a [Token]) -> Self {
        Self { tokens, index: 0 }
    }

    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.index)
    }

    fn consume(&mut self) -> Token {
        let token = self.tokens[self.index].clone();
        self.index += 1;
        token
    }

    fn parse(&mut self) -> Result<Node, &'static str> {
        let node = self.parse_comparison()?;
        if self.index != self.tokens.len() {
            return Err("#ERROR!");
        }
        Ok(node)
    }

    fn parse_comparison(&mut self) -> Result<Node, &'static str> {
        let left = self.parse_additive()?;
        if let Some(Token::Op(op)) = self.peek() {
            if matches!(op.as_str(), "=" | "!=" | "<>" | "<" | ">" | "<=" | ">=") {
                let op = op.clone();
                self.consume();
                let right = self.parse_additive()?;
                return Ok(Node::Binary(op, Box::new(left), Box::new(right)));
            }
        }
        Ok(left)
    }

    fn parse_additive(&mut self) -> Result<Node, &'static str> {
        let mut left = self.parse_multiplicative()?;
        loop {
            let op = match self.peek() {
                Some(Token::Op(op)) if op == "+" || op == "-" => op.clone(),
                _ => break,
            };
            self.consume();
            let right = self.parse_multiplicative()?;
            left = Node::Binary(op, Box::new(left), Box::new(right));
        }
        Ok(left)
    }

    fn parse_multiplicative(&mut self) -> Result<Node, &'static str> {
        let mut left = self.parse_unary()?;
        loop {
            let op = match self.peek() {
                Some(Token::Op(op)) if op == "*" || op == "/" => op.clone(),
                _ => break,
            };
            self.consume();
            let right = self.parse_unary()?;
            left = Node::Binary(op, Box::new(left), Box::new(right));
        }
        Ok(left)
    }

    fn parse_unary(&mut self) -> Result<Node, &'static str> {
        if let Some(Token::Op(op)) = self.peek() {
            if op == "-" || op == "+" {
                let sign = op.chars().next().unwrap_or('-');
                self.consume();
                let operand = self.parse_unary()?;
                return Ok(Node::Unary(sign, Box::new(operand)));
            }
        }
        self.parse_primary()
    }

    fn parse_primary(&mut self) -> Result<Node, &'static str> {
        let token = self.peek().cloned().ok_or("#ERROR!")?;
        match token {
            Token::Number(number) => {
                self.consume();
                Ok(Node::Number(number))
            }
            Token::Text(text) => {
                self.consume();
                Ok(Node::Text(text))
            }
            Token::LParen => {
                self.consume();
                let inner = self.parse_comparison()?;
                if !matches!(self.peek(), Some(Token::RParen)) {
                    return Err("#ERROR!");
                }
                self.consume();
                Ok(inner)
            }
            Token::Identifier(name) => {
                self.consume();
                let upper = name.to_ascii_uppercase();
                if matches!(self.peek(), Some(Token::LParen)) {
                    self.consume();
                    let mut args = Vec::new();
                    if !matches!(self.peek(), Some(Token::RParen)) {
                        loop {
                            args.push(self.parse_comparison()?);
                            if matches!(self.peek(), Some(Token::Comma)) {
                                self.consume();
                                continue;
                            }
                            break;
                        }
                    }
                    if !matches!(self.peek(), Some(Token::RParen)) {
                        return Err("#ERROR!");
                    }
                    self.consume();
                    return Ok(Node::Call(upper, args));
                }
                if matches!(self.peek(), Some(Token::Colon)) {
                    self.consume();
                    let end_name = match self.peek().cloned() {
                        Some(Token::Identifier(end_name)) => {
                            self.consume();
                            end_name
                        }
                        _ => return Err("#ERROR!"),
                    };
                    let start = parse_cell_reference(&name).ok_or("#ERROR!")?;
                    let end = parse_cell_reference(&end_name).ok_or("#ERROR!")?;
                    return Ok(Node::Range {
                        start_col: start.1.min(end.1),
                        start_row: start.0.min(end.0),
                        end_col: start.1.max(end.1),
                        end_row: start.0.max(end.0),
                    });
                }
                if upper == "TRUE" {
                    return Ok(Node::Bool(true));
                }
                if upper == "FALSE" {
                    return Ok(Node::Bool(false));
                }
                match parse_cell_reference(&name) {
                    Some((_, _, normalized)) => Ok(Node::Reference(normalized)),
                    None => Ok(Node::Error("#ERROR!")),
                }
            }
            _ => Err("#ERROR!"),
        }
    }
}

struct FormulaEngine<'a> {
    sheet: &'a Spreadsheet,
    resolved: HashMap<String, Value>,
    evaluating: Vec<String>,
}

impl<'a> FormulaEngine<'a> {
    fn new(sheet: &'a Spreadsheet) -> Self {
        Self { sheet, resolved: HashMap::new(), evaluating: Vec::new() }
    }

    fn lookup_raw(&self, reference: &str) -> (String, Option<&SheetCell>) {
        let normalized = parse_cell_reference(reference)
            .map(|(_, _, name)| name)
            .unwrap_or_else(|| reference.to_ascii_uppercase());
        let explicit = self.sheet.cell(&normalized);
        if let Some((row, col, _)) = parse_cell_reference(&normalized) {
            if row == 1 && col < self.sheet.columns.len() {
                let raw = match explicit {
                    Some(cell) => cell.raw.clone(),
                    None => self.sheet.columns[col].clone(),
                };
                return (raw, explicit);
            }
        }
        let raw = match explicit {
            Some(cell) => cell.raw.clone(),
            None => String::new(),
        };
        (raw, explicit)
    }

    fn resolve_cell(&mut self, reference: &str) -> Value {
        let normalized = parse_cell_reference(reference)
            .map(|(_, _, name)| name)
            .unwrap_or_else(|| reference.to_ascii_uppercase());
        if let Some(cached) = self.resolved.get(&normalized) {
            return cached.clone();
        }
        if self.evaluating.iter().any(|item| item == &normalized) {
            return Value::Error("#CYCLE!");
        }
        let (raw, explicit) = self.lookup_raw(&normalized);
        if explicit.is_none() && raw.is_empty() {
            self.resolved.insert(normalized, Value::Number(0.0));
            return Value::Number(0.0);
        }
        let trimmed = raw.trim();
        if trimmed.starts_with('=') {
            self.evaluating.push(normalized.clone());
            let value = evaluate_formula(self, trimmed);
            self.evaluating.pop();
            self.resolved.insert(normalized, value.clone());
            return value;
        }
        let value = if explicit.map(|cell| cell.format == Some(CellFormat::Text)).unwrap_or(false) {
            Value::Text(raw.clone())
        } else if trimmed.is_empty() {
            Value::Number(0.0)
        } else if let Ok(parsed) = trimmed.replace(',', "").parse::<f64>() {
            Value::Number(parsed)
        } else {
            Value::Text(raw.clone())
        };
        self.resolved.insert(normalized, value.clone());
        value
    }
}

fn to_number(value: &Value) -> Result<f64, &'static str> {
    match value {
        Value::Number(number) => Ok(*number),
        Value::Bool(flag) => Ok(if *flag { 1.0 } else { 0.0 }),
        Value::Text(text) => {
            let trimmed = text.trim();
            if trimmed.is_empty() {
                Ok(0.0)
            } else {
                trimmed.replace(',', "").parse::<f64>().map_err(|_| "#ERROR!")
            }
        }
        Value::Error(code) => Err(*code),
    }
}

fn is_truthy(value: &Value) -> Result<bool, &'static str> {
    match value {
        Value::Error(code) => Err(*code),
        Value::Bool(flag) => Ok(*flag),
        Value::Number(number) => Ok(*number != 0.0),
        Value::Text(text) => Ok(!text.is_empty()),
    }
}

fn compare_values(left: &Value, op: &str, right: &Value) -> Value {
    if let Value::Error(code) = left {
        return Value::Error(*code);
    }
    if let Value::Error(code) = right {
        return Value::Error(*code);
    }
    if op == "=" || op == "!=" || op == "<>" {
        let equal = match (left, right) {
            (Value::Number(a), Value::Number(b)) => (a - b).abs() < 1e-12,
            (Value::Text(a), Value::Text(b)) => a.eq_ignore_ascii_case(b),
            (Value::Bool(a), Value::Bool(b)) => a == b,
            _ => match (to_number(left), to_number(right)) {
                (Ok(a), Ok(b)) => (a - b).abs() < 1e-12,
                _ => false,
            },
        };
        return Value::Bool(if op == "=" { equal } else { !equal });
    }
    let left_num = match to_number(left) {
        Ok(number) => number,
        Err(code) => return Value::Error(code),
    };
    let right_num = match to_number(right) {
        Ok(number) => number,
        Err(code) => return Value::Error(code),
    };
    match op {
        ">" => Value::Bool(left_num > right_num),
        "<" => Value::Bool(left_num < right_num),
        ">=" => Value::Bool(left_num >= right_num),
        "<=" => Value::Bool(left_num <= right_num),
        _ => Value::Error("#ERROR!"),
    }
}

fn collect_numbers(engine: &mut FormulaEngine, args: &[Node], scalar_numbers: bool) -> Result<Vec<f64>, &'static str> {
    let mut numbers = Vec::new();
    for arg in args {
        if let Node::Range { start_col, start_row, end_col, end_row } = arg {
            for row in *start_row..=*end_row {
                for col in *start_col..=*end_col {
                    let reference = format!("{}{}", column_index_to_letters(col), row);
                    let value = engine.resolve_cell(&reference);
                    match value {
                        Value::Number(number) => numbers.push(number),
                        Value::Error("#CYCLE!") => return Err("#CYCLE!"),
                        Value::Error("#DIV/0!") => return Err("#DIV/0!"),
                        _ => {}
                    }
                }
            }
            continue;
        }
        let value = eval_node(engine, arg);
        match value {
            Value::Number(number) => numbers.push(number),
            Value::Error(code) => return Err(code),
            Value::Text(text) if scalar_numbers => {
                if let Ok(number) = text.trim().replace(',', "").parse::<f64>() {
                    numbers.push(number);
                }
            }
            _ => {}
        }
    }
    Ok(numbers)
}

fn round_half_away(value: f64, digits: i32) -> f64 {
    let factor = 10f64.powi(digits);
    if value < 0.0 {
        -((value.abs() * factor).round()) / factor
    } else {
        ((value * factor).round()) / factor
    }
}

fn eval_node(engine: &mut FormulaEngine, node: &Node) -> Value {
    match node {
        Node::Number(number) => Value::Number(*number),
        Node::Text(text) => Value::Text(text.clone()),
        Node::Bool(flag) => Value::Bool(*flag),
        Node::Error(code) => Value::Error(*code),
        Node::Reference(reference) => engine.resolve_cell(reference),
        Node::Range { .. } => Value::Error("#ERROR!"),
        Node::Unary(sign, operand) => {
            let value = eval_node(engine, operand);
            match to_number(&value) {
                Ok(number) => Value::Number(if *sign == '-' { -number } else { number }),
                Err(code) => Value::Error(code),
            }
        }
        Node::Binary(op, left, right) => {
            if matches!(op.as_str(), "=" | "!=" | "<>" | "<" | ">" | "<=" | ">=") {
                let left_value = eval_node(engine, left);
                if let Value::Error(code) = left_value {
                    return Value::Error(code);
                }
                let right_value = eval_node(engine, right);
                if let Value::Error(code) = right_value {
                    return Value::Error(code);
                }
                return compare_values(&left_value, op, &right_value);
            }
            if op == "&" {
                let left_value = eval_node(engine, left);
                let right_value = eval_node(engine, right);
                let to_text = |value: &Value| match value {
                    Value::Text(text) => text.clone(),
                    Value::Number(number) => format_number(*number, 4, true),
                    Value::Bool(flag) => if *flag { "TRUE".to_owned() } else { "FALSE".to_owned() },
                    Value::Error(code) => (*code).to_owned(),
                };
                return Value::Text(format!("{}{}", to_text(&left_value), to_text(&right_value)));
            }
            let left_value = eval_node(engine, left);
            if let Value::Error(code) = left_value {
                return Value::Error(code);
            }
            let right_value = eval_node(engine, right);
            if let Value::Error(code) = right_value {
                return Value::Error(code);
            }
            let left_num = match to_number(&left_value) {
                Ok(number) => number,
                Err(code) => return Value::Error(code),
            };
            let right_num = match to_number(&right_value) {
                Ok(number) => number,
                Err(code) => return Value::Error(code),
            };
            match op.as_str() {
                "+" => Value::Number(left_num + right_num),
                "-" => Value::Number(left_num - right_num),
                "*" => Value::Number(left_num * right_num),
                "/" => {
                    if right_num == 0.0 {
                        Value::Error("#DIV/0!")
                    } else {
                        Value::Number(left_num / right_num)
                    }
                }
                _ => Value::Error("#ERROR!"),
            }
        }
        Node::Call(name, args) => eval_call(engine, name, args),
    }
}

fn eval_call(engine: &mut FormulaEngine, name: &str, args: &[Node]) -> Value {
    match name {
        "IF" => {
            if args.len() < 2 || args.len() > 3 {
                return Value::Error("#ERROR!");
            }
            let condition = eval_node(engine, &args[0]);
            if let Value::Error(code) = condition {
                return Value::Error(code);
            }
            match is_truthy(&condition) {
                Ok(true) => eval_node(engine, &args[1]),
                Ok(false) => {
                    if args.len() == 3 {
                        eval_node(engine, &args[2])
                    } else {
                        Value::Bool(false)
                    }
                }
                Err(code) => Value::Error(code),
            }
        }
        "ROUND" => {
            if args.is_empty() || args.len() > 2 {
                return Value::Error("#ERROR!");
            }
            let value = eval_node(engine, &args[0]);
            let number = match to_number(&value) {
                Ok(number) => number,
                Err(code) => return Value::Error(code),
            };
            let digits = if args.len() == 2 {
                let digits_value = eval_node(engine, &args[1]);
                match to_number(&digits_value) {
                    Ok(number) => number.trunc().clamp(-6.0, 6.0) as i32,
                    Err(code) => return Value::Error(code),
                }
            } else {
                0
            };
            Value::Number(round_half_away(number, digits))
        }
        "ABS" => {
            if args.len() != 1 {
                return Value::Error("#ERROR!");
            }
            let value = eval_node(engine, &args[0]);
            match to_number(&value) {
                Ok(number) => Value::Number(number.abs()),
                Err(code) => Value::Error(code),
            }
        }
        "SUM" | "AVG" | "AVERAGE" | "MIN" | "MAX" | "COUNT" => {
            if name == "COUNT" {
                let mut count = 0usize;
                for arg in args {
                    if let Node::Range { start_col, start_row, end_col, end_row } = arg {
                        for row in *start_row..=*end_row {
                            for col in *start_col..=*end_col {
                                let reference = format!("{}{}", column_index_to_letters(col), row);
                                if let Value::Number(_) = engine.resolve_cell(&reference) {
                                    count += 1;
                                }
                            }
                        }
                    } else {
                        match eval_node(engine, arg) {
                            Value::Number(_) => count += 1,
                            Value::Text(text) if !text.trim().is_empty() && text.trim().replace(',', "").parse::<f64>().is_ok() => count += 1,
                            _ => {}
                        }
                    }
                }
                return Value::Number(count as f64);
            }
            let numbers = match collect_numbers(engine, args, name != "COUNT") {
                Ok(numbers) => numbers,
                Err(code) => return Value::Error(code),
            };
            match name {
                "SUM" => Value::Number(numbers.iter().sum()),
                "AVG" | "AVERAGE" => {
                    if numbers.is_empty() {
                        Value::Error("#DIV/0!")
                    } else {
                        Value::Number(numbers.iter().sum::<f64>() / numbers.len() as f64)
                    }
                }
                "MIN" => Value::Number(if numbers.is_empty() { 0.0 } else { numbers.iter().copied().fold(f64::INFINITY, f64::min) }),
                "MAX" => Value::Number(if numbers.is_empty() { 0.0 } else { numbers.iter().copied().fold(f64::NEG_INFINITY, f64::max) }),
                _ => Value::Error("#ERROR!"),
            }
        }
        _ => Value::Error("#ERROR!"),
    }
}

fn evaluate_formula(engine: &mut FormulaEngine, formula: &str) -> Value {
    let body = formula.strip_prefix('=').unwrap_or(formula).trim();
    let tokens = match tokenize_formula_shape(body) {
        Some(tokens) if !tokens.is_empty() => tokens,
        _ => return Value::Error("#ERROR!"),
    };
    let mut parser = Parser::new(&tokens);
    match parser.parse() {
        Ok(node) => eval_node(engine, &node),
        Err(code) => Value::Error(code),
    }
}

/// Evaluates every cell of a spreadsheet, resolving live formulas with cycle detection.
pub fn evaluate_spreadsheet(sheet: &Spreadsheet) -> SpreadsheetEvaluation {
    let mut engine = FormulaEngine::new(sheet);
    let mut keys: Vec<String> = sheet
        .cells
        .iter()
        .filter_map(|(key, _)| parse_cell_reference(key).map(|(_, _, normalized)| normalized))
        .collect();
    keys.sort_by(|a, b| {
        let pa = parse_cell_reference(a);
        let pb = parse_cell_reference(b);
        match (pa, pb) {
            (Some((ra, ca, _)), Some((rb, cb, _))) => ra.cmp(&rb).then(ca.cmp(&cb)),
            _ => a.cmp(b),
        }
    });
    keys.dedup();
    let mut evaluated = BTreeMap::new();
    let mut formula_count = 0usize;
    let mut error_count = 0usize;
    for key in keys {
        let cell = match sheet.cell(&key) {
            Some(cell) => cell,
            None => continue,
        };
        let trimmed = cell.raw.trim();
        let is_formula = trimmed.starts_with('=');
        if is_formula {
            formula_count += 1;
        }
        let value = if is_formula {
            engine.evaluating.push(key.clone());
            let value = evaluate_formula(&mut engine, trimmed);
            engine.evaluating.pop();
            engine.resolved.insert(key.clone(), value.clone());
            value
        } else {
            engine.resolve_cell(&key)
        };
        let formatted = format_value(&value, cell.format);
        if formatted.error.is_some() {
            error_count += 1;
        }
        evaluated.insert(key, formatted);
    }
    SpreadsheetEvaluation { evaluated, formula_count, error_count }
}

//#endregion

//#region OpenDocument 1.2 Flat XML serializers

const ODF_NAMESPACES: &str = "xmlns:office=\"urn:oasis:names:tc:opendocument:xmlns:office:1.0\" xmlns:style=\"urn:oasis:names:tc:opendocument:xmlns:style:1.0\" xmlns:text=\"urn:oasis:names:tc:opendocument:xmlns:text:1.0\" xmlns:table=\"urn:oasis:names:tc:opendocument:xmlns:table:1.0\" xmlns:draw=\"urn:oasis:names:tc:opendocument:xmlns:drawing:1.0\" xmlns:fo=\"urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:meta=\"urn:oasis:names:tc:opendocument:xmlns:meta:1.0\" xmlns:number=\"urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0\" xmlns:svg=\"urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0\" xmlns:presentation=\"urn:oasis:names:tc:opendocument:xmlns:presentation:1.0\"";

const BULLET_LIST_STYLE_XML: &str = "<text:list-style style:name=\"L1\"><text:list-level-style-bullet text:level=\"1\" text:bullet-char=\"\u{2022}\"><style:list-level-properties text:list-level-position-and-space-mode=\"label-alignment\"><style:list-level-label-alignment text:label-followed-by=\"listtab\" fo:text-indent=\"-0.45cm\" fo:margin-left=\"0.55cm\"/></style:list-level-properties></text:list-level-style-bullet></text:list-style>";

fn format_cm(value: f64) -> String {
    format!("{}cm", (value * 100.0).round() / 100.0)
}

fn odf_open(mimetype: &str) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<office:document {} office:version=\"1.2\" office:mimetype=\"{}\">",
        ODF_NAMESPACES, mimetype
    )
}

fn odf_meta(title: &str, creator: &str) -> String {
    format!(
        "<office:meta><dc:title>{}</dc:title><dc:creator>{}</dc:creator><meta:initial-creator>{}</meta:initial-creator><meta:generator>O Code LibreOffice Document Core</meta:generator></office:meta>",
        escape_xml(title), escape_xml(creator), escape_xml(creator)
    )
}

#[derive(Debug, Clone, PartialEq)]
pub struct WriterSection {
    pub heading: String,
    pub paragraphs: Vec<String>,
    pub bullets: Vec<String>,
    pub callout: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct WriterDocument {
    pub title: String,
    pub subtitle: String,
    pub author: String,
    pub date: String,
    pub metrics: Vec<(String, String)>,
    pub sections: Vec<WriterSection>,
}

/// Serializes a Writer document into a valid OASIS OpenDocument 1.2 Flat XML (`.fodt`).
pub fn serialize_fodt(doc: &WriterDocument) -> String {
    let metrics = &doc.metrics;
    let metric_columns = metrics.len().max(1) as f64;
    let metric_width = ((17.0 / metric_columns) * 100.0).round() / 100.0;
    let metric_width = metric_width.max(2.0);

    let styles = format!(
        "<office:styles>\
<style:default-style style:family=\"paragraph\"><style:paragraph-properties fo:orphans=\"2\" fo:widows=\"2\" fo:margin-bottom=\"0.25cm\" fo:line-height=\"135%\"/><style:text-properties style:font-name=\"Liberation Sans\" fo:font-size=\"11pt\" fo:color=\"#E5E5E5\"/></style:default-style>\
<style:style style:name=\"Title\" style:family=\"paragraph\"><style:paragraph-properties fo:margin-bottom=\"0.2cm\"/><style:text-properties fo:font-size=\"26pt\" fo:font-weight=\"bold\" fo:color=\"#FFFFFF\"/></style:style>\
<style:style style:name=\"Subtitle\" style:family=\"paragraph\"><style:paragraph-properties fo:margin-bottom=\"0.35cm\"/><style:text-properties fo:font-size=\"13pt\" fo:color=\"#A3A3A3\"/></style:style>\
<style:style style:name=\"Meta\" style:family=\"paragraph\"><style:paragraph-properties fo:margin-bottom=\"0.7cm\"/><style:text-properties fo:font-size=\"10pt\" fo:color=\"#A3A3A3\"/></style:style>\
<style:style style:name=\"Heading_20_2\" style:family=\"paragraph\" style:default-outline-level=\"2\"><style:paragraph-properties fo:margin-top=\"0.7cm\" fo:margin-bottom=\"0.25cm\"/><style:text-properties fo:font-size=\"16pt\" fo:font-weight=\"bold\" fo:color=\"#FF0000\"/></style:style>\
<style:style style:name=\"Text_20_body\" style:family=\"paragraph\"><style:paragraph-properties fo:margin-bottom=\"0.3cm\"/><style:text-properties fo:font-size=\"11pt\" fo:color=\"#E5E5E5\"/></style:style>\
<style:style style:name=\"Bullet\" style:family=\"paragraph\"><style:paragraph-properties fo:margin-bottom=\"0.12cm\"/><style:text-properties fo:font-size=\"11pt\" fo:color=\"#E5E5E5\"/></style:style>\
<style:style style:name=\"Callout\" style:family=\"paragraph\"><style:paragraph-properties fo:margin-top=\"0.3cm\" fo:margin-bottom=\"0.5cm\" fo:padding=\"0.25cm\" fo:border-left=\"0.12cm solid #FF0000\" fo:background-color=\"#111111\"/><style:text-properties fo:font-size=\"11pt\" fo:font-style=\"italic\" fo:color=\"#FFFFFF\"/></style:style>\
<style:style style:name=\"MetricLabel\" style:family=\"paragraph\"><style:text-properties fo:font-size=\"8.5pt\" fo:font-weight=\"bold\" fo:color=\"#A3A3A3\"/></style:style>\
<style:style style:name=\"MetricValue\" style:family=\"paragraph\"><style:text-properties fo:font-size=\"14pt\" fo:font-weight=\"bold\" fo:color=\"#FFFFFF\"/></style:style>\
{}</office:styles>",
        BULLET_LIST_STYLE_XML
    );

    let automatic_styles = format!(
        "<office:automatic-styles>\
<style:page-layout style:name=\"Mpm1\"><style:page-layout-properties fo:page-width=\"21cm\" fo:page-height=\"29.7cm\" style:num-format=\"1\" fo:margin-top=\"2cm\" fo:margin-bottom=\"2cm\" fo:margin-left=\"2cm\" fo:margin-right=\"2cm\" fo:background-color=\"#000000\"/></style:page-layout>\
<style:style style:name=\"Table1\" style:family=\"table\"><style:table-properties style:width=\"17cm\" table:align=\"margins\"/></style:style>\
<style:style style:name=\"Table1.A\" style:family=\"table-column\"><style:table-column-properties style:column-width=\"{}cm\"/></style:style>\
<style:style style:name=\"Table1.CellLabel\" style:family=\"table-cell\"><style:table-cell-properties fo:background-color=\"#111111\" fo:border=\"0.5pt solid #2A2A2A\" fo:padding=\"0.2cm\" style:vertical-align=\"middle\"/><style:text-properties fo:font-size=\"8.5pt\" fo:font-weight=\"bold\" fo:color=\"#A3A3A3\"/></style:style>\
<style:style style:name=\"Table1.CellValue\" style:family=\"table-cell\"><style:table-cell-properties fo:background-color=\"#0A0A0A\" fo:border=\"0.5pt solid #2A2A2A\" fo:padding=\"0.2cm\" style:vertical-align=\"middle\"/><style:text-properties fo:font-size=\"14pt\" fo:font-weight=\"bold\" fo:color=\"#FFFFFF\"/></style:style>\
</office:automatic-styles>",
        metric_width
    );

    let master_styles = "<office:master-styles><style:master-page style:name=\"Standard\" style:page-layout-name=\"Mpm1\"/></office:master-styles>";

    let mut body = String::new();
    body.push_str(&format!("<text:h text:outline-level=\"1\" text:style-name=\"Title\">{}</text:h>", escape_xml(&doc.title)));
    if !doc.subtitle.is_empty() {
        body.push_str(&format!("<text:p text:style-name=\"Subtitle\">{}</text:p>", escape_xml(&doc.subtitle)));
    }
    body.push_str(&format!(
        "<text:p text:style-name=\"Meta\">{} \u{00b7} {}</text:p>",
        escape_xml(&doc.author), escape_xml(&doc.date)
    ));

    if !metrics.is_empty() {
        let labels: String = metrics
            .iter()
            .map(|(label, _)| format!("<table:table-cell table:style-name=\"Table1.CellLabel\" office:value-type=\"string\"><text:p text:style-name=\"MetricLabel\">{}</text:p></table:table-cell>", escape_xml(label)))
            .collect();
        let values: String = metrics
            .iter()
            .map(|(_, value)| format!("<table:table-cell table:style-name=\"Table1.CellValue\" office:value-type=\"string\"><text:p text:style-name=\"MetricValue\">{}</text:p></table:table-cell>", escape_xml(value)))
            .collect();
        body.push_str(&format!(
            "<table:table table:name=\"SummaryMetrics\" table:style-name=\"Table1\"><table:table-column table:style-name=\"Table1.A\" table:number-columns-repeated=\"{}\"/><table:table-row>{}</table:table-row><table:table-row>{}</table:table-row></table:table>",
            metrics.len(), labels, values
        ));
        body.push_str("<text:p text:style-name=\"Text_20_body\"/>");
    }

    for section in &doc.sections {
        body.push_str(&format!("<text:h text:outline-level=\"2\" text:style-name=\"Heading_20_2\">{}</text:h>", escape_xml(&section.heading)));
        for paragraph in &section.paragraphs {
            body.push_str(&format!("<text:p text:style-name=\"Text_20_body\">{}</text:p>", escape_xml(paragraph)));
        }
        if !section.bullets.is_empty() {
            body.push_str("<text:list text:style-name=\"L1\">");
            for bullet in &section.bullets {
                body.push_str(&format!("<text:list-item><text:p text:style-name=\"Bullet\">{}</text:p></text:list-item>", escape_xml(bullet)));
            }
            body.push_str("</text:list>");
        }
        if let Some(callout) = &section.callout {
            body.push_str(&format!("<text:p text:style-name=\"Callout\">{}</text:p>", escape_xml(callout)));
        }
    }

    format!(
        "{}\n{}\n{}\n{}\n{}\n<office:body><office:text>{}</office:text></office:body>\n</office:document>\n",
        odf_open("application/vnd.oasis.opendocument.text"),
        odf_meta(&doc.title, &doc.author),
        styles, automatic_styles, master_styles, body
    )
}

/// Serializes a Writer document into a clean Markdown (`.md`) export.
pub fn serialize_writer_markdown(doc: &WriterDocument) -> String {
    let mut lines: Vec<String> = Vec::new();
    lines.push(format!("# {}", doc.title));
    lines.push(String::new());
    if !doc.subtitle.is_empty() {
        lines.push(format!("_{}_", doc.subtitle));
        lines.push(String::new());
    }
    lines.push(format!("{} \u{00b7} {}", doc.author, doc.date));
    lines.push(String::new());
    if !doc.metrics.is_empty() {
        lines.push("| Label | Value |".to_owned());
        lines.push("| --- | --- |".to_owned());
        for (label, value) in &doc.metrics {
            lines.push(format!("| {} | {} |", label.replace('|', "\\|"), value.replace('|', "\\|")));
        }
        lines.push(String::new());
    }
    for section in &doc.sections {
        lines.push(format!("## {}", section.heading));
        lines.push(String::new());
        for paragraph in &section.paragraphs {
            lines.push(paragraph.clone());
            lines.push(String::new());
        }
        for bullet in &section.bullets {
            lines.push(format!("- {}", bullet));
        }
        if !section.bullets.is_empty() {
            lines.push(String::new());
        }
        if let Some(callout) = &section.callout {
            lines.push(format!("> {}", callout));
            lines.push(String::new());
        }
    }
    let mut output = lines.join("\n");
    while output.ends_with('\n') {
        output.pop();
    }
    format!("{}\n", output)
}

/// Converts an A1-style formula (`=SUM(B2:B5)`) into ODF OpenFormula (`of:=SUM([.B2:.B5])`).
pub fn to_open_formula(raw_formula: &str) -> Option<String> {
    let trimmed = raw_formula.trim();
    let body = trimmed.strip_prefix('=')?;
    let tokens = tokenize_formula_shape(body)?;
    if tokens.is_empty() {
        return None;
    }
    let mut parts = String::new();
    let mut index = 0usize;
    while index < tokens.len() {
        match &tokens[index] {
            Token::Text(text) => {
                parts.push('"');
                parts.push_str(&text.replace('"', "\"\""));
                parts.push('"');
            }
            Token::Comma => parts.push(';'),
            Token::Op(op) => parts.push_str(if op == "!=" { "<>" } else { op.as_str() }),
            Token::Number(number) => parts.push_str(&format_number(*number, 6, true).replace(',', "")),
            Token::Identifier(name) => {
                let is_call = matches!(tokens.get(index + 1), Some(Token::LParen));
                if is_call {
                    parts.push_str(&name.to_ascii_uppercase());
                } else if let Some((_, _, start)) = parse_cell_reference(name) {
                    if matches!(tokens.get(index + 1), Some(Token::Colon)) {
                        if let Some(Token::Identifier(end_name)) = tokens.get(index + 2) {
                            if let Some((_, _, end)) = parse_cell_reference(end_name) {
                                parts.push_str(&format!("[.{}:.{}]", start, end));
                                index += 2;
                            } else {
                                parts.push_str(&format!("[.{}]", start));
                            }
                        } else {
                            parts.push_str(&format!("[.{}]", start));
                        }
                    } else {
                        parts.push_str(&format!("[.{}]", start));
                    }
                } else {
                    parts.push_str(&name.to_ascii_uppercase());
                }
            }
            Token::LParen => parts.push('('),
            Token::RParen => parts.push(')'),
            Token::Colon => parts.push(':'),
        }
        index += 1;
    }
    Some(format!("of:={}", parts))
}

fn odf_number_literal(value: f64) -> String {
    format_number(value, 6, true).replace(',', "")
}

fn odf_cell_style_name(format: Option<CellFormat>, bold: bool) -> String {
    let key = match format {
        Some(CellFormat::Currency) => "currency",
        Some(CellFormat::Percent) => "percent",
        Some(CellFormat::Text) => "text",
        _ => "number",
    };
    if bold {
        format!("ce_{}_b", key)
    } else {
        format!("ce_{}", key)
    }
}

fn odf_cell_style(name: &str, data_style: Option<&str>, background: &str, text_color: &str, bold: bool) -> String {
    let data_attr = match data_style {
        Some(style) => format!(" style:data-style-name=\"{}\"", style),
        None => String::new(),
    };
    let bold_attr = if bold { " fo:font-weight=\"bold\"" } else { "" };
    format!(
        "<style:style style:name=\"{}\" style:family=\"table-cell\"{}><style:table-cell-properties fo:background-color=\"{}\" fo:border=\"0.5pt solid #1F1F1F\" fo:padding=\"0.12cm\" style:vertical-align=\"middle\"/><style:text-properties fo:font-size=\"10pt\" fo:color=\"{}\"{}/></style:style>",
        name, data_attr, background, text_color, bold_attr
    )
}

/// Serializes a spreadsheet into a valid OASIS OpenDocument 1.2 Flat XML (`.fods`)
/// with live OpenFormula cells and evaluated cached values.
pub fn serialize_fods(sheet: &Spreadsheet) -> String {
    let evaluation = evaluate_spreadsheet(sheet);
    let column_count = sheet.columns.len().max(1);
    let row_count = sheet.rows.max(1);

    let styles = [
        "<style:style style:name=\"ta1\" style:family=\"table\"><style:table-properties table:display=\"true\" style:writing-mode=\"lr-tb\"/></style:style>".to_owned(),
        "<style:style style:name=\"co1\" style:family=\"table-column\"><style:table-column-properties style:column-width=\"3.4cm\"/></style:style>".to_owned(),
        "<style:style style:name=\"ro1\" style:family=\"table-row\"><style:table-row-properties style:row-height=\"0.72cm\" fo:use-optimal-row-height=\"true\"/></style:style>".to_owned(),
        "<number:number-style style:name=\"NNumber\"><number:number number:decimal-places=\"2\" number:min-integer-digits=\"1\" number:grouping=\"true\"/></number:number-style>".to_owned(),
        "<number:currency-style style:name=\"NCurrency\"><number:currency-symbol number:language=\"en\" number:country=\"US\">$</number:currency-symbol><number:number number:decimal-places=\"2\" number:min-integer-digits=\"1\" number:grouping=\"true\"/></number:currency-style>".to_owned(),
        "<number:percentage-style style:name=\"NPercent\"><number:number number:decimal-places=\"1\" number:min-integer-digits=\"1\"/><number:text>%</number:text></number:percentage-style>".to_owned(),
        odf_cell_style("ce_header", None, "#111111", "#FFFFFF", true),
        odf_cell_style("ce_text", None, "#0A0A0A", "#E5E5E5", false),
        odf_cell_style("ce_text_b", None, "#111111", "#FFFFFF", true),
        odf_cell_style("ce_number", Some("NNumber"), "#0A0A0A", "#E5E5E5", false),
        odf_cell_style("ce_number_b", Some("NNumber"), "#111111", "#FFFFFF", true),
        odf_cell_style("ce_currency", Some("NCurrency"), "#0A0A0A", "#E5E5E5", false),
        odf_cell_style("ce_currency_b", Some("NCurrency"), "#111111", "#FFFFFF", true),
        odf_cell_style("ce_percent", Some("NPercent"), "#0A0A0A", "#E5E5E5", false),
        odf_cell_style("ce_percent_b", Some("NPercent"), "#111111", "#FFFFFF", true),
    ]
    .join("");

    let mut rows_xml = String::new();
    let header_cells: String = (0..column_count)
        .map(|col| {
            let label = sheet.columns.get(col).map(String::as_str).unwrap_or("");
            format!("<table:table-cell table:style-name=\"ce_header\" office:value-type=\"string\"><text:p>{}</text:p></table:table-cell>", escape_xml(label))
        })
        .collect();
    rows_xml.push_str(&format!("<table:table-row table:style-name=\"ro1\">{}</table:table-row>", header_cells));

    for row in 2..=row_count {
        let mut row_cells = String::new();
        for col in 0..column_count {
            let reference = format!("{}{}", column_index_to_letters(col), row);
            let cell = match sheet.cell(&reference) {
                Some(cell) => cell,
                None => {
                    row_cells.push_str("<table:table-cell table:style-name=\"ce_number\"/>");
                    continue;
                }
            };
            let raw = cell.raw.trim();
            let style = odf_cell_style_name(cell.format, cell.bold);
            let evaluated = evaluation.evaluated.get(&reference);
            let is_formula = raw.starts_with('=');
            let formula_attr = if is_formula {
                to_open_formula(raw)
                    .map(|formula| format!(" table:formula=\"{}\"", escape_xml(&formula)))
                    .unwrap_or_default()
            } else {
                String::new()
            };
            if is_formula {
                match evaluated {
                    Some(cell_eval) if cell_eval.error.is_some() => {
                        row_cells.push_str(&format!(
                            "<table:table-cell table:style-name=\"{}\" office:value-type=\"string\"{}><text:p>{}</text:p></table:table-cell>",
                            style, formula_attr, escape_xml(&cell_eval.display)
                        ));
                    }
                    Some(cell_eval) if cell_eval.numeric.is_some() => {
                        row_cells.push_str(&format!(
                            "<table:table-cell table:style-name=\"{}\" office:value-type=\"float\" office:value=\"{}\"{}><text:p>{}</text:p></table:table-cell>",
                            style, odf_number_literal(cell_eval.numeric.unwrap_or(0.0)), formula_attr, escape_xml(&cell_eval.display)
                        ));
                    }
                    Some(cell_eval) => {
                        row_cells.push_str(&format!(
                            "<table:table-cell table:style-name=\"{}\" office:value-type=\"string\"{}><text:p>{}</text:p></table:table-cell>",
                            style, formula_attr, escape_xml(&cell_eval.display)
                        ));
                    }
                    None => {
                        row_cells.push_str(&format!(
                            "<table:table-cell table:style-name=\"{}\" office:value-type=\"string\"{}><text:p>{}</text:p></table:table-cell>",
                            style, formula_attr, escape_xml(raw)
                        ));
                    }
                }
                continue;
            }
            if raw.is_empty() {
                row_cells.push_str(&format!("<table:table-cell table:style-name=\"{}\"/>", style));
                continue;
            }
            if cell.format != Some(CellFormat::Text) {
                if let Some(cell_eval) = evaluated {
                    if let Some(numeric) = cell_eval.numeric {
                        row_cells.push_str(&format!(
                            "<table:table-cell table:style-name=\"{}\" office:value-type=\"float\" office:value=\"{}\"><text:p>{}</text:p></table:table-cell>",
                            style, odf_number_literal(numeric), escape_xml(&cell_eval.display)
                        ));
                        continue;
                    }
                }
            }
            row_cells.push_str(&format!(
                "<table:table-cell table:style-name=\"{}\" office:value-type=\"string\"><text:p>{}</text:p></table:table-cell>",
                style, escape_xml(raw)
            ));
        }
        rows_xml.push_str(&format!("<table:table-row table:style-name=\"ro1\">{}</table:table-row>", row_cells));
    }

    let automatic_styles = format!("<office:automatic-styles>{}</office:automatic-styles>", styles);
    let table_xml = format!(
        "<table:table table:name=\"{}\" table:style-name=\"ta1\"><table:table-column table:style-name=\"co1\" table:number-columns-repeated=\"{}\"/>{}</table:table>",
        escape_xml(&sanitize_sheet_name(&sheet.name)),
        column_count,
        rows_xml
    );
    format!(
        "{}\n{}\n{}\n<office:body><office:spreadsheet>{}</office:spreadsheet></office:body>\n</office:document>\n",
        odf_open("application/vnd.oasis.opendocument.spreadsheet"),
        odf_meta(&sheet.name, "O Code LibreOffice Core"),
        automatic_styles,
        table_xml
    )
}

fn sanitize_sheet_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|ch| if matches!(ch, '[' | ']' | ':' | '*' | '?' | '/' | '\\') { ' ' } else { ch })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "Sheet1".to_owned()
    } else {
        trimmed.chars().take(31).collect()
    }
}

fn csv_escape(value: &str) -> String {
    if value.contains(',') || value.contains('"') || value.contains('\n') || value.contains('\r') {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_owned()
    }
}

/// Serializes a spreadsheet into an RFC 4180 compliant `.csv` export of evaluated values.
pub fn serialize_csv(sheet: &Spreadsheet) -> String {
    let evaluation = evaluate_spreadsheet(sheet);
    let column_count = sheet.columns.len().max(1);
    let row_count = sheet.rows.max(1);
    let mut lines: Vec<String> = Vec::new();
    let header: Vec<String> = (0..column_count)
        .map(|col| csv_escape(sheet.columns.get(col).map(String::as_str).unwrap_or("")))
        .collect();
    lines.push(header.join(","));
    for row in 2..=row_count {
        let mut fields: Vec<String> = Vec::new();
        for col in 0..column_count {
            let reference = format!("{}{}", column_index_to_letters(col), row);
            match sheet.cell(&reference) {
                None => fields.push(String::new()),
                Some(cell) => match evaluation.evaluated.get(&reference) {
                    Some(evaluated) => fields.push(csv_escape(&evaluated.display)),
                    None => fields.push(csv_escape(cell.raw.trim())),
                },
            }
        }
        lines.push(fields.join(","));
    }
    format!("{}\r\n", lines.join("\r\n"))
}

//#endregion

//#region Presentation serializer

#[derive(Debug, Clone, PartialEq)]
pub struct PresentationSlide {
    pub title: String,
    pub subtitle: Option<String>,
    pub layout: String,
    pub bullets: Vec<String>,
    pub metrics: Vec<(String, String)>,
    pub footer: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Presentation {
    pub title: String,
    pub author: String,
    pub slides: Vec<PresentationSlide>,
}

fn fodp_p(style: &str, text: &str) -> String {
    format!("<text:p text:style-name=\"{}\">{}</text:p>", style, escape_xml(text))
}

fn fodp_bullets(bullets: &[String], style: &str) -> String {
    if bullets.is_empty() {
        return String::new();
    }
    let items: String = bullets
        .iter()
        .map(|bullet| format!("<text:list-item><text:p text:style-name=\"{}\">{}</text:p></text:list-item>", style, escape_xml(bullet)))
        .collect();
    format!("<text:list text:style-name=\"L1\">{}</text:list>", items)
}

fn fodp_frame(x: f64, y: f64, width: f64, height: f64, inner: &str) -> String {
    format!(
        "<draw:frame draw:style-name=\"grTextBox\" draw:layer=\"layout\" svg:x=\"{}\" svg:y=\"{}\" svg:width=\"{}\" svg:height=\"{}\"><draw:text-box>{}</draw:text-box></draw:frame>",
        format_cm(x), format_cm(y), format_cm(width), format_cm(height), inner
    )
}

fn fodp_rect(style: &str, x: f64, y: f64, width: f64, height: f64) -> String {
    format!(
        "<draw:rect draw:style-name=\"{}\" draw:layer=\"layout\" svg:x=\"{}\" svg:y=\"{}\" svg:width=\"{}\" svg:height=\"{}\"/>",
        style, format_cm(x), format_cm(y), format_cm(width), format_cm(height)
    )
}

fn build_slide_content(slide: &PresentationSlide, footer: &str) -> String {
    let mut content = String::new();
    let accent = |x: f64, y: f64, width: f64| fodp_rect("grAccent", x, y, width, 0.22);
    let bullets = &slide.bullets;
    match slide.layout.as_str() {
        "title" => {
            content.push_str(&accent(2.0, 3.3, 2.4));
            content.push_str(&fodp_frame(2.0, 3.9, 24.0, 2.8, &fodp_p("P_CoverTitle", &slide.title)));
            if let Some(subtitle) = &slide.subtitle {
                content.push_str(&fodp_frame(2.0, 6.9, 24.0, 1.4, &fodp_p("P_Subtitle", subtitle)));
            }
            if !bullets.is_empty() {
                content.push_str(&fodp_frame(2.0, 8.9, 24.0, 4.3, &fodp_bullets(bullets, "P_Bullet")));
            }
        }
        "metrics" => {
            content.push_str(&accent(2.0, 1.5, 1.8));
            content.push_str(&fodp_frame(2.0, 1.9, 24.0, 1.7, &fodp_p("P_SlideTitle", &slide.title)));
            if let Some(subtitle) = &slide.subtitle {
                content.push_str(&fodp_frame(2.0, 3.5, 24.0, 1.1, &fodp_p("P_Subtitle", subtitle)));
            }
            let cards: Vec<(String, String)> = if !slide.metrics.is_empty() {
                slide.metrics.iter().take(4).cloned().collect()
            } else {
                bullets
                    .iter()
                    .take(4)
                    .enumerate()
                    .map(|(index, bullet)| (format!("Metric {}", index + 1), bullet.clone()))
                    .collect()
            };
            if !cards.is_empty() {
                let gap = 0.8;
                let card_width = (24.0 - gap * (cards.len() as f64 - 1.0)) / cards.len() as f64;
                for (index, (label, value)) in cards.iter().enumerate() {
                    let x = 2.0 + index as f64 * (card_width + gap);
                    content.push_str(&fodp_rect("grCard", x, 5.3, card_width, 4.8));
                    content.push_str(&fodp_rect("grAccent", x, 5.3, card_width, 0.14));
                    content.push_str(&fodp_frame(x + 0.45, 6.2, card_width - 0.9, 1.9, &fodp_p("P_MetricValue", value)));
                    content.push_str(&fodp_frame(x + 0.45, 8.3, card_width - 0.9, 1.4, &fodp_p("P_MetricLabel", label)));
                }
            }
            if !slide.metrics.is_empty() && !bullets.is_empty() {
                content.push_str(&fodp_frame(2.0, 10.8, 24.0, 2.7, &fodp_bullets(bullets, "P_Bullet")));
            }
        }
        "two-column" => {
            content.push_str(&accent(2.0, 1.5, 1.8));
            content.push_str(&fodp_frame(2.0, 1.9, 24.0, 1.7, &fodp_p("P_SlideTitle", &slide.title)));
            if let Some(subtitle) = &slide.subtitle {
                content.push_str(&fodp_frame(2.0, 3.5, 24.0, 1.1, &fodp_p("P_Subtitle", subtitle)));
            }
            let half = (bullets.len() + 1) / 2;
            let left = &bullets[..half.min(bullets.len())];
            let right = &bullets[half.min(bullets.len())..];
            content.push_str(&fodp_frame(2.0, 4.9, 11.6, 8.0, &fodp_bullets(left, "P_Bullet")));
            if !right.is_empty() {
                content.push_str(&fodp_rect("grMuted", 13.92, 5.0, 0.06, 7.6));
                content.push_str(&fodp_frame(14.4, 4.9, 11.6, 8.0, &fodp_bullets(right, "P_Bullet")));
            }
        }
        "roadmap" => {
            content.push_str(&accent(2.0, 1.5, 1.8));
            content.push_str(&fodp_frame(2.0, 1.9, 24.0, 1.7, &fodp_p("P_SlideTitle", &slide.title)));
            if let Some(subtitle) = &slide.subtitle {
                content.push_str(&fodp_frame(2.0, 3.5, 24.0, 1.1, &fodp_p("P_Subtitle", subtitle)));
            }
            let steps: Vec<&String> = bullets.iter().take(8).collect();
            if !steps.is_empty() {
                let columns = steps.len().min(4);
                let row_count = (steps.len() + columns - 1) / columns;
                let gap = 0.6;
                let card_width = (24.0 - gap * (columns as f64 - 1.0)) / columns as f64;
                let card_height = if row_count == 1 { 6.0 } else { 3.3 };
                for (index, step) in steps.iter().enumerate() {
                    let col = index % columns;
                    let row_index = index / columns;
                    let x = 2.0 + col as f64 * (card_width + gap);
                    let y = 5.0 + row_index as f64 * (card_height + 0.4);
                    content.push_str(&fodp_rect("grCard", x, y, card_width, card_height));
                    content.push_str(&fodp_rect("grAccent", x, y, card_width, 0.14));
                    content.push_str(&fodp_frame(x + 0.4, y + 0.35, 1.4, 1.0, &fodp_p("P_RoadmapStep", &(index + 1).to_string())));
                    content.push_str(&fodp_frame(x + 0.4, y + 1.45, card_width - 0.8, card_height - 1.75, &fodp_p("P_RoadmapText", step)));
                }
            }
        }
        _ => {
            content.push_str(&accent(13.0, 4.0, 2.0));
            content.push_str(&fodp_frame(2.0, 4.6, 24.0, 2.6, &fodp_p("P_CoverTitleCenter", &slide.title)));
            if let Some(subtitle) = &slide.subtitle {
                content.push_str(&fodp_frame(2.0, 7.4, 24.0, 1.3, &fodp_p("P_SubtitleCenter", subtitle)));
            }
            if !bullets.is_empty() {
                content.push_str(&fodp_frame(5.0, 9.2, 18.0, 3.2, &fodp_bullets(bullets, "P_Bullet")));
            }
        }
    }
    if !footer.is_empty() {
        content.push_str(&fodp_frame(2.0, 14.15, 24.0, 0.8, &fodp_p("P_Footer", footer)));
    }
    content
}

/// Serializes a presentation into a valid OASIS OpenDocument 1.2 Flat XML
/// presentation (`.fodp`) with 16:9 pages and the O Code dark/crimson palette.
pub fn serialize_fodp(deck: &Presentation) -> String {
    let styles = format!(
        "<office:styles>\
<style:default-style style:family=\"paragraph\"><style:text-properties style:font-name=\"Liberation Sans\" fo:font-size=\"14pt\" fo:color=\"#E5E5E5\"/></style:default-style>\
<style:style style:name=\"P_CoverTitle\" style:family=\"paragraph\"><style:paragraph-properties fo:margin-bottom=\"0.15cm\"/><style:text-properties fo:font-size=\"34pt\" fo:font-weight=\"bold\" fo:color=\"#FFFFFF\"/></style:style>\
<style:style style:name=\"P_CoverTitleCenter\" style:family=\"paragraph\"><style:paragraph-properties fo:margin-bottom=\"0.15cm\" fo:text-align=\"center\"/><style:text-properties fo:font-size=\"34pt\" fo:font-weight=\"bold\" fo:color=\"#FFFFFF\"/></style:style>\
<style:style style:name=\"P_SlideTitle\" style:family=\"paragraph\"><style:paragraph-properties fo:margin-bottom=\"0.1cm\"/><style:text-properties fo:font-size=\"24pt\" fo:font-weight=\"bold\" fo:color=\"#FFFFFF\"/></style:style>\
<style:style style:name=\"P_Subtitle\" style:family=\"paragraph\"><style:text-properties fo:font-size=\"13pt\" fo:color=\"#A3A3A3\"/></style:style>\
<style:style style:name=\"P_SubtitleCenter\" style:family=\"paragraph\"><style:paragraph-properties fo:text-align=\"center\"/><style:text-properties fo:font-size=\"13pt\" fo:color=\"#A3A3A3\"/></style:style>\
<style:style style:name=\"P_Bullet\" style:family=\"paragraph\"><style:paragraph-properties fo:margin-bottom=\"0.18cm\"/><style:text-properties fo:font-size=\"14pt\" fo:color=\"#E5E5E5\"/></style:style>\
<style:style style:name=\"P_MetricValue\" style:family=\"paragraph\"><style:text-properties fo:font-size=\"26pt\" fo:font-weight=\"bold\" fo:color=\"#FF0000\"/></style:style>\
<style:style style:name=\"P_MetricLabel\" style:family=\"paragraph\"><style:text-properties fo:font-size=\"10pt\" fo:font-weight=\"bold\" fo:color=\"#A3A3A3\"/></style:style>\
<style:style style:name=\"P_RoadmapStep\" style:family=\"paragraph\"><style:text-properties fo:font-size=\"20pt\" fo:font-weight=\"bold\" fo:color=\"#FF0000\"/></style:style>\
<style:style style:name=\"P_RoadmapText\" style:family=\"paragraph\"><style:text-properties fo:font-size=\"12pt\" fo:color=\"#E5E5E5\"/></style:style>\
<style:style style:name=\"P_Footer\" style:family=\"paragraph\"><style:text-properties fo:font-size=\"9pt\" fo:color=\"#777777\"/></style:style>\
{}</office:styles>",
        BULLET_LIST_STYLE_XML
    );
    let automatic_styles = "<office:automatic-styles>\
<style:page-layout style:name=\"PM1\"><style:page-layout-properties fo:page-width=\"28cm\" fo:page-height=\"15.75cm\" style:print-orientation=\"landscape\" fo:margin-top=\"0cm\" fo:margin-bottom=\"0cm\" fo:margin-left=\"0cm\" fo:margin-right=\"0cm\"/></style:page-layout>\
<style:style style:name=\"dp1\" style:family=\"drawing-page\"><style:drawing-page-properties draw:fill=\"solid\" draw:fill-color=\"#000000\" presentation:background-visible=\"true\" presentation:background-objects-visible=\"true\"/></style:style>\
<style:style style:name=\"grTextBox\" style:family=\"graphic\"><style:graphic-properties draw:stroke=\"none\" draw:fill=\"none\" draw:auto-grow-height=\"false\" draw:fit-to-size=\"false\"/></style:style>\
<style:style style:name=\"grAccent\" style:family=\"graphic\"><style:graphic-properties draw:stroke=\"none\" draw:fill=\"solid\" draw:fill-color=\"#FF0000\"/></style:style>\
<style:style style:name=\"grCard\" style:family=\"graphic\"><style:graphic-properties draw:stroke=\"solid\" svg:stroke-color=\"#2A2A2A\" svg:stroke-width=\"0.02cm\" draw:fill=\"solid\" draw:fill-color=\"#111111\"/></style:style>\
<style:style style:name=\"grMuted\" style:family=\"graphic\"><style:graphic-properties draw:stroke=\"none\" draw:fill=\"solid\" draw:fill-color=\"#2A2A2A\"/></style:style>\
</office:automatic-styles>";
    let master_styles = "<office:master-styles><style:master-page style:name=\"Default\" style:page-layout-name=\"PM1\" draw:style-name=\"dp1\"/></office:master-styles>";

    let mut pages = String::new();
    let slide_count = deck.slides.len().max(1);
    for (index, slide) in deck.slides.iter().enumerate() {
        let footer = match &slide.footer {
            Some(footer) if !footer.is_empty() => footer.clone(),
            _ => format!("{} \u{00b7} {} / {}", deck.title, index + 1, slide_count),
        };
        pages.push_str(&format!(
            "<draw:page draw:name=\"Slide {}\" draw:style-name=\"dp1\" draw:master-page-name=\"Default\">{}</draw:page>",
            index + 1,
            build_slide_content(slide, &footer)
        ));
    }
    format!(
        "{}\n{}\n{}\n{}\n{}\n<office:body><office:presentation>{}</office:presentation></office:body>\n</office:document>\n",
        odf_open("application/vnd.oasis.opendocument.presentation"),
        odf_meta(&deck.title, &deck.author),
        styles, automatic_styles, master_styles, pages
    )
}

//#endregion

//#region Presets & bilingual prompt generator

/// Default Writer document: O Code 1.152.0 Production Launch Specification.
pub fn default_writer_document(is_tr: bool) -> WriterDocument {
    if is_tr {
        WriterDocument {
            title: "O Code 1.152.0 Üretim Lansmanı Belirtimi".to_owned(),
            subtitle: "Gömülü Yapay Zekâ Geliştirme Tezgâhı · Sıfır Veri Saklama".to_owned(),
            author: "O Code Ürün Mühendisliği".to_owned(),
            date: "2026-12-26".to_owned(),
            metrics: vec![
                ("Sürüm".to_owned(), "1.152.0".to_owned()),
                ("Veri Saklama".to_owned(), "Sıfır".to_owned()),
                ("Rust Çekirdeği".to_owned(), "Bellek Güvenli".to_owned()),
                ("Platformlar".to_owned(), "Windows ve Linux".to_owned()),
            ],
            sections: vec![
                WriterSection {
                    heading: "Yönetici Özeti".to_owned(),
                    paragraphs: vec![
                        "O Code 1.152.0, öntanımlı olarak katı Sıfır Veri Saklama ile çalışan hızlı ve gizli bir yapay zekâ destekli masaüstü çalışma tezgâhı sunar.".to_owned(),
                        "Her belge, hesap tablosu, sunum, 3B sahne ve devinim bileşimi cihaz üzerinde yerel olarak üretilir; telemetri ve harici CDN bağımlılığı yoktur.".to_owned(),
                    ],
                    bullets: vec![],
                    callout: Some("Sıfır Veri Saklama öntanımlıdır: istemler, kod ve ofis kütükleri yerel makineden asla ayrılmaz.".to_owned()),
                },
                WriterSection {
                    heading: "Mimari ve Sıfır Veri Saklama".to_owned(),
                    paragraphs: vec!["Masaüstü kabuğu, markalı TypeScript çalışma tezgâhını JSON-RPC 2.0 üzerinden sunulan bellek güvenli Rust Çekirdek Motoru ile birleştirir.".to_owned()],
                    bullets: vec![
                        "#![forbid(unsafe_code)] ve sıfır harici paket içeren Rust Çekirdek Motoru".to_owned(),
                        "~/.o-code/engines/ altında gömülü Godot, Blender, FFmpeg ve LibreOffice çalışma zamanları".to_owned(),
                        "Telemetri, çökme yüklemesi ve istem saklama olmadan katı Sıfır Veri Saklama".to_owned(),
                        "Tek tıkla geçiş yapılabilen çevrimdışı Öz Türkçe dil paketi".to_owned(),
                    ],
                    callout: None,
                },
                WriterSection {
                    heading: "Gömülü Yaratıcı ve Ofis Çekirdekleri".to_owned(),
                    paragraphs: vec!["Dört etkileşimli stüdyo, tek bir tutarlı siyah, beyaz ve kırmızı çalışma alanını paylaşır.".to_owned()],
                    bullets: vec![
                        "Godot Oyun Çekirdeği: 2B ve 3B etkileşimli görünüm, .tscn sahneleri ve GDScript 4".to_owned(),
                        "Blender 3B Çekirdeği: prosedürel yörünge görünümü, OBJ, STL ve Python bpy dışa aktarımı".to_owned(),
                        "Motion Devinim Çekirdeği: 60 FPS anahtar kare zaman çizelgesi, WebM ve MP4 dışa aktarımı".to_owned(),
                        "LibreOffice Belge Çekirdeği: Yazıcı, Hesap Tablosu ve Sunum ile OpenDocument, PDF, DOCX, XLSX ve PPTX".to_owned(),
                    ],
                    callout: None,
                },
                WriterSection {
                    heading: "Lansman Hazırlık Denetim Listesi".to_owned(),
                    paragraphs: vec!["Üretim yapıtları yayımlanmadan önce tüm sürüm kapıları geçmelidir.".to_owned()],
                    bullets: vec![
                        "Rust Çekirdek birim ve bütünleşme sınamaları sıfır uyarıyla geçer".to_owned(),
                        "TypeScript istemci tür denetimi, derleme tür denetimi ve katman denetimleri geçer".to_owned(),
                        "Windows x64 ve Linux x64 kurulumları doğrulanmış SHA-256 özetleriyle derlenir".to_owned(),
                        "Üretim yapıtlarında sıfır eski marka izi ve sıfır telemetri uç noktası kalır".to_owned(),
                    ],
                    callout: Some("O Code 1.152.0 sürümünü Windows ve Linux için yerel öncelikli güvenle yayımlayın.".to_owned()),
                },
            ],
        }
    } else {
        WriterDocument {
            title: "O Code 1.152.0 Production Launch Specification".to_owned(),
            subtitle: "Embedded AI Development Workbench · Zero Data Retention".to_owned(),
            author: "O Code Product Engineering".to_owned(),
            date: "2026-12-26".to_owned(),
            metrics: vec![
                ("Release Version".to_owned(), "1.152.0".to_owned()),
                ("Data Retention".to_owned(), "Zero".to_owned()),
                ("Rust Core".to_owned(), "Memory-Safe".to_owned()),
                ("Platforms".to_owned(), "Windows & Linux".to_owned()),
            ],
            sections: vec![
                WriterSection {
                    heading: "Executive Summary".to_owned(),
                    paragraphs: vec![
                        "O Code 1.152.0 ships a fast, private desktop workbench for AI-assisted engineering with strict Zero Data Retention enabled by default.".to_owned(),
                        "Every document, spreadsheet, slide deck, 3D scene, and motion composition is generated and processed locally on the device with no telemetry and no external CDN dependencies.".to_owned(),
                    ],
                    bullets: vec![],
                    callout: Some("Zero Data Retention is the default: prompts, code, and office files never leave the local machine.".to_owned()),
                },
                WriterSection {
                    heading: "Architecture & Zero Data Retention".to_owned(),
                    paragraphs: vec!["The desktop shell pairs a branded TypeScript workbench with a memory-safe Rust Core Engine exposed over JSON-RPC 2.0.".to_owned()],
                    bullets: vec![
                        "Rust Core Engine with #![forbid(unsafe_code)] and zero external crates".to_owned(),
                        "Embedded Godot, Blender, FFmpeg, and LibreOffice runtimes under ~/.o-code/engines/".to_owned(),
                        "Strict Zero Data Retention with no telemetry, crash uploads, or prompt storage".to_owned(),
                        "Offline Öz Türkçe language pack with one-click switching".to_owned(),
                    ],
                    callout: None,
                },
                WriterSection {
                    heading: "Embedded Creative & Office Cores".to_owned(),
                    paragraphs: vec!["Four interactive studios share one cohesive pitch-black, white, and crimson workspace.".to_owned()],
                    bullets: vec![
                        "Godot Engine Core: 2D and 3D interactive viewports, .tscn scenes, and GDScript 4 runtime".to_owned(),
                        "Blender 3D Core: procedural orbit viewport with OBJ, STL, and Python bpy export".to_owned(),
                        "Motion Video Core: 60 FPS keyframe timeline with WebM and MP4 export".to_owned(),
                        "LibreOffice Document Core: Writer, Calc, and Impress with OpenDocument, PDF, DOCX, XLSX, and PPTX output".to_owned(),
                    ],
                    callout: None,
                },
                WriterSection {
                    heading: "Launch Readiness Checklist".to_owned(),
                    paragraphs: vec!["All release gates must pass before production artifacts are published.".to_owned()],
                    bullets: vec![
                        "Rust Core unit and integration tests pass with zero warnings".to_owned(),
                        "TypeScript client typecheck, build tooling typecheck, and layer checks pass".to_owned(),
                        "Windows x64 and Linux x64 installers build with verified SHA-256 checksums".to_owned(),
                        "Zero legacy editor branding and zero telemetry endpoints remain in production artifacts".to_owned(),
                    ],
                    callout: Some("Ship O Code 1.152.0 on Windows and Linux with local-first confidence.".to_owned()),
                },
            ],
        }
    }
}

/// Default Calc spreadsheet: O Code Q1-Q4 Production Launch Budget & Unit Economics.
pub fn default_spreadsheet(is_tr: bool) -> Spreadsheet {
    let columns: Vec<String> = if is_tr {
        ["Çeyrek", "Gelir", "Maliyet", "Brüt Kâr", "Marj %"].iter().map(|item| (*item).to_owned()).collect()
    } else {
        ["Quarter", "Revenue", "Cost", "Gross Profit", "Margin %"].iter().map(|item| (*item).to_owned()).collect()
    };
    let labels: Vec<String> = if is_tr {
        ["1. Çeyrek Lansman", "2. Çeyrek Ölçekleme", "3. Çeyrek Kurumsal", "4. Çeyrek Küresel"].iter().map(|item| (*item).to_owned()).collect()
    } else {
        ["Q1 Launch", "Q2 Scale", "Q3 Enterprise", "Q4 Global"].iter().map(|item| (*item).to_owned()).collect()
    };
    let revenue = [120000.0, 185000.0, 260000.0, 340000.0];
    let cost = [54000.0, 78000.0, 104000.0, 128000.0];
    let mut cells: Vec<(String, SheetCell)> = Vec::new();
    for index in 0..4 {
        let row = index + 2;
        cells.push((format!("A{}", row), SheetCell::text(labels[index].clone())));
        cells.push((format!("B{}", row), SheetCell::number(revenue[index], CellFormat::Currency)));
        cells.push((format!("C{}", row), SheetCell::number(cost[index], CellFormat::Currency)));
        cells.push((format!("D{}", row), SheetCell::formula(format!("=B{}-C{}", row, row), CellFormat::Currency)));
        cells.push((format!("E{}", row), SheetCell::formula(format!("=(D{}/B{})*100", row, row), CellFormat::Percent)));
    }
    let total_label = if is_tr { "Toplam" } else { "Total" };
    let average_label = if is_tr { "Ortalama" } else { "Average" };
    let peak_label = if is_tr { "En İyi Çeyrek" } else { "Best Quarter" };
    let run_rate_label = if is_tr { "Aylık Hız" } else { "Monthly Run-Rate" };
    cells.push(("A6".to_owned(), SheetCell::text(total_label).bold()));
    cells.push(("B6".to_owned(), SheetCell::formula("=SUM(B2:B5)", CellFormat::Currency).bold()));
    cells.push(("C6".to_owned(), SheetCell::formula("=SUM(C2:C5)", CellFormat::Currency).bold()));
    cells.push(("D6".to_owned(), SheetCell::formula("=SUM(D2:D5)", CellFormat::Currency).bold()));
    cells.push(("E6".to_owned(), SheetCell::formula("=(D6/B6)*100", CellFormat::Percent).bold()));
    cells.push(("A7".to_owned(), SheetCell::text(average_label)));
    cells.push(("B7".to_owned(), SheetCell::formula("=AVG(B2:B5)", CellFormat::Currency)));
    cells.push(("C7".to_owned(), SheetCell::formula("=AVG(C2:C5)", CellFormat::Currency)));
    cells.push(("D7".to_owned(), SheetCell::formula("=AVG(D2:D5)", CellFormat::Currency)));
    cells.push(("E7".to_owned(), SheetCell::formula("=AVG(E2:E5)", CellFormat::Percent)));
    cells.push(("A8".to_owned(), SheetCell::text(peak_label)));
    cells.push(("B8".to_owned(), SheetCell::formula("=MAX(B2:B5)", CellFormat::Currency)));
    cells.push(("C8".to_owned(), SheetCell::formula("=MIN(C2:C5)", CellFormat::Currency)));
    cells.push(("D8".to_owned(), SheetCell::formula("=MAX(D2:D5)", CellFormat::Currency)));
    cells.push(("E8".to_owned(), SheetCell::formula("=MAX(E2:E5)", CellFormat::Percent)));
    cells.push(("A9".to_owned(), SheetCell::text(run_rate_label)));
    cells.push(("B9".to_owned(), SheetCell::formula("=ROUND(B6/12, 0)", CellFormat::Currency)));
    cells.push(("C9".to_owned(), SheetCell::formula("=ROUND(C6/12, 0)", CellFormat::Currency)));
    cells.push(("D9".to_owned(), SheetCell::formula("=ROUND(D6/12, 0)", CellFormat::Currency)));
    cells.push(("E9".to_owned(), SheetCell::formula("=COUNT(B2:B5)", CellFormat::Number)));
    Spreadsheet {
        name: if is_tr { "O Code Q1-Q4 Üretim Lansman Bütçesi".to_owned() } else { "O Code Q1-Q4 Production Launch Budget".to_owned() },
        columns,
        rows: 9,
        cells,
    }
}

/// Default Impress presentation: 5-slide 16:9 O Code Production Launch Deck.
pub fn default_presentation(is_tr: bool) -> Presentation {
    let slide = |title: &str, subtitle: Option<&str>, layout: &str, bullets: &[&str], metrics: &[(&str, &str)], footer: Option<&str>| PresentationSlide {
        title: title.to_owned(),
        subtitle: subtitle.map(str::to_owned),
        layout: layout.to_owned(),
        bullets: bullets.iter().map(|bullet| (*bullet).to_owned()).collect(),
        metrics: metrics.iter().map(|(label, value)| ((*label).to_owned(), (*value).to_owned())).collect(),
        footer: footer.map(str::to_owned),
    };
    if is_tr {
        Presentation {
            title: "O Code Üretim Lansman Sunumu".to_owned(),
            author: "O Code".to_owned(),
            slides: vec![
                slide("O Code", Some("Sıfır Veri Saklama ile Daha Hızlı Geliştirin"), "title", &["Yerel Öncelikli Yapay Zekâ Çalışma Tezgâhı", "Bellek Güvenli Rust Çekirdeği", "Windows ve Linux İçin Tasarlandı"], &[], Some("O Code 1.152.0 · Üretim Lansmanı")),
                slide("Lansman Ölçütleri", Some("Üretim Ölçeği Anlık Görünümü"), "metrics", &["Öntanımlı Sıfır Telemetri", "JSON-RPC 2.0 Üzerinden Yerel Rust Çekirdeği", "Dört Gömülü Stüdyo Çekirdeği"], &[("Veri Saklama", "Sıfır"), ("Rust Çekirdeği", "Bellek Güvenli"), ("Gömülü Çekirdek", "4"), ("Platformlar", "Windows + Linux")], None),
                slide("Yaratıcı ve Ofis Çekirdekleri", Some("Tek Stüdyo, Dört Çalışma Zamanı"), "two-column", &["Godot Oyun Çekirdeği", "Blender 3B Çekirdeği", "Motion Devinim Çekirdeği", "LibreOffice Belge Çekirdeği", "Yazıcı · Hesap Tablosu · Sunum", "Başsız PDF, DOCX, XLSX ve PPTX"], &[], None),
                slide("Lansman Yol Haritası", Some("Belirtimden Küresel Sürüme"), "roadmap", &["1. Çeyrek - Temel Platform ve ZDR Denetimi", "2. Çeyrek - Gömülü Çekirdekler ve Rust Core", "3. Çeyrek - Kurumsal Profiller ve Dil Paketi", "4. Çeyrek - Küresel Lansman ve Open VSX"], &[], None),
                slide("Yayına Hazır", Some("O Code 1.152.0 · Yerel, Gizli, Hızlı"), "closing", &["Yerleşik Öz Türkçe ve İngilizce", "Öntanımlı Sıfır Telemetri"], &[], Some("Teşekkürler · O Code")),
            ],
        }
    } else {
        Presentation {
            title: "O Code Production Launch Deck".to_owned(),
            author: "O Code".to_owned(),
            slides: vec![
                slide("O Code", Some("Ship Faster with Zero Data Retention"), "title", &["Local First AI Workbench", "Memory-Safe Rust Core", "Built for Windows and Linux"], &[], Some("O Code 1.152.0 · Production Launch")),
                slide("Launch Metrics", Some("Production Scale Snapshot"), "metrics", &["Zero Telemetry by Default", "Native Rust Core Over JSON-RPC 2.0", "Four Embedded Studio Cores"], &[("Data Retention", "Zero"), ("Rust Core", "Memory-Safe"), ("Embedded Cores", "4"), ("Platforms", "Windows + Linux")], None),
                slide("Creative & Office Cores", Some("One Studio, Four Runtimes"), "two-column", &["Godot Engine Core", "Blender 3D Core", "Motion Video Core", "LibreOffice Document Core", "Writer · Calc · Impress", "Headless PDF, DOCX, XLSX & PPTX"], &[], None),
                slide("Launch Roadmap", Some("From Spec to Global Release"), "roadmap", &["Q1 - Core Platform & ZDR Audit", "Q2 - Embedded Cores & Rust Core", "Q3 - Enterprise Profiles & Language Pack", "Q4 - Global Launch & Open VSX"], &[], None),
                slide("Ready to Ship", Some("O Code 1.152.0 · Local, Private, Fast"), "closing", &["Built-In Öz Türkçe & English", "Zero Telemetry by Default"], &[], Some("Thank You · O Code")),
            ],
        }
    }
}

fn detect_mode(prompt: &str) -> OfficeMode {
    let lower = prompt.to_lowercase();
    for keyword in ["bütçe", "tablo", "fatura", "gelir", "maliyet", "hesap", "calc", "sheet", "budget", "invoice", "forecast", "revenue", "roi"] {
        if lower.contains(keyword) {
            return OfficeMode::Calc;
        }
    }
    for keyword in ["sunum", "slayt", "lansman", "pitch", "deck", "slide", "impress", "presentation"] {
        if lower.contains(keyword) {
            return OfficeMode::Impress;
        }
    }
    OfficeMode::Writer
}

fn is_turkish_prompt(prompt: &str) -> bool {
    if prompt.chars().any(|ch| matches!(ch, 'ç' | 'ğ' | 'ı' | 'ö' | 'ş' | 'ü' | 'Ç' | 'Ğ' | 'İ' | 'Ö' | 'Ş' | 'Ü')) {
        return true;
    }
    let lower = prompt.to_lowercase();
    for keyword in ["sunum", "slayt", "lansman", "rapor", "tablo", "fatura", "gelir", "maliyet", "hesap", "belge", "taslak"] {
        if lower.contains(keyword) {
            return true;
        }
    }
    lower.split(|ch: char| !ch.is_alphanumeric()).any(|word| matches!(word, "ile" | "ve" | "bir" | "için"))
}

fn slugify(prompt: &str, fallback: &str) -> String {
    let mut ascii = String::new();
    for ch in prompt.chars() {
        let mapped = match ch {
            'ç' | 'Ç' => 'c',
            'ğ' | 'Ğ' => 'g',
            'ı' | 'İ' => 'i',
            'ö' | 'Ö' => 'o',
            'ş' | 'Ş' => 's',
            'ü' | 'Ü' => 'u',
            'â' | 'Â' => 'a',
            'î' => 'i',
            other => other,
        };
        ascii.push(mapped.to_ascii_lowercase());
    }
    let mut slug = String::new();
    let mut last_hyphen = false;
    for ch in ascii.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            last_hyphen = false;
        } else if !last_hyphen && !slug.is_empty() {
            slug.push('-');
            last_hyphen = true;
        }
        if slug.len() >= 40 {
            break;
        }
    }
    let trimmed = slug.trim_matches('-').to_owned();
    if trimmed.is_empty() {
        fallback.to_owned()
    } else {
        trimmed
    }
}

fn title_case_prompt(text: &str, is_tr: bool) -> String {
    let connectors = ["a", "an", "the", "and", "or", "of", "for", "to", "in", "with", "on", "by", "at", "ve", "veya", "ile", "için", "gibi", "kadar", "göre", "de", "da"];
    let acronyms = ["AI", "ZDR", "ROI", "PDF", "DOCX", "XLSX", "PPTX", "ODT", "ODS", "ODP", "ODF", "API", "OSS", "UI", "UX", "KPI", "Q1", "Q2", "Q3", "Q4"];
    let mut out: Vec<String> = Vec::new();
    for (index, word) in text.split_whitespace().enumerate() {
        let lower = word.to_lowercase();
        if index > 0 && connectors.contains(&lower.as_str()) {
            out.push(lower);
            continue;
        }
        let upper = word.to_uppercase();
        if acronyms.contains(&upper.as_str()) {
            out.push(upper);
            continue;
        }
        let mut chars = lower.chars();
        let first = match chars.next() {
            Some('i') if is_tr => 'İ',
            Some(ch) => ch.to_uppercase().next().unwrap_or(ch),
            None => continue,
        };
        let mut cased = String::new();
        cased.push(first);
        cased.push_str(chars.as_str());
        out.push(cased);
    }
    out.join(" ")
}

fn strip_command_prefix(text: &str) -> String {
    let lower = text.trim().to_lowercase();
    let prefixes = [
        "please create ", "please generate ", "please write ", "please prepare ",
        "create an ", "create a ", "create ", "generate an ", "generate a ", "generate ",
        "make an ", "make a ", "make ", "build an ", "build a ", "build ",
        "prepare an ", "prepare a ", "prepare ", "write an ", "write a ", "write ",
        "draft an ", "draft a ", "draft ", "design an ", "design a ", "design ", "plan ",
        "lütfen oluştur ", "oluştur ", "oluşturun ", "hazırla ", "hazırlayın ", "yap ", "yapın ",
        "üret ", "üretin ", "tasarla ", "tasarlayın ", "yaz ", "yazın ",
    ];
    for prefix in prefixes {
        if lower.starts_with(prefix) {
            return text.trim()[prefix.len()..].trim().to_owned();
        }
    }
    text.trim().to_owned()
}

fn extract_title(prompt: &str, fallback: &str, is_tr: bool) -> String {
    let text = prompt.trim();
    if text.is_empty() {
        return fallback.to_owned();
    }
    if let Some(start) = text.find('"') {
        if let Some(relative_end) = text[start + 1..].find('"') {
            let quoted = text[start + 1..start + 1 + relative_end].trim();
            if quoted.len() >= 2 {
                return title_case_prompt(quoted, is_tr);
            }
        }
    }
    let first_line = text.lines().next().unwrap_or(text).trim();
    let cleaned = strip_command_prefix(first_line);
    let cleaned = cleaned.trim_end_matches(|ch| matches!(ch, '.' | '!' | '?')).trim();
    if cleaned.is_empty() {
        return fallback.to_owned();
    }
    let words: Vec<&str> = cleaned.split_whitespace().take(9).collect();
    let mut joined = words.join(" ");
    if joined.len() > 60 {
        joined = joined.chars().take(57).collect::<String>().trim().to_owned();
    }
    let cased = title_case_prompt(&joined, is_tr);
    if cased.is_empty() {
        fallback.to_owned()
    } else {
        cased
    }
}

fn extract_numbers(prompt: &str) -> Vec<f64> {
    let mut numbers: Vec<f64> = Vec::new();
    let chars: Vec<char> = prompt.chars().collect();
    let mut index = 0usize;
    while index < chars.len() && numbers.len() < 8 {
        if chars[index].is_ascii_digit() {
            let start = index;
            while index < chars.len() && (chars[index].is_ascii_digit() || chars[index] == ',' || chars[index] == '.') {
                index += 1;
            }
            let raw: String = chars[start..index].iter().filter(|ch| **ch != ',').collect();
            if let Ok(parsed) = raw.parse::<f64>() {
                if parsed.is_finite() && !numbers.iter().any(|existing| (existing - parsed).abs() < 1e-9) {
                    numbers.push(parsed);
                }
            }
        } else {
            index += 1;
        }
    }
    numbers
}

fn extract_clauses(prompt: &str, is_tr: bool) -> Vec<String> {
    let mut clauses: Vec<String> = Vec::new();
    for raw in prompt.split(|ch| matches!(ch, '\n' | '\r' | ';' | ',')) {
        let trimmed = strip_command_prefix(raw.trim());
        let trimmed = trimmed.replace(char::is_whitespace, " ");
        let normalized = trimmed.split_whitespace().collect::<Vec<&str>>().join(" ");
        let normalized = normalized.trim().trim_end_matches('.').trim();
        if normalized.len() < 2 || normalized.len() > 120 {
            continue;
        }
        let cased = title_case_prompt(normalized, is_tr);
        if !cased.is_empty() && !clauses.contains(&cased) {
            clauses.push(cased);
        }
        if clauses.len() >= 8 {
            break;
        }
    }
    clauses
}

fn prompt_metrics(numbers: &[f64], is_tr: bool) -> Vec<(String, String)> {
    if !numbers.is_empty() {
        return numbers
            .iter()
            .take(4)
            .enumerate()
            .map(|(index, number)| {
                let label = if is_tr { format!("Ölçüt {}", index + 1) } else { format!("Metric {}", index + 1) };
                (label, format_number(*number, 2, true))
            })
            .collect();
    }
    if is_tr {
        vec![
            ("Sahip".to_owned(), "O Code".to_owned()),
            ("Veri Saklama".to_owned(), "Sıfır".to_owned()),
            ("Çalışma Zamanı".to_owned(), "Yerel".to_owned()),
        ]
    } else {
        vec![
            ("Owner".to_owned(), "O Code".to_owned()),
            ("Data Retention".to_owned(), "Zero".to_owned()),
            ("Runtime".to_owned(), "Local".to_owned()),
        ]
    }
}

fn build_writer_bundle(prompt: &str, is_tr: bool, mode: OfficeMode) -> LibreOfficeGeneration {
    let fallback_title = if is_tr { "O Code Belge Taslağı" } else { "O Code Office Document" };
    let title = extract_title(prompt, fallback_title, is_tr);
    let slug = slugify(prompt, "ocode-document");
    let numbers = extract_numbers(prompt);
    let clauses = extract_clauses(prompt, is_tr);
    let metrics = prompt_metrics(&numbers, is_tr);
    let highlights: Vec<String> = if !clauses.is_empty() {
        clauses.iter().take(6).cloned().collect()
    } else if is_tr {
        vec!["Yerel öncelikli belge işleme".to_owned(), "Sıfır veri saklama".to_owned(), "OpenDocument uyumlu çıktı".to_owned()]
    } else {
        vec!["Local-first document processing".to_owned(), "Zero Data Retention by default".to_owned(), "OpenDocument compatible output".to_owned()]
    };
    let plan: Vec<String> = if is_tr {
        vec![
            format!("{} için kapsamı, sahipleri ve başarı ölçütlerini tanımlayın", title),
            "Taslağı OpenDocument biçiminde düzenleyin ve yerel olarak doğrulayın".to_owned(),
            "Başsız LibreOffice ile PDF ve DOCX çıktılarını üretin".to_owned(),
        ]
    } else {
        vec![
            format!("Define scope, owners, and success criteria for {}", title),
            "Edit the OpenDocument draft and review every section locally".to_owned(),
            "Export PDF and DOCX deliverables with headless LibreOffice Core".to_owned(),
        ]
    };
    let metrics_paragraph = if !numbers.is_empty() {
        let list = numbers.iter().take(6).map(|number| format_number(*number, 2, true)).collect::<Vec<String>>().join(", ");
        if is_tr {
            format!("İstemden çıkarılan sayısal değerler: {}.", list)
        } else {
            format!("Numeric targets extracted from the prompt: {}.", list)
        }
    } else if is_tr {
        "Bu belge için sayısal hedefler eklendiğinde özet ölçüt kartları otomatik güncellenir.".to_owned()
    } else {
        "Summary metric cards update automatically when numeric targets are added to this document.".to_owned()
    };
    let document = WriterDocument {
        title: title.clone(),
        subtitle: if is_tr { "O Code LibreOffice Belge Çekirdeği ile Yerel Olarak Oluşturuldu".to_owned() } else { "Generated Locally with O Code LibreOffice Document Core".to_owned() },
        author: "O Code".to_owned(),
        date: "2026-12-26".to_owned(),
        metrics,
        sections: vec![
            WriterSection {
                heading: if is_tr { "Genel Bakış".to_owned() } else { "Overview".to_owned() },
                paragraphs: vec![
                    if is_tr {
                        format!("{} belgesi, Sıfır Veri Saklama ile yerel istemden türetilen amacı, kapsamı ve teslim planını özetler.", title)
                    } else {
                        format!("The {} document outlines the objective, scope, and delivery plan derived from the local prompt with Zero Data Retention.", title)
                    },
                    metrics_paragraph,
                ],
                bullets: vec![],
                callout: Some(if is_tr { "Aşağıdaki her bölüm bu cihazda belirlenimci olarak üretildi; hiçbir istem verisi makineden ayrılmaz.".to_owned() } else { "Every section below was generated deterministically on this device; no prompt data leaves the machine.".to_owned() }),
            },
            WriterSection {
                heading: if is_tr { "Temel Noktalar".to_owned() } else { "Key Highlights".to_owned() },
                paragraphs: vec![if is_tr { "Aşağıdaki maddeler istemden çıkarılan ana gereksinimleri özetler.".to_owned() } else { "The following items summarize the primary requirements captured from the prompt.".to_owned() }],
                bullets: highlights,
                callout: None,
            },
            WriterSection {
                heading: if is_tr { "Eylem Planı".to_owned() } else { "Action Plan".to_owned() },
                paragraphs: vec![],
                bullets: plan,
                callout: None,
            },
            WriterSection {
                heading: if is_tr { "Sonraki Adımlar".to_owned() } else { "Next Steps".to_owned() },
                paragraphs: vec![if is_tr {
                    format!("{} belgesini çalışma alanına yazın, ardından başsız LibreOffice ile PDF veya DOCX olarak dönüştürün.", title)
                } else {
                    format!("Write the {} document to the workspace, then convert it to PDF or DOCX with headless LibreOffice Core.", title)
                }],
                bullets: vec![],
                callout: Some(if is_tr { "Tüm işlemler yereldir ve Sıfır Veri Saklama altında çalışır.".to_owned() } else { "All processing stays local under strict Zero Data Retention.".to_owned() }),
            },
        ],
    };
    let fodt = serialize_fodt(&document);
    let markdown = serialize_writer_markdown(&document);
    let primary = format!("{}.fodt", slug);
    let files = vec![(primary.clone(), fodt), (format!("{}.md", slug), markdown)];
    let summary = if is_tr {
        format!("\"{}\" Yazıcı belgesi oluşturuldu ({} kütük: .fodt + .md)", title, files.len())
    } else {
        format!("Generated Writer document \"{}\" ({} files: .fodt + .md)", title, files.len())
    };
    LibreOfficeGeneration {
        mode,
        slug,
        title,
        summary,
        primary_file: primary,
        files,
        evaluation: None,
    }
}

fn build_calc_bundle(prompt: &str, is_tr: bool, mode: OfficeMode) -> LibreOfficeGeneration {
    let fallback_title = if is_tr { "O Code Bütçe Tablosu" } else { "O Code Budget Sheet" };
    let title = extract_title(prompt, fallback_title, is_tr);
    let slug = slugify(prompt, "ocode-spreadsheet");
    let numbers = extract_numbers(prompt);
    let amounts: Vec<f64> = numbers.iter().copied().filter(|number| *number >= 100.0).collect();
    let base_revenue = amounts.first().copied().unwrap_or(120000.0);
    let base_cost = match amounts.get(1) {
        Some(cost) if *cost < base_revenue => *cost,
        _ => (base_revenue * 0.45).round(),
    };
    let lower = prompt.to_lowercase();
    let mut quarters: Vec<String> = Vec::new();
    for q in 1..=4 {
        if lower.contains(&format!("q{}", q)) {
            quarters.push(format!("Q{}", q));
        }
    }
    let period_labels: Vec<String> = if quarters.len() >= 2 { quarters.into_iter().take(4).collect() } else { vec!["Q1".to_owned(), "Q2".to_owned(), "Q3".to_owned(), "Q4".to_owned()] };
    let revenue_factors = [1.0, 1.25, 1.6, 2.05];
    let cost_rates = [0.45, 0.42, 0.4, 0.38];
    let use_amounts = amounts.len() >= 4;
    let revenue_values: Vec<f64> = (0..period_labels.len())
        .map(|index| if use_amounts { amounts[index] } else { (base_revenue * revenue_factors[index]).round() })
        .collect();
    let cost_values: Vec<f64> = (0..period_labels.len())
        .map(|index| {
            if amounts.len() >= 2 && index == 0 {
                return base_cost;
            }
            if use_amounts && amounts.len() >= 6 {
                return amounts[4 + index];
            }
            (revenue_values[index] * cost_rates[index]).round()
        })
        .collect();
    let columns: Vec<String> = if is_tr {
        ["Çeyrek", "Gelir", "Maliyet", "Brüt Kâr", "Marj %"].iter().map(|item| (*item).to_owned()).collect()
    } else {
        ["Quarter", "Revenue", "Cost", "Gross Profit", "Margin %"].iter().map(|item| (*item).to_owned()).collect()
    };
    let mut cells: Vec<(String, SheetCell)> = Vec::new();
    for index in 0..period_labels.len() {
        let row = index + 2;
        let label = if is_tr {
            format!("{}. Çeyrek", period_labels[index].trim_start_matches('Q'))
        } else {
            period_labels[index].clone()
        };
        cells.push((format!("A{}", row), SheetCell::text(label)));
        cells.push((format!("B{}", row), SheetCell::number(revenue_values[index], CellFormat::Currency)));
        cells.push((format!("C{}", row), SheetCell::number(cost_values[index], CellFormat::Currency)));
        cells.push((format!("D{}", row), SheetCell::formula(format!("=B{}-C{}", row, row), CellFormat::Currency)));
        cells.push((format!("E{}", row), SheetCell::formula(format!("=(D{}/B{})*100", row, row), CellFormat::Percent)));
    }
    let last_period = period_labels.len() + 1;
    let total_row = last_period + 1;
    let average_row = total_row + 1;
    let peak_row = average_row + 1;
    let run_rate_row = peak_row + 1;
    cells.push((format!("A{}", total_row), SheetCell::text(if is_tr { "Toplam" } else { "Total" }).bold()));
    cells.push((format!("B{}", total_row), SheetCell::formula(format!("=SUM(B2:B{})", last_period), CellFormat::Currency).bold()));
    cells.push((format!("C{}", total_row), SheetCell::formula(format!("=SUM(C2:C{})", last_period), CellFormat::Currency).bold()));
    cells.push((format!("D{}", total_row), SheetCell::formula(format!("=SUM(D2:D{})", last_period), CellFormat::Currency).bold()));
    cells.push((format!("E{}", total_row), SheetCell::formula(format!("=(D{}/B{})*100", total_row, total_row), CellFormat::Percent).bold()));
    cells.push((format!("A{}", average_row), SheetCell::text(if is_tr { "Ortalama" } else { "Average" })));
    cells.push((format!("B{}", average_row), SheetCell::formula(format!("=AVG(B2:B{})", last_period), CellFormat::Currency)));
    cells.push((format!("C{}", average_row), SheetCell::formula(format!("=AVG(C2:C{})", last_period), CellFormat::Currency)));
    cells.push((format!("D{}", average_row), SheetCell::formula(format!("=AVG(D2:D{})", last_period), CellFormat::Currency)));
    cells.push((format!("E{}", average_row), SheetCell::formula(format!("=AVG(E2:E{})", last_period), CellFormat::Percent)));
    cells.push((format!("A{}", peak_row), SheetCell::text(if is_tr { "En İyi Çeyrek" } else { "Best Quarter" })));
    cells.push((format!("B{}", peak_row), SheetCell::formula(format!("=MAX(B2:B{})", last_period), CellFormat::Currency)));
    cells.push((format!("C{}", peak_row), SheetCell::formula(format!("=MIN(C2:C{})", last_period), CellFormat::Currency)));
    cells.push((format!("D{}", peak_row), SheetCell::formula(format!("=MAX(D2:D{})", last_period), CellFormat::Currency)));
    cells.push((format!("E{}", peak_row), SheetCell::formula(format!("=MAX(E2:E{})", last_period), CellFormat::Percent)));
    cells.push((format!("A{}", run_rate_row), SheetCell::text(if is_tr { "Aylık Hız" } else { "Monthly Run-Rate" })));
    cells.push((format!("B{}", run_rate_row), SheetCell::formula(format!("=ROUND(B{}/12, 0)", total_row), CellFormat::Currency)));
    cells.push((format!("C{}", run_rate_row), SheetCell::formula(format!("=ROUND(C{}/12, 0)", total_row), CellFormat::Currency)));
    cells.push((format!("D{}", run_rate_row), SheetCell::formula(format!("=ROUND(D{}/12, 0)", total_row), CellFormat::Currency)));
    cells.push((format!("E{}", run_rate_row), SheetCell::formula(format!("=COUNT(B2:B{})", last_period), CellFormat::Number)));
    let spreadsheet = Spreadsheet { name: title.clone(), columns, rows: run_rate_row, cells };
    let evaluation = evaluate_spreadsheet(&spreadsheet);
    let fodt = serialize_fods(&spreadsheet);
    let csv = serialize_csv(&spreadsheet);
    let primary = format!("{}.fods", slug);
    let files = vec![(primary.clone(), fodt), (format!("{}.csv", slug), csv)];
    let summary = if is_tr {
        format!("\"{}\" Hesap tablosu oluşturuldu ({} canlı formül, {} kütük: .fods + .csv)", title, evaluation.formula_count, files.len())
    } else {
        format!("Generated Calc spreadsheet \"{}\" ({} live formulas, {} files: .fods + .csv)", title, evaluation.formula_count, files.len())
    };
    LibreOfficeGeneration {
        mode,
        slug,
        title,
        summary,
        primary_file: primary,
        files,
        evaluation: Some(evaluation),
    }
}

fn build_impress_bundle(prompt: &str, is_tr: bool, mode: OfficeMode) -> LibreOfficeGeneration {
    let fallback_title = if is_tr { "O Code Sunum Taslağı" } else { "O Code Presentation Deck" };
    let title = extract_title(prompt, fallback_title, is_tr);
    let slug = slugify(prompt, "ocode-presentation");
    let numbers = extract_numbers(prompt);
    let clauses = extract_clauses(prompt, is_tr);
    let metrics = prompt_metrics(&numbers, is_tr);
    let footer = |index: usize| format!("{} · {} / 5", title, index + 1);
    let title_bullets: Vec<String> = if !clauses.is_empty() {
        clauses.iter().take(3).cloned().collect()
    } else if is_tr {
        vec!["Yerel Öncelikli Yapay Zekâ Çalışma Tezgâhı".to_owned(), "Bellek Güvenli Rust Çekirdeği".to_owned(), "Sıfır Veri Saklama".to_owned()]
    } else {
        vec!["Local First AI Workbench".to_owned(), "Memory-Safe Rust Core".to_owned(), "Zero Data Retention".to_owned()]
    };
    let scope_bullets: Vec<String> = if clauses.len() >= 2 {
        clauses.iter().take(6).cloned().collect()
    } else if is_tr {
        vec![
            "Godot Oyun Çekirdeği".to_owned(), "Blender 3B Çekirdeği".to_owned(), "Motion Devinim Çekirdeği".to_owned(),
            "LibreOffice Belge Çekirdeği".to_owned(), "Yazıcı · Hesap Tablosu · Sunum".to_owned(), "Başsız PDF, DOCX, XLSX ve PPTX".to_owned(),
        ]
    } else {
        vec![
            "Godot Engine Core".to_owned(), "Blender 3D Core".to_owned(), "Motion Video Core".to_owned(),
            "LibreOffice Document Core".to_owned(), "Writer · Calc · Impress".to_owned(), "Headless PDF, DOCX, XLSX & PPTX".to_owned(),
        ]
    };
    let roadmap_bullets: Vec<String> = if clauses.len() >= 4 {
        clauses.iter().take(4).cloned().collect()
    } else if is_tr {
        vec![
            "Kapsam ve Sahipleri Belirleyin".to_owned(), "Yerel Taslağı Oluşturun ve Doğrulayın".to_owned(),
            "Kalite Denetimi ve ZDR Doğrulaması Yapın".to_owned(), "Lansmanı Yayınlayın ve Ölçün".to_owned(),
        ]
    } else {
        vec![
            "Define Scope & Owners".to_owned(), "Build and Validate Local Draft".to_owned(),
            "Run Quality and ZDR Audit".to_owned(), "Ship Launch and Measure Impact".to_owned(),
        ]
    };
    let slide = |title: &str, subtitle: Option<&str>, layout: &str, bullets: Vec<String>, metrics: Vec<(String, String)>, footer: Option<String>| PresentationSlide {
        title: title.to_owned(),
        subtitle: subtitle.map(str::to_owned),
        layout: layout.to_owned(),
        bullets,
        metrics,
        footer,
    };
    let deck = Presentation {
        title: title.clone(),
        author: "O Code".to_owned(),
        slides: vec![
            slide(&title, Some(if is_tr { "O Code LibreOffice Belge Çekirdeği ile Oluşturuldu" } else { "Generated with O Code LibreOffice Document Core" }), "title", title_bullets, vec![], Some(footer(0))),
            slide(if is_tr { "Temel Ölçütler" } else { "Key Metrics" }, Some(if is_tr { "Sayısal Görünüm" } else { "Quantitative Snapshot" }), "metrics", vec![], metrics, Some(footer(1))),
            slide(if is_tr { "Kapsam ve Öne Çıkanlar" } else { "Scope & Highlights" }, Some(if is_tr { "İstem Çözümlemesi" } else { "Prompt Breakdown" }), "two-column", scope_bullets, vec![], Some(footer(2))),
            slide(if is_tr { "Uygulama Yol Haritası" } else { "Implementation Roadmap" }, Some(if is_tr { "Plandan Lansmana" } else { "From Plan to Launch" }), "roadmap", roadmap_bullets, vec![], Some(footer(3))),
            slide(if is_tr { "Teşekkürler" } else { "Thank You" }, Some(&title), "closing", if is_tr {
                vec!["Öntanımlı Sıfır Veri Saklama".to_owned(), "Yerel Öncelikli Yapay Zekâ Çalışma Tezgâhı".to_owned()]
            } else {
                vec!["Zero Data Retention by Default".to_owned(), "Local First AI Workbench".to_owned()]
            }, vec![], Some(footer(4))),
        ],
    };
    let fodp = serialize_fodp(&deck);
    let primary = format!("{}.fodp", slug);
    let files = vec![(primary.clone(), fodp)];
    let summary = if is_tr {
        format!("\"{}\" Sunumu oluşturuldu ({} slayt, 16:9, .fodp)", title, deck.slides.len())
    } else {
        format!("Generated Impress presentation \"{}\" ({} slides, 16:9, .fodp)", title, deck.slides.len())
    };
    LibreOfficeGeneration {
        mode,
        slug,
        title,
        summary,
        primary_file: primary,
        files,
        evaluation: None,
    }
}

/// Generated LibreOffice office bundle returned by the Rust Core Engine.
#[derive(Debug, Clone)]
pub struct LibreOfficeGeneration {
    pub mode: OfficeMode,
    pub slug: String,
    pub title: String,
    pub summary: String,
    pub primary_file: String,
    pub files: Vec<(String, String)>,
    pub evaluation: Option<SpreadsheetEvaluation>,
}

impl LibreOfficeGeneration {
    pub fn file(&self, name: &str) -> Option<&str> {
        self.files.iter().find(|(key, _)| key == name).map(|(_, content)| content.as_str())
    }

    pub fn to_json(&self) -> JsonValue {
        let mut entries: Vec<(&str, JsonValue)> = vec![
            ("engine", JsonValue::str("libreoffice")),
            ("mode", JsonValue::str(self.mode.as_str())),
            ("slug", JsonValue::str(self.slug.clone())),
            ("title", JsonValue::str(self.title.clone())),
            ("summary", JsonValue::str(self.summary.clone())),
            ("primaryFile", JsonValue::str(self.primary_file.clone())),
            (
                "files",
                JsonValue::object(self.files.iter().map(|(name, content)| (name.clone(), JsonValue::str(content.clone())))),
            ),
            ("fileCount", JsonValue::int(self.files.len() as i64)),
        ];
        if let Some(evaluation) = &self.evaluation {
            entries.push(("formulaCount", JsonValue::int(evaluation.formula_count as i64)));
            entries.push(("errorCount", JsonValue::int(evaluation.error_count as i64)));
            entries.push((
                "evaluated",
                JsonValue::object(evaluation.evaluated.iter().map(|(reference, cell)| (reference.clone(), cell.to_json()))),
            ));
        }
        JsonValue::object(entries)
    }
}

/// Deterministically generates a Writer, Calc or Impress office bundle from a
/// bilingual (English + Turkish) prompt. Auto-detects the mode when omitted.
pub fn generate_libreoffice(prompt: &str, mode: Option<OfficeMode>) -> LibreOfficeGeneration {
    let text = prompt.trim();
    let resolved_mode = mode.unwrap_or_else(|| detect_mode(text));
    let is_tr = is_turkish_prompt(text);
    match resolved_mode {
        OfficeMode::Calc => build_calc_bundle(text, is_tr, resolved_mode),
        OfficeMode::Impress => build_impress_bundle(text, is_tr, resolved_mode),
        OfficeMode::Writer => build_writer_bundle(text, is_tr, resolved_mode),
    }
}

//#endregion

