/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { toOCodeTitleCase } from '../../../../../base/common/ocodeTitleCase.js';
import { language } from '../../../../../base/common/platform.js';
import {
	isOzTurkceLocale,
	ocodeGlossaryTerm,
	ocodeL10n,
	ocodeText,
	OCODE_OZ_TURKCE_GLOSSARY,
	OCODE_OZ_TURKCE_LOWERCASE_WORDS,
} from '../../../../../platform/ocode/common/ocodeL10n.js';
import {
	buildSelectableLanguageItems,
	OCODE_ENGLISH_LANGUAGE_ID,
	OCODE_LANGUAGE_PACK_EXTENSION_ID,
	OCODE_OZ_TURKCE_LANGUAGE_ID,
} from '../../browser/ocodeLocale.contribution.js';

interface IExtensionManifest {
	readonly name?: string;
	readonly displayName?: string;
	readonly description?: string;
	readonly version?: string;
	readonly publisher?: string;
	readonly license?: string;
	readonly main?: string;
	readonly browser?: string;
	readonly engines?: { readonly vscode?: string };
	readonly dependencies?: Record<string, string>;
	readonly optionalDependencies?: Record<string, string>;
	readonly contributes?: {
		readonly localizations?: ReadonlyArray<{
			readonly languageId?: string;
			readonly languageName?: string;
			readonly localizedLanguageName?: string;
			readonly translations?: ReadonlyArray<{ readonly id?: string; readonly path?: string }>;
		}>;
	};
}

interface ITranslationPack {
	readonly contents?: Record<string, Record<string, string>>;
}

type NlsKeyEntry = [string, string[]];

function findRepoRoot(): string {
	let current = process.cwd();
	for (let attempt = 0; attempt < 8; attempt++) {
		if (fs.existsSync(path.join(current, 'extensions', 'ocode-language-pack-tr', 'package.json'))) {
			return current;
		}
		const parent = path.dirname(current);
		if (parent === current) {
			break;
		}
		current = parent;
	}
	return process.cwd();
}

const REPO_ROOT = findRepoRoot();
const EXTENSION_DIR = path.join(REPO_ROOT, 'extensions', 'ocode-language-pack-tr');
const MANIFEST_PATH = path.join(EXTENSION_DIR, 'package.json');
const TRANSLATIONS_PATH = path.join(EXTENSION_DIR, 'translations', 'tr.json');
const NLS_KEYS_PATH = path.join(REPO_ROOT, 'out-vscode-min', 'nls.keys.json');
const NLS_MESSAGES_PATH = path.join(REPO_ROOT, 'out-vscode-min', 'nls.messages.json');

const OCODE_CONTRIBUTION_MODULE = 'vs/workbench/contrib/ocode/browser/ocode.contribution';
const OCODE_LOCALE_MODULE = 'vs/workbench/contrib/ocode/browser/ocodeLocale.contribution';
const OCODE_RUST_CORE_CLIENT_MODULE = 'vs/workbench/contrib/ocode/electron-browser/ocodeRustCoreClient';

// Studio contribution modules authored by parallel O Code subagents. Their
// keys may not exist in `nls.keys.json` yet (or may differ slightly once the
// studio sources land), so their entries are validated for brand, casing and
// shape without failing on unbuilt key names.
const FORWARD_LOOKING_OOCODE_MODULES: ReadonlySet<string> = new Set<string>([
	OCODE_LOCALE_MODULE,
	OCODE_RUST_CORE_CLIENT_MODULE,
	'vs/workbench/contrib/ocodeSwarm/browser/ocodeSwarm.contribution',
	'vs/workbench/contrib/ocodeBrain/browser/ocodeBrain.contribution',
	'vs/workbench/contrib/ocodeAnalysis/browser/ocodeAnalysis.contribution',
	'vs/workbench/contrib/ocodeEngines/browser/ocodeEngines.contribution',
]);

