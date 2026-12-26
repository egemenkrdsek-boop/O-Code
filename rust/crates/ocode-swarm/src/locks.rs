// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Conflict-free file-ownership lock manager for parallel subagents.
//! Detects overlapping path/glob ownership between different agents.

use std::collections::HashMap;

/// A granted file-ownership lock.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileLock {
    pub agent_id: String,
    pub pattern: String,
}

/// A conflict between two agents' path ownership patterns.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LockConflict {
    pub agent_a: String,
    pub pattern_a: String,
    pub agent_b: String,
    pub pattern_b: String,
    pub reason: String,
}

impl LockConflict {
    pub fn to_json(&self) -> ocode_json::JsonValue {
        ocode_json::JsonValue::object(vec![
            ("agentA", ocode_json::JsonValue::str(self.agent_a.clone())),
            ("patternA", ocode_json::JsonValue::str(self.pattern_a.clone())),
            ("agentB", ocode_json::JsonValue::str(self.agent_b.clone())),
            ("patternB", ocode_json::JsonValue::str(self.pattern_b.clone())),
            ("reason", ocode_json::JsonValue::str(self.reason.clone())),
        ])
    }
}

fn normalize_pattern(pattern: &str) -> String {
    let replaced = pattern.trim().replace('\\', "/");
    let mut parts: Vec<&str> = Vec::new();
    for part in replaced.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        parts.push(part);
    }
    if parts.is_empty() {
        "*".to_owned()
    } else {
        parts.join("/")
    }
}

fn glob_segments_intersect(p: &[char], q: &[char]) -> bool {
    fn rec(
        p: &[char],
        i: usize,
        q: &[char],
        j: usize,
        memo: &mut HashMap<(usize, usize), bool>,
    ) -> bool {
        if let Some(&cached) = memo.get(&(i, j)) {
            return cached;
        }
        let result = if i == p.len() && j == q.len() {
            true
        } else if i == p.len() {
            q[j..].iter().all(|&ch| ch == '*')
        } else if j == q.len() {
            p[i..].iter().all(|&ch| ch == '*')
        } else if p[i] == '*' && q[j] == '*' {
            rec(p, i + 1, q, j, memo) || rec(p, i, q, j + 1, memo)
        } else if p[i] == '*' {
            rec(p, i + 1, q, j, memo) || (q[j] != '*' && rec(p, i, q, j + 1, memo))
        } else if q[j] == '*' {
            rec(p, i, q, j + 1, memo) || (p[i] != '*' && rec(p, i + 1, q, j, memo))
        } else if p[i] == q[j] || p[i] == '?' || q[j] == '?' {
            rec(p, i + 1, q, j + 1, memo)
        } else {
            false
        };
        memo.insert((i, j), result);
        result
    }
    let mut memo = HashMap::new();
    rec(p, 0, q, 0, &mut memo)
}

fn patterns_overlap_segments(a: &[&str], b: &[&str]) -> bool {
    fn rec(
        a: &[&str],
        i: usize,
        b: &[&str],
        j: usize,
        memo: &mut HashMap<(usize, usize), bool>,
    ) -> bool {
        if let Some(&cached) = memo.get(&(i, j)) {
            return cached;
        }
        let result = if i == a.len() && j == b.len() {
            true
        } else if i == a.len() {
            b[j..].iter().all(|segment| *segment == "**")
        } else if j == b.len() {
            a[i..].iter().all(|segment| *segment == "**")
        } else if a[i] == "**" {
            rec(a, i + 1, b, j, memo) || rec(a, i, b, j + 1, memo)
        } else if b[j] == "**" {
            rec(a, i, b, j + 1, memo) || rec(a, i + 1, b, j, memo)
        } else {
            let pa: Vec<char> = a[i].chars().collect();
            let pb: Vec<char> = b[j].chars().collect();
            glob_segments_intersect(&pa, &pb) && rec(a, i + 1, b, j + 1, memo)
        };
        memo.insert((i, j), result);
        result
    }
    let mut memo = HashMap::new();
    rec(a, 0, b, 0, &mut memo)
}

/// Returns `true` when two path glob patterns can own at least one common file.
pub fn patterns_overlap(pattern_a: &str, pattern_b: &str) -> bool {
    let left = normalize_pattern(pattern_a);
    let right = normalize_pattern(pattern_b);
    let left_segments: Vec<&str> = left.split('/').collect();
    let right_segments: Vec<&str> = right.split('/').collect();
    patterns_overlap_segments(&left_segments, &right_segments)
}

/// Returns `true` when `pattern` matches the concrete relative `path`.
pub fn pattern_matches(pattern: &str, path: &str) -> bool {
    let normalized_pattern = normalize_pattern(pattern);
    let normalized_path = normalize_pattern(path);
    let pattern_segments: Vec<&str> = normalized_pattern.split('/').collect();
    let path_segments: Vec<&str> = normalized_path.split('/').collect();
    patterns_overlap_segments(&path_segments, &pattern_segments)
}

