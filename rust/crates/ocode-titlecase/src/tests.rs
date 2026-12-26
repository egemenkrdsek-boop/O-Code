use super::*;

#[test]
fn brand_normalization_replaces_variants() {
    assert_eq!(normalize_ocode_brand("Visual Studio Code"), "O Code");
    assert_eq!(normalize_ocode_brand("Visual Studio Code - Insiders"), "O Code");
    assert_eq!(normalize_ocode_brand("Visual Studio Code - Exploration"), "O Code");
    assert_eq!(normalize_ocode_brand("Welcome to Visual Studio Code"), "Welcome to O Code");
    assert_eq!(normalize_ocode_brand("Visual Studio Code's extensions"), "O Code's extensions");
    assert_eq!(
        normalize_ocode_brand("Get Started with Visual Studio Code for the Web"),
        "Get Started with O Code for the Web"
    );
    assert_eq!(normalize_ocode_brand("VS Code"), "O Code");
    assert_eq!(normalize_ocode_brand("VS Code Insiders"), "O Code");
    assert_eq!(normalize_ocode_brand("VS Code Desktop"), "O Code");
    assert_eq!(normalize_ocode_brand("Open VS Code for the Web"), "Open O Code for the Web");
    assert_eq!(normalize_ocode_brand("VS Code's power-ups"), "O Code's power-ups");
    assert_eq!(normalize_ocode_brand("vs code"), "O Code");
    assert_eq!(normalize_ocode_brand("Code - OSS"), "O Code");
    assert_eq!(normalize_ocode_brand("Code - OSS Dev"), "O Code");
    assert_eq!(normalize_ocode_brand("Code OSS"), "O Code");
    assert_eq!(normalize_ocode_brand("Microsoft Code OSS"), "Microsoft O Code");
    assert_eq!(normalize_ocode_brand("Gulp support for VSCode"), "Gulp support for O Code");
    assert_eq!(
        normalize_ocode_brand("Extension to add Gulp capabilities to VSCode."),
        "Extension to add Gulp capabilities to O Code."
    );
    assert_eq!(
        normalize_ocode_brand("VS Code, Visual Studio Code and Code - OSS"),
        "O Code, O Code and O Code"
    );
    assert_eq!(normalize_ocode_brand("O Code"), "O Code");
    assert_eq!(normalize_ocode_brand("Vs Code Settings"), "O Code Settings");
    assert_eq!(normalize_ocode_brand("VS Code - Insiders"), "O Code");
    assert_eq!(normalize_ocode_brand("VS Code - OSS"), "O Code");
    assert_eq!(normalize_ocode_brand("visual studio code"), "O Code");
}

