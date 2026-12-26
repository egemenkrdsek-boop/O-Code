#![forbid(unsafe_code)]
// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! High-speed native Rust Title Case engine for O Code.
//!
//! Mirrors the O Code TypeScript Title Case rules without regex compilation or
//! external crates:
//! - O Code brand normalization (preserving URLs, paths, IDs, CSS variables).
//! - English Title Case (articles, conjunctions, prepositions, acronyms, hyphens,
//!   contractions, mnemonics, placeholders, codicons, technical tokens).
//! - Authentic Turkish (`tr-TR`) dotted `İ` / dotless `I` orthography with
//!   Öz Türkçe conjunctions and postpositions.
//! - Sentence and non-prose technical string detection.

mod brand;
mod detect;
mod engine;
mod terms;
mod tokenizer;
mod wordcase;
#[cfg(test)]
mod tests;

/// Applies O Code brand normalization and Title Case to UI text.
pub fn to_ocode_title_case(text: &str) -> String {
    engine::to_ocode_title_case_impl(text)
}

/// Normalizes VS Code brand strings in UI text to "O Code" without corrupting
/// URLs, URI schemes, file paths, extension IDs, CSS variables or identifiers.
pub fn normalize_ocode_brand(text: &str) -> String {
    brand::normalize_ocode_brand(text)
}

/// Returns `true` for sentences, multi-line prose and description-like strings
/// that must not be title-cased.
pub fn is_sentence(text: &str) -> bool {
    detect::is_sentence(text)
}

/// Returns `true` for technical, non-prose strings that must not be title-cased
/// (numbers, versions, hex colors, URLs, paths, globs, keyboard shortcuts,
/// identifiers, placeholders, codicons and code snippets).
pub fn is_non_prose_technical_string(text: &str) -> bool {
    detect::is_non_prose_technical_string(text)
}

/// Returns `true` when the text uses Turkish letters or Turkish-only function words.
pub fn is_turkish_context(text: &str) -> bool {
    if text
        .chars()
        .any(|ch| matches!(ch, 'ç' | 'ğ' | 'ı' | 'İ' | 'ö' | 'ş' | 'ü' | 'Ç' | 'Ğ' | 'Ö' | 'Ş' | 'Ü'))
    {
        return true;
    }
    for raw in text.split_whitespace() {
        let token = raw.trim_matches(|ch: char| matches!(ch, ',' | '.' | '!' | '?' | ';' | ':'));
        if token.is_empty() {
            continue;
        }
        let lower_tr = to_turkish_lowercase(token);
        let lower_plain = token.to_lowercase();
        if is_turkish_only_word(&lower_tr) || is_turkish_only_word(&lower_plain) {
            return true;
        }
    }
    false
}

fn is_turkish_only_word(word: &str) -> bool {
    const TURKISH_ONLY_WORDS: [&str; 25] = [
        "için", "ile", "ve", "veya", "yahut", "veyahut", "gibi", "kadar", "göre", "karşı", "üzere",
        "rağmen", "karşın", "dolayı", "ötürü", "dair", "değin", "gayri", "fakat", "lakin", "ancak",
        "oysa", "halbuki", "çünkü", "zira",
    ];
    TURKISH_ONLY_WORDS.contains(&word) || word == "hem"
}

/// Converts text using authentic Turkish (`tr-TR`) lowercase rules (`I` -> `ı`, `İ` -> `i`).
pub fn to_turkish_lowercase(text: &str) -> String {
    lowercase_with(text, true)
}

/// Converts text using authentic Turkish (`tr-TR`) uppercase rules (`i` -> `İ`, `ı` -> `I`).
pub fn to_turkish_uppercase(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 4);
    for ch in text.chars() {
        push_upper_char(ch, true, &mut out);
    }
    out
}

pub(crate) fn is_letter(ch: char) -> bool {
    ch.is_alphabetic()
}

pub(crate) fn is_digit(ch: char) -> bool {
    ch.is_numeric()
}

pub(crate) fn is_combining_mark(ch: char) -> bool {
    matches!(
        ch as u32,
        0x0300..=0x036f | 0x1ab0..=0x1aff | 0x1dc0..=0x1dff | 0x20d0..=0x20ff | 0xfe20..=0xfe2f
    )
}

pub(crate) fn is_word_alnum(ch: char) -> bool {
    ch.is_alphanumeric() || is_combining_mark(ch)
}

pub(crate) fn push_lower_char(ch: char, turkish: bool, out: &mut String) {
    if turkish {
        match ch {
            'I' => {
                out.push('ı');
                return;
            }
            'İ' => {
                out.push('i');
                return;
            }
            _ => {}
        }
    }
    for lowered in ch.to_lowercase() {
        out.push(lowered);
    }
}

pub(crate) fn push_upper_char(ch: char, turkish: bool, out: &mut String) {
    if turkish {
        match ch {
            'i' => {
                out.push('İ');
                return;
            }
            'ı' => {
                out.push('I');
                return;
            }
            _ => {}
        }
    }
    for uppered in ch.to_uppercase() {
        out.push(uppered);
    }
}

pub(crate) fn lowercase_with(text: &str, turkish: bool) -> String {
    let mut out = String::with_capacity(text.len() + 4);
    for ch in text.chars() {
        push_lower_char(ch, turkish, &mut out);
    }
    out
}

pub(crate) fn lowercase_plain(text: &str) -> String {
    lowercase_with(text, false)
}