fn make_conflict(agent_a: &str, pattern_a: &str, agent_b: &str, pattern_b: &str) -> LockConflict {
    LockConflict {
        agent_a: agent_a.to_owned(),
        pattern_a: pattern_a.to_owned(),
        agent_b: agent_b.to_owned(),
        pattern_b: pattern_b.to_owned(),
        reason: format!(
            "file ownership overlap between '{}' ({}) and '{}' ({})",
            pattern_a, agent_a, pattern_b, agent_b
        ),
    }
}

/// In-memory file ownership lock manager (zero disk state).
#[derive(Debug, Default, Clone)]
pub struct FileLockManager {
    locks: Vec<FileLock>,
}

impl FileLockManager {
    pub fn new() -> Self {
        Self { locks: Vec::new() }
    }

    /// Returns the currently held locks.
    pub fn locks(&self) -> &[FileLock] {
        &self.locks
    }

    /// Checks whether `agent_id` can acquire `pattern` without conflicting with another agent.
    pub fn check_patterns(&self, agent_id: &str, pattern: &str) -> Vec<LockConflict> {
        let mut conflicts = Vec::new();
        for existing in &self.locks {
            if existing.agent_id == agent_id {
                continue;
            }
            if patterns_overlap(&existing.pattern, pattern) {
                conflicts.push(make_conflict(
                    &existing.agent_id,
                    &existing.pattern,
                    agent_id,
                    pattern,
                ));
            }
        }
        conflicts
    }

    /// Acquires a single path lock for `agent_id`, failing on conflict with another agent.
    pub fn acquire(&mut self, agent_id: &str, pattern: &str) -> Result<FileLock, LockConflict> {
        if let Some(conflict) = self.check_patterns(agent_id, pattern).into_iter().next() {
            return Err(conflict);
        }
        let normalized = normalize_pattern(pattern);
        if let Some(existing) = self
            .locks
            .iter()
            .find(|lock| lock.agent_id == agent_id && lock.pattern == normalized)
        {
            return Ok(existing.clone());
        }
        let lock = FileLock {
            agent_id: agent_id.to_owned(),
            pattern: normalized,
        };
        self.locks.push(lock.clone());
        Ok(lock)
    }

    /// Atomically acquires all patterns for `agent_id`; nothing is locked if any conflict exists.
    pub fn acquire_all(&mut self, agent_id: &str, patterns: &[String]) -> Result<(), Vec<LockConflict>> {
        let mut conflicts = Vec::new();
        for pattern in patterns {
            conflicts.extend(self.check_patterns(agent_id, pattern));
        }
        if !conflicts.is_empty() {
            return Err(conflicts);
        }
        for pattern in patterns {
            let normalized = normalize_pattern(pattern);
            if !self
                .locks
                .iter()
                .any(|lock| lock.agent_id == agent_id && lock.pattern == normalized)
            {
                self.locks.push(FileLock {
                    agent_id: agent_id.to_owned(),
                    pattern: normalized,
                });
            }
        }
        Ok(())
    }

    /// Releases all locks held by `agent_id`; returns the number removed.
    pub fn release_agent(&mut self, agent_id: &str) -> usize {
        let before = self.locks.len();
        self.locks.retain(|lock| lock.agent_id != agent_id);
        before - self.locks.len()
    }

    /// Releases a specific lock for `agent_id`.
    pub fn release(&mut self, agent_id: &str, pattern: &str) -> bool {
        let normalized = normalize_pattern(pattern);
        if let Some(index) = self
            .locks
            .iter()
            .position(|lock| lock.agent_id == agent_id && lock.pattern == normalized)
        {
            self.locks.remove(index);
            true
        } else {
            false
        }
    }

    /// Clears every lock.
    pub fn clear(&mut self) {
        self.locks.clear();
    }

    /// Returns the first agent whose lock pattern matches `path`.
    pub fn owner_of(&self, path: &str) -> Option<&str> {
        self.locks
            .iter()
            .find(|lock| pattern_matches(&lock.pattern, path))
            .map(|lock| lock.agent_id.as_str())
    }

    /// Validates a set of `(agent_id, patterns)` ownership specs for inter-agent conflicts.
    pub fn check_specs(specs: &[(String, Vec<String>)]) -> Vec<LockConflict> {
        let mut flat: Vec<(String, String)> = Vec::new();
        for (agent_id, patterns) in specs {
            for pattern in patterns {
                if pattern.trim().is_empty() {
                    continue;
                }
                flat.push((agent_id.clone(), normalize_pattern(pattern)));
            }
        }
        let mut conflicts = Vec::new();
        let mut seen: Vec<(usize, usize)> = Vec::new();
        for i in 0..flat.len() {
            for j in (i + 1)..flat.len() {
                if flat[i].0 == flat[j].0 {
                    continue;
                }
                if patterns_overlap(&flat[i].1, &flat[j].1) {
                    let key = if flat[i].0 <= flat[j].0 && flat[i].1 <= flat[j].1 {
                        (i, j)
                    } else {
                        (i, j)
                    };
                    if seen.contains(&key) {
                        continue;
                    }
                    seen.push(key);
                    conflicts.push(make_conflict(
                        &flat[i].0,
                        &flat[i].1,
                        &flat[j].0,
                        &flat[j].1,
                    ));
                }
            }
        }
        conflicts
    }
}
