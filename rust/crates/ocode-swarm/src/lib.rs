#![forbid(unsafe_code)]
// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Native Rust Orchestrator-Subagent-Swarm wave scheduler, conflict-free file
//! ownership lock manager and shared ZDR message board.

mod board;
mod locks;
#[cfg(test)]
mod tests;

pub use board::{BoardMessage, MessageBoard};
pub use locks::{pattern_matches, patterns_overlap, FileLock, FileLockManager, LockConflict};
use ocode_json::JsonValue;
use ocode_zdr::{sha256_str, ZDR_POLICY};

const RUST_PATHS: [&str; 2] = ["rust/crates/**", "cli/**"];
const PLATFORM_PATHS: [&str; 1] = ["src/vs/platform/ocode/**"];
const UI_PATHS: [&str; 1] = ["src/vs/workbench/contrib/ocode/**"];
const VERIFY_PATHS: [&str; 3] = ["docs/**", "rust/README.md", "test/**"];

/// Swarm planning mode.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SwarmMode {
    Orchestrator,
    Subagent,
    Swarm,
}

impl SwarmMode {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "orchestrator" => Some(SwarmMode::Orchestrator),
            "subagent" => Some(SwarmMode::Subagent),
            "swarm" => Some(SwarmMode::Swarm),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            SwarmMode::Orchestrator => "orchestrator",
            SwarmMode::Subagent => "subagent",
            SwarmMode::Swarm => "swarm",
        }
    }
}

/// File ownership specification for an agent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LockSpec {
    pub agent_id: String,
    pub paths: Vec<String>,
}

impl LockSpec {
    pub fn to_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("agentId", JsonValue::str(self.agent_id.clone())),
            (
                "paths",
                JsonValue::array(self.paths.iter().map(|path| JsonValue::str(path.clone()))),
            ),
        ])
    }
}

/// A single task in a swarm wave plan.
#[derive(Debug, Clone)]
pub struct PlanTask {
    pub id: String,
    pub title: String,
    pub description: String,
    pub agent: String,
    pub wave: usize,
    pub depends_on: Vec<String>,
    pub paths: Vec<String>,
    pub steps: Vec<String>,
    pub verification: Vec<String>,
}

impl PlanTask {
    pub fn to_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("id", JsonValue::str(self.id.clone())),
            ("title", JsonValue::str(self.title.clone())),
            ("description", JsonValue::str(self.description.clone())),
            ("agent", JsonValue::str(self.agent.clone())),
            ("wave", JsonValue::int(self.wave as i64)),
            (
                "dependsOn",
                JsonValue::array(self.depends_on.iter().map(|id| JsonValue::str(id.clone()))),
            ),
            (
                "paths",
                JsonValue::array(self.paths.iter().map(|path| JsonValue::str(path.clone()))),
            ),
            (
                "steps",
                JsonValue::array(self.steps.iter().map(|step| JsonValue::str(step.clone()))),
            ),
            (
                "verification",
                JsonValue::array(
                    self.verification
                        .iter()
                        .map(|item| JsonValue::str(item.clone())),
                ),
            ),
        ])
    }
}

/// Complete wave schedule generated for a goal.
#[derive(Debug, Clone)]
pub struct SwarmPlan {
    pub mode: SwarmMode,
    pub goal: String,
    pub summary: String,
    pub waves: Vec<Vec<String>>,
    pub tasks: Vec<PlanTask>,
    pub locks: Vec<LockSpec>,
    pub board_channels: Vec<String>,
    pub zdr_policy: &'static str,
    pub plan_hash: String,
}

impl SwarmPlan {
    pub fn to_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("mode", JsonValue::str(self.mode.as_str())),
            ("goal", JsonValue::str(self.goal.clone())),
            ("summary", JsonValue::str(self.summary.clone())),
            (
                "waves",
                JsonValue::array(
                    self.waves
                        .iter()
                        .map(|wave| {
                            JsonValue::array(wave.iter().map(|id| JsonValue::str(id.clone())))
                        })
                        .collect::<Vec<_>>(),
                ),
            ),
            (
                "tasks",
                JsonValue::array(self.tasks.iter().map(PlanTask::to_json)),
            ),
            (
                "locks",
                JsonValue::array(self.locks.iter().map(LockSpec::to_json)),
            ),
            (
                "boardChannels",
                JsonValue::array(
                    self.board_channels
                        .iter()
                        .map(|channel| JsonValue::str(channel.clone())),
                ),
            ),
            ("zdr", JsonValue::str(self.zdr_policy)),
            ("planHash", JsonValue::str(self.plan_hash.clone())),
        ])
    }
}