#[test]
fn brand_normalization_preserves_technical_contexts() {
    assert_eq!(
        normalize_ocode_brand("code-oss-dev/package.json"),
        "code-oss-dev/package.json"
    );
    assert_eq!(normalize_ocode_brand("code-oss"), "code-oss");
    assert_eq!(
        normalize_ocode_brand("https://code.visualstudio.com/docs/getstarted"),
        "https://code.visualstudio.com/docs/getstarted"
    );
    assert_eq!(
        normalize_ocode_brand("https://aka.ms/vscode-scm"),
        "https://aka.ms/vscode-scm"
    );
    assert_eq!(
        normalize_ocode_brand("Visit https://code.visualstudio.com/docs for VS Code docs"),
        "Visit https://code.visualstudio.com/docs for O Code docs"
    );
    assert_eq!(
        normalize_ocode_brand("See https://example.com/Visual Studio Code"),
        "See https://example.com/Visual Studio Code"
    );
    assert_eq!(normalize_ocode_brand("ms-vscode.js-debug"), "ms-vscode.js-debug");
    assert_eq!(
        normalize_ocode_brand("ms-vscode.vscode-js-profile-table"),
        "ms-vscode.vscode-js-profile-table"
    );
    assert_eq!(
        normalize_ocode_brand("--vscode-editor-background"),
        "--vscode-editor-background"
    );
    assert_eq!(
        normalize_ocode_brand("vscode://file/home/user/project"),
        "vscode://file/home/user/project"
    );
    assert_eq!(normalize_ocode_brand("VSCODE_AUTHORITY"), "VSCODE_AUTHORITY");
    assert_eq!(normalize_ocode_brand("isVSCode"), "isVSCode");
    assert_eq!(normalize_ocode_brand("useVsCodeWatcher"), "useVsCodeWatcher");
    assert_eq!(normalize_ocode_brand("vscode.csharp"), "vscode.csharp");
    assert_eq!(
        normalize_ocode_brand("command:workbench.action.openSettings"),
        "command:workbench.action.openSettings"
    );
    assert_eq!(
        normalize_ocode_brand("/Applications/Visual Studio Code.app/Contents"),
        "/Applications/Visual Studio Code.app/Contents"
    );
    assert_eq!(
        normalize_ocode_brand("C:\\Program Files\\Microsoft VS Code\\resources"),
        "C:\\Program Files\\Microsoft VS Code\\resources"
    );
    assert_eq!(
        normalize_ocode_brand("/usr/share/code-oss/bin/code"),
        "/usr/share/code-oss/bin/code"
    );
    assert_eq!(
        normalize_ocode_brand("Open /Applications/Visual Studio Code.app"),
        "Open /Applications/Visual Studio Code.app"
    );
    assert_eq!(
        normalize_ocode_brand("[VS Code Release Notes](command:workbench.action.showCurrentReleaseNotes)"),
        "[O Code Release Notes](command:workbench.action.showCurrentReleaseNotes)"
    );
    assert_eq!(
        normalize_ocode_brand("[Switch to VS Code Insiders](https://aka.ms/vscode-insiders)"),
        "[Switch to O Code](https://aka.ms/vscode-insiders)"
    );
    assert_eq!(normalize_ocode_brand(""), "");
    assert_eq!(normalize_ocode_brand("Open File..."), "Open File...");
    assert_eq!(normalize_ocode_brand("Node.js and TypeScript"), "Node.js and TypeScript");
    assert_eq!(
        normalize_ocode_brand("Use --vscode-editor-background in VS Code"),
        "Use --vscode-editor-background in O Code"
    );
    assert_eq!(
        normalize_ocode_brand("Open vscode://file/VS Code with VS Code"),
        "Open vscode://file/VS Code with O Code"
    );
}

#[test]
fn sentence_detection_matches_ui_rules() {
    assert!(is_sentence("Controls the font size in pixels."));
    assert!(is_sentence("Are you sure you want to delete this file?"));
    assert!(is_sentence("Failed to save the file!"));
    assert!(is_sentence("This is a sentence."));
    assert!(!is_sentence("Open file..."));
    assert!(!is_sentence("Save as..."));
    assert!(!is_sentence("Find in files..."));
    assert!(!is_sentence("Save as…"));
    assert!(is_sentence("Waiting for Microsoft sign-in to complete..."));
    assert!(is_sentence("Opening the Git repository..."));
    assert!(is_sentence("Scanning folder for Git repositories..."));
    assert!(!is_sentence("$(sync) Syncing {0} with remote"));
    assert!(is_sentence("Line one\nLine two"));
    assert!(is_sentence("Line one\r\nLine two"));
    assert!(is_sentence("First sentence. Second sentence"));
    assert!(is_sentence("Are you done? Next step"));
    assert!(is_sentence("Wait! Stop now"));
    assert!(is_sentence("See Node.js. Learn more"));
    assert!(!is_sentence("Open file (e.g. package.json)"));
    assert!(!is_sentence("Open file (i.e. settings.json)"));
    for starter in [
        "Controls the font size",
        "Specifies the indentation width",
        "Enables automatic formatting",
        "Disables the extension",
        "Determines the color theme",
        "Configures connection settings",
        "Defines the default formatter",
        "Whether to show line numbers",
        "When enabled, this option runs tests",
        "If checked, files are saved automatically",
        "You can change this later",
        "This setting controls tabs",
        "Allows editing of the file",
        "Requires workspace trust",
        "Automatically saves on focus change",
        "Please wait",
        "Unable to open the file",
        "Failed to connect to server",
        "Could not find the symbol",
        "Cannot delete this folder",
        "Are you sure",
        "Do you want to continue",
        "Would you like to reload",
        "Make sure the file exists",
        "Click to open settings",
        "Select to enable notifications",
        "Press Enter to confirm",
        "Note: this setting is deprecated",
        "Represents the menu bar",
        "There is no other part in this window",
    ] {
        assert!(is_sentence(starter), "expected sentence: {starter}");
    }
    assert!(is_sentence("One two three four five six seven eight nine"));
    assert!(!is_sentence("One two three four five six seven eight"));
    assert!(is_sentence("Open file, edit text, save changes, close window, switch tab, reload"));
    assert!(!is_sentence("Open File"));
    assert!(!is_sentence("Find and Replace in Files"));
    assert!(!is_sentence("Sign In"));
    assert!(!is_sentence(""));
    assert!(!is_sentence("{0} {1} {2} {3} {4} {5} {6} {7} {8}"));
    assert!(!is_sentence("Open [file](command:workbench.action.openFile) in editor"));
    assert!(is_sentence("Open file; close window; switch tab; reload"));
    assert!(is_sentence("Type a command... then press Enter"));
    assert!(is_sentence("Waiting for playback to finish..."));
}

