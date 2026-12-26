/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { isNonProseTechnicalString, isSentence, normalizeOCodeBrand, toOCodeTitleCase } from '../../common/ocodeTitleCase.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from './utils.js';

suite('O Code Title Case & Brand Normalization', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	suite('normalizeOCodeBrand', () => {

		test('replaces Visual Studio Code variants', () => {
			assert.strictEqual(normalizeOCodeBrand('Visual Studio Code'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('Visual Studio Code - Insiders'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('Visual Studio Code - Exploration'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('Welcome to Visual Studio Code'), 'Welcome to O Code');
			assert.strictEqual(normalizeOCodeBrand('Visual Studio Code\'s extensions'), 'O Code\'s extensions');
			assert.strictEqual(normalizeOCodeBrand('Get Started with Visual Studio Code for the Web'), 'Get Started with O Code for the Web');
		});

		test('replaces VS Code variants', () => {
			assert.strictEqual(normalizeOCodeBrand('VS Code'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('VS Code Insiders'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('VS Code Desktop'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('Welcome to VS Code'), 'Welcome to O Code');
			assert.strictEqual(normalizeOCodeBrand('Open VS Code for the Web'), 'Open O Code for the Web');
			assert.strictEqual(normalizeOCodeBrand('VS Code\'s power-ups'), 'O Code\'s power-ups');
			assert.strictEqual(normalizeOCodeBrand('vs code'), 'O Code');
		});

		test('replaces Code - OSS variants', () => {
			assert.strictEqual(normalizeOCodeBrand('Code - OSS'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('Code - OSS Dev'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('Code OSS'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('Microsoft Code OSS'), 'Microsoft O Code');
		});

		test('does not corrupt code-oss identifiers, package names, or paths', () => {
			assert.strictEqual(normalizeOCodeBrand('code-oss'), 'code-oss');
			assert.strictEqual(normalizeOCodeBrand('code-oss-dev'), 'code-oss-dev');
			assert.strictEqual(normalizeOCodeBrand('code-oss-dev/package.json'), 'code-oss-dev/package.json');
		});

		test('replaces standalone VSCode word', () => {
			assert.strictEqual(normalizeOCodeBrand('Gulp support for VSCode'), 'Gulp support for O Code');
			assert.strictEqual(normalizeOCodeBrand('Extension to add Gulp capabilities to VSCode.'), 'Extension to add Gulp capabilities to O Code.');
		});

		test('replaces multiple brand occurrences', () => {
			assert.strictEqual(
				normalizeOCodeBrand('VS Code, Visual Studio Code and Code - OSS'),
				'O Code, O Code and O Code'
			);
		});

		test('is idempotent for O Code', () => {
			assert.strictEqual(normalizeOCodeBrand('O Code'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('Welcome to O Code'), 'Welcome to O Code');
		});

		test('preserves URLs', () => {
			assert.strictEqual(normalizeOCodeBrand('https://code.visualstudio.com/docs/getstarted'), 'https://code.visualstudio.com/docs/getstarted');
			assert.strictEqual(normalizeOCodeBrand('https://aka.ms/vscode-scm'), 'https://aka.ms/vscode-scm');
			assert.strictEqual(normalizeOCodeBrand('Visit https://code.visualstudio.com/docs for VS Code docs'), 'Visit https://code.visualstudio.com/docs for O Code docs');
			assert.strictEqual(normalizeOCodeBrand('See https://example.com/Visual Studio Code'), 'See https://example.com/Visual Studio Code');
		});

		test('preserves extension IDs, CSS variables, protocol schemes and identifiers', () => {
			assert.strictEqual(normalizeOCodeBrand('ms-vscode.js-debug'), 'ms-vscode.js-debug');
			assert.strictEqual(normalizeOCodeBrand('ms-vscode.vscode-js-profile-table'), 'ms-vscode.vscode-js-profile-table');
			assert.strictEqual(normalizeOCodeBrand('--vscode-editor-background'), '--vscode-editor-background');
			assert.strictEqual(normalizeOCodeBrand('vscode://file/home/user/project'), 'vscode://file/home/user/project');
			assert.strictEqual(normalizeOCodeBrand('VSCODE_AUTHORITY'), 'VSCODE_AUTHORITY');
			assert.strictEqual(normalizeOCodeBrand('isVSCode'), 'isVSCode');
			assert.strictEqual(normalizeOCodeBrand('useVsCodeWatcher'), 'useVsCodeWatcher');
			assert.strictEqual(normalizeOCodeBrand('vscode.csharp'), 'vscode.csharp');
			assert.strictEqual(normalizeOCodeBrand('command:workbench.action.openSettings'), 'command:workbench.action.openSettings');
		});

		test('preserves file paths', () => {
			assert.strictEqual(normalizeOCodeBrand('/Applications/Visual Studio Code.app/Contents'), '/Applications/Visual Studio Code.app/Contents');
			assert.strictEqual(normalizeOCodeBrand('C:\\Program Files\\Microsoft VS Code\\resources'), 'C:\\Program Files\\Microsoft VS Code\\resources');
			assert.strictEqual(normalizeOCodeBrand('/usr/share/code-oss/bin/code'), '/usr/share/code-oss/bin/code');
			assert.strictEqual(normalizeOCodeBrand('Open /Applications/Visual Studio Code.app'), 'Open /Applications/Visual Studio Code.app');
		});

		test('preserves markdown link destinations while normalizing link labels', () => {
			assert.strictEqual(
				normalizeOCodeBrand('[VS Code Release Notes](command:workbench.action.showCurrentReleaseNotes)'),
				'[O Code Release Notes](command:workbench.action.showCurrentReleaseNotes)'
			);
			assert.strictEqual(
				normalizeOCodeBrand('[Switch to VS Code Insiders](https://aka.ms/vscode-insiders)'),
				'[Switch to O Code](https://aka.ms/vscode-insiders)'
			);
		});

		test('handles empty strings and non-brand text', () => {
			assert.strictEqual(normalizeOCodeBrand(''), '');
			assert.strictEqual(normalizeOCodeBrand('Open File...'), 'Open File...');
			assert.strictEqual(normalizeOCodeBrand('Node.js and TypeScript'), 'Node.js and TypeScript');
		});

		test('preserves technical tokens while normalizing other brands in the same text', () => {
			assert.strictEqual(
				normalizeOCodeBrand('Use --vscode-editor-background in VS Code'),
				'Use --vscode-editor-background in O Code'
			);
			assert.strictEqual(
				normalizeOCodeBrand('Open vscode://file/VS Code with VS Code'),
				'Open vscode://file/VS Code with O Code'
			);
		});

		test('handles lowercase and mixed brand casing', () => {
			assert.strictEqual(normalizeOCodeBrand('visual studio code'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('Vs Code Settings'), 'O Code Settings');
			assert.strictEqual(normalizeOCodeBrand('VS Code - Insiders'), 'O Code');
			assert.strictEqual(normalizeOCodeBrand('VS Code - OSS'), 'O Code');
		});
	});

	suite('isSentence', () => {

		test('detects sentences ending with sentence punctuation', () => {
			assert.strictEqual(isSentence('Controls the font size in pixels.'), true);
			assert.strictEqual(isSentence('Are you sure you want to delete this file?'), true);
			assert.strictEqual(isSentence('Failed to save the file!'), true);
			assert.strictEqual(isSentence('This is a sentence.'), true);
		});

		test('does not treat ellipsis labels as sentences', () => {
			assert.strictEqual(isSentence('Open file...'), false);
			assert.strictEqual(isSentence('Save as...'), false);
			assert.strictEqual(isSentence('Find in files...'), false);
			assert.strictEqual(isSentence('Save as…'), false);
		});

		test('detects gerund progress sentences ending with ellipsis', () => {
			assert.strictEqual(isSentence('Waiting for Microsoft sign-in to complete...'), true);
			assert.strictEqual(isSentence('Opening the Git repository...'), true);
			assert.strictEqual(isSentence('Scanning folder for Git repositories...'), true);
			assert.strictEqual(isSentence('$(sync) Syncing {0} with remote'), false);
		});

		test('detects multi-line prose', () => {
			assert.strictEqual(isSentence('Line one\nLine two'), true);
			assert.strictEqual(isSentence('Line one\r\nLine two'), true);
		});

		test('detects internal sentence breaks', () => {
			assert.strictEqual(isSentence('First sentence. Second sentence'), true);
			assert.strictEqual(isSentence('Are you done? Next step'), true);
			assert.strictEqual(isSentence('Wait! Stop now'), true);
			assert.strictEqual(isSentence('See Node.js. Learn more'), true);
		});

		test('ignores abbreviation periods when checking internal breaks', () => {
			assert.strictEqual(isSentence('Open file (e.g. package.json)'), false);
			assert.strictEqual(isSentence('Open file (i.e. settings.json)'), false);
		});

		test('detects prose starter patterns', () => {
			assert.strictEqual(isSentence('Controls the font size'), true);
			assert.strictEqual(isSentence('Specifies the indentation width'), true);
			assert.strictEqual(isSentence('Enables automatic formatting'), true);
			assert.strictEqual(isSentence('Disables the extension'), true);
			assert.strictEqual(isSentence('Determines the color theme'), true);
			assert.strictEqual(isSentence('Configures connection settings'), true);
			assert.strictEqual(isSentence('Defines the default formatter'), true);
			assert.strictEqual(isSentence('Whether to show line numbers'), true);
			assert.strictEqual(isSentence('When enabled, this option runs tests'), true);
			assert.strictEqual(isSentence('If checked, files are saved automatically'), true);
			assert.strictEqual(isSentence('You can change this later'), true);
			assert.strictEqual(isSentence('This setting controls tabs'), true);
			assert.strictEqual(isSentence('Allows editing of the file'), true);
			assert.strictEqual(isSentence('Requires workspace trust'), true);
			assert.strictEqual(isSentence('Automatically saves on focus change'), true);
			assert.strictEqual(isSentence('Please wait'), true);
			assert.strictEqual(isSentence('Unable to open the file'), true);
			assert.strictEqual(isSentence('Failed to connect to server'), true);
			assert.strictEqual(isSentence('Could not find the symbol'), true);
			assert.strictEqual(isSentence('Cannot delete this folder'), true);
			assert.strictEqual(isSentence('Are you sure'), true);
			assert.strictEqual(isSentence('Do you want to continue'), true);
			assert.strictEqual(isSentence('Would you like to reload'), true);
			assert.strictEqual(isSentence('Make sure the file exists'), true);
			assert.strictEqual(isSentence('Click to open settings'), true);
			assert.strictEqual(isSentence('Select to enable notifications'), true);
			assert.strictEqual(isSentence('Press Enter to confirm'), true);
			assert.strictEqual(isSentence('Note: this setting is deprecated'), true);
			assert.strictEqual(isSentence('Represents the menu bar'), true);
			assert.strictEqual(isSentence('There is no other part in this window'), true);
		});

		test('detects long clauses and sentence punctuation with 6+ words', () => {
			assert.strictEqual(isSentence('One two three four five six seven eight nine'), true);
			assert.strictEqual(isSentence('One two three four five six seven eight'), false);
			assert.strictEqual(isSentence('Open file, edit text, save changes, close window, switch tab, reload'), true);
		});

		test('returns false for short UI labels', () => {
			assert.strictEqual(isSentence('Open File'), false);
			assert.strictEqual(isSentence('Find and Replace in Files'), false);
			assert.strictEqual(isSentence('Sign In'), false);
			assert.strictEqual(isSentence(''), false);
		});

		test('does not count placeholders, codicons or markdown URLs as prose words', () => {
			assert.strictEqual(isSentence('{0} {1} {2} {3} {4} {5} {6} {7} {8}'), false);
			assert.strictEqual(isSentence('$(sync) Syncing {0} with remote'), false);
			assert.strictEqual(isSentence('Open [file](command:workbench.action.openFile) in editor'), false);
		});

		test('detects sentence fragments with sentence punctuation', () => {
			assert.strictEqual(isSentence('Open file; close window; switch tab; reload'), true);
			assert.strictEqual(isSentence('Type a command... then press Enter'), true);
			assert.strictEqual(isSentence('Waiting for playback to finish...'), true);
		});
	});

	suite('isNonProseTechnicalString', () => {

		test('detects empty, whitespace and pure symbols', () => {
			assert.strictEqual(isNonProseTechnicalString(''), true);
			assert.strictEqual(isNonProseTechnicalString('   '), true);
			assert.strictEqual(isNonProseTechnicalString('...'), true);
			assert.strictEqual(isNonProseTechnicalString(': '), true);
			assert.strictEqual(isNonProseTechnicalString('—'), true);
			assert.strictEqual(isNonProseTechnicalString('→'), true);
		});

		test('detects numbers and versions', () => {
			assert.strictEqual(isNonProseTechnicalString('1.152.0'), true);
			assert.strictEqual(isNonProseTechnicalString('v2.0'), true);
			assert.strictEqual(isNonProseTechnicalString('2026'), true);
			assert.strictEqual(isNonProseTechnicalString('1,000'), true);
			assert.strictEqual(isNonProseTechnicalString('1.0.0-beta.1'), true);
		});

		test('detects hex colors', () => {
			assert.strictEqual(isNonProseTechnicalString('#FF0000'), true);
			assert.strictEqual(isNonProseTechnicalString('#fff'), true);
			assert.strictEqual(isNonProseTechnicalString('#167ABF'), true);
		});

		test('detects URLs and schemes', () => {
			assert.strictEqual(isNonProseTechnicalString('https://code.visualstudio.com/docs'), true);
			assert.strictEqual(isNonProseTechnicalString('http://localhost:3000'), true);
			assert.strictEqual(isNonProseTechnicalString('mailto:test@example.com'), true);
		});

		test('detects file paths and globs', () => {
			assert.strictEqual(isNonProseTechnicalString('/usr/bin'), true);
			assert.strictEqual(isNonProseTechnicalString('C:\\Users\\user\\app'), true);
			assert.strictEqual(isNonProseTechnicalString('./foo'), true);
			assert.strictEqual(isNonProseTechnicalString('../bar'), true);
			assert.strictEqual(isNonProseTechnicalString('~/project'), true);
			assert.strictEqual(isNonProseTechnicalString('**/*.ts'), true);
			assert.strictEqual(isNonProseTechnicalString('*.json'), true);
			assert.strictEqual(isNonProseTechnicalString('src/**/*.d.ts'), true);
		});

		test('detects keyboard shortcuts', () => {
			assert.strictEqual(isNonProseTechnicalString('Ctrl+Shift+P'), true);
			assert.strictEqual(isNonProseTechnicalString('Cmd+K'), true);
			assert.strictEqual(isNonProseTechnicalString('Alt+F4'), true);
			assert.strictEqual(isNonProseTechnicalString('Shift+Enter'), true);
			assert.strictEqual(isNonProseTechnicalString('Ctrl+K Ctrl+S'), true);
			assert.strictEqual(isNonProseTechnicalString('Ctrl+,'), true);
		});

		test('detects identifiers', () => {
			assert.strictEqual(isNonProseTechnicalString('editor.fontSize'), true);
			assert.strictEqual(isNonProseTechnicalString('workbench.colorTheme'), true);
			assert.strictEqual(isNonProseTechnicalString('my_setting_name'), true);
			assert.strictEqual(isNonProseTechnicalString('VSCODE_AUTHORITY'), true);
			assert.strictEqual(isNonProseTechnicalString('camelCaseIdentifier'), true);
			assert.strictEqual(isNonProseTechnicalString('iPhone'), true);
			assert.strictEqual(isNonProseTechnicalString('macOS'), true);
			assert.strictEqual(isNonProseTechnicalString('Node.js'), true);
			assert.strictEqual(isNonProseTechnicalString('.gitignore'), true);
			assert.strictEqual(isNonProseTechnicalString('.ipynb'), true);
		});

		test('detects placeholders, codicons, JSON and code snippets', () => {
			assert.strictEqual(isNonProseTechnicalString('{0}'), true);
			assert.strictEqual(isNonProseTechnicalString('%s'), true);
			assert.strictEqual(isNonProseTechnicalString('{0} {1}'), true);
			assert.strictEqual(isNonProseTechnicalString('$(sync)'), true);
			assert.strictEqual(isNonProseTechnicalString('{"a": 1}'), true);
			assert.strictEqual(isNonProseTechnicalString('[1, 2, 3]'), true);
			assert.strictEqual(isNonProseTechnicalString('const x = 1'), true);
			assert.strictEqual(isNonProseTechnicalString('x => x + 1'), true);
			assert.strictEqual(isNonProseTechnicalString('/\\d+/g'), true);
		});

		test('returns false for prose labels and titles', () => {
			assert.strictEqual(isNonProseTechnicalString('Open File...'), false);
			assert.strictEqual(isNonProseTechnicalString('Open JSON file on macOS'), false);
			assert.strictEqual(isNonProseTechnicalString('Find and Replace in Files'), false);
			assert.strictEqual(isNonProseTechnicalString('O Code'), false);
			assert.strictEqual(isNonProseTechnicalString('50% complete'), false);
			assert.strictEqual(isNonProseTechnicalString('64-bit'), false);
		});

		test('detects additional placeholder and codicon combinations', () => {
			assert.strictEqual(isNonProseTechnicalString('{0:label}'), true);
			assert.strictEqual(isNonProseTechnicalString('%1$s'), true);
			assert.strictEqual(isNonProseTechnicalString('$(sync) $(save)'), true);
			assert.strictEqual(isNonProseTechnicalString('v1.2.3-beta.1'), true);
		});
	});

	suite('toOCodeTitleCase', () => {

		test('applies Title Case to standard command labels', () => {
			assert.strictEqual(toOCodeTitleCase('open file...'), 'Open File...');
			assert.strictEqual(toOCodeTitleCase('new file...'), 'New File...');
			assert.strictEqual(toOCodeTitleCase('clone git repository...'), 'Clone Git Repository...');
			assert.strictEqual(toOCodeTitleCase('save as...'), 'Save As...');
			assert.strictEqual(toOCodeTitleCase('find in files...'), 'Find in Files...');
			assert.strictEqual(toOCodeTitleCase('open folder'), 'Open Folder');
			assert.strictEqual(toOCodeTitleCase('close window'), 'Close Window');
			assert.strictEqual(toOCodeTitleCase('zoom in'), 'Zoom In');
			assert.strictEqual(toOCodeTitleCase('reset zoom'), 'Reset Zoom');
		});

		test('keeps conjunctions and prepositions lowercase mid-title', () => {
			assert.strictEqual(toOCodeTitleCase('find and replace in files'), 'Find and Replace in Files');
			assert.strictEqual(toOCodeTitleCase('add folder to workspace...'), 'Add Folder to Workspace...');
			assert.strictEqual(toOCodeTitleCase('go to definition'), 'Go to Definition');
			assert.strictEqual(toOCodeTitleCase('copy path of file'), 'Copy Path of File');
			assert.strictEqual(toOCodeTitleCase('run and debug'), 'Run and Debug');
			assert.strictEqual(toOCodeTitleCase('search with regex'), 'Search with Regex');
			assert.strictEqual(toOCodeTitleCase('format on save'), 'Format on Save');
			assert.strictEqual(toOCodeTitleCase('open in new window'), 'Open in New Window');
			assert.strictEqual(toOCodeTitleCase('install extension from vsix'), 'Install Extension from VSIX');
			assert.strictEqual(toOCodeTitleCase('open from command line'), 'Open from Command Line');
			assert.strictEqual(toOCodeTitleCase('filter by tag or author'), 'Filter by Tag or Author');
			assert.strictEqual(toOCodeTitleCase('Apple and Android vs iOS'), 'Apple and Android vs iOS');
		});

		test('capitalizes prepositions as first/last word or after punctuation', () => {
			assert.strictEqual(toOCodeTitleCase('in progress'), 'In Progress');
			assert.strictEqual(toOCodeTitleCase('sign in'), 'Sign In');
			assert.strictEqual(toOCodeTitleCase('o code: connect to remote'), 'O Code: Connect to Remote');
			assert.strictEqual(toOCodeTitleCase('o code: in progress'), 'O Code: In Progress');
			assert.strictEqual(toOCodeTitleCase('open (in new window)'), 'Open (In New Window)');
			assert.strictEqual(toOCodeTitleCase('open [in browser]'), 'Open [In Browser]');
			assert.strictEqual(toOCodeTitleCase('key/value'), 'Key/Value');
			assert.strictEqual(toOCodeTitleCase('settings — for user'), 'Settings — For User');
			assert.strictEqual(toOCodeTitleCase('menu: and more'), 'Menu: And More');
			assert.strictEqual(toOCodeTitleCase('sign-in'), 'Sign-In');
		});

		test('does not title-case full sentences', () => {
			assert.strictEqual(toOCodeTitleCase('Controls the font size in pixels.'), 'Controls the font size in pixels.');
			assert.strictEqual(toOCodeTitleCase('Are you sure you want to delete this file?'), 'Are you sure you want to delete this file?');
			assert.strictEqual(toOCodeTitleCase('Visual Studio Code failed to save the file.'), 'O Code failed to save the file.');
			assert.strictEqual(toOCodeTitleCase('When enabled, VS Code installs pre-release extensions.'), 'When enabled, O Code installs pre-release extensions.');
			assert.strictEqual(toOCodeTitleCase('Unable to open file: VS Code is busy.'), 'Unable to open file: O Code is busy.');
			assert.strictEqual(toOCodeTitleCase('This is a multi-line\ndescription for VS Code.'), 'This is a multi-line\ndescription for O Code.');
			assert.strictEqual(toOCodeTitleCase('Note: VS Code will restart.'), 'Note: O Code will restart.');
			assert.strictEqual(toOCodeTitleCase('Make sure VS Code is installed'), 'Make sure O Code is installed');
		});

		test('preserves mnemonics and handles prepositions with mnemonics', () => {
			assert.strictEqual(toOCodeTitleCase('&&Save as...'), '&&Save As...');
			assert.strictEqual(toOCodeTitleCase('Open &file...'), 'Open &File...');
			assert.strictEqual(toOCodeTitleCase('Open &in terminal'), 'Open &in Terminal');
			assert.strictEqual(toOCodeTitleCase('&in terminal'), '&In Terminal');
			assert.strictEqual(toOCodeTitleCase('Clos&&e Window'), 'Clos&&e Window');
			assert.strictEqual(toOCodeTitleCase('clos&&e window'), 'Clos&&e Window');
		});

		test('preserves placeholders, codicons and template interpolations', () => {
			assert.strictEqual(toOCodeTitleCase('$(sync) Syncing {0} with remote'), '$(sync) Syncing {0} with Remote');
			assert.strictEqual(toOCodeTitleCase('Open {0} in {1}'), 'Open {0} in {1}');
			assert.strictEqual(toOCodeTitleCase('Open {0} for {1}'), 'Open {0} for {1}');
			assert.strictEqual(toOCodeTitleCase('{0} of {1}'), '{0} of {1}');
			assert.strictEqual(toOCodeTitleCase('$(sync) {0}'), '$(sync) {0}');
			assert.strictEqual(toOCodeTitleCase('Replace %s with %d'), 'Replace %s with %d');
			assert.strictEqual(toOCodeTitleCase('${publisher}.${name}'), '${publisher}.${name}');
		});

		test('handles contractions without capitalizing after apostrophe', () => {
			assert.strictEqual(toOCodeTitleCase('Don\'t save'), 'Don\'t Save');
			assert.strictEqual(toOCodeTitleCase('don\'t save'), 'Don\'t Save');
			assert.strictEqual(toOCodeTitleCase('DON\'T SAVE'), 'Don\'t Save');
			assert.strictEqual(toOCodeTitleCase('isn\'t enabled'), 'Isn\'t Enabled');
			assert.strictEqual(toOCodeTitleCase('can\'t connect to {0}'), 'Can\'t Connect to {0}');
			assert.strictEqual(toOCodeTitleCase('you\'re signed in'), 'You\'re Signed In');
			assert.strictEqual(toOCodeTitleCase('let\'s connect'), 'Let\'s Connect');
		});

		test('preserves canonical acronyms and tech terms', () => {
			assert.strictEqual(toOCodeTitleCase('Open JSON file on macOS'), 'Open JSON File on macOS');
			assert.strictEqual(toOCodeTitleCase('Open GitHub repository'), 'Open GitHub Repository');
			assert.strictEqual(toOCodeTitleCase('Open GitLab project'), 'Open GitLab Project');
			assert.strictEqual(toOCodeTitleCase('Open Visual Studio Code'), 'Open O Code');
			assert.strictEqual(toOCodeTitleCase('Install npm package with pnpm'), 'Install npm Package with pnpm');
			assert.strictEqual(toOCodeTitleCase('Run PowerShell script on Windows'), 'Run PowerShell Script on Windows');
			assert.strictEqual(toOCodeTitleCase('Export UTF-8 file as YAML or TOML'), 'Export UTF-8 File as YAML or TOML');
			assert.strictEqual(toOCodeTitleCase('Copy URL to clipboard'), 'Copy URL to Clipboard');
			assert.strictEqual(toOCodeTitleCase('Show APIs and URLs'), 'Show APIs and URLs');
			assert.strictEqual(toOCodeTitleCase('Connect via SSH to WSL'), 'Connect via SSH to WSL');
			assert.strictEqual(toOCodeTitleCase('Open OpenVSX marketplace'), 'Open OpenVSX Marketplace');
			assert.strictEqual(toOCodeTitleCase('Use MCP server with AI and LLM'), 'Use MCP Server with AI and LLM');
			assert.strictEqual(toOCodeTitleCase('Convert HTML, CSS and SCSS to SVG'), 'Convert HTML, CSS and SCSS to SVG');
			assert.strictEqual(toOCodeTitleCase('Read JSONC and YAML settings'), 'Read JSONC and YAML Settings');
			assert.strictEqual(toOCodeTitleCase('Enable ZDR mode'), 'Enable ZDR Mode');
			assert.strictEqual(toOCodeTitleCase('Open file on iOS'), 'Open File on iOS');
			assert.strictEqual(toOCodeTitleCase('Use intellisense to improve coding'), 'Use IntelliSense to Improve Coding');
		});

		test('handles hyphenated words cleanly', () => {
			assert.strictEqual(toOCodeTitleCase('auto-save'), 'Auto-Save');
			assert.strictEqual(toOCodeTitleCase('read-only'), 'Read-Only');
			assert.strictEqual(toOCodeTitleCase('side-by-side'), 'Side-By-Side');
			assert.strictEqual(toOCodeTitleCase('64-bit'), '64-Bit');
			assert.strictEqual(toOCodeTitleCase('UTF-8 and UTF-16'), 'UTF-8 and UTF-16');
			assert.strictEqual(toOCodeTitleCase('e-mail'), 'E-Mail');
		});

		test('handles Turkish title case and conjunctions/prepositions correctly', () => {
			assert.strictEqual(toOCodeTitleCase('dosya ve klasör için ayarlar'), 'Dosya ve Klasör için Ayarlar');
			assert.strictEqual(toOCodeTitleCase('dosya ile ayarlar'), 'Dosya ile Ayarlar');
			assert.strictEqual(toOCodeTitleCase('ayarlar ve tercihler gibi seçenekler'), 'Ayarlar ve Tercihler gibi Seçenekler');
			assert.strictEqual(toOCodeTitleCase('için'), 'İçin');
			assert.strictEqual(toOCodeTitleCase('izin ile ilgili ayarlar'), 'İzin ile İlgili Ayarlar');
			assert.strictEqual(toOCodeTitleCase('DOSYA VE KLASÖR İÇİN AYARLAR'), 'Dosya ve Klasör için Ayarlar');
		});

		test('preserves technical strings without altering casing', () => {
			assert.strictEqual(toOCodeTitleCase('editor.fontSize'), 'editor.fontSize');
			assert.strictEqual(toOCodeTitleCase('workbench.colorTheme'), 'workbench.colorTheme');
			assert.strictEqual(toOCodeTitleCase('https://code.visualstudio.com'), 'https://code.visualstudio.com');
			assert.strictEqual(toOCodeTitleCase('Ctrl+Shift+P'), 'Ctrl+Shift+P');
			assert.strictEqual(toOCodeTitleCase('Cmd+K'), 'Cmd+K');
			assert.strictEqual(toOCodeTitleCase('/usr/bin/code'), '/usr/bin/code');
			assert.strictEqual(toOCodeTitleCase('**/*.ts'), '**/*.ts');
			assert.strictEqual(toOCodeTitleCase('$(sync)'), '$(sync)');
			assert.strictEqual(toOCodeTitleCase('{0}'), '{0}');
			assert.strictEqual(toOCodeTitleCase('1.152.0'), '1.152.0');
			assert.strictEqual(toOCodeTitleCase('my_setting_name'), 'my_setting_name');
			assert.strictEqual(toOCodeTitleCase('VSCode'), 'O Code');
			assert.strictEqual(toOCodeTitleCase('--vscode-editor-background'), '--vscode-editor-background');
		});

		test('preserves technical tokens embedded in titles', () => {
			assert.strictEqual(toOCodeTitleCase('Open package.json file'), 'Open package.json File');
			assert.strictEqual(toOCodeTitleCase('Open https://example.com in browser'), 'Open https://example.com in Browser');
			assert.strictEqual(toOCodeTitleCase('Run `npm install` in terminal'), 'Run `npm install` in Terminal');
			assert.strictEqual(toOCodeTitleCase('Use Ctrl+Shift+P to open'), 'Use Ctrl+Shift+P to Open');
			assert.strictEqual(toOCodeTitleCase('Open file (e.g. package.json)'), 'Open File (e.g. package.json)');
			assert.strictEqual(toOCodeTitleCase('Toggle [in editor](command:workbench.action.toggle)'), 'Toggle [In Editor](command:workbench.action.toggle)');
			assert.strictEqual(toOCodeTitleCase('Set --vscode-foo flag'), 'Set --vscode-foo Flag');
			assert.strictEqual(toOCodeTitleCase('Add to .gitignore'), 'Add to .gitignore');
			assert.strictEqual(toOCodeTitleCase('.ipynb Support'), '.ipynb Support');
			assert.strictEqual(toOCodeTitleCase('.js / .ts'), '.js / .ts');
			assert.strictEqual(toOCodeTitleCase('Set GIT_ASKPASS value'), 'Set GIT_ASKPASS Value');
			assert.strictEqual(toOCodeTitleCase('Go to Project Configuration (jsconfig / tsconfig)'), 'Go to Project Configuration (jsconfig / tsconfig)');
			assert.strictEqual(toOCodeTitleCase('{0}ms'), '{0}ms');
			assert.strictEqual(toOCodeTitleCase('{0}s'), '{0}s');
			assert.strictEqual(toOCodeTitleCase('{0}ms ago'), '{0}ms Ago');
		});

		test('preserves Rust attributes and placeholder units in Title Case labels', () => {
			assert.deepStrictEqual(
				[
					toOCodeTitleCase('Rust Core Engine: Memory-Safe (#![forbid(unsafe_code)])'),
					toOCodeTitleCase('Yes (#![forbid(unsafe_code)])'),
					toOCodeTitleCase('{0} ms'),
					toOCodeTitleCase('Apply #[derive(Debug)] to struct'),
				],
				[
					'Rust Core Engine: Memory-Safe (#![forbid(unsafe_code)])',
					'Yes (#![forbid(unsafe_code)])',
					'{0} ms',
					'Apply #[derive(Debug)] to Struct',
				],
			);
		});

		test('preserves intentional ALL_CAPS acronyms in mixed-case titles', () => {
			assert.strictEqual(toOCodeTitleCase('Open File (HEAD)'), 'Open File (HEAD)');
			assert.strictEqual(toOCodeTitleCase('PHP Language Basics'), 'PHP Language Basics');
			assert.strictEqual(toOCodeTitleCase('HLSL Language Basics'), 'HLSL Language Basics');
			assert.strictEqual(toOCodeTitleCase('Azure US Government'), 'Azure US Government');
			assert.strictEqual(toOCodeTitleCase('Git SCM Integration'), 'Git SCM Integration');
			assert.strictEqual(toOCodeTitleCase('Install LESS compiler'), 'Install LESS Compiler');
			assert.strictEqual(toOCodeTitleCase('Open IPYNB File In Notebook Editor'), 'Open IPYNB File in Notebook Editor');
			assert.strictEqual(toOCodeTitleCase('Show less'), 'Show Less');
			assert.strictEqual(toOCodeTitleCase('Get started with JavaScript and Node.js'), 'Get Started with JavaScript and Node.js');
			// Shouted ALL_CAPS input is normalized by Title Case
			assert.strictEqual(toOCodeTitleCase('OPEN FILE'), 'Open File');
			assert.strictEqual(toOCodeTitleCase('OPEN JSON FILE'), 'Open JSON File');
		});

		test('handles articles, numbers, punctuation and standalone fragments', () => {
			assert.strictEqual(toOCodeTitleCase('open the settings'), 'Open the Settings');
			assert.strictEqual(toOCodeTitleCase('a file in {0}'), 'A File in {0}');
			assert.strictEqual(toOCodeTitleCase('100% complete'), '100% Complete');
			assert.strictEqual(toOCodeTitleCase('1st edition'), '1st Edition');
			assert.strictEqual(toOCodeTitleCase('3d view'), '3d View');
			assert.strictEqual(toOCodeTitleCase('v2.0'), 'v2.0');
			assert.strictEqual(toOCodeTitleCase('or'), 'Or');
			assert.strictEqual(toOCodeTitleCase('on'), 'On');
			assert.strictEqual(toOCodeTitleCase(' and '), ' and ');
			assert.strictEqual(toOCodeTitleCase(' to access all VS Code commands.'), ' to access all O Code commands.');
			assert.strictEqual(toOCodeTitleCase('Rock & Roll'), 'Rock & Roll');
			assert.strictEqual(toOCodeTitleCase('cats & dogs'), 'Cats & Dogs');
			assert.strictEqual(toOCodeTitleCase('Open \'file\' in terminal'), 'Open \'File\' in Terminal');
		});

		test('applies brand normalization before Title Case', () => {
			assert.strictEqual(toOCodeTitleCase('Open VS Code'), 'Open O Code');
			assert.strictEqual(toOCodeTitleCase('open vs code'), 'Open O Code');
			assert.strictEqual(toOCodeTitleCase('Welcome to Visual Studio Code'), 'Welcome to O Code');
			assert.strictEqual(toOCodeTitleCase('Code - OSS settings'), 'O Code Settings');
			assert.strictEqual(toOCodeTitleCase('Get started with VS Code'), 'Get Started with O Code');
			assert.strictEqual(toOCodeTitleCase('Open Visual Studio Code - Insiders'), 'Open O Code');
		});

		test('handles multiple placeholders, commas and conjunctions', () => {
			assert.strictEqual(toOCodeTitleCase('Open {0}, {1} and {2}'), 'Open {0}, {1} and {2}');
			assert.strictEqual(toOCodeTitleCase('Compare {0} with {1}'), 'Compare {0} with {1}');
			assert.strictEqual(toOCodeTitleCase('Switch {0} and {1}'), 'Switch {0} and {1}');
		});

		test('handles punctuation-triggered capitalization including dashes and brackets', () => {
			assert.strictEqual(toOCodeTitleCase('open — in browser'), 'Open — In Browser');
			assert.strictEqual(toOCodeTitleCase('open – for user'), 'Open – For User');
			assert.strictEqual(toOCodeTitleCase('read-only mode'), 'Read-Only Mode');
			assert.strictEqual(toOCodeTitleCase('option: in and out'), 'Option: In and Out');
			assert.strictEqual(toOCodeTitleCase('open [in browser] now'), 'Open [In Browser] Now');
		});

		test('handles markdown emphasis and inline code spans', () => {
			assert.strictEqual(toOCodeTitleCase('**bold text**'), '**Bold Text**');
			assert.strictEqual(toOCodeTitleCase('Run `git status` now'), 'Run `git status` Now');
			assert.strictEqual(toOCodeTitleCase('Open [file](command:workbench.action.openFile) in editor'), 'Open [File](command:workbench.action.openFile) in Editor');
		});

		test('handles Turkish dotted and dotless I casing', () => {
			assert.strictEqual(toOCodeTitleCase('işlem ve ayarlar için iletişim'), 'İşlem ve Ayarlar için İletişim');
			assert.strictEqual(toOCodeTitleCase('ayarlar ve tercihler'), 'Ayarlar ve Tercihler');
			assert.strictEqual(toOCodeTitleCase('İÇİN'), 'İçin');
		});

		test('handles ampersand mnemonics and literal ampersands', () => {
			assert.strictEqual(toOCodeTitleCase('Save && Exit'), 'Save && Exit');
			assert.strictEqual(toOCodeTitleCase('Copy & paste'), 'Copy & Paste');
			assert.strictEqual(toOCodeTitleCase('&file'), '&File');
			assert.strictEqual(toOCodeTitleCase('Copy &amp; paste'), 'Copy &amp; Paste');
		});

		test('preserves @handles, emails and standalone uppercase indicators', () => {
			assert.strictEqual(toOCodeTitleCase('Ask @vscode'), 'Ask @vscode');
			assert.strictEqual(toOCodeTitleCase('Contact user@example.com'), 'Contact user@example.com');
			assert.strictEqual(isNonProseTechnicalString('user@example.com'), true);
			assert.strictEqual(isNonProseTechnicalString('@vscode'), true);
			assert.strictEqual(toOCodeTitleCase('OVR'), 'OVR');
			assert.strictEqual(toOCodeTitleCase('LESS'), 'LESS');
		});

		test('preserves OK acronym in button labels', () => {
			assert.strictEqual(toOCodeTitleCase('OK'), 'OK');
			assert.strictEqual(toOCodeTitleCase('ok'), 'OK');
		});

		test('handles short preposition-only and whitespace-wrapped fragments', () => {
			assert.strictEqual(toOCodeTitleCase(' the '), ' the ');
			assert.strictEqual(toOCodeTitleCase(' of '), ' of ');
			assert.strictEqual(toOCodeTitleCase('  Open file...  '), '  Open file...  ');
		});
	});
});
