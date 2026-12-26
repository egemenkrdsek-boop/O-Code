// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Single-word Title Case transformation with canonical terms, mnemonics,
//! possessives, contractions and authentic Turkish orthography.

use crate::terms::{is_lowercase_word, lookup_canonical};
use crate::{is_digit, is_letter, lowercase_plain, lowercase_with, push_lower_char, push_upper_char};

pub(crate) fn apply_word_case(word: &str, capitalize_first: bool, turkish: bool) -> String {
    let mut out = String::with_capacity(word.len() + 4);
    let mut seen_first_letter = false;
    for ch in word.chars() {
        if ch == '&' {
            out.push('&');
            continue;
        }
        if !seen_first_letter && is_letter(ch) {
            seen_first_letter = true;
            if capitalize_first {
                push_upper_char(ch, turkish, &mut out);
            } else {
                push_lower_char(ch, turkish, &mut out);
            }
        } else {
            push_lower_char(ch, turkish, &mut out);
        }
    }
    out
}

pub(crate) fn apply_all_lower(word: &str, turkish: bool) -> String {
    let mut out = String::with_capacity(word.len());
    for ch in word.chars() {
        if ch == '&' {
            out.push('&');
        } else {
            push_lower_char(ch, turkish, &mut out);
        }
    }
    out
}

pub(crate) fn is_mixed_case_intentional(word: &str) -> bool {
    let letters: Vec<char> = word
        .chars()
        .filter(|&ch| ch != '&' && is_letter(ch))
        .collect();
    if letters.is_empty() {
        return false;
    }
    let has_upper = letters.iter().any(|ch| ch.is_uppercase());
    let has_lower = letters.iter().any(|ch| ch.is_lowercase());
    if !has_upper || !has_lower {
        return false;
    }
    let mut first_upper_index: Option<usize> = None;
    for (index, ch) in letters.iter().enumerate() {
        if ch.is_uppercase() {
            if first_upper_index.is_none() {
                first_upper_index = Some(index);
            } else if index > 0 {
                return true;
            }
        }
    }
    matches!(first_upper_index, Some(index) if index > 0)
}

pub(crate) fn strip_possessive(word: &str) -> Option<(&str, &str)> {
    let mut chars = word.chars().rev();
    let last = chars.next()?;
    if last != 's' && last != 'S' {
        return None;
    }
    let apostrophe = chars.next()?;
    if apostrophe != '\'' && apostrophe != '’' {
        return None;
    }
    let base_len = word.len() - last.len_utf8() - apostrophe.len_utf8();
    if base_len == 0 {
        return None;
    }
    Some((&word[..base_len], &word[base_len..]))
}

fn lowercase_possessive_suffix(suffix: &str) -> String {
    suffix
        .chars()
        .map(|ch| if ch.is_ascii_uppercase() { ch.to_ascii_lowercase() } else { ch })
        .collect()
}

pub(crate) fn case_single_word(
    raw: &str,
    is_first_word: bool,
    is_last_word: bool,
    force_cap_after_punct: bool,
    turkish: bool,
    preserve_all_caps: bool,
) -> String {
    // Separate leading mnemonic prefix (& / &&).
    let (prefix, rest) = if let Some(stripped) = raw.strip_prefix("&&") {
        if !stripped.is_empty() {
            ("&&", stripped)
        } else {
            ("", raw)
        }
    } else if let Some(stripped) = raw.strip_prefix('&') {
        if !stripped.is_empty() {
            ("&", stripped)
        } else {
            ("", raw)
        }
    } else {
        ("", raw)
    };
    if rest.is_empty() {
        return raw.to_owned();
    }

    // Possessive suffix + canonical term (GitHub's, JSON's, API's).
    let possessive = strip_possessive(rest);
    let lookup_part = possessive.map_or(rest, |(base, _)| base);
    let lookup_lower = lowercase_plain(lookup_part);
    if let Some(canonical) = lookup_canonical(&lookup_lower) {
        if let Some((_, suffix)) = possessive {
            return format!(
                "{}{}{}",
                prefix,
                canonical,
                lowercase_possessive_suffix(suffix)
            );
        }
        return format!("{}{}", prefix, canonical);
    }

    // Hyphenated compounds: case every segment independently.
    if lookup_part.contains('-') {
        let segments: Vec<&str> = lookup_part.split('-').collect();
        let cased_segments: Vec<String> = segments
            .iter()
            .map(|segment| {
                if segment.is_empty() {
                    return String::new();
                }
                let segment_lower = lowercase_plain(segment);
                if let Some(canonical) = lookup_canonical(&segment_lower) {
                    return canonical.to_owned();
                }
                if is_mixed_case_intentional(segment) {
                    return (*segment).to_owned();
                }
                if segment
                    .chars()
                    .next()
                    .map_or(false, |ch| is_digit(ch))
                {
                    return (*segment).to_owned();
                }
                apply_word_case(segment, true, turkish)
            })
            .collect();
        let joined = cased_segments.join("-");
        if let Some((_, suffix)) = possessive {
            return format!("{}{}{}", prefix, joined, lowercase_possessive_suffix(suffix));
        }
        return format!("{}{}", prefix, joined);
    }

    // Words starting with a digit keep their original casing (1st, 3d, 50px)
    // unless matched by a canonical term.
    if rest.chars().next().map_or(false, |ch| is_digit(ch)) {
        let direct_lower = lowercase_plain(rest);
        if let Some(canonical) = lookup_canonical(&direct_lower) {
            return format!("{}{}", prefix, canonical);
        }
        return raw.to_owned();
    }

    // Preserve intentional internal camelCase / acronym plurals.
    if is_mixed_case_intentional(rest) {
        return raw.to_owned();
    }

    // Contractions: capitalize the first letter and lowercase the rest,
    // never capitalizing after an apostrophe.
    if rest.contains('\'') || rest.contains('’') {
        return format!("{}{}", prefix, apply_word_case(rest, true, turkish));
    }

    let lower = lowercase_with(rest, turkish);
    if is_lowercase_word(&lower) {
        if is_first_word || is_last_word || force_cap_after_punct {
            return format!("{}{}", prefix, apply_word_case(rest, true, turkish));
        }
        return format!("{}{}", prefix, apply_all_lower(rest, turkish));
    }

    // Preserve intentional ALL_CAPS acronyms/initialisms in mixed-case titles
    // while normalizing shouted ALL_CAPS input.
    let letters: Vec<char> = rest.chars().filter(|&ch| is_letter(ch)).collect();
    if preserve_all_caps && !letters.is_empty() && letters.iter().all(|ch| ch.is_uppercase()) {
        return raw.to_owned();
    }

    format!("{}{}", prefix, apply_word_case(rest, true, turkish))
}