#[test]
fn non_prose_technical_detection() {
    for technical in [
        "",
        "   ",
        "...",
        ": ",
        "—",
        "→",
        "1.152.0",
        "v2.0",
        "2026",
        "1,000",
        "1.0.0-beta.1",
        "v1.2.3-beta.1",
        "#FF0000",
        "#fff",
        "#167ABF",
        "https://code.visualstudio.com/docs",
        "http://localhost:3000",
        "mailto:test@example.com",
        "/usr/bin",
        "C:\\Users\\user\\app",
        "./foo",
        "../bar",
        "~/project",
        "**/*.ts",
        "*.json",
        "src/**/*.d.ts",
        "Ctrl+Shift+P",
        "Cmd+K",
        "Alt+F4",
        "Shift+Enter",
        "Ctrl+K Ctrl+S",
        "Ctrl+,",
        "editor.fontSize",
        "workbench.colorTheme",
        "my_setting_name",
        "VSCODE_AUTHORITY",
        "camelCaseIdentifier",
        "iPhone",
        "macOS",
        "Node.js",
        ".gitignore",
        ".ipynb",
        "{0}",
        "%s",
        "{0} {1}",
        "$(sync)",
        "{\"a\": 1}",
        "[1, 2, 3]",
        "const x = 1",
        "x => x + 1",
        "/\\d+/g",
        "{0:label}",
        "%1$s",
        "$(sync) $(save)",
        "user@example.com",
        "@vscode",
    ] {
        assert!(
            is_non_prose_technical_string(technical),
            "expected technical string: {technical:?}"
        );
    }
    for prose in [
        "Open File...",
        "Open JSON file on macOS",
        "Find and Replace in Files",
        "O Code",
        "50% complete",
        "64-bit",
    ] {
        assert!(
            !is_non_prose_technical_string(prose),
            "expected non-technical string: {prose:?}"
        );
    }
}

#[test]
fn title_case_standard_command_labels() {
    assert_eq!(to_ocode_title_case("open file..."), "Open File...");
    assert_eq!(to_ocode_title_case("new file..."), "New File...");
    assert_eq!(to_ocode_title_case("clone git repository..."), "Clone Git Repository...");
    assert_eq!(to_ocode_title_case("save as..."), "Save As...");
    assert_eq!(to_ocode_title_case("find in files..."), "Find in Files...");
    assert_eq!(to_ocode_title_case("open folder"), "Open Folder");
    assert_eq!(to_ocode_title_case("close window"), "Close Window");
    assert_eq!(to_ocode_title_case("zoom in"), "Zoom In");
    assert_eq!(to_ocode_title_case("reset zoom"), "Reset Zoom");
}

