// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Sentence and non-prose technical string detection.

use crate::is_word_alnum;

pub(crate) fn is_sentence(text: &str) -> bool {
    if text.is_empty() {
        return false;
    }
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return false;
    }
    if trimmed.contains('\n') || trimmed.contains('\r') {
        return true;
    }
    if has_internal_sentence_break(trimmed) {
        return true;
    }
    let last = trimmed.chars().next_back().unwrap_or(' ');
    if matches!(last, '.' | '?' | '!') && !trimmed.ends_with("...") && !trimmed.ends_with('…') {
        return true;
    }
    if (trimmed.ends_with("...") || trimmed.ends_with('…')) && starts_with_gerund_space(trimmed) {
        return true;
    }

    let word_count = count_words_for_sentence(trimmed);
    if word_count >= 9 {
        return true;
    }
    if word_count >= 6 && (trimmed.contains(", ") || trimmed.contains("; ")) {
        return true;
    }

    const SENTENCE_STARTERS: [&str; 35] = [
        "Controls ",
        "Specifies ",
        "Enables ",
        "Disables ",
        "Determines ",
        "Configures ",
        "Defines ",
        "Whether ",
        "When ",
        "If ",
        "You ",
        "This ",
        "Allows ",
        "Requires ",
        "Automatically ",
        "Please ",
        "Unable to ",
        "Failed to ",
        "Could not ",
        "Cannot ",
        "Are you ",
        "Do you ",
        "Would you ",
        "Make sure ",
        "Click to ",
        "Select to ",
        "Press ",
        "Note:",
        "Sets ",
        "Provides ",
        "Indicates ",
        "Represents ",
        "Used to ",
        "By default",
        "There ",
    ];
    for starter in SENTENCE_STARTERS {
        if trimmed.starts_with(starter) {
            return true;
        }
    }
    if trimmed
        .as_bytes()
        .get(..5)
        .map_or(false, |prefix| prefix.eq_ignore_ascii_case(b"note:"))
    {
        return true;
    }
    false
}

fn has_internal_sentence_break(trimmed: &str) -> bool {
    let chars: Vec<char> = trimmed.chars().collect();
    for (index, &ch) in chars.iter().enumerate() {
        if !matches!(ch, '.' | '!' | '?') {
            continue;
        }
        let mut next = index + 1;
        let mut whitespace = 0;
        while next < chars.len() && chars[next].is_whitespace() {
            next += 1;
            whitespace += 1;
        }
        if whitespace > 0 && next < chars.len() && chars[next].is_alphabetic() {
            if !is_abbreviation_period(&chars, index) {
                return true;
            }
        }
    }
    false
}

fn is_abbreviation_period(chars: &[char], period_index: usize) -> bool {
    let start = period_index.saturating_sub(4);
    let window: Vec<char> = chars[start..=period_index]
        .iter()
        .map(|ch| ch.to_ascii_lowercase())
        .collect();
    let text: String = window.iter().collect();
    if text.ends_with("etc.") {
        return true;
    }
    for pattern in ["e.g.", "i.e.", "vs."] {
        if text.ends_with(pattern) {
            let pattern_len = pattern.chars().count();
            if text.chars().count() == pattern_len {
                return true;
            }
            let preceding_index = text.chars().count() - pattern_len - 1;
            let prev = text.chars().nth(preceding_index).unwrap_or(' ');
            if !(prev.is_ascii_alphanumeric() || prev == '_') {
                return true;
            }
        }
    }
    false
}

fn starts_with_gerund_space(text: &str) -> bool {
    let mut prefix = String::new();
    let mut saw_space = false;
    for ch in text.chars() {
        if ch.is_whitespace() {
            saw_space = true;
            break;
        }
        if ch.is_ascii_alphabetic() {
            prefix.push(ch);
        } else {
            return false;
        }
    }
    saw_space && prefix.len() >= 4 && prefix.ends_with("ing")
}

