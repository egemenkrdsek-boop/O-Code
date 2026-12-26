use super::*;

#[test]
fn plans_are_deterministic_and_mode_specific() {
    let goal = "Build O Code Rust core engine with ZDR";
    let orch = plan(SwarmMode::Orchestrator, goal);
    assert_eq!(orch.mode, SwarmMode::Orchestrator);
    assert_eq!(orch.tasks.len(), 3);
    assert_eq!(orch.waves.len(), 3);
    assert!(orch.tasks.iter().all(|task| task.agent == "orchestrator"));
    assert_eq!(orch.plan_hash.len(), 64);
    assert!(FileLockManager::check_specs(
        &orch
            .locks
            .iter()
            .map(|spec| (spec.agent_id.clone(), spec.paths.clone()))
            .collect::<Vec<_>>()
    )
    .is_empty());

    let sub = plan(SwarmMode::Subagent, goal);
    assert_eq!(sub.tasks.len(), 3);
    assert!(sub.tasks.iter().all(|task| task.agent == "subagent-1"));

    let swarm = plan(SwarmMode::Swarm, goal);
    assert_eq!(swarm.mode, SwarmMode::Swarm);
    assert_eq!(swarm.tasks.len(), 6);
    let wave_sizes: Vec<usize> = swarm.waves.iter().map(Vec::len).collect();
    assert_eq!(wave_sizes, vec![1, 4, 1]);
    assert_eq!(swarm.board_channels, vec!["#general", "#plan", "#locks", "#zdr"]);
    assert_eq!(swarm.zdr_policy, "strict-zero-data-retention");
    let agent_ids: Vec<&str> = swarm.locks.iter().map(|spec| spec.agent_id.as_str()).collect();
    assert_eq!(agent_ids, vec!["agent-1", "agent-2", "agent-3", "agent-4"]);
    let specs: Vec<(String, Vec<String>)> = swarm
        .locks
        .iter()
        .map(|spec| (spec.agent_id.clone(), spec.paths.clone()))
        .collect();
    assert!(FileLockManager::check_specs(&specs).is_empty(), "swarm plan locks must be conflict-free");

    let swarm_again = plan(SwarmMode::Swarm, goal);
    assert_eq!(swarm.plan_hash, swarm_again.plan_hash);
    assert_eq!(swarm.to_json().stringify(), swarm_again.to_json().stringify());
    let other = plan(SwarmMode::Swarm, "Different goal");
    assert_ne!(swarm.plan_hash, other.plan_hash);
}

#[test]
fn swarm_plan_adapts_to_goal_focus() {
    let brain = plan(SwarmMode::Swarm, "Build Rust brain engine with BM25 search and tests");
    let core_task = brain.tasks.iter().find(|task| task.id == "swarm-w2-core").unwrap();
    let core_text = format!("{} {}", core_task.description, core_task.steps.join(" "));
    assert!(core_text.contains("Second Brain"));
    assert!(core_text.contains("bm25") || core_text.contains("BM25"));
    let verify_task = brain.tasks.iter().find(|task| task.id == "swarm-w2-verify").unwrap();
    assert!(verify_task.paths.contains(&"docs/**".to_owned()));
    assert!(verify_task.paths.contains(&"test/**".to_owned()));

    let security = plan(SwarmMode::Subagent, "Add security ZDR audit");
    let implement = security.tasks.iter().find(|task| task.id == "subagent-w2-implement").unwrap();
    assert!(implement.steps.iter().any(|step| step.contains("Zero Data Retention")));
    assert!(implement.paths.contains(&"src/vs/platform/ocode/**".to_owned()));

    let ui = plan(SwarmMode::Subagent, "Create workbench UI webview panel");
    let ui_implement = ui.tasks.iter().find(|task| task.id == "subagent-w2-implement").unwrap();
    assert!(ui_implement.paths.contains(&"src/vs/workbench/contrib/ocode/**".to_owned()));

    let engines = plan(SwarmMode::Swarm, "Add Godot blender motion 3d engine");
    let engine_core = engines.tasks.iter().find(|task| task.id == "swarm-w2-core").unwrap();
    assert!(engine_core.description.contains("Godot/Blender/Motion"));
}