struct Focus {
    rust: bool,
    typescript: bool,
    ui: bool,
    tests: bool,
    docs: bool,
    security: bool,
    performance: bool,
    architecture: bool,
    brain: bool,
    engines: bool,
    backend: bool,
}

fn has_keyword(words: &[String], lower: &str, keywords: &[&str]) -> bool {
    keywords.iter().any(|keyword| {
        if keyword.contains('-') {
            lower.contains(keyword)
        } else {
            words.iter().any(|word| word == keyword)
        }
    })
}

fn detect_focus(goal: &str) -> Focus {
    let lower = goal.to_lowercase();
    let words: Vec<String> = lower
        .split(|ch: char| !ch.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(|word| word.to_owned())
        .collect();
    Focus {
        rust: has_keyword(&words, &lower, &["rust", "cargo", "crate", "crates", "clippy", "memory-safe"])
            || lower.contains("forbid(unsafe_code)"),
        typescript: has_keyword(
            &words,
            &lower,
            &["typescript", "workbench", "electron", "ipc", "javascript", "platform", "extension"],
        ),
        ui: has_keyword(
            &words,
            &lower,
            &["ui", "webview", "panel", "theme", "sidebar", "frontend", "css", "menu", "titlebar", "statusbar"],
        ),
        tests: has_keyword(&words, &lower, &["test", "tests", "testing", "qa", "verify", "verification", "coverage", "regression"]),
        docs: has_keyword(&words, &lower, &["doc", "docs", "readme", "documentation", "guide", "manual"]),
        security: has_keyword(
            &words,
            &lower,
            &["security", "zdr", "privacy", "sast", "owasp", "cwe", "secret", "secrets", "audit", "retention"],
        ) || lower.contains("zero data"),
        performance: has_keyword(
            &words,
            &lower,
            &["performance", "latency", "fast", "bench", "benchmark", "optimize", "optimization", "speed"],
        ),
        architecture: has_keyword(
            &words,
            &lower,
            &["architecture", "refactor", "module", "modules", "design", "cleanup", "swarm", "scheduler"],
        ),
        brain: has_keyword(&words, &lower, &["brain", "knowledge", "markdown", "wikilink", "bm25", "note", "notes"]),
        engines: has_keyword(
            &words,
            &lower,
            &["godot", "blender", "motion", "3d", "tscn", "mesh", "engine", "engines", "animation", "geometry"],
        ),
        backend: has_keyword(&words, &lower, &["backend", "supabase", "api", "rpc", "daemon", "json-rpc", "stdio", "server"]),
    }
}

fn strings(items: &[&str]) -> Vec<String> {
    items.iter().map(|item| (*item).to_owned()).collect()
}

fn task(
    id: &str,
    title: impl Into<String>,
    description: impl Into<String>,
    agent: &str,
    wave: usize,
    depends_on: Vec<&str>,
    paths: &[&str],
    steps: &[&str],
    verification: &[&str],
) -> PlanTask {
    PlanTask {
        id: id.to_owned(),
        title: title.into(),
        description: description.into(),
        agent: agent.to_owned(),
        wave,
        depends_on: depends_on.into_iter().map(str::to_owned).collect(),
        paths: strings(paths),
        steps: strings(steps),
        verification: strings(verification),
    }
}

fn build_waves(tasks: &[PlanTask]) -> Vec<Vec<String>> {
    let max_wave = tasks.iter().map(|task| task.wave).max().unwrap_or(0);
    let mut waves = vec![Vec::new(); max_wave];
    for task in tasks {
        if task.wave >= 1 && task.wave <= max_wave {
            waves[task.wave - 1].push(task.id.clone());
        }
    }
    waves
}

fn build_locks(tasks: &[PlanTask]) -> Vec<LockSpec> {
    let mut locks: Vec<LockSpec> = Vec::new();
    for task in tasks {
        if task.paths.is_empty() {
            continue;
        }
        if let Some(existing) = locks.iter_mut().find(|spec| spec.agent_id == task.agent) {
            for path in &task.paths {
                if !existing.paths.contains(path) {
                    existing.paths.push(path.clone());
                }
            }
        } else {
            locks.push(LockSpec {
                agent_id: task.agent.clone(),
                paths: task.paths.clone(),
            });
        }
    }
    locks
}

fn truncate_text(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_owned();
    }
    let mut out: String = text.chars().take(max_chars.saturating_sub(3)).collect();
    out.push_str("...");
    out
}