fn count_words_for_sentence(text: &str) -> usize {
    let chars: Vec<char> = text.chars().collect();
    let mut cleaned = String::with_capacity(text.len());
    let mut i = 0usize;
    while i < chars.len() {
        let ch = chars[i];
        if ch == '`' {
            if let Some(end) = find_char(&chars, i + 1, '`') {
                cleaned.push(' ');
                i = end + 1;
                continue;
            }
        }
        if ch == '[' {
            if let Some(close_bracket) = find_char(&chars, i + 1, ']') {
                if chars.get(close_bracket + 1) == Some(&'(') {
                    if let Some(close_paren) = find_char(&chars, close_bracket + 2, ')') {
                        for &label_ch in &chars[i + 1..close_bracket] {
                            cleaned.push(label_ch);
                        }
                        i = close_paren + 1;
                        continue;
                    }
                }
            }
        }
        if ch.is_ascii_alphabetic() {
            let prev_is_scheme_char = i > 0
                && (chars[i - 1].is_ascii_alphanumeric()
                    || matches!(chars[i - 1], '+' | '.' | '-'));
            if !prev_is_scheme_char {
                let mut j = i + 1;
                while j < chars.len()
                    && (chars[j].is_ascii_alphanumeric() || matches!(chars[j], '+' | '.' | '-'))
                {
                    j += 1;
                }
                if j + 2 < chars.len()
                    && chars[j] == ':'
                    && chars[j + 1] == '/'
                    && chars[j + 2] == '/'
                {
                    let mut k = j + 3;
                    while k < chars.len() && !chars[k].is_whitespace() && !matches!(chars[k], ')' | ']') {
                        k += 1;
                    }
                    cleaned.push(' ');
                    i = k;
                    continue;
                }
                if chars.get(j) == Some(&':') {
                    let scheme: String = chars[i..j].iter().collect();
                    if scheme.eq_ignore_ascii_case("command") || scheme.eq_ignore_ascii_case("mailto") {
                        let mut k = j + 1;
                        while k < chars.len()
                            && !chars[k].is_whitespace()
                            && !matches!(chars[k], ')' | ']')
                        {
                            k += 1;
                        }
                        if k > j + 1 {
                            cleaned.push(' ');
                            i = k;
                            continue;
                        }
                    }
                }
            }
        }
        if ch == '{' {
            if let Some(end) = match_placeholder_len(&chars, i) {
                cleaned.push(' ');
                i = end;
                continue;
            }
        }
        if ch == '%' {
            if let Some(end) = match_printf_len(&chars, i) {
                cleaned.push(' ');
                i = end;
                continue;
            }
        }
        if ch == '$' {
            if let Some(end) = match_codicon_len(&chars, i) {
                cleaned.push(' ');
                i = end;
                continue;
            }
        }
        cleaned.push(ch);
        i += 1;
    }
    count_alpha_num_words(&cleaned)
}

fn find_char(chars: &[char], start: usize, target: char) -> Option<usize> {
    let mut index = start;
    while index < chars.len() {
        if chars[index] == target {
            return Some(index);
        }
        index += 1;
    }
    None
}

fn count_alpha_num_words(text: &str) -> usize {
    let chars: Vec<char> = text.chars().collect();
    let mut count = 0usize;
    let mut i = 0usize;
    while i < chars.len() {
        if !is_word_alnum(chars[i]) {
            i += 1;
            continue;
        }
        count += 1;
        while i < chars.len() {
            if is_word_alnum(chars[i]) {
                i += 1;
            } else if matches!(chars[i], '\'' | '’')
                && chars.get(i + 1).map_or(false, |&next| is_word_alnum(next))
            {
                i += 1;
            } else {
                break;
            }
        }
    }
    count
}