#[test]
fn title_case_keeps_conjunctions_lowercase_and_caps_boundaries() {
    assert_eq!(to_ocode_title_case("find and replace in files"), "Find and Replace in Files");
    assert_eq!(to_ocode_title_case("add folder to workspace..."), "Add Folder to Workspace...");
    assert_eq!(to_ocode_title_case("go to definition"), "Go to Definition");
    assert_eq!(to_ocode_title_case("copy path of file"), "Copy Path of File");
    assert_eq!(to_ocode_title_case("run and debug"), "Run and Debug");
    assert_eq!(to_ocode_title_case("search with regex"), "Search with Regex");
    assert_eq!(to_ocode_title_case("format on save"), "Format on Save");
    assert_eq!(to_ocode_title_case("open in new window"), "Open in New Window");
    assert_eq!(to_ocode_title_case("install extension from vsix"), "Install Extension from VSIX");
    assert_eq!(to_ocode_title_case("open from command line"), "Open from Command Line");
    assert_eq!(to_ocode_title_case("filter by tag or author"), "Filter by Tag or Author");
    assert_eq!(to_ocode_title_case("Apple and Android vs iOS"), "Apple and Android vs iOS");
    assert_eq!(to_ocode_title_case("in progress"), "In Progress");
    assert_eq!(to_ocode_title_case("sign in"), "Sign In");
    assert_eq!(to_ocode_title_case("o code: connect to remote"), "O Code: Connect to Remote");
    assert_eq!(to_ocode_title_case("o code: in progress"), "O Code: In Progress");
    assert_eq!(to_ocode_title_case("open (in new window)"), "Open (In New Window)");
    assert_eq!(to_ocode_title_case("open [in browser]"), "Open [In Browser]");
    assert_eq!(to_ocode_title_case("key/value"), "Key/Value");
    assert_eq!(to_ocode_title_case("settings — for user"), "Settings — For User");
    assert_eq!(to_ocode_title_case("menu: and more"), "Menu: And More");
    assert_eq!(to_ocode_title_case("sign-in"), "Sign-In");
}

#[test]
fn title_case_does_not_touch_sentences_and_normalizes_brand() {
    assert_eq!(
        to_ocode_title_case("Controls the font size in pixels."),
        "Controls the font size in pixels."
    );
    assert_eq!(
        to_ocode_title_case("Are you sure you want to delete this file?"),
        "Are you sure you want to delete this file?"
    );
    assert_eq!(
        to_ocode_title_case("Visual Studio Code failed to save the file."),
        "O Code failed to save the file."
    );
    assert_eq!(
        to_ocode_title_case("When enabled, VS Code installs pre-release extensions."),
        "When enabled, O Code installs pre-release extensions."
    );
    assert_eq!(
        to_ocode_title_case("Unable to open file: VS Code is busy."),
        "Unable to open file: O Code is busy."
    );
    assert_eq!(
        to_ocode_title_case("This is a multi-line\ndescription for VS Code."),
        "This is a multi-line\ndescription for O Code."
    );
    assert_eq!(to_ocode_title_case("Note: VS Code will restart."), "Note: O Code will restart.");
    assert_eq!(to_ocode_title_case("Make sure VS Code is installed"), "Make sure O Code is installed");
    assert_eq!(to_ocode_title_case("Open VS Code"), "Open O Code");
    assert_eq!(to_ocode_title_case("open vs code"), "Open O Code");
    assert_eq!(to_ocode_title_case("Welcome to Visual Studio Code"), "Welcome to O Code");
    assert_eq!(to_ocode_title_case("Code - OSS settings"), "O Code Settings");
    assert_eq!(to_ocode_title_case("Get started with VS Code"), "Get Started with O Code");
    assert_eq!(to_ocode_title_case("Open Visual Studio Code - Insiders"), "Open O Code");
}

#[test]
fn title_case_mnemonics_placeholders_and_contractions() {
    assert_eq!(to_ocode_title_case("&&Save as..."), "&&Save As...");
    assert_eq!(to_ocode_title_case("Open &file..."), "Open &File...");
    assert_eq!(to_ocode_title_case("Open &in terminal"), "Open &in Terminal");
    assert_eq!(to_ocode_title_case("&in terminal"), "&In Terminal");
    assert_eq!(to_ocode_title_case("Clos&&e Window"), "Clos&&e Window");
    assert_eq!(to_ocode_title_case("clos&&e window"), "Clos&&e Window");
    assert_eq!(
        to_ocode_title_case("$(sync) Syncing {0} with remote"),
        "$(sync) Syncing {0} with Remote"
    );
    assert_eq!(to_ocode_title_case("Open {0} in {1}"), "Open {0} in {1}");
    assert_eq!(to_ocode_title_case("Open {0} for {1}"), "Open {0} for {1}");
    assert_eq!(to_ocode_title_case("{0} of {1}"), "{0} of {1}");
    assert_eq!(to_ocode_title_case("$(sync) {0}"), "$(sync) {0}");
    assert_eq!(to_ocode_title_case("Replace %s with %d"), "Replace %s with %d");
    assert_eq!(to_ocode_title_case("${publisher}.${name}"), "${publisher}.${name}");
    assert_eq!(to_ocode_title_case("Don't save"), "Don't Save");
    assert_eq!(to_ocode_title_case("don't save"), "Don't Save");
    assert_eq!(to_ocode_title_case("DON'T SAVE"), "Don't Save");
    assert_eq!(to_ocode_title_case("isn't enabled"), "Isn't Enabled");
    assert_eq!(to_ocode_title_case("can't connect to {0}"), "Can't Connect to {0}");
    assert_eq!(to_ocode_title_case("you're signed in"), "You're Signed In");
    assert_eq!(to_ocode_title_case("let's connect"), "Let's Connect");
}

