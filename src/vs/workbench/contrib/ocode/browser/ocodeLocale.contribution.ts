/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { ILanguagePackItem, ILanguagePackService } from '../../../../platform/languagePacks/common/languagePacks.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IQuickInputService } from '../../../../platform/quickinput/common/quickInput.js';
import { ILocaleService } from '../../../services/localization/common/locale.js';

export const OCODE_COMMAND_SWITCH_DISPLAY_LANGUAGE = 'ocode.switchDisplayLanguage';
export const OCODE_COMMAND_ACTIVATE_OZ_TURKCE = 'ocode.activateOzTurkce';

export const OCODE_OZ_TURKCE_LANGUAGE_ID = 'tr';
export const OCODE_ENGLISH_LANGUAGE_ID = 'en';
export const OCODE_LANGUAGE_PACK_EXTENSION_ID = 'ocode.ocode-language-pack-tr';

const OCODE_CATEGORY_LABEL = localize2('ocode.category', 'O Code');

const LANGUAGE_PACK_RETRY_COUNT = 12;
const LANGUAGE_PACK_RETRY_DELAY_MS = 250;

const OZ_TURKCE_FALLBACK_ITEM: ILanguagePackItem = {
	id: OCODE_OZ_TURKCE_LANGUAGE_ID,
	label: 'Öz Türkçe',
	description: '(tr)',
	extensionId: OCODE_LANGUAGE_PACK_EXTENSION_ID,
};

const ENGLISH_FALLBACK_ITEM: ILanguagePackItem = {
	id: OCODE_ENGLISH_LANGUAGE_ID,
	label: 'English',
	description: '(en)',
};

interface ILanguageSelection {
	readonly items: ILanguagePackItem[];
	readonly installedIds: ReadonlySet<string>;
}

function delay(ms: number): Promise<void> {
	return new Promise<void>(resolve => setTimeout(resolve, ms));
}

function mergeWithFallback(existing: ILanguagePackItem | undefined, fallback: ILanguagePackItem): ILanguagePackItem {
	if (!existing) {
		return { ...fallback };
	}
	const merged: ILanguagePackItem = {
		...fallback,
		...existing,
		label: existing.label || fallback.label,
		description: existing.description ?? fallback.description,
	};
	const extensionId = existing.extensionId ?? fallback.extensionId;
	return extensionId !== undefined ? { ...merged, extensionId } : merged;
}

/**
 * Guarantees that Öz Türkçe (`tr`) and English (`en`) are always selectable while
 * preserving any additional installed language packs from the native service.
 */
export function buildSelectableLanguageItems(installed: readonly ILanguagePackItem[]): ILanguagePackItem[] {
	const items: ILanguagePackItem[] = [];
	for (const item of installed) {
		if (item.id === OCODE_OZ_TURKCE_LANGUAGE_ID) {
			items.push(mergeWithFallback(item, OZ_TURKCE_FALLBACK_ITEM));
		} else if (item.id === OCODE_ENGLISH_LANGUAGE_ID) {
			items.push(mergeWithFallback(item, ENGLISH_FALLBACK_ITEM));
		} else {
			items.push({ ...item });
		}
	}
	if (!items.some(item => item.id === OCODE_OZ_TURKCE_LANGUAGE_ID)) {
		items.push({ ...OZ_TURKCE_FALLBACK_ITEM });
	}
	if (!items.some(item => item.id === OCODE_ENGLISH_LANGUAGE_ID)) {
		items.push({ ...ENGLISH_FALLBACK_ITEM });
	}
	return items;
}

async function readLanguageSelection(languagePackService: ILanguagePackService, waitForOzTurkce: boolean): Promise<ILanguageSelection> {
	let installed: ILanguagePackItem[] = [];
	try {
		installed = await languagePackService.getInstalledLanguages();
		// The shared process writes languagepacks.json asynchronously on startup,
		// so wait briefly for the built-in Turkish pack to be registered.
		for (let attempt = 0; waitForOzTurkce && attempt < LANGUAGE_PACK_RETRY_COUNT && !installed.some(item => item.id === OCODE_OZ_TURKCE_LANGUAGE_ID); attempt++) {
			await delay(LANGUAGE_PACK_RETRY_DELAY_MS);
			installed = await languagePackService.getInstalledLanguages();
		}
	} catch {
		installed = [];
	}
	const installedIds = new Set<string>(['en']);
	for (const item of installed) {
		if (item.id) {
			installedIds.add(item.id);
		}
	}
	return { items: buildSelectableLanguageItems(installed), installedIds };
}

async function applyDisplayLanguage(accessor: ServicesAccessor, item: ILanguagePackItem): Promise<void> {
	const languagePackService = accessor.get(ILanguagePackService);
	const localeService = accessor.get(ILocaleService);
	const notificationService = accessor.get(INotificationService);

	const selection = await readLanguageSelection(languagePackService, item.id === OCODE_OZ_TURKCE_LANGUAGE_ID);
	const resolved = selection.items.find(candidate => candidate.id === item.id) ?? item;

	if (resolved.id === OCODE_OZ_TURKCE_LANGUAGE_ID && !selection.installedIds.has(OCODE_OZ_TURKCE_LANGUAGE_ID)) {
		notificationService.warn(localize(
			'ocode.locale.packPending',
			'Öz Türkçe is a built-in language pack and is still being registered. Restart O Code and try again.'
		));
		return;
	}

	await localeService.setLocale(resolved);
}

async function switchDisplayLanguage(accessor: ServicesAccessor): Promise<void> {
	const languagePackService = accessor.get(ILanguagePackService);
	const quickInputService = accessor.get(IQuickInputService);

	const selection = await readLanguageSelection(languagePackService, true);
	const picked = await quickInputService.pick<ILanguagePackItem>(selection.items, {
		title: localize('ocode.locale.pickerTitle', 'O Code Display Language'),
		placeHolder: localize('ocode.locale.pickerPlaceholder', 'Select Display Language'),
		matchOnDescription: true,
	});

	if (picked) {
		await applyDisplayLanguage(accessor, picked);
	}
}

async function activateOzTurkce(accessor: ServicesAccessor): Promise<void> {
	await applyDisplayLanguage(accessor, OZ_TURKCE_FALLBACK_ITEM);
}

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_SWITCH_DISPLAY_LANGUAGE,
			title: localize2('ocode.locale.switchDisplayLanguage.title', 'Switch Display Language (Öz Türkçe / English)'),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
			metadata: {
				description: localize2('ocode.locale.switchDisplayLanguage.description', 'Switch the O Code display language between Öz Türkçe (tr) and English (en) without using the Marketplace.')
			}
		});
	}

	run(accessor: ServicesAccessor): Promise<void> {
		return switchDisplayLanguage(accessor);
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_ACTIVATE_OZ_TURKCE,
			title: localize2('ocode.locale.activateOzTurkce.title', 'Switch to Öz Türkçe'),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
			metadata: {
				description: localize2('ocode.locale.activateOzTurkce.description', 'Activate the built-in Öz Türkçe (tr) display language for O Code.')
			}
		});
	}

	run(accessor: ServicesAccessor): Promise<void> {
		return activateOzTurkce(accessor);
	}
});