pub(crate) fn match_placeholder_len(chars: &[char], start: usize) -> Option<usize> {
    if chars.get(start) != Some(&'{') {
        return None;
    }
    let mut i = start + 1;
    let digits_start = i;
    while i < chars.len() && chars[i].is_ascii_digit() {
        i += 1;
    }
    if i > digits_start {
        if chars.get(i) == Some(&'}') {
            return Some(i + 1);
        }
        if chars.get(i) == Some(&':') {
            let mut j = i + 1;
            while j < chars.len() && chars[j] != '}' {
                j += 1;
            }
            if j > i + 1 && chars.get(j) == Some(&'}') {
                return Some(j + 1);
            }
        }
        return None;
    }
    if chars.get(i).map_or(false, |&ch| ch.is_ascii_alphabetic() || ch == '_') {
        i += 1;
        while i < chars.len()
            && (chars[i].is_ascii_alphanumeric() || matches!(chars[i], '_' | ':' | '.' | '-'))
        {
            i += 1;
        }
        if chars.get(i) == Some(&'}') {
            return Some(i + 1);
        }
    }
    None
}

pub(crate) fn match_printf_len(chars: &[char], start: usize) -> Option<usize> {
    if chars.get(start) != Some(&'%') {
        return None;
    }
    let mut i = start + 1;
    if chars.get(i) == Some(&'%') {
        return Some(i + 1);
    }
    let digits_start = i;
    while i < chars.len() && chars[i].is_ascii_digit() {
        i += 1;
    }
    if i > digits_start {
        if chars.get(i) == Some(&'$') {
            i += 1;
        } else {
            i = digits_start;
        }
    }
    if matches!(chars.get(i), Some('s') | Some('d')) {
        Some(i + 1)
    } else {
        None
    }
}

pub(crate) fn match_codicon_len(chars: &[char], start: usize) -> Option<usize> {
    if chars.get(start) != Some(&'$') || chars.get(start + 1) != Some(&'(') {
        return None;
    }
    let mut i = start + 2;
    let body_start = i;
    while i < chars.len() && (chars[i].is_ascii_alphanumeric() || matches!(chars[i], '_' | '-')) {
        i += 1;
    }
    if i > body_start && chars.get(i) == Some(&')') {
        Some(i + 1)
    } else {
        None
    }
}

// ---------------------------------------------------------------------------
// Non-prose technical string detection
// ---------------------------------------------------------------------------

pub(crate) fn is_non_prose_technical_string(text: &str) -> bool {
    let t = text.trim();
    if t.is_empty() {
        return true;
    }
    if !t.chars().any(|ch| ch.is_alphanumeric()) {
        return true;
    }
    if is_number_or_version(t) {
        return true;
    }
    if is_hex_color(t) {
        return true;
    }
    if is_url_or_scheme(t) {
        return true;
    }
    if is_email_or_handle(t) {
        return true;
    }
    if is_path_like(t) {
        return true;
    }
    if t.contains('*')
        && !t.chars().any(char::is_whitespace)
        && (t.contains('/') || t.contains('.'))
    {
        return true;
    }
    if is_pure_shortcut(t) {
        return true;
    }
    if is_dot_file(t)
        || is_dot_ident(t)
        || is_snake_case(t)
        || is_upper_snake_case(t)
        || is_camel_case(t)
        || is_pascal_case(t)
    {
        return true;
    }
    if is_placeholder_or_codicon_only(t) {
        return true;
    }
    if is_code_or_json_snippet(t) {
        return true;
    }
    false
}

fn scan_ascii_digits(chars: &[char], mut index: usize) -> usize {
    while index < chars.len() && chars[index].is_ascii_digit() {
        index += 1;
    }
    index
}

fn scan_version_tail(chars: &[char], mut index: usize) -> bool {
    if index < chars.len() && (chars[index] == '-' || chars[index] == '+') {
        index += 1;
        if index >= chars.len() {
            return false;
        }
        while index < chars.len() {
            let ch = chars[index];
            if !(ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-')) {
                return false;
            }
            index += 1;
        }
        true
    } else {
        index == chars.len()
    }
}

