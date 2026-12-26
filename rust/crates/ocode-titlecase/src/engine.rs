// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Main Title Case pipeline: brand normalization, sentence/technical guards,
//! tokenization and first/last/preposition-aware word casing.

use crate::brand::normalize_ocode_brand;
use crate::detect::{is_non_prose_technical_string, is_sentence};
use crate::is_turkish_context;
use crate::tokenizer::{tokenize, Token, TokenType};
use crate::wordcase::case_single_word;

pub(crate) fn to_ocode_title_case_impl(text: &str) -> String {
    let branded = normalize_ocode_brand(text);
    if text.is_empty() {
        return branded;
    }
    // Leading/trailing whitespace indicates a concatenated sentence fragment.
    if text != text.trim() {
        return branded;
    }
    if is_non_prose_technical_string(&branded) || is_sentence(&branded) {
        return branded;
    }

    let tokens = tokenize(&branded);
    let first_content = tokens.iter().position(is_content_slot);
    let last_content = tokens.iter().rposition(is_content_slot);
    let turkish = is_turkish_context(&branded);
    let has_upper = branded.chars().any(|ch| ch.is_uppercase());
    let has_lower = branded.chars().any(|ch| ch.is_lowercase());
    let is_all_upper_text = has_upper && !has_lower;
    let preserve_all_caps = !is_all_upper_text || !branded.chars().any(char::is_whitespace);

    let mut out = String::with_capacity(branded.len() + 8);
    for (index, token) in tokens.iter().enumerate() {
        if token.kind != TokenType::Word {
            out.push_str(&token.raw);
            continue;
        }
        // Preserve compact unit suffixes attached to placeholders (e.g. "{0}ms").
        if index > 0
            && tokens[index - 1].kind == TokenType::Placeholder
            && is_unit_suffix(&token.raw)
        {
            out.push_str(&token.raw);
            continue;
        }
        let is_first_word = Some(index) == first_content;
        let is_last_word = Some(index) == last_content;
        let force_cap_after_punct = has_force_cap_punct_before(&tokens, index);
        out.push_str(&case_single_word(
            &token.raw,
            is_first_word,
            is_last_word,
            force_cap_after_punct,
            turkish,
            preserve_all_caps,
        ));
    }
    out
}

fn is_content_slot(token: &Token) -> bool {
    matches!(token.kind, TokenType::Word | TokenType::Placeholder | TokenType::Tech)
}

fn is_unit_suffix(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    if lower != raw {
        return false;
    }
    matches!(
        lower.as_str(),
        "ms" | "s" | "m" | "h" | "d" | "px" | "em" | "rem" | "vh" | "vw" | "kb" | "mb" | "gb"
            | "tb" | "hz" | "khz" | "mhz" | "fps"
    )
}

fn is_force_cap_punct(raw: &str) -> bool {
    matches!(raw, ":" | "\u{2014}" | "\u{2013}" | "/" | "(" | "[")
}

fn is_opening_quote(raw: &str) -> bool {
    matches!(raw, "\"" | "'" | "`" | "\u{201c}" | "\u{2018}")
}

fn has_force_cap_punct_before(tokens: &[Token], index: usize) -> bool {
    let mut i = index;
    while i > 0 {
        i -= 1;
        let token = &tokens[i];
        match token.kind {
            TokenType::Space | TokenType::Codicon | TokenType::Markup => continue,
            TokenType::Punct if is_opening_quote(&token.raw) => continue,
            TokenType::Punct if is_force_cap_punct(&token.raw) => return true,
            TokenType::Word
                if token.raw.chars().next_back().map_or(false, |ch| {
                    matches!(ch, ':' | '\u{2014}' | '\u{2013}' | '/' | '(' | '[')
                }) =>
            {
                return true;
            }
            _ => return false,
        }
    }
    false
}