#[test]
fn title_case_canonical_terms_hyphens_and_acronyms() {
    assert_eq!(to_ocode_title_case("Open JSON file on macOS"), "Open JSON File on macOS");
    assert_eq!(to_ocode_title_case("Open GitHub repository"), "Open GitHub Repository");
    assert_eq!(to_ocode_title_case("Open GitLab project"), "Open GitLab Project");
    assert_eq!(to_ocode_title_case("Install npm package with pnpm"), "Install npm Package with pnpm");
    assert_eq!(
        to_ocode_title_case("Run PowerShell script on Windows"),
        "Run PowerShell Script on Windows"
    );
    assert_eq!(
        to_ocode_title_case("Export UTF-8 file as YAML or TOML"),
        "Export UTF-8 File as YAML or TOML"
    );
    assert_eq!(to_ocode_title_case("Copy URL to clipboard"), "Copy URL to Clipboard");
    assert_eq!(to_ocode_title_case("Show APIs and URLs"), "Show APIs and URLs");
    assert_eq!(to_ocode_title_case("Connect via SSH to WSL"), "Connect via SSH to WSL");
    assert_eq!(to_ocode_title_case("Open OpenVSX marketplace"), "Open OpenVSX Marketplace");
    assert_eq!(to_ocode_title_case("Use MCP server with AI and LLM"), "Use MCP Server with AI and LLM");
    assert_eq!(
        to_ocode_title_case("Convert HTML, CSS and SCSS to SVG"),
        "Convert HTML, CSS and SCSS to SVG"
    );
    assert_eq!(to_ocode_title_case("Read JSONC and YAML settings"), "Read JSONC and YAML Settings");
    assert_eq!(to_ocode_title_case("Enable ZDR mode"), "Enable ZDR Mode");
    assert_eq!(to_ocode_title_case("Open file on iOS"), "Open File on iOS");
    assert_eq!(
        to_ocode_title_case("Use intellisense to improve coding"),
        "Use IntelliSense to Improve Coding"
    );
    assert_eq!(to_ocode_title_case("auto-save"), "Auto-Save");
    assert_eq!(to_ocode_title_case("read-only"), "Read-Only");
    assert_eq!(to_ocode_title_case("side-by-side"), "Side-By-Side");
    assert_eq!(to_ocode_title_case("64-bit"), "64-Bit");
    assert_eq!(to_ocode_title_case("UTF-8 and UTF-16"), "UTF-8 and UTF-16");
    assert_eq!(to_ocode_title_case("e-mail"), "E-Mail");
    assert_eq!(to_ocode_title_case("Open File (HEAD)"), "Open File (HEAD)");
    assert_eq!(to_ocode_title_case("PHP Language Basics"), "PHP Language Basics");
    assert_eq!(to_ocode_title_case("HLSL Language Basics"), "HLSL Language Basics");
    assert_eq!(to_ocode_title_case("Azure US Government"), "Azure US Government");
    assert_eq!(to_ocode_title_case("Git SCM Integration"), "Git SCM Integration");
    assert_eq!(to_ocode_title_case("Install LESS compiler"), "Install LESS Compiler");
    assert_eq!(
        to_ocode_title_case("Open IPYNB File In Notebook Editor"),
        "Open IPYNB File in Notebook Editor"
    );
    assert_eq!(to_ocode_title_case("Show less"), "Show Less");
    assert_eq!(
        to_ocode_title_case("Get started with JavaScript and Node.js"),
        "Get Started with JavaScript and Node.js"
    );
    assert_eq!(to_ocode_title_case("OPEN FILE"), "Open File");
    assert_eq!(to_ocode_title_case("OPEN JSON FILE"), "Open JSON File");
    assert_eq!(to_ocode_title_case("OVR"), "OVR");
    assert_eq!(to_ocode_title_case("LESS"), "LESS");
    assert_eq!(to_ocode_title_case("OK"), "OK");
    assert_eq!(to_ocode_title_case("ok"), "OK");
}