fn is_number_or_version(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    if chars.is_empty() {
        return false;
    }
    if chars.iter().all(|ch| ch.is_ascii_digit()) {
        return true;
    }
    // Thousands grouping: 1,000 / 12,345,678
    {
        let first_end = scan_ascii_digits(&chars, 0);
        if (1..=3).contains(&first_end) && chars.get(first_end) == Some(&',') {
            let mut i = first_end;
            let mut ok = true;
            while i < chars.len() {
                if chars[i] != ',' {
                    ok = false;
                    break;
                }
                i += 1;
                let group_start = i;
                i = scan_ascii_digits(&chars, i);
                if i - group_start != 3 {
                    ok = false;
                    break;
                }
            }
            if ok {
                return true;
            }
        }
    }
    let mut i = 0;
    let has_v = matches!(chars.get(i), Some('v') | Some('V'));
    if has_v {
        i += 1;
        if !chars.get(i).map_or(false, |ch| ch.is_ascii_digit()) {
            return false;
        }
    }
    let digits_start = i;
    i = scan_ascii_digits(&chars, i);
    if i == digits_start {
        return false;
    }
    if chars.get(i) == Some(&'.') {
        while i < chars.len() && chars[i] == '.' {
            i += 1;
            let group_start = i;
            i = scan_ascii_digits(&chars, i);
            if i == group_start {
                return false;
            }
        }
        scan_version_tail(&chars, i)
    } else if has_v {
        scan_version_tail(&chars, i)
    } else {
        false
    }
}

fn is_hex_color(text: &str) -> bool {
    let Some(rest) = text.strip_prefix('#') else {
        return false;
    };
    if !matches!(rest.len(), 3 | 4 | 6 | 8) {
        return false;
    }
    rest.chars().all(|ch| ch.is_ascii_hexdigit())
}

fn is_url_or_scheme(text: &str) -> bool {
    if text
        .chars()
        .any(char::is_whitespace)
    {
        return false;
    }
    if let Some((scheme, rest)) = text.split_once("://") {
        let mut scheme_chars = scheme.chars();
        let Some(first) = scheme_chars.next() else {
            return false;
        };
        if !first.is_ascii_alphabetic() {
            return false;
        }
        if !scheme_chars.all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '+' | '.' | '-')) {
            return false;
        }
        return !rest.is_empty();
    }
    if text.len() > 7 && text.as_bytes()[..7].eq_ignore_ascii_case(b"mailto:") {
        return true;
    }
    false
}

fn is_email_or_handle(text: &str) -> bool {
    if text.starts_with('@') {
        let chars: Vec<char> = text.chars().collect();
        if chars.len() < 2 {
            return false;
        }
        if !(chars[1].is_ascii_alphanumeric() || matches!(chars[1], '_' | '$' | '-')) {
            return false;
        }
        return chars[2..]
            .iter()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '$' | '.' | '-'));
    }
    if text.chars().any(char::is_whitespace) {
        return false;
    }
    let parts: Vec<&str> = text.split('@').collect();
    if parts.len() != 2 || parts[0].is_empty() || parts[1].is_empty() {
        return false;
    }
    let domain = parts[1];
    if let Some((host, tld)) = domain.rsplit_once('.') {
        !host.is_empty() && !tld.is_empty()
    } else {
        false
    }
}

