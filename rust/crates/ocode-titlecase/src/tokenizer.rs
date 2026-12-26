// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Zero-dependency tokenizer that preserves technical tokens, placeholders,
//! codicons, paths, URLs, keyboard shortcuts and identifiers verbatim.

use crate::detect::{match_codicon_len, match_placeholder_len, match_printf_len};
use crate::is_word_alnum;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TokenType {
    Word,
    Placeholder,
    Codicon,
    Markup,
    Tech,
    Punct,
    Space,
}

#[derive(Debug, Clone)]
pub(crate) struct Token {
    pub(crate) kind: TokenType,
    pub(crate) raw: String,
}

fn push_token(tokens: &mut Vec<Token>, kind: TokenType, chars: &[char], start: usize, end: usize) {
    tokens.push(Token {
        kind,
        raw: chars[start..end].iter().collect(),
    });
}

pub(crate) fn tokenize(text: &str) -> Vec<Token> {
    let chars: Vec<char> = text.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0usize;
    while i < chars.len() {
        let ch = chars[i];
        if ch.is_whitespace() {
            let start = i;
            while i < chars.len() && chars[i].is_whitespace() {
                i += 1;
            }
            push_token(&mut tokens, TokenType::Space, &chars, start, i);
            continue;
        }
        if ch == '`' {
            if let Some(end) = match_code_fence(&chars, i).or_else(|| match_code_span(&chars, i)) {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if ch == '<' {
            if let Some(end) = match_html_tag(&chars, i) {
                push_token(&mut tokens, TokenType::Markup, &chars, i, end);
                i = end;
                continue;
            }
        }
        if ch == '{' {
            if let Some(end) = match_placeholder_len(&chars, i) {
                push_token(&mut tokens, TokenType::Placeholder, &chars, i, end);
                i = end;
                continue;
            }
        }
        if ch == '%' {
            if let Some(end) = match_printf_len(&chars, i) {
                push_token(&mut tokens, TokenType::Placeholder, &chars, i, end);
                i = end;
                continue;
            }
        }
        if ch == '$' {
            if let Some(end) = match_codicon_len(&chars, i) {
                push_token(&mut tokens, TokenType::Codicon, &chars, i, end);
                i = end;
                continue;
            }
            if let Some(end) = match_template_interp(&chars, i) {
                push_token(&mut tokens, TokenType::Placeholder, &chars, i, end);
                i = end;
                continue;
            }
        }
        let boundary = is_path_boundary(&chars, i);
        if boundary && ch.is_ascii_alphabetic() {
            if let Some(end) = match_url_scheme(&chars, i).or_else(|| match_known_scheme(&chars, i)) {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if boundary {
            if let Some(end) = match_win_path(&chars, i)
                .or_else(|| match_unc_path(&chars, i))
                .or_else(|| match_rel_path(&chars, i))
            {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if ch == '/' && boundary {
            if let Some(end) = match_unix_path(&chars, i) {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if ch == '.' && boundary {
            if let Some(end) = match_dot_file(&chars, i) {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if ch == '@' && boundary {
            if let Some(end) = match_at_handle(&chars, i) {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if ch == '&' {
            if let Some(end) = match_html_entity(&chars, i) {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if boundary && is_email_start_char(ch) {
            if let Some(end) = match_email(&chars, i) {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if boundary && (ch.is_ascii_alphabetic() || ch == '_' || ch == '$') {
            if let Some(end) = match_underscore_ident(&chars, i) {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if boundary && is_file_path_start_char(ch) {
            if let Some(end) = match_file_path_ext(&chars, i)
                .or_else(|| match_multi_path(&chars, i))
                .or_else(|| match_glob(&chars, i))
            {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if boundary && ch == '-' {
            if let Some(end) = match_flag(&chars, i) {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if boundary {
            if let Some(end) = match_shortcut(&chars, i) {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if boundary && is_dot_ident_start_char(ch) {
            if let Some(end) = match_dot_ident(&chars, i) {
                push_token(&mut tokens, TokenType::Tech, &chars, i, end);
                i = end;
                continue;
            }
        }
        if let Some(end) = match_word(&chars, i) {
            push_token(&mut tokens, TokenType::Word, &chars, i, end);
            i = end;
            continue;
        }
        push_token(&mut tokens, TokenType::Punct, &chars, i, i + 1);
        i += 1;
    }
    tokens
}

fn is_path_delim(ch: char) -> bool {
    ch.is_whitespace() || matches!(ch, ')' | ']' | '"' | '\'' | '<' | '>')
}

fn scan_path_delim(chars: &[char], mut i: usize) -> usize {
    while i < chars.len() && !is_path_delim(chars[i]) {
        i += 1;
    }
    i
}

fn is_path_boundary(chars: &[char], i: usize) -> bool {
    if i == 0 {
        return true;
    }
    let prev = chars[i - 1];
    prev.is_whitespace()
        || matches!(prev, '(' | '[' | '{' | '"' | '\'' | '`' | '=' | ',' | ';' | ':')
}

fn starts_with_literal(chars: &[char], start: usize, literal: &str) -> bool {
    let mut i = start;
    for expected in literal.chars() {
        if chars.get(i) != Some(&expected) {
            return false;
        }
        i += 1;
    }
    true
}

fn match_code_fence(chars: &[char], i: usize) -> Option<usize> {
    if !starts_with_literal(chars, i, "```") {
        return None;
    }
    let mut j = i + 3;
    while j + 2 < chars.len() {
        if chars[j] == '`' && chars[j + 1] == '`' && chars[j + 2] == '`' {
            return Some(j + 3);
        }
        j += 1;
    }
    None
}

fn match_code_span(chars: &[char], i: usize) -> Option<usize> {
    if chars.get(i) != Some(&'`') {
        return None;
    }
    let mut j = i + 1;
    while j < chars.len() && chars[j] != '`' && chars[j] != '\n' {
        j += 1;
    }
    if chars.get(j) == Some(&'`') {
        Some(j + 1)
    } else {
        None
    }
}

fn match_html_tag(chars: &[char], i: usize) -> Option<usize> {
    if chars.get(i) != Some(&'<') {
        return None;
    }
    let mut j = i + 1;
    if chars.get(j) == Some(&'/') {
        j += 1;
    }
    if !chars.get(j).map_or(false, |ch| ch.is_ascii_alphabetic()) {
        return None;
    }
    j += 1;
    while j < chars.len() && chars[j] != '>' {
        j += 1;
    }
    if chars.get(j) == Some(&'>') {
        Some(j + 1)
    } else {
        None
    }
}

fn match_template_interp(chars: &[char], i: usize) -> Option<usize> {
    if chars.get(i) != Some(&'$') || chars.get(i + 1) != Some(&'{') {
        return None;
    }
    let mut j = i + 2;
    while j < chars.len() && chars[j] != '}' {
        j += 1;
    }
    if j > i + 2 && chars.get(j) == Some(&'}') {
        Some(j + 1)
    } else {
        None
    }
}

fn match_url_scheme(chars: &[char], i: usize) -> Option<usize> {
    if !chars.get(i).map_or(false, |ch| ch.is_ascii_alphabetic()) {
        return None;
    }
    let mut j = i + 1;
    while j < chars.len() && (chars[j].is_ascii_alphanumeric() || matches!(chars[j], '+' | '.' | '-')) {
        j += 1;
    }
    if chars.get(j) == Some(&':')
        && chars.get(j + 1) == Some(&'/')
        && chars.get(j + 2) == Some(&'/')
    {
        Some(scan_path_delim(chars, j + 3))
    } else {
        None
    }
}

fn match_known_scheme(chars: &[char], i: usize) -> Option<usize> {
    for scheme in ["mailto", "command", "untitled", "output", "git", "data"] {
        if starts_with_literal(chars, i, scheme) {
            let colon = i + scheme.chars().count();
            if chars.get(colon) == Some(&':') {
                let end = scan_path_delim(chars, colon + 1);
                if end > colon + 1 {
                    return Some(end);
                }
            }
        }
    }
    if starts_with_literal(chars, i, "vscode") {
        let mut j = i + 6;
        if chars.get(j) == Some(&'-') {
            let mut k = j + 1;
            while k < chars.len() && (chars[k].is_ascii_lowercase() || chars[k] == '-') {
                k += 1;
            }
            if k > j + 1 {
                j = k;
            }
        }
        if chars.get(j) == Some(&':') {
            let end = scan_path_delim(chars, j + 1);
            if end > j + 1 {
                return Some(end);
            }
        }
    }
    None
}

fn match_win_path(chars: &[char], i: usize) -> Option<usize> {
    if chars.get(i).map_or(false, |ch| ch.is_ascii_alphabetic())
        && chars.get(i + 1) == Some(&':')
        && matches!(chars.get(i + 2), Some('/') | Some('\\'))
    {
        Some(scan_path_delim(chars, i + 3))
    } else {
        None
    }
}

fn match_unc_path(chars: &[char], i: usize) -> Option<usize> {
    if chars.get(i) == Some(&'\\') && chars.get(i + 1) == Some(&'\\') {
        let end = scan_path_delim(chars, i + 2);
        if end > i + 2 {
            return Some(end);
        }
    }
    None
}

fn match_rel_path(chars: &[char], i: usize) -> Option<usize> {
    let rest_after = match chars.get(i) {
        Some('.') => {
            if matches!(chars.get(i + 1), Some('/') | Some('\\')) {
                Some(i + 2)
            } else if chars.get(i + 1) == Some(&'.') && matches!(chars.get(i + 2), Some('/') | Some('\\')) {
                Some(i + 3)
            } else {
                None
            }
        }
        Some('~') if matches!(chars.get(i + 1), Some('/') | Some('\\')) => Some(i + 2),
        _ => None,
    }?;
    Some(scan_path_delim(chars, rest_after))
}

fn is_unix_path_segment_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '~' | '@' | '-')
}

fn match_unix_path(chars: &[char], i: usize) -> Option<usize> {
    if chars.get(i) != Some(&'/') {
        return None;
    }
    let mut j = i + 1;
    let mut end = None;
    loop {
        let seg_start = j;
        while j < chars.len() && is_unix_path_segment_char(chars[j]) {
            j += 1;
        }
        if j == seg_start {
            break;
        }
        end = Some(j);
        if chars.get(j) == Some(&'/') && chars.get(j + 1).map_or(false, |&ch| is_unix_path_segment_char(ch)) {
            j += 1;
        } else {
            break;
        }
    }
    end
}

fn match_dot_file(chars: &[char], i: usize) -> Option<usize> {
    if chars.get(i) != Some(&'.') || !chars.get(i + 1).map_or(false, |ch| ch.is_ascii_alphabetic()) {
        return None;
    }
    let mut j = i + 2;
    while j < chars.len() && (chars[j].is_ascii_alphanumeric() || matches!(chars[j], '_' | '-')) {
        j += 1;
    }
    Some(j)
}

fn match_at_handle(chars: &[char], i: usize) -> Option<usize> {
    if chars.get(i) != Some(&'@') {
        return None;
    }
    let next = *chars.get(i + 1)?;
    if !(next.is_ascii_alphanumeric() || matches!(next, '_' | '$' | '-')) {
        return None;
    }
    let mut j = i + 2;
    while j < chars.len() && (chars[j].is_ascii_alphanumeric() || matches!(chars[j], '_' | '$' | '.' | '-')) {
        j += 1;
    }
    Some(j)
}

fn match_html_entity(chars: &[char], i: usize) -> Option<usize> {
    if chars.get(i) != Some(&'&') {
        return None;
    }
    let mut j = i + 1;
    match chars.get(j) {
        Some('#') => {
            j += 1;
            if matches!(chars.get(j), Some('x') | Some('X')) {
                j += 1;
                let start = j;
                while j < chars.len() && chars[j].is_ascii_hexdigit() {
                    j += 1;
                }
                if j == start {
                    return None;
                }
            } else {
                let start = j;
                while j < chars.len() && chars[j].is_ascii_digit() {
                    j += 1;
                }
                if j == start {
                    return None;
                }
            }
        }
        Some(ch) if ch.is_ascii_alphabetic() => {
            j += 1;
            while j < chars.len() && chars[j].is_ascii_alphanumeric() {
                j += 1;
            }
        }
        _ => return None,
    }
    if chars.get(j) == Some(&';') {
        Some(j + 1)
    } else {
        None
    }
}

fn is_email_local_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '%' | '+' | '-')
}

fn is_email_start_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '%' | '+' | '-')
}

fn match_email(chars: &[char], i: usize) -> Option<usize> {
    let mut local_end = i;
    while local_end < chars.len() && is_email_local_char(chars[local_end]) {
        local_end += 1;
    }
    if local_end == i || chars.get(local_end) != Some(&'@') {
        return None;
    }
    let domain_start = local_end + 1;
    let mut k = domain_start;
    while k < chars.len() && (chars[k].is_ascii_alphanumeric() || chars[k] == '.' || chars[k] == '-') {
        k += 1;
    }
    let mut best: Option<usize> = None;
    let mut idx = domain_start;
    while idx < k {
        if chars[idx] == '.' {
            let mut run_end = idx + 1;
            while run_end < k && chars[run_end].is_ascii_alphabetic() {
                run_end += 1;
            }
            if run_end - (idx + 1) >= 2 && idx > domain_start {
                best = Some(run_end);
            }
            idx = run_end.max(idx + 1);
        } else {
            idx += 1;
        }
    }
    best
}

fn match_underscore_ident(chars: &[char], i: usize) -> Option<usize> {
    let first = *chars.get(i)?;
    if !(first.is_ascii_alphabetic() || first == '_' || first == '$') {
        return None;
    }
    let mut j = i + 1;
    while j < chars.len() && (chars[j].is_ascii_alphanumeric() || matches!(chars[j], '_' | '$')) {
        j += 1;
    }
    let has_inner_underscore = ((i + 1)..j).any(|idx| chars[idx] == '_' && idx + 1 < j);
    if has_inner_underscore {
        Some(j)
    } else {
        None
    }
}

fn is_file_path_start_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '_' | '.' | '~' | '@' | '-')
}

fn match_file_path_ext(chars: &[char], i: usize) -> Option<usize> {
    let allowed = |ch: char| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '~' | '@' | '-');
    let mut j = i;
    while j < chars.len() && (allowed(chars[j]) || chars[j] == '/') {
        j += 1;
    }
    let mut end = j;
    while end > i && chars[end - 1] == '/' {
        end -= 1;
    }
    let last_slash = (i..end).rev().find(|&idx| chars[idx] == '/')?;
    if last_slash == i {
        return None;
    }
    let prefix = &chars[i..last_slash];
    if prefix.split(|&ch| ch == '/').any(|part| part.is_empty()) {
        return None;
    }
    let tail_start = last_slash + 1;
    let tail = &chars[tail_start..end];
    for dot_index in (1..tail.len()).rev() {
        if tail[dot_index] == '.' {
            let mut alnum_end = dot_index + 1;
            while alnum_end < tail.len() && tail[alnum_end].is_ascii_alphanumeric() {
                alnum_end += 1;
            }
            if alnum_end > dot_index + 1 {
                return Some(tail_start + alnum_end);
            }
        }
    }
    None
}

fn match_multi_path(chars: &[char], i: usize) -> Option<usize> {
    let allowed = |ch: char| ch.is_ascii_lowercase() || ch.is_ascii_digit() || matches!(ch, '_' | '.' | '@' | '-');
    let mut j = i;
    while j < chars.len() && (allowed(chars[j]) || chars[j] == '/') {
        j += 1;
    }
    let mut end = j;
    while end > i && chars[end - 1] == '/' {
        end -= 1;
    }
    let candidate = &chars[i..end];
    let parts: Vec<&[char]> = candidate.split(|&ch| ch == '/').collect();
    if parts.len() >= 3 && parts.iter().all(|part| !part.is_empty()) {
        Some(end)
    } else {
        None
    }
}

fn match_glob(chars: &[char], i: usize) -> Option<usize> {
    let mut j = i;
    while j < chars.len() {
        let ch = chars[j];
        if ch.is_whitespace() || matches!(ch, ')' | ']' | '"' | '\'' | '<' | '>' | '}' | ',' | ';') {
            break;
        }
        j += 1;
    }
    let candidate = &chars[i..j];
    let has_star = candidate.contains(&'*');
    let has_sep = candidate.contains(&'/') || candidate.contains(&'.');
    if has_star && has_sep {
        Some(j)
    } else {
        None
    }
}

fn match_flag(chars: &[char], i: usize) -> Option<usize> {
    if chars.get(i) != Some(&'-') || chars.get(i + 1) != Some(&'-') {
        return None;
    }
    if !chars.get(i + 2).map_or(false, |ch| ch.is_ascii_alphanumeric()) {
        return None;
    }
    let mut j = i + 3;
    while j < chars.len() && (chars[j].is_ascii_alphanumeric() || chars[j] == '-') {
        j += 1;
    }
    Some(j)
}

fn match_shortcut(chars: &[char], i: usize) -> Option<usize> {
    const MODIFIERS: [&str; 12] = [
        "CmdOrCtrl", "Command", "Control", "Option", "Shift", "Super", "Meta", "Ctrl", "Cmd", "Alt",
        "Mod", "Win",
    ];
    let mut j = i;
    let mut count = 0;
    loop {
        let mut matched = false;
        for modifier in MODIFIERS {
            if starts_with_literal(chars, j, modifier)
                && chars.get(j + modifier.chars().count()) == Some(&'+')
            {
                j += modifier.chars().count() + 1;
                count += 1;
                matched = true;
                break;
            }
        }
        if !matched {
            break;
        }
    }
    if count == 0 {
        return None;
    }
    let first = *chars.get(j)?;
    if first.is_ascii_alphanumeric() {
        while j < chars.len() && chars[j].is_ascii_alphanumeric() {
            j += 1;
        }
        Some(j)
    } else if !first.is_whitespace() {
        Some(j + 1)
    } else {
        None
    }
}

fn is_dot_ident_start_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '_' | '$' | '@' | '-')
}

fn is_dot_ident_part_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '_' | '$' | '@' | '-')
}

fn match_dot_ident(chars: &[char], i: usize) -> Option<usize> {
    let mut j = i;
    let mut segments = 0;
    while j < chars.len() && is_dot_ident_part_char(chars[j]) {
        j += 1;
    }
    if j == i {
        return None;
    }
    segments += 1;
    loop {
        if chars.get(j) != Some(&'.') {
            break;
        }
        if !chars.get(j + 1).map_or(false, |&ch| is_dot_ident_part_char(ch)) {
            break;
        }
        j += 1;
        while j < chars.len() && is_dot_ident_part_char(chars[j]) {
            j += 1;
        }
        segments += 1;
    }
    if segments >= 2 {
        Some(j)
    } else {
        None
    }
}

fn match_word(chars: &[char], i: usize) -> Option<usize> {
    let mut j = i;
    if chars.get(j) == Some(&'&') {
        if chars.get(j + 1) == Some(&'&') && chars.get(j + 2).map_or(false, |&ch| is_word_alnum(ch)) {
            j += 2;
        } else if chars.get(j + 1).map_or(false, |&ch| is_word_alnum(ch)) {
            j += 1;
        } else {
            return None;
        }
    }
    if !chars.get(j).map_or(false, |&ch| is_word_alnum(ch)) {
        return None;
    }
    while j < chars.len() && is_word_alnum(chars[j]) {
        j += 1;
    }
    loop {
        let sep_len = if chars.get(j).map_or(false, |&ch| ch == '\'' || ch == '’') {
            1
        } else if chars.get(j) == Some(&'&') && chars.get(j + 1) == Some(&'&') {
            2
        } else if chars.get(j) == Some(&'-') {
            1
        } else {
            0
        };
        if sep_len == 0 {
            break;
        }
        let next = j + sep_len;
        if chars.get(next).map_or(false, |&ch| is_word_alnum(ch)) {
            j = next;
            while j < chars.len() && is_word_alnum(chars[j]) {
                j += 1;
            }
        } else {
            break;
        }
    }
    Some(j)
}