#[test]
fn title_case_turkish_orthography_and_conjunctions() {
    assert_eq!(to_ocode_title_case("dosya ve klasör için ayarlar"), "Dosya ve Klasör için Ayarlar");
    assert_eq!(to_ocode_title_case("dosya ile ayarlar"), "Dosya ile Ayarlar");
    assert_eq!(
        to_ocode_title_case("ayarlar ve tercihler gibi seçenekler"),
        "Ayarlar ve Tercihler gibi Seçenekler"
    );
    assert_eq!(to_ocode_title_case("için"), "İçin");
    assert_eq!(
        to_ocode_title_case("izin ile ilgili ayarlar"),
        "İzin ile İlgili Ayarlar"
    );
    assert_eq!(
        to_ocode_title_case("DOSYA VE KLASÖR İÇİN AYARLAR"),
        "Dosya ve Klasör için Ayarlar"
    );
    assert_eq!(
        to_ocode_title_case("işlem ve ayarlar için iletişim"),
        "İşlem ve Ayarlar için İletişim"
    );
    assert_eq!(to_ocode_title_case("ayarlar ve tercihler"), "Ayarlar ve Tercihler");
    assert_eq!(to_ocode_title_case("İÇİN"), "İçin");
    assert_eq!(to_ocode_title_case("içerik güvenliği ve gizlilik"), "İçerik Güvenliği ve Gizlilik");
    assert_eq!(to_ocode_title_case("ağ bağlantısı için ayarlar"), "Ağ Bağlantısı için Ayarlar");
    assert_eq!(to_turkish_lowercase("IŞIK İÇİN İSTANBUL"), "ışık için istanbul");
    assert_eq!(to_turkish_uppercase("ışık için istanbul"), "IŞIK İÇİN İSTANBUL");
    assert!(is_turkish_context("dosya ve klasör"));
    assert!(is_turkish_context("ayarlar ile tercihler"));
    assert!(!is_turkish_context("open file"));
    assert!(!is_turkish_context("find and replace in files"));
    // Idempotence on already title-cased English and Turkish titles.
    assert_eq!(to_ocode_title_case("Find and Replace in Files"), "Find and Replace in Files");
    assert_eq!(to_ocode_title_case("Dosya ve Klasör için Ayarlar"), "Dosya ve Klasör için Ayarlar");
}

#[test]
fn title_case_technical_tokens_preserved_inside_titles() {
    assert_eq!(to_ocode_title_case("Open package.json file"), "Open package.json File");
    assert_eq!(
        to_ocode_title_case("Open https://example.com in browser"),
        "Open https://example.com in Browser"
    );
    assert_eq!(
        to_ocode_title_case("Run `npm install` in terminal"),
        "Run `npm install` in Terminal"
    );
    assert_eq!(to_ocode_title_case("Use Ctrl+Shift+P to open"), "Use Ctrl+Shift+P to Open");
    assert_eq!(
        to_ocode_title_case("Open file (e.g. package.json)"),
        "Open File (e.g. package.json)"
    );
    assert_eq!(
        to_ocode_title_case("Toggle [in editor](command:workbench.action.toggle)"),
        "Toggle [In Editor](command:workbench.action.toggle)"
    );
    assert_eq!(to_ocode_title_case("Set --vscode-foo flag"), "Set --vscode-foo Flag");
    assert_eq!(to_ocode_title_case("Add to .gitignore"), "Add to .gitignore");
    assert_eq!(to_ocode_title_case(".ipynb Support"), ".ipynb Support");
    assert_eq!(to_ocode_title_case(".js / .ts"), ".js / .ts");
    assert_eq!(to_ocode_title_case("Set GIT_ASKPASS value"), "Set GIT_ASKPASS Value");
    assert_eq!(
        to_ocode_title_case("Go to Project Configuration (jsconfig / tsconfig)"),
        "Go to Project Configuration (jsconfig / tsconfig)"
    );
    assert_eq!(to_ocode_title_case("{0}ms"), "{0}ms");
    assert_eq!(to_ocode_title_case("{0}s"), "{0}s");
    assert_eq!(to_ocode_title_case("{0}ms ago"), "{0}ms Ago");
    assert_eq!(to_ocode_title_case("editor.fontSize"), "editor.fontSize");
    assert_eq!(to_ocode_title_case("workbench.colorTheme"), "workbench.colorTheme");
    assert_eq!(to_ocode_title_case("https://code.visualstudio.com"), "https://code.visualstudio.com");
    assert_eq!(to_ocode_title_case("Ctrl+Shift+P"), "Ctrl+Shift+P");
    assert_eq!(to_ocode_title_case("Cmd+K"), "Cmd+K");
    assert_eq!(to_ocode_title_case("/usr/bin/code"), "/usr/bin/code");
    assert_eq!(to_ocode_title_case("**/*.ts"), "**/*.ts");
    assert_eq!(to_ocode_title_case("$(sync)"), "$(sync)");
    assert_eq!(to_ocode_title_case("{0}"), "{0}");
    assert_eq!(to_ocode_title_case("1.152.0"), "1.152.0");
    assert_eq!(to_ocode_title_case("my_setting_name"), "my_setting_name");
    assert_eq!(to_ocode_title_case("VSCode"), "O Code");
    assert_eq!(to_ocode_title_case("--vscode-editor-background"), "--vscode-editor-background");
    assert_eq!(to_ocode_title_case("Ask @vscode"), "Ask @vscode");
    assert_eq!(to_ocode_title_case("Contact user@example.com"), "Contact user@example.com");
    assert_eq!(to_ocode_title_case("Run 3d view"), "Run 3d View");
    assert_eq!(to_ocode_title_case("Open 3d view"), "Open 3d View");
}