#[test]
fn plan_json_is_valid_and_contains_all_fields() {
    let swarm = plan(SwarmMode::Swarm, "Ship JSON-RPC daemon");
    let parsed = ocode_json::JsonValue::parse(&swarm.to_json().stringify()).unwrap();
    assert_eq!(parsed.get("mode").and_then(|v| v.as_str()), Some("swarm"));
    assert_eq!(parsed.get("goal").and_then(|v| v.as_str()), Some("Ship JSON-RPC daemon"));
    assert_eq!(parsed.get("waves").and_then(|v| v.as_array()).map(|w| w.len()), Some(3));
    assert_eq!(parsed.get("tasks").and_then(|v| v.as_array()).map(|t| t.len()), Some(6));
    assert_eq!(parsed.get("locks").and_then(|v| v.as_array()).map(|l| l.len()), Some(4));
    assert_eq!(
        parsed.get("zdr").and_then(|v| v.as_str()),
        Some("strict-zero-data-retention")
    );
    let hash = parsed.get("planHash").and_then(|v| v.as_str()).unwrap();
    assert_eq!(hash.len(), 64);
    let first_task = parsed.get("tasks").and_then(|v| v.as_array()).unwrap()[0].clone();
    assert_eq!(first_task.get("id").and_then(|v| v.as_str()), Some("swarm-w1-contract"));
    assert!(first_task.get("dependsOn").and_then(|v| v.as_array()).is_some());
    assert!(first_task.get("steps").and_then(|v| v.as_array()).is_some());
    assert!(first_task.get("verification").and_then(|v| v.as_array()).is_some());
}

#[test]
fn empty_goal_uses_default_objective() {
    let plan = plan(SwarmMode::Swarm, "   ");
    assert_eq!(plan.goal, "O Code engineering objective");
    assert!(!plan.tasks.is_empty());
}

#[test]
fn lock_manager_acquires_detects_conflicts_and_releases() {
    let mut manager = FileLockManager::new();
    let first = manager.acquire("agent-1", "rust/crates/**").unwrap();
    assert_eq!(first.pattern, "rust/crates/**");
    let conflict = manager.acquire("agent-2", "rust/crates/ocode-core/**").unwrap_err();
    assert_eq!(conflict.agent_a, "agent-1");
    assert_eq!(conflict.agent_b, "agent-2");
    assert!(conflict.reason.contains("overlap"));

    // Same agent may hold overlapping nested patterns.
    assert!(manager.acquire("agent-1", "rust/crates/ocode-core/**").is_ok());
    assert!(manager.acquire("agent-2", "src/vs/**").is_ok());
    assert!(manager.acquire("agent-2", "rust/README.md").is_ok());
    assert!(manager.acquire("agent-2", "rust/**").is_err());

    assert_eq!(manager.owner_of("rust/crates/ocode-core/src/main.rs"), Some("agent-1"));
    assert_eq!(manager.owner_of("rust/README.md"), Some("agent-2"));
    assert_eq!(manager.owner_of("src/vs/platform/ocode/common/x.ts"), Some("agent-2"));
    assert_eq!(manager.owner_of("docs/guide.md"), None);

    assert_eq!(manager.release_agent("agent-1"), 2);
    assert_eq!(manager.owner_of("rust/crates/ocode-core/src/main.rs"), None);
    assert_eq!(manager.owner_of("rust/README.md"), Some("agent-2"));

    let conflicts = manager
        .acquire_all("agent-3", &["docs/**".to_owned(), "src/vs/**".to_owned()])
        .unwrap_err();
    assert!(!conflicts.is_empty());
    assert!(manager.locks().iter().all(|lock| lock.agent_id != "agent-3"));
    assert!(manager.release("agent-2", "rust/README.md"));
    assert!(!manager.release("agent-2", "rust/README.md"));
}

#[test]
fn lock_patterns_overlap_handles_globs_accurately() {
    assert!(patterns_overlap("src/**", "src/vs/a.ts"));
    assert!(patterns_overlap("src/**/*.ts", "src/vs/a.ts"));
    assert!(patterns_overlap("**/*.md", "docs/readme.md"));
    assert!(patterns_overlap("src/a.ts", "src/a.ts"));
    assert!(patterns_overlap("src/foo*.ts", "src/*bar.ts"));
    assert!(!patterns_overlap("*.ts", "*.js"));
    assert!(!patterns_overlap("src/a/**", "src/b/**"));
    assert!(!patterns_overlap("src/*", "src/a/b.ts"));
    assert!(!patterns_overlap("docs/**", "rust/README.md"));
    assert!(!patterns_overlap("rust/crates/**", "rust/README.md"));
    assert!(pattern_matches("rust/crates/**", "rust/crates/ocode-core/src/main.rs"));
    assert!(!pattern_matches("rust/crates/**", "rust/README.md"));
    assert!(pattern_matches("**/*.ts", "src/vs/a.ts"));
}

