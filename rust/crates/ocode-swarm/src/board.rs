// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Shared Zero-Data-Retention in-memory message board for swarm coordination.
//! - Never touches disk or network (zero retention).
//! - Scrubs secrets and PII before storing any message.
//! - Bounded ring buffer prevents unbounded memory growth.

use ocode_json::JsonValue;
use ocode_zdr::{sanitize_text, sha256_str, ZDR_POLICY};
use std::collections::VecDeque;

/// A sanitized ZDR board message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BoardMessage {
    pub id: u64,
    pub channel: String,
    pub sender: String,
    pub body: String,
    pub redacted_secrets: usize,
    pub redacted_pii: usize,
}

impl BoardMessage {
    pub fn to_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("id", JsonValue::int(self.id as i64)),
            ("channel", JsonValue::str(self.channel.clone())),
            ("sender", JsonValue::str(self.sender.clone())),
            ("body", JsonValue::str(self.body.clone())),
            ("redactedSecrets", JsonValue::int(self.redacted_secrets as i64)),
            ("redactedPii", JsonValue::int(self.redacted_pii as i64)),
        ])
    }
}

/// Bounded in-memory ZDR message board.
#[derive(Debug, Clone)]
pub struct MessageBoard {
    messages: VecDeque<BoardMessage>,
    capacity: usize,
    next_id: u64,
    total_posted: usize,
    total_redacted_secrets: usize,
    total_redacted_pii: usize,
    total_cleared: usize,
}

impl Default for MessageBoard {
    fn default() -> Self {
        Self::new(200)
    }
}

impl MessageBoard {
    pub fn new(capacity: usize) -> Self {
        Self {
            messages: VecDeque::new(),
            capacity: capacity.max(1),
            next_id: 1,
            total_posted: 0,
            total_redacted_secrets: 0,
            total_redacted_pii: 0,
            total_cleared: 0,
        }
    }

    pub fn capacity(&self) -> usize {
        self.capacity
    }

    pub fn len(&self) -> usize {
        self.messages.len()
    }

    pub fn is_empty(&self) -> bool {
        self.messages.is_empty()
    }

    pub fn normalize_channel(channel: &str) -> String {
        let cleaned = channel.trim().trim_start_matches('#').to_lowercase();
        let filtered: String = cleaned
            .chars()
            .filter(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-' | '/'))
            .collect();
        if filtered.is_empty() {
            "#general".to_owned()
        } else {
            format!("#{filtered}")
        }
    }

    /// Posts a message after scrubbing secrets and PII. Raw sensitive values are never stored.
    pub fn post(&mut self, channel: &str, sender: &str, body: &str) -> BoardMessage {
        let sanitized_body = sanitize_text(body);
        let sender_clean = sanitize_text(sender.trim()).text.trim().to_owned();
        let sender = if sender_clean.is_empty() {
            "anonymous".to_owned()
        } else {
            sender_clean
        };
        let message = BoardMessage {
            id: self.next_id,
            channel: Self::normalize_channel(channel),
            sender,
            body: sanitized_body.text,
            redacted_secrets: sanitized_body.secrets_redacted,
            redacted_pii: sanitized_body.pii_redacted,
        };
        self.next_id += 1;
        self.total_posted += 1;
        self.total_redacted_secrets += sanitized_body.secrets_redacted;
        self.total_redacted_pii += sanitized_body.pii_redacted;
        self.messages.push_back(message.clone());
        while self.messages.len() > self.capacity {
            self.messages.pop_front();
        }
        message
    }

    pub fn messages(&self) -> impl Iterator<Item = &BoardMessage> {
        self.messages.iter()
    }

    pub fn messages_in(&self, channel: &str) -> Vec<&BoardMessage> {
        let normalized = Self::normalize_channel(channel);
        self.messages
            .iter()
            .filter(|message| message.channel == normalized)
            .collect()
    }

    pub fn since(&self, after_id: u64) -> Vec<&BoardMessage> {
        self.messages
            .iter()
            .filter(|message| message.id > after_id)
            .collect()
    }

    /// Zero-retention wipe: removes every stored message immediately.
    pub fn clear(&mut self) -> usize {
        let count = self.messages.len();
        self.messages.clear();
        self.total_cleared += count;
        count
    }

    /// Deterministic SHA-256 digest of the currently retained sanitized messages.
    pub fn digest_hex(&self) -> String {
        let mut canonical = String::new();
        for message in &self.messages {
            canonical.push_str(&format!(
                "{}|{}|{}|{}\n",
                message.id, message.channel, message.sender, message.body
            ));
        }
        sha256_str(&canonical)
    }

    pub fn export_json(&self) -> JsonValue {
        JsonValue::array(self.messages.iter().map(BoardMessage::to_json))
    }

    pub fn stats_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("totalPosted", JsonValue::int(self.total_posted as i64)),
            ("stored", JsonValue::int(self.messages.len() as i64)),
            ("capacity", JsonValue::int(self.capacity as i64)),
            ("totalCleared", JsonValue::int(self.total_cleared as i64)),
            (
                "redactedSecrets",
                JsonValue::int(self.total_redacted_secrets as i64),
            ),
            ("redactedPii", JsonValue::int(self.total_redacted_pii as i64)),
            ("digest", JsonValue::str(self.digest_hex())),
            ("persistence", JsonValue::str("none")),
            ("zdr", JsonValue::str(ZDR_POLICY)),
        ])
    }
}