fn core_focus_summary(focus: &Focus) -> String {
    let mut parts: Vec<&str> = Vec::new();
    if focus.brain {
        parts.push("Second Brain graph/BM25 engine");
    }
    if focus.engines {
        parts.push("Godot/Blender/Motion creative engines");
    }
    if focus.performance {
        parts.push("latency and throughput benchmarks");
    }
    if focus.security {
        parts.push("memory-safe ZDR and SAST guarantees");
    }
    if focus.architecture {
        parts.push("modular architecture boundaries");
    }
    if parts.is_empty() {
        "native memory-safe Rust core modules".to_owned()
    } else {
        parts.join(", ")
    }
}

/// Generates a deterministic wave plan for the selected orchestration mode.
pub fn plan(mode: SwarmMode, goal: &str) -> SwarmPlan {
    let trimmed_goal = goal.trim();
    let effective_goal = if trimmed_goal.is_empty() {
        "O Code engineering objective"
    } else {
        trimmed_goal
    };
    let focus = detect_focus(effective_goal);
    let short_goal = truncate_text(effective_goal, 72);

    let (travel_tasks, summary) = match mode {
        SwarmMode::Orchestrator => {
            let tasks = vec![
                task(
                    "orchestrator-w1-decompose",
                    "Decompose Goal and Define Success Criteria",
                    format!("Break down '{}' into verifiable work packages with clear acceptance criteria.", short_goal),
                    "orchestrator",
                    1,
                    vec![],
                    &["docs/plans/**"],
                    &[
                        "Map affected systems, constraints and dependencies",
                        "Split the goal into independent tasks with disjoint file ownership",
                        "Define wave ordering, verification commands and ZDR gates",
                    ],
                    &[
                        "Every requirement maps to a concrete task and acceptance check",
                        "No two subagent tasks share overlapping file ownership",
                        "Zero Data Retention requirements are explicit",
                    ],
                ),
                task(
                    "orchestrator-w2-coordinate",
                    "Dispatch Subagents and Own Integration",
                    "Coordinate execution across waves while enforcing ownership locks and ZDR messaging.",
                    "orchestrator",
                    2,
                    vec!["orchestrator-w1-decompose"],
                    &["docs/plans/**"],
                    &[
                        "Dispatch wave tasks to subagents with FileLockManager locks",
                        "Track progress on the shared ZDR message board",
                        "Review incoming changes against architecture and security constraints",
                    ],
                    &[
                        "All dispatched tasks complete and report verification results",
                        "swarm.checkLocks reports zero conflicts",
                    ],
                ),
                task(
                    "orchestrator-w3-verify",
                    "Integrate Results and Run Final Verification",
                    "Integrate subagent output, verify acceptance criteria and publish a concise summary.",
                    "orchestrator",
                    3,
                    vec!["orchestrator-w2-coordinate"],
                    &["docs/plans/**"],
                    &[
                        "Run unified typecheck, Rust tests and release build",
                        "Run ZDR audit and resolve all secrets/telemetry findings",
                        "Publish final delivery report with evidence",
                    ],
                    &[
                        "Rust workspace tests and offline release build pass",
                        "ZDR audit reports zero secrets and zero telemetry",
                        "Final diff satisfies the original goal",
                    ],
                ),
            ];
            let summary = format!(
                "Orchestrator plan for '{}': 3 sequential waves coordinating subagent execution.",
                short_goal
            );
            (tasks, summary)
        }
        SwarmMode::Subagent => {
            let mut implement_paths: Vec<&str> = Vec::new();
            if focus.rust
                || focus.brain
                || focus.engines
                || focus.performance
                || focus.architecture
                || (!focus.typescript && !focus.ui && !focus.security && !focus.docs && !focus.backend)
            {
                implement_paths.extend(RUST_PATHS);
            }
            if focus.typescript || focus.backend || focus.security {
                implement_paths.extend(PLATFORM_PATHS);
            }
            if focus.ui {
                implement_paths.extend(UI_PATHS);
            }
            if focus.docs || focus.tests {
                implement_paths.extend(VERIFY_PATHS);
            }
            if implement_paths.is_empty() {
                implement_paths.extend(RUST_PATHS);
            }
            let mut steps: Vec<String> = vec![
                "Implement the requested change inside owned paths only".to_owned(),
                "Preserve public interfaces and Open VSX extension host compatibility".to_owned(),
                "Add or update focused unit tests covering the new behavior".to_owned(),
            ];
            if focus.rust || focus.brain || focus.engines {
                steps.insert(
                    1,
                    format!("Update memory-safe #[forbid(unsafe_code)] Rust modules: {}", core_focus_summary(&focus)),
                );
            }
            if focus.security {
                steps.insert(
                    1,
                    "Apply Strict Zero Data Retention scrubbing, attestation and SAST fixes".to_owned(),
                );
            }
            if focus.performance {
                steps.insert(1, "Measure latency and eliminate avoidable allocations or I/O".to_owned());
            }
            let step_refs: Vec<&str> = steps.iter().map(String::as_str).collect();
            let tasks = vec![
                task(
                    "subagent-w1-inspect",
                    "Inspect Scope and Gather Context",
                    format!("Gather context, constraints and relevant files for '{}'.", short_goal),
                    "subagent-1",
                    1,
                    vec![],
                    &["docs/notes/**"],
                    &[
                        "Read relevant source files, tests and configuration",
                        "Identify ZDR, memory-safety and compatibility constraints",
                        "Write a short implementation plan with exact target files",
                    ],
                    &[
                        "Plan lists exact files to modify and how they will be verified",
                        "Risks and rollback considerations are documented",
                    ],
                ),
                task(
                    "subagent-w2-implement",
                    format!("Implement Focused Change: {}", short_goal),
                    format!("Execute the scoped implementation for '{}' in owned paths.", short_goal),
                    "subagent-1",
                    2,
                    vec!["subagent-w1-inspect"],
                    &implement_paths,
                    &step_refs,
                    &[
                        "Targeted unit tests pass for changed behavior",
                        "No compiler warnings and no unsafe Rust code",
                        "No secrets, PII or telemetry introduced",
                    ],
                ),
                task(
                    "subagent-w3-verify",
                    "Verify Focused Change and Report Results",
                    "Run verification commands, audit ZDR compliance and summarize the change.",
                    "subagent-1",
                    3,
                    vec!["subagent-w2-implement"],
                    &["docs/reports/**"],
                    &[
                        "Run targeted tests and release build checks",
                        "Run ZDR audit on modified paths",
                        "Write a concise completion report with evidence",
                    ],
                    &[
                        "All verification commands pass",
                        "ZDR audit is clean",
                        "Report lists changed files and test results",
                    ],
                ),
            ];
            let summary = format!(
                "Subagent plan for '{}': 3 focused waves owned by subagent-1.",
                short_goal
            );
            (tasks, summary)
        }
        SwarmMode::Swarm => {
            let core_focus = core_focus_summary(&focus);
            let platform_focus = if focus.security {
                "Apply Strict Zero Data Retention headers, scrubbing and policy verification"
            } else if focus.backend {
                "Extend JSON-RPC 2.0 daemon methods and IPC plumbing"
            } else {
                "Wire TypeScript platform contracts, IPC client and JSON-RPC daemon plumbing"
            };
            let ui_focus = if focus.ui {
                "Build the requested workbench UI, commands and Turkish-aware title casing"
            } else {
                "Polish workbench commands, status surfaces and Turkish-aware title casing"
            };
            let core_focus_step = format!("Focus areas: {}", core_focus);
            let platform_focus_step = format!("Integration emphasis: {}", platform_focus);
            let ui_focus_step = format!("UI emphasis: {}", ui_focus);
            let verify_focus_step = format!("Verification emphasis for goal: {}", short_goal);
            let tasks = vec![
                task(
                    "swarm-w1-contract",
                    "Define Interface Contract and Ownership Boundaries",
                    format!("Analyze '{}' and publish shared interfaces, wave DAG and file ownership locks.", short_goal),
                    "agent-1",
                    1,
                    vec![],
                    &RUST_PATHS,
                    &[
                        "Map modules, data contracts and cross-agent interfaces",
                        "Publish the interface contract and acceptance checks to #plan",
                        "Validate that agent file ownership patterns are pairwise disjoint",
                    ],
                    &[
                        "Interface contract posted to the #plan board channel",
                        "swarm.checkLocks reports zero ownership conflicts",
                        "Every wave 2 task references the finalized contract",
                    ],
                ),
                task(
                    "swarm-w2-core",
                    format!("Implement Native Rust Core: {}", short_goal),
                    format!("Build memory-safe Rust core changes covering {}.", core_focus),
                    "agent-1",
                    2,
                    vec!["swarm-w1-contract"],
                    &RUST_PATHS,
                    &[
                        "Implement #[forbid(unsafe_code)] zero-dependency Rust changes in owned crates",
                        &core_focus_step,
                        "Run cargo test and offline release build for the Rust workspace",
                        "Post progress summary with scrubbed details to #plan",
                    ],
                    &[
                        "cargo test passes across every Rust crate",
                        "cargo build --release completes offline",
                        "Zero compiler warnings under -D warnings",
                    ],
                ),
                task(
                    "swarm-w2-platform",
                    "Wire Platform Integration and Zero Data Retention",
                    platform_focus.to_owned(),
                    "agent-2",
                    2,
                    vec!["swarm-w1-contract"],
                    &PLATFORM_PATHS,
                    &[
                        "Update TypeScript contracts and main-process IPC service in src/vs/platform/ocode",
                        "Keep 100% Open VSX extension host compatibility",
                        "Enforce Strict Zero Data Retention headers, secret scrubbing and PII redaction",
                        &platform_focus_step,
                    ],
                    &[
                        "IPC channel contract is strongly typed and disposed cleanly",
                        "Outbound requests include X-OCode-ZDR and strip tracking headers",
                        "Zero raw secrets or PII in logs or responses",
                    ],
                ),
                task(
                    "swarm-w2-ui",
                    format!("Build Workbench UI and Commands: {}", short_goal),
                    "Deliver localized workbench actions, views and command surfaces.",
                    "agent-3",
                    2,
                    vec!["swarm-w1-contract"],
                    &UI_PATHS,
                    &[
                        "Register workbench actions, commands and localized labels",
                        "Surface live Rust core status, crates and real ping RTT",
                        "Keep English and Turkish title casing with dotted İ orthography",
                        &ui_focus_step,
                    ],
                    &[
                        "Commands appear in Command Palette with Title Case labels",
                        "Startup bundle contains only code points <= U+00FF",
                        "No leaked disposables or unhandled IPC errors",
                    ],
                ),
                task(
                    "swarm-w2-verify",
                    "Author Tests, Documentation and ZDR Audit",
                    "Build verification harness, documentation and ZDR audit evidence.",
                    "agent-4",
                    2,
                    vec!["swarm-w1-contract"],
                    &VERIFY_PATHS,
                    &[
                        "Add Rust unit and JSON-RPC stdio integration tests",
                        "Document architecture, security and usage in rust/README.md",
                        "Run ZDR audit across owned paths and record sanitized evidence",
                        &verify_focus_step,
                    ],
                    &[
                        "All Rust tests pass end to end",
                        "Documentation matches implemented commands and RPC methods",
                        "ZDR audit reports zero secrets and zero telemetry",
                    ],
                ),
                task(
                    "swarm-w3-audit",
                    "Integrate Verification, Security Audit and Final Report",
                    "Audit merged outputs across all agents and publish the final delivery report.",
                    "agent-4",
                    3,
                    vec![
                        "swarm-w2-core",
                        "swarm-w2-platform",
                        "swarm-w2-ui",
                        "swarm-w2-verify",
                    ],
                    &["docs/reports/**"],
                    &[
                        "Verify every wave 2 deliverable against the interface contract",
                        "Run unified test suites, release build and ZDR audit",
                        "Confirm file ownership locks stayed conflict-free",
                        "Publish final report to #general and #zdr",
                    ],
                    &[
                        "All acceptance criteria from wave 1 are satisfied",
                        "swarm.checkLocks confirms conflict-free ownership",
                        "ZDR attestation recorded with zero retained user data",
                    ],
                ),
            ];
            let summary = format!(
                "Swarm plan for '{}': 4 agents across 3 waves (1 contract, 4 parallel, 1 audit).",
                short_goal
            );
            (tasks, summary)
        }
    };

    let waves = build_waves(&travel_tasks);
    let locks = build_locks(&travel_tasks);
    let hash_source = format!(
        "{}|{}|{}|{}",
        mode.as_str(),
        effective_goal,
        travel_tasks
            .iter()
            .map(|task| format!("{}:{}", task.agent, task.id))
            .collect::<Vec<_>>()
            .join(","),
        locks
            .iter()
            .map(|spec| format!("{}={}", spec.agent_id, spec.paths.join(",")))
            .collect::<Vec<_>>()
            .join(";")
    );
    let plan_hash = sha256_str(&hash_source);
    SwarmPlan {
        mode,
        goal: effective_goal.to_owned(),
        summary,
        waves,
        tasks: travel_tasks,
        locks,
        board_channels: strings(&["#general", "#plan", "#locks", "#zdr"]),
        zdr_policy: ZDR_POLICY,
        plan_hash,
    }
}