#[test]
fn lock_specs_check_detects_disjoint_and_conflicting_agents() {
    let disjoint = vec![
        ("agent-1".to_owned(), vec!["rust/crates/**".to_owned()]),
        ("agent-2".to_owned(), vec!["src/vs/platform/ocode/**".to_owned()]),
        ("agent-3".to_owned(), vec!["docs/**".to_owned(), "rust/README.md".to_owned()]),
    ];
    assert!(FileLockManager::check_specs(&disjoint).is_empty());

    let conflicting = vec![
        ("agent-1".to_owned(), vec!["src/**".to_owned()]),
        ("agent-2".to_owned(), vec!["src/vs/a.ts".to_owned()]),
    ];
    let conflicts = FileLockManager::check_specs(&conflicting);
    assert_eq!(conflicts.len(), 1);
    assert_eq!(conflicts[0].pattern_a, "src/**");
    assert_eq!(conflicts[0].pattern_b, "src/vs/a.ts");

    let same_agent = vec![
        ("agent-1".to_owned(), vec!["src/**".to_owned(), "src/vs/a.ts".to_owned()]),
    ];
    assert!(FileLockManager::check_specs(&same_agent).is_empty());
}

#[test]
fn board_scrubs_secrets_and_pii_before_storing() {
    let secret = format!("{}QRSTUVWXYZ012345", concat!("AK", "IA"));
    let email = format!("{}@{}", concat!("alice", ".dev"), concat!("example", ".com"));
    let mut board = MessageBoard::new(10);
    let body = format!("deploy token {secret} and notify {email}");
    let posted = board.post("#Plan", "agent-1", &body);
    assert_eq!(posted.id, 1);
    assert_eq!(posted.channel, "#plan");
    assert_eq!(posted.redacted_secrets, 1);
    assert!(posted.redacted_pii >= 1);
    assert!(!posted.body.contains(&secret));
    assert!(!posted.body.contains(&email));
    assert!(posted.body.contains("[REDACTED:aws-access-key]"));
    assert!(posted.body.contains("[REDACTED:email]"));

    let json = board.export_json().stringify();
    assert!(!json.contains(&secret));
    assert!(!json.contains(&email));
    let stats = board.stats_json();
    assert_eq!(stats.get("persistence").and_then(|v| v.as_str()), Some("none"));
    assert_eq!(stats.get("zdr").and_then(|v| v.as_str()), Some("strict-zero-data-retention"));
    assert_eq!(stats.get("redactedSecrets").and_then(|v| v.as_i64()), Some(1));
    assert!(stats.get("redactedPii").and_then(|v| v.as_i64()).unwrap_or(0) >= 1);
    assert_eq!(board.digest_hex().len(), 64);
}

#[test]
fn board_bounded_capacity_evicts_oldest_and_supports_channels() {
    let mut board = MessageBoard::new(3);
    board.post("#plan", "agent-1", "first");
    board.post("#zdr", "agent-2", "second");
    board.post("#plan", "agent-3", "third");
    board.post("#zdr", "agent-1", "fourth");
    assert_eq!(board.len(), 3);
    assert_eq!(board.capacity(), 3);
    let ids: Vec<u64> = board.messages().map(|message| message.id).collect();
    assert_eq!(ids, vec![2, 3, 4]);
    assert_eq!(board.messages_in("#PLAN").len(), 1);
    assert_eq!(board.messages_in("zdr").len(), 2);
    assert_eq!(board.since(3).len(), 1);
    let default_channel = board.post("", "", "anonymous message");
    assert_eq!(default_channel.channel, "#general");
    assert_eq!(default_channel.sender, "anonymous");
    assert_eq!(default_channel.id, 5);
}

#[test]
fn board_clear_and_digest_zero_retention() {
    let mut board = MessageBoard::default();
    board.post("#general", "agent-1", "hello");
    board.post("#zdr", "agent-2", "world");
    let before = board.digest_hex();
    assert_eq!(before.len(), 64);
    assert_eq!(board.clear(), 2);
    assert!(board.is_empty());
    assert_ne!(board.digest_hex(), before);
    assert!(board.messages_in("#general").is_empty());
    let stats = board.stats_json();
    assert_eq!(stats.get("stored").and_then(|v| v.as_i64()), Some(0));
    assert_eq!(stats.get("totalCleared").and_then(|v| v.as_i64()), Some(2));
    let next = board.post("#general", "agent-1", "after clear");
    assert_eq!(next.id, 3);
}