fn is_path_like(text: &str) -> bool {
    let bytes = text.as_bytes();
    if bytes.first() == Some(&b'/') || bytes.first() == Some(&b'\\') && bytes.get(1) == Some(&b'\\') {
        return true;
    }
    if text.starts_with("./")
        || text.starts_with(".\\")
        || text.starts_with("../")
        || text.starts_with("..\\")
        || text.starts_with("~/")
        || text.starts_with("~\\")
    {
        return true;
    }
    if bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
    {
        return true;
    }
    // Relative path with an extension: foo/bar/baz.ts
    let allowed = |ch: char| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-');
    if !text.chars().all(|ch| allowed(ch) || ch == '/') || !text.contains('/') {
        return false;
    }
    let parts: Vec<&str> = text.split('/').collect();
    if parts.len() < 2 || parts.iter().any(|part| part.is_empty()) {
        return false;
    }
    let last = parts[parts.len() - 1];
    match last.rsplit_once('.') {
        Some((stem, ext)) => {
            !stem.is_empty()
                && !ext.is_empty()
                && ext.chars().all(|ch| ch.is_ascii_alphanumeric())
        }
        None => false,
    }
}

fn match_shortcut_at(text: &str, pos: usize) -> Option<usize> {
    const MODIFIERS: [&str; 12] = [
        "CmdOrCtrl", "Command", "Control", "Option", "Shift", "Super", "Meta", "Ctrl", "Cmd", "Alt",
        "Mod", "Win",
    ];
    let mut i = pos;
    let mut count = 0;
    loop {
        let mut matched = false;
        for modifier in MODIFIERS {
            if text[i..].starts_with(modifier) && text.as_bytes().get(i + modifier.len()) == Some(&b'+') {
                i += modifier.len() + 1;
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
    let first = text[i..].chars().next()?;
    if first.is_ascii_alphanumeric() {
        while i < text.len() && text.as_bytes()[i].is_ascii_alphanumeric() {
            i += 1;
        }
        Some(i)
    } else if !first.is_whitespace() {
        Some(i + first.len_utf8())
    } else {
        None
    }
}

fn is_pure_shortcut(text: &str) -> bool {
    let mut i = 0;
    let mut any = false;
    while i < text.len() {
        let Some(end) = match_shortcut_at(text, i) else {
            return false;
        };
        any = true;
        i = end;
        if i == text.len() {
            return true;
        }
        let ws_start = i;
        while let Some(ch) = text[i..].chars().next() {
            if ch.is_whitespace() {
                i += ch.len_utf8();
            } else {
                break;
            }
        }
        if i == ws_start {
            return false;
        }
    }
    any
}

fn is_dot_file(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    chars.len() >= 2
        && chars[0] == '.'
        && chars[1].is_ascii_alphabetic()
        && chars[2..]
            .iter()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-'))
}

fn is_dot_ident(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    let is_start = |ch: char| ch.is_ascii_alphabetic() || ch == '_' || ch == '$';
    let is_rest = |ch: char| ch.is_ascii_alphanumeric() || ch == '_' || ch == '$';
    let mut i = 0;
    let mut segments = 0;
    loop {
        if i >= chars.len() || !is_start(chars[i]) {
            return false;
        }
        i += 1;
        while i < chars.len() && is_rest(chars[i]) {
            i += 1;
        }
        segments += 1;
        if i == chars.len() {
            break;
        }
        if chars[i] == '.' {
            i += 1;
        } else {
            return false;
        }
    }
    segments >= 2
}

fn is_snake_case(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    if !chars.first().map_or(false, |ch| ch.is_ascii_lowercase()) {
        return false;
    }
    let mut i = 1;
    let mut underscores = 0;
    while i < chars.len() {
        if chars[i].is_ascii_lowercase() || chars[i].is_ascii_digit() {
            i += 1;
        } else if chars[i] == '_' {
            underscores += 1;
            i += 1;
            if !chars.get(i).map_or(false, |ch| ch.is_ascii_lowercase() || ch.is_ascii_digit()) {
                return false;
            }
            i += 1;
        } else {
            return false;
        }
    }
    underscores > 0
}

fn is_upper_snake_case(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    if !chars.first().map_or(false, |ch| ch.is_ascii_uppercase()) {
        return false;
    }
    let mut i = 1;
    let mut underscores = 0;
    while i < chars.len() {
        if chars[i].is_ascii_uppercase() || chars[i].is_ascii_digit() {
            i += 1;
        } else if chars[i] == '_' {
            underscores += 1;
            i += 1;
            if !chars.get(i).map_or(false, |ch| ch.is_ascii_uppercase() || ch.is_ascii_digit()) {
                return false;
            }
            i += 1;
        } else {
            return false;
        }
    }
    underscores > 0
}

fn is_camel_case(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    if !chars.first().map_or(false, |ch| ch.is_ascii_lowercase()) {
        return false;
    }
    let mut i = 1;
    let mut upper_groups = 0;
    while i < chars.len() {
        if chars[i].is_ascii_lowercase() {
            i += 1;
        } else if chars[i].is_ascii_uppercase() {
            upper_groups += 1;
            i += 1;
            while i < chars.len() && chars[i].is_ascii_alphanumeric() {
                i += 1;
            }
        } else {
            return false;
        }
    }
    upper_groups > 0
}

fn is_pascal_case(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() < 3 || !chars[0].is_ascii_uppercase() || !chars[1].is_ascii_lowercase() {
        return false;
    }
    let mut i = 1;
    while i < chars.len() && chars[i].is_ascii_lowercase() {
        i += 1;
    }
    let mut upper_groups = 0;
    while i < chars.len() {
        if chars[i].is_ascii_uppercase() {
            upper_groups += 1;
            i += 1;
            while i < chars.len() && chars[i].is_ascii_alphanumeric() {
                i += 1;
            }
        } else {
            return false;
        }
    }
    upper_groups > 0
}

fn is_placeholder_or_codicon_only(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    let mut saw_token = false;
    while i < chars.len() {
        if chars[i].is_whitespace() {
            i += 1;
            continue;
        }
        if let Some(end) = match_placeholder_len(&chars, i) {
            saw_token = true;
            i = end;
            continue;
        }
        if let Some(end) = match_printf_len(&chars, i) {
            saw_token = true;
            i = end;
            continue;
        }
        if let Some(end) = match_codicon_len(&chars, i) {
            saw_token = true;
            i = end;
            continue;
        }
        return false;
    }
    saw_token
}

fn contains_json_key(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '"' {
            let mut j = i + 1;
            while j < chars.len() && chars[j] != '"' && chars[j] != '\n' {
                j += 1;
            }
            if j < chars.len() && chars[j] == '"' {
                let mut k = j + 1;
                while k < chars.len() && chars[k].is_whitespace() {
                    k += 1;
                }
                if chars.get(k) == Some(&':') {
                    return true;
                }
                i = j + 1;
                continue;
            }
            return false;
        }
        i += 1;
    }
    false
}

fn contains_code_keyword(text: &str) -> bool {
    const KEYWORDS: [&str; 12] = [
        "const", "let", "var", "return", "import", "export", "class", "interface", "enum", "async",
        "await", "function",
    ];
    let bytes = text.as_bytes();
    for keyword in KEYWORDS {
        let mut start = 0;
        while let Some(relative) = text[start..].find(keyword) {
            let index = start + relative;
            let before_ok = index == 0 || {
                let prev = bytes[index - 1];
                !(prev.is_ascii_alphanumeric() || prev == b'_')
            };
            let after_kw = index + keyword.len();
            if before_ok && after_kw < bytes.len() {
                let next = bytes[after_kw];
                if !(next.is_ascii_alphanumeric() || next == b'_') && next.is_ascii_whitespace() {
                    let mut j = after_kw;
                    while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                        j += 1;
                    }
                    if j < bytes.len()
                        && (bytes[j].is_ascii_alphabetic() || bytes[j] == b'_' || bytes[j] == b'$')
                    {
                        return true;
                    }
                }
            }
            start = index + 1;
            if start >= text.len() {
                break;
            }
        }
    }
    false
}

fn is_html_tag(text: &str) -> bool {
    let bytes = text.as_bytes();
    if bytes.first() != Some(&b'<') || bytes.last() != Some(&b'>') {
        return false;
    }
    let mut i = 1;
    if bytes.get(i) == Some(&b'/') {
        i += 1;
    }
    if !bytes.get(i).map_or(false, |byte| byte.is_ascii_alphabetic()) {
        return false;
    }
    text[i..text.len() - 1].bytes().all(|byte| byte != b'>')
}

fn is_regex_literal(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    if chars.first() != Some(&'/') {
        return false;
    }
    let mut i = 1;
    let mut body_len = 0;
    while i < chars.len() {
        if chars[i] == '/' {
            break;
        }
        if chars[i] == '\n' {
            return false;
        }
        if chars[i] == '\\' {
            if i + 1 >= chars.len() {
                return false;
            }
            i += 2;
            body_len += 1;
        } else {
            i += 1;
            body_len += 1;
        }
    }
    if body_len == 0 || i >= chars.len() || chars[i] != '/' {
        return false;
    }
    i += 1;
    chars[i..]
        .iter()
        .all(|flag| matches!(flag, 'g' | 'i' | 'm' | 's' | 'u' | 'v' | 'y'))
}

fn is_simple_call(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    let is_start = |ch: char| ch.is_ascii_alphabetic() || ch == '_' || ch == '$';
    let is_rest = |ch: char| ch.is_ascii_alphanumeric() || ch == '_' || ch == '$';
    let mut i = 0;
    if !chars.get(i).map_or(false, |&ch| is_start(ch)) {
        return false;
    }
    i += 1;
    while i < chars.len() && is_rest(chars[i]) {
        i += 1;
    }
    if chars.get(i) != Some(&'(') {
        return false;
    }
    i += 1;
    while i < chars.len() && chars[i] != ')' {
        i += 1;
    }
    if chars.get(i) != Some(&')') {
        return false;
    }
    i += 1;
    if i == chars.len() {
        return true;
    }
    if chars[i] != '.' {
        return false;
    }
    i += 1;
    if !chars.get(i).map_or(false, |&ch| is_start(ch)) {
        return false;
    }
    i += 1;
    while i < chars.len() && is_rest(chars[i]) {
        i += 1;
    }
    i == chars.len()
}

fn is_key_value_snippet(text: &str) -> bool {
    let Some(eq) = text.find('=') else {
        return false;
    };
    let key = &text[..eq];
    let value = &text[eq + 1..];
    if key.is_empty() || value.is_empty() || value.chars().any(char::is_whitespace) {
        return false;
    }
    let mut chars = key.chars();
    let first = chars.next().unwrap_or(' ');
    if !(first.is_ascii_alphabetic() || first == '_') {
        return false;
    }
    chars.all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '.' | '-'))
}

fn is_code_or_json_snippet(text: &str) -> bool {
    if text.starts_with('{') && text.ends_with('}') && text.len() >= 2 {
        let inner = &text[1..text.len() - 1];
        if contains_json_key(inner) {
            return true;
        }
    }
    if text.starts_with('[') && text.ends_with(']') && text.len() >= 2 {
        let inner = &text[1..text.len() - 1];
        if inner.contains('"')
            || inner.contains('\'')
            || inner.contains('[')
            || inner.chars().any(|ch| ch.is_ascii_digit())
            || ["true", "false", "null"].iter().any(|keyword| inner.contains(keyword))
        {
            return true;
        }
    }
    if text.contains("=>") {
        return true;
    }
    if contains_code_keyword(text) {
        return true;
    }
    if is_html_tag(text) {
        return true;
    }
    if is_regex_literal(text) {
        return true;
    }
    if is_simple_call(text) {
        return true;
    }
    if is_key_value_snippet(text) {
        return true;
    }
    false
}