#[test]
fn title_case_edge_cases_and_punctuation() {
    assert_eq!(to_ocode_title_case("open the settings"), "Open the Settings");
    assert_eq!(to_ocode_title_case("a file in {0}"), "A File in {0}");
    assert_eq!(to_ocode_title_case("100% complete"), "100% Complete");
    assert_eq!(to_ocode_title_case("1st edition"), "1st Edition");
    assert_eq!(to_ocode_title_case("3d view"), "3d View");
    assert_eq!(to_ocode_title_case("v2.0"), "v2.0");
    assert_eq!(to_ocode_title_case("or"), "Or");
    assert_eq!(to_ocode_title_case("on"), "On");
    assert_eq!(to_ocode_title_case(" and "), " and ");
    assert_eq!(
        to_ocode_title_case(" to access all VS Code commands."),
        " to access all O Code commands."
    );
    assert_eq!(to_ocode_title_case("Rock & Roll"), "Rock & Roll");
    assert_eq!(to_ocode_title_case("cats & dogs"), "Cats & Dogs");
    assert_eq!(to_ocode_title_case("Open 'file' in terminal"), "Open 'File' in Terminal");
    assert_eq!(
        to_ocode_title_case("Open {0}, {1} and {2}"),
        "Open {0}, {1} and {2}"
    );
    assert_eq!(to_ocode_title_case("Compare {0} with {1}"), "Compare {0} with {1}");
    assert_eq!(to_ocode_title_case("Switch {0} and {1}"), "Switch {0} and {1}");
    assert_eq!(to_ocode_title_case("open — in browser"), "Open — In Browser");
    assert_eq!(to_ocode_title_case("open – for user"), "Open – For User");
    assert_eq!(to_ocode_title_case("read-only mode"), "Read-Only Mode");
    assert_eq!(to_ocode_title_case("option: in and out"), "Option: In and Out");
    assert_eq!(to_ocode_title_case("open [in browser] now"), "Open [In Browser] Now");
    assert_eq!(to_ocode_title_case("**bold text**"), "**Bold Text**");
    assert_eq!(to_ocode_title_case("Run `git status` now"), "Run `git status` Now");
    assert_eq!(
        to_ocode_title_case("Open [file](command:workbench.action.openFile) in editor"),
        "Open [File](command:workbench.action.openFile) in Editor"
    );
    assert_eq!(to_ocode_title_case("Save && Exit"), "Save && Exit");
    assert_eq!(to_ocode_title_case("Copy & paste"), "Copy & Paste");
    assert_eq!(to_ocode_title_case("&file"), "&File");
    assert_eq!(to_ocode_title_case("Copy &amp; paste"), "Copy &amp; Paste");
    assert_eq!(to_ocode_title_case(" the "), " the ");
    assert_eq!(to_ocode_title_case(" of "), " of ");
    assert_eq!(to_ocode_title_case("  Open file...  "), "  Open file...  ");
}