const LENIENT_OOCODE_MODULES: ReadonlySet<string> = new Set<string>([
	OCODE_RUST_CORE_CLIENT_MODULE,
	'vs/workbench/contrib/ocodeSwarm/browser/ocodeSwarm.contribution',
	'vs/workbench/contrib/ocodeBrain/browser/ocodeBrain.contribution',
	'vs/workbench/contrib/ocodeAnalysis/browser/ocodeAnalysis.contribution',
	'vs/workbench/contrib/ocodeEngines/browser/ocodeEngines.contribution',
]);

// Keys added to an already-shipped module ahead of the next `out-vscode-min`
// NLS metadata rebuild. Once rebuilt, they are validated like every other key.
const FORWARD_LOOKING_OOCODE_KEYS: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
	[OCODE_CONTRIBUTION_MODULE, new Set<string>([
		'ocode.zdr.rustCoreLabel',
		'ocode.zdr.rustCoreDetail',
	])],
]);

const BANNED_BRAND_PATTERNS: readonly RegExp[] = [
	/\bVS\s+Code\b/i,
	/\bVisual\s+Studio\s+Code\b/i,
	/\bCode\s*[-\u2013\u2014]?\s*OSS\b/i,
	/\bVSCode\b/,
];

const FORBIDDEN_DOTLESS_I_WORDS: ReadonlySet<string> = new Set<string>([
	'Ileti', 'Istek', 'Izin', 'Icerik', 'Ileri', 'Imlec', 'Indir', 'Ikon', 'Izle', 'Islem', 'Incele', 'Isim', 'Idari',
]);

function readJson<T>(filePath: string): T {
	return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

function findBannedBrand(text: string): string | undefined {
	for (const pattern of BANNED_BRAND_PATTERNS) {
		const match = pattern.exec(text);
		if (match) {
			return match[0];
		}
	}
	return undefined;
}

function getPlaceholderIndexes(text: string): string[] {
	return [...text.matchAll(/\{(\d+)(?::[^}]+)?\}/g)].map(match => match[1]).sort();
}

function countMnemonics(text: string): number {
	return (text.match(/&&/g) ?? []).length;
}

function buildEnglishIndex(keys: readonly NlsKeyEntry[], messages: readonly string[]): Map<string, Map<string, string>> {
	const index = new Map<string, Map<string, string>>();
	let flatIndex = 0;
	for (const [moduleId, moduleKeys] of keys) {
		const messagesByKey = new Map<string, string>();
		for (const key of moduleKeys) {
			messagesByKey.set(key, messages[flatIndex++]);
		}
		index.set(moduleId, messagesByKey);
	}
	return index;
}

function requireContents(pack: ITranslationPack): Record<string, Record<string, string>> {
	if (!pack.contents || typeof pack.contents !== 'object') {
		throw new Error('translations/tr.json must contain a "contents" object');
	}
	return pack.contents;
}

