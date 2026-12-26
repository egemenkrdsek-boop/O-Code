/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { language } from '../../../base/common/platform.js';

/**
 * Pure, zero-dependency localization helper shared by O Code studio webviews.
 *
 * IMPORTANT: This module is bundled into the desktop workbench startup bundle.
 * Keep comments ASCII/Latin-1 and avoid raw non-Latin-1 characters in regex
 * literals; Turkish text in string literals is escaped by esbuild.
 */

/** Locale identifier of the built-in Ozturkce language pack. */
export const OCODE_OZ_TURKCE_LOCALE_ID = 'tr';

/** Locale identifier of the English display language. */
export const OCODE_ENGLISH_LOCALE_ID = 'en';

/** Returns `true` when the active display language is Turkish (`tr`, `tr-TR`, ...). */
export function isOzTurkceLocale(): boolean {
	return language.toLowerCase().startsWith(OCODE_OZ_TURKCE_LOCALE_ID);
}

/**
 * Returns the Ozturkce text when the active locale is Turkish, otherwise English.
 */
export function ocodeL10n(english: string, ozTurkce: string): string {
	return isOzTurkceLocale() ? ozTurkce : english;
}

/**
 * Alias of {@link ocodeL10n} for studio webview call sites that read as `ocodeText(en, tr)`.
 */
export function ocodeText(english: string, ozTurkce: string): string {
	return ocodeL10n(english, ozTurkce);
}

/**
 * Canonical O Code Ozturkce glossary shared across studio webviews and commands.
 * Keys are English UI terms; values are their Ozturkce equivalents.
 */
export const OCODE_OZ_TURKCE_GLOSSARY: Readonly<Record<string, string>> = Object.freeze({
	// Menus
	'File': 'Kütük',
	'Edit': 'Düzenle',
	'Selection': 'Seçim',
	'View': 'Görünüm',
	'Go': 'Git',
	'Run': 'Çalıştır',
	'Terminal': 'Uçbirim',
	'Help': 'Yardım',
	// Views & parts
	'Explorer': 'Gezgin',
	'Search': 'Arama',
	'Source Control': 'Kaynak Denetimi',
	'Run and Debug': 'Çalıştır ve Aksaklık Ayıkla',
	'Extensions': 'Eklentiler',
	'Settings': 'Uyarlamalar',
	'Keyboard Shortcuts': 'Düğme Kısayolları',
	'Command Palette': 'Buyruk Seçkesi',
	'Welcome': 'Hoş Geldiniz',
	'About': 'Hakkında',
	'Problems': 'Sorunlar',
	'Output': 'Çıktı',
	'Debug Console': 'Aksaklık Ayıklama Konsolu',
	'Activity Bar': 'Etkinlik Çubuğu',
	'Side Bar': 'Kenar Çubuğu',
	'Panel': 'Panel',
	'Status Bar': 'Durum Çubuğu',
	'Notifications': 'Bildirimler',
	// File operations
	'Folder': 'Dizin',
	'New File': 'Yeni Kütük',
	'New Folder': 'Yeni Dizin',
	'Open File': 'Kütük Aç',
	'Open Folder': 'Dizin Aç',
	'Save': 'Sakla',
	'Save As': 'Farklı Sakla',
	'Save All': 'Tümünü Sakla',
	'Close Editor': 'Düzenleyiciyi Kapat',
	'Close Window': 'Pencereyi Kapat',
	'Exit': 'Çıkış',
	'Undo': 'Geri Al',
	'Redo': 'Yinele',
	'Cut': 'Kes',
	'Copy': 'Çoğalt',
	'Paste': 'Yapıştır',
	'Find': 'Bul',
	'Replace': 'Değiştir',
	'Find in Files': 'Kütüklerde Bul',
	'Replace in Files': 'Kütüklerde Değiştir',
	// Localization & extensions
	'Display Language': 'Görüntüleme Dili',
	'Installed': 'Kurulu',
	'Available': 'Kullanılabilir',
	'Install': 'Kur',
	'Uninstall': 'Kaldır',
	'Update': 'Güncelle',
	'Marketplace': 'Pazar Yeri',
	// O Code studio contributions
	'Zero Data Retention': 'Sıfır Veri Saklama',
	'Second Brain': 'İkinci Beyin',
	'O Code Engines': 'O Code Çekirdekleri',
	'Analysis Modes': 'Çözümleme Kipleri',
	'O Code Swarm': 'O Code Sürü',
	'O Code Studio': 'O Code Stüdyosu',
	'Mobile Companion': 'Mobil Yoldaş',
});

/**
 * Lowercase Turkish conjunctions, prepositions and articles that stay lowercase
 * inside O Code Title Case labels (unless first, last or after punctuation).
 */
export const OCODE_OZ_TURKCE_LOWERCASE_WORDS: ReadonlySet<string> = new Set<string>([
	've', 'veya', 'ya', 'yahut', 'veyahut', 'ile', 'de', 'da', 'ki', 'ama', 'fakat',
	'lakin', 'ancak', 'oysa', 'halbuki', 'çünkü', 'zira', 'hem', 'ne',
	'için', 'gibi', 'kadar', 'göre', 'karşı', 'üzere', 'beri', 'doğru', 'önce', 'sonra',
	'rağmen', 'karşın', 'dolayı', 'ötürü', 'ait', 'dair', 'dek', 'değin', 'başka', 'gayri',
]);

/**
 * Translates an English glossary term to Ozturkce for the active locale.
 * Unknown terms are returned unchanged.
 */
export function ocodeGlossaryTerm(englishTerm: string): string {
	const ozTurkce = OCODE_OZ_TURKCE_GLOSSARY[englishTerm];
	return ozTurkce !== undefined ? ocodeL10n(englishTerm, ozTurkce) : englishTerm;
}