suite('O Code — Öz Türkçe Display Language Pack', () => {

	test('manifest is a valid declarative built-in localization extension', () => {
		const manifest = readJson<IExtensionManifest>(MANIFEST_PATH);
		assert.deepStrictEqual(
			{
				name: manifest.name,
				displayName: manifest.displayName,
				description: manifest.description,
				version: manifest.version,
				publisher: manifest.publisher,
				license: manifest.license,
				engines: manifest.engines,
				hasDependencies: manifest.dependencies !== undefined,
				hasOptionalDependencies: manifest.optionalDependencies !== undefined,
				hasMain: manifest.main !== undefined || manifest.browser !== undefined,
				localizations: manifest.contributes?.localizations,
			},
			{
				name: 'ocode-language-pack-tr',
				displayName: 'O Code — Öz Türkçe Dil Paketi',
				description: 'O Code için yerel Öz Türkçe dil paketi.',
				version: '1.0.0',
				publisher: 'ocode',
				license: 'MIT',
				engines: { vscode: '^1.152.0' },
				hasDependencies: false,
				hasOptionalDependencies: false,
				hasMain: false,
				localizations: [{
					languageId: 'tr',
					languageName: 'Turkish',
					localizedLanguageName: 'Öz Türkçe',
					translations: [{ id: 'vscode', path: './translations/tr.json' }],
				}],
			},
		);

		const translationPath = manifest.contributes?.localizations?.[0]?.translations?.[0]?.path ?? '';
		const resolvedTranslationPath = path.resolve(EXTENSION_DIR, translationPath);
		assert.strictEqual(resolvedTranslationPath, TRANSLATIONS_PATH);
		assert.ok(fs.existsSync(resolvedTranslationPath), 'translation file must exist next to the manifest');
	});

	test('translation dictionary is strict JSON with verified keys, placeholders and mnemonics', () => {
		const pack = readJson<ITranslationPack>(TRANSLATIONS_PATH);
		const contents = requireContents(pack);
		const moduleIds = Object.keys(contents);
		const keyCount = moduleIds.reduce((total, moduleId) => total + Object.keys(contents[moduleId]).length, 0);

		assert.ok(moduleIds.length >= 90, `expected at least 90 translated modules, found ${moduleIds.length}`);
		assert.ok(keyCount >= 1500, `expected at least 1500 translated keys, found ${keyCount}`);

		assert.ok(fs.existsSync(NLS_KEYS_PATH), `missing ${NLS_KEYS_PATH}`);
		assert.ok(fs.existsSync(NLS_MESSAGES_PATH), `missing ${NLS_MESSAGES_PATH}`);
		const nlsKeys = readJson<NlsKeyEntry[]>(NLS_KEYS_PATH);
		const nlsMessages = readJson<string[]>(NLS_MESSAGES_PATH);
		const englishIndex = buildEnglishIndex(nlsKeys, nlsMessages);

		const failures: string[] = [];
		for (const [moduleId, translations] of Object.entries(contents)) {
			const english = englishIndex.get(moduleId);
			const lenient = LENIENT_OOCODE_MODULES.has(moduleId);
			if (!english) {
				if (!FORWARD_LOOKING_OOCODE_MODULES.has(moduleId)) {
					failures.push(`unknown module: ${moduleId}`);
				}
				continue;
			}
			for (const [key, value] of Object.entries(translations)) {
				const englishMessage = english.get(key);
				if (englishMessage === undefined) {
					if (!lenient && !FORWARD_LOOKING_OOCODE_KEYS.get(moduleId)?.has(key)) {
						failures.push(`unknown key: ${moduleId}::${key}`);
					}
					continue;
				}
				const expectedPlaceholders = getPlaceholderIndexes(englishMessage).join(',');
				const actualPlaceholders = getPlaceholderIndexes(value).join(',');
				if (expectedPlaceholders !== actualPlaceholders) {
					failures.push(`placeholder mismatch: ${moduleId}::${key} [${expectedPlaceholders}] vs [${actualPlaceholders}]`);
				}
				const expectedMnemonics = countMnemonics(englishMessage);
				const actualMnemonics = countMnemonics(value);
				if (expectedMnemonics !== actualMnemonics) {
					failures.push(`mnemonic mismatch: ${moduleId}::${key} (${expectedMnemonics} vs ${actualMnemonics})`);
				}
			}
		}
		assert.deepStrictEqual(failures, []);

		const requiredModules = [
			'vs/workbench/browser/parts/titlebar/menubar.contribution',
			'vs/workbench/browser/parts/titlebar/menubarControl',
			'vs/workbench/browser/actions/layoutActions',
			'vs/workbench/browser/actions/windowActions',
			'vs/workbench/contrib/files/browser/fileActions',
			'vs/workbench/contrib/files/browser/fileActions.contribution',
			'vs/workbench/contrib/search/browser/searchView',
			'vs/workbench/contrib/terminal/browser/terminalActions',
			'vs/workbench/contrib/debug/browser/debug.contribution',
			'vs/workbench/contrib/scm/browser/scm.contribution',
			'vs/workbench/contrib/welcomeGettingStarted/browser/gettingStarted',
			'vs/workbench/contrib/welcomeOnboarding/common/onboardingTypes',
			'vs/workbench/contrib/localization/common/localizationsActions',
			'vs/workbench/contrib/extensions/browser/extensionsViewlet',
			'vs/workbench/contrib/preferences/browser/settingsLayout',
			OCODE_CONTRIBUTION_MODULE,
			OCODE_LOCALE_MODULE,
			OCODE_RUST_CORE_CLIENT_MODULE,
		];
		const missingModules = requiredModules.filter(moduleId => !(moduleId in contents));
		assert.deepStrictEqual(missingModules, []);

		// Every English key of the shipped O Code contribution must be translated.
		const ocodeEnglishKeys = [...(englishIndex.get(OCODE_CONTRIBUTION_MODULE)?.keys() ?? [])].sort();
		const ocodeTranslationKeys = Object.keys(contents[OCODE_CONTRIBUTION_MODULE]).sort();
		assert.ok(ocodeEnglishKeys.length >= 38);
		assert.deepStrictEqual(
			ocodeTranslationKeys.filter(key => !ocodeEnglishKeys.includes(key)),
			[...(FORWARD_LOOKING_OOCODE_KEYS.get(OCODE_CONTRIBUTION_MODULE) ?? [])].filter(key => !ocodeEnglishKeys.includes(key)).sort(),
		);
		assert.deepStrictEqual(
			ocodeEnglishKeys.filter(key => !ocodeTranslationKeys.includes(key)),
			[],
		);
	});

	test('uses Öz Türkçe terminology across the most visible surfaces', () => {
		const contents = requireContents(readJson<ITranslationPack>(TRANSLATIONS_PATH));
		const menubar = contents['vs/workbench/browser/parts/titlebar/menubar.contribution'];
		const ocode = contents[OCODE_CONTRIBUTION_MODULE];
		const localization = contents['vs/workbench/contrib/localization/common/localizationsActions'];
		const settingsLayout = contents['vs/workbench/contrib/preferences/browser/settingsLayout'];
		const gettingStarted = contents['vs/workbench/contrib/welcomeGettingStarted/browser/gettingStarted'];
		const fileActions = contents['vs/workbench/contrib/files/browser/fileActions'];
		const extensions = contents['vs/workbench/contrib/extensions/browser/extensionsViewlet'];

		assert.deepStrictEqual(
			{
				mFile: menubar['mFile'],
				mEdit: menubar['mEdit'],
				mSelection: menubar['mSelection'],
				mView: menubar['mView'],
				mGoto: menubar['mGoto'],
				mTerminal: menubar['mTerminal'],
				mHelp: menubar['mHelp'],
				zdrStatus: ocode['ocode.statusBar.text'],
				zdrPolicy: ocode['ocode.showZdrPolicy.title'],
				backendStatus: ocode['ocode.checkBackendStatus.title'],
				checkUpdates: ocode['ocode.checkUpdates.title'],
				configureLocale: localization['configureLocale'],
				installed: localization['installed'],
				available: localization['available'],
				settingsApplication: settingsLayout['application'],
				settingsExtensions: settingsLayout['extensions'],
				welcome: gettingStarted['welcome'],
				recent: gettingStarted['recent'],
				newFile: fileActions['newFile'],
				newFolder: fileActions['newFolder'],
				marketplace: extensions['marketPlace'],
			},
			{
				mFile: '&&Kütük',
				mEdit: '&&Düzenle',
				mSelection: '&&Seçim',
				mView: '&&Görünüm',
				mGoto: '&&Git',
				mTerminal: '&&Uçbirim',
				mHelp: '&&Yardım',
				zdrStatus: '$(shield) Sıfır Veri Saklama',
				zdrPolicy: 'Sıfır Veri Saklama İlkesini Göster',
				backendStatus: 'Arka Uç Durumunu Denetle',
				checkUpdates: 'Eklenti ve Uygulama Güncellemelerini Denetle',
				configureLocale: 'Görüntüleme Dilini Uyarla',
				installed: 'Kurulu',
				available: 'Kullanılabilir',
				settingsApplication: 'Uygulama',
				settingsExtensions: 'Eklentiler',
				welcome: 'Hoş Geldiniz',
				recent: 'Son Kullanılanlar',
				newFile: 'Yeni Kütük...',
				newFolder: 'Yeni Dizin...',
				marketplace: 'Pazar Yeri',
			},
		);
	});

	test('contains zero banned VS Code brand strings', () => {
		const manifestRaw = fs.readFileSync(MANIFEST_PATH, 'utf8');
		const contents = requireContents(readJson<ITranslationPack>(TRANSLATIONS_PATH));
		const violations: string[] = [];

		const manifestBrand = findBannedBrand(manifestRaw);
		if (manifestBrand) {
			violations.push(`package.json: ${JSON.stringify(manifestBrand)}`);
		}
		for (const [moduleId, translations] of Object.entries(contents)) {
			for (const [key, value] of Object.entries(translations)) {
				const brand = findBannedBrand(value);
				if (brand) {
					violations.push(`${moduleId}::${key}: ${JSON.stringify(brand)}`);
				}
			}
		}
		assert.deepStrictEqual(violations, []);
	});

	test('Title Case is stable for every translation and keeps Turkish conjunctions and prepositions lowercase', () => {
		const contents = requireContents(readJson<ITranslationPack>(TRANSLATIONS_PATH));
		const unstable: string[] = [];
		for (const [moduleId, translations] of Object.entries(contents)) {
			for (const [key, value] of Object.entries(translations)) {
				if (toOCodeTitleCase(value) !== value) {
					unstable.push(`${moduleId}::${key}`);
				}
			}
		}
		assert.deepStrictEqual(unstable, []);

		assert.deepStrictEqual(
			[
				toOCodeTitleCase('Çalıştır ve Aksaklık Ayıkla'),
				toOCodeTitleCase('Kütük Aç ile Düzenleyici Aç'),
				toOCodeTitleCase('Uyarlamalar için Kütük Aç'),
				toOCodeTitleCase('Kendinize göre Uyarlayın'),
				toOCodeTitleCase('Kapatmadan önce Onayla'),
				toOCodeTitleCase('ve Ayarlar'),
				toOCodeTitleCase('için Kütük Aç'),
			],
			[
				'Çalıştır ve Aksaklık Ayıkla',
				'Kütük Aç ile Düzenleyici Aç',
				'Uyarlamalar için Kütük Aç',
				'Kendinize göre Uyarlayın',
				'Kapatmadan önce Onayla',
				'Ve Ayarlar',
				'İçin Kütük Aç',
			],
		);
	});

	test('Title Case preserves Turkish dotted İ and dotless I orthography', () => {
		assert.deepStrictEqual(
			[
				toOCodeTitleCase('SIFIR VERİ SAKLAMA İLKESİ'),
				toOCodeTitleCase('TÜM KISIM AYARLARI'),
				toOCodeTitleCase('İLETİ GÖNDER'),
				toOCodeTitleCase('IŞIK AYARLARI'),
				toOCodeTitleCase('İlkesini Göster'),
				toOCodeTitleCase('1 İleti'),
				toOCodeTitleCase('{0} İstek'),
			],
			[
				'Sıfır Veri Saklama İlkesi',
				'Tüm Kısım Ayarları',
				'İleti Gönder',
				'Işık Ayarları',
				'İlkesini Göster',
				'1 İleti',
				'{0} İstek',
			],
		);

		const contents = requireContents(readJson<ITranslationPack>(TRANSLATIONS_PATH));
		const badWords: string[] = [];
		for (const [moduleId, translations] of Object.entries(contents)) {
			for (const [key, value] of Object.entries(translations)) {
				for (const word of value.match(/\p{L}+/gu) ?? []) {
					if (FORBIDDEN_DOTLESS_I_WORDS.has(word)) {
						badWords.push(`${moduleId}::${key}: ${word}`);
					}
				}
			}
		}
		assert.deepStrictEqual(badWords, []);
	});

	test('ocodeL10n helpers switch on the active Turkish locale and expose the Öz Türkçe glossary', () => {
		const turkishLocale = language.toLowerCase().startsWith('tr');
		assert.strictEqual(isOzTurkceLocale(), turkishLocale);
		assert.strictEqual(ocodeL10n('File', 'Kütük'), turkishLocale ? 'Kütük' : 'File');
		assert.strictEqual(ocodeText('Settings', 'Uyarlamalar'), turkishLocale ? 'Uyarlamalar' : 'Settings');

		assert.deepStrictEqual(
			{
				file: OCODE_OZ_TURKCE_GLOSSARY['File'],
				folder: OCODE_OZ_TURKCE_GLOSSARY['Folder'],
				terminal: OCODE_OZ_TURKCE_GLOSSARY['Terminal'],
				settings: OCODE_OZ_TURKCE_GLOSSARY['Settings'],
				commandPalette: OCODE_OZ_TURKCE_GLOSSARY['Command Palette'],
				findInFiles: OCODE_OZ_TURKCE_GLOSSARY['Find in Files'],
				zdr: OCODE_OZ_TURKCE_GLOSSARY['Zero Data Retention'],
				secondBrain: OCODE_OZ_TURKCE_GLOSSARY['Second Brain'],
				engines: OCODE_OZ_TURKCE_GLOSSARY['O Code Engines'],
				analysisModes: OCODE_OZ_TURKCE_GLOSSARY['Analysis Modes'],
			},
			{
				file: 'Kütük',
				folder: 'Dizin',
				terminal: 'Uçbirim',
				settings: 'Uyarlamalar',
				commandPalette: 'Buyruk Seçkesi',
				findInFiles: 'Kütüklerde Bul',
				zdr: 'Sıfır Veri Saklama',
				secondBrain: 'İkinci Beyin',
				engines: 'O Code Çekirdekleri',
				analysisModes: 'Çözümleme Kipleri',
			},
		);

		assert.strictEqual(ocodeGlossaryTerm('File'), turkishLocale ? 'Kütük' : 'File');
		assert.strictEqual(ocodeGlossaryTerm('Unlisted Term'), 'Unlisted Term');

		assert.deepStrictEqual(
			['ve', 'veya', 'ile', 'için', 'gibi', 'kadar', 'göre', 'de', 'da'].filter(word => !OCODE_OZ_TURKCE_LOWERCASE_WORDS.has(word)),
			[],
		);
	});

	test('buildSelectableLanguageItems always offers Öz Türkçe and English', () => {
		assert.strictEqual(OCODE_OZ_TURKCE_LANGUAGE_ID, 'tr');
		assert.strictEqual(OCODE_ENGLISH_LANGUAGE_ID, 'en');
		assert.strictEqual(OCODE_LANGUAGE_PACK_EXTENSION_ID, 'ocode.ocode-language-pack-tr');

		assert.deepStrictEqual(buildSelectableLanguageItems([]), [
			{ id: 'tr', label: 'Öz Türkçe', description: '(tr)', extensionId: 'ocode.ocode-language-pack-tr' },
			{ id: 'en', label: 'English', description: '(en)' },
		]);

		assert.deepStrictEqual(
			buildSelectableLanguageItems([
				{ id: 'fr', label: 'Français', description: '(fr)' },
				{ id: 'en', label: 'English' },
				{ id: 'tr', label: 'Öz Türkçe', description: '(tr)' },
			]),
			[
				{ id: 'fr', label: 'Français', description: '(fr)' },
				{ id: 'en', label: 'English', description: '(en)' },
				{ id: 'tr', label: 'Öz Türkçe', description: '(tr)', extensionId: 'ocode.ocode-language-pack-tr' },
			],
		);

		const currentItems = buildSelectableLanguageItems([
			{ id: 'tr', label: 'Öz Türkçe', description: '(tr) (Current)', extensionId: 'ocode.ocode-language-pack-tr' },
		]);
		assert.strictEqual(currentItems.find(item => item.id === 'tr')?.description, '(tr) (Current)');
		assert.ok(currentItems.some(item => item.id === 'en'));
	});
});
