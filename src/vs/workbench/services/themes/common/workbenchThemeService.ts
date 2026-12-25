/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { refineServiceDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { Event } from '../../../../base/common/event.js';
import { Color } from '../../../../base/common/color.js';
import { IColorTheme, IThemeService, IFileIconTheme, IProductIconTheme } from '../../../../platform/theme/common/themeService.js';
import { ConfigurationTarget } from '../../../../platform/configuration/common/configuration.js';
import { isBoolean, isString } from '../../../../base/common/types.js';
import { IconContribution, IconDefinition } from '../../../../platform/theme/common/iconRegistry.js';
import { ColorScheme, ThemeTypeSelector } from '../../../../platform/theme/common/theme.js';
import { IDisposable } from '../../../../base/common/lifecycle.js';

export const IWorkbenchThemeService = refineServiceDecorator<IThemeService, IWorkbenchThemeService>(IThemeService);

export const THEME_SCOPE_OPEN_PAREN = '[';
export const THEME_SCOPE_CLOSE_PAREN = ']';
export const THEME_SCOPE_WILDCARD = '*';

export const themeScopeRegex = /\[(.+?)\]/g;

export enum ThemeSettings {
	COLOR_THEME = 'workbench.colorTheme',
	FILE_ICON_THEME = 'workbench.iconTheme',
	PRODUCT_ICON_THEME = 'workbench.productIconTheme',
	COLOR_CUSTOMIZATIONS = 'workbench.colorCustomizations',
	TOKEN_COLOR_CUSTOMIZATIONS = 'editor.tokenColorCustomizations',
	SEMANTIC_TOKEN_COLOR_CUSTOMIZATIONS = 'editor.semanticTokenColorCustomizations',

	PREFERRED_DARK_THEME = 'workbench.preferredDarkColorTheme',
	PREFERRED_LIGHT_THEME = 'workbench.preferredLightColorTheme',
	PREFERRED_HC_DARK_THEME = 'workbench.preferredHighContrastColorTheme', /* id kept for compatibility reasons */
	PREFERRED_HC_LIGHT_THEME = 'workbench.preferredHighContrastLightColorTheme',
	DETECT_COLOR_SCHEME = 'window.autoDetectColorScheme',
	DETECT_HC = 'window.autoDetectHighContrast',

	SYSTEM_COLOR_THEME = 'window.systemColorTheme'
}

export namespace ThemeSettingDefaults {
	export const COLOR_THEME_DARK = 'O Code Dark';
	export const COLOR_THEME_LIGHT = 'O Code Light';
	export const COLOR_THEME_HC_DARK = 'O Code High Contrast';
	export const COLOR_THEME_HC_LIGHT = 'O Code High Contrast Light';

	export const FILE_ICON_THEME = 'vs-seti';
	export const PRODUCT_ICON_THEME = 'Default';
}

/**
 * Returns inactive light and dark theme preferences to reset without overwriting the active scheme's selection.
 */
export function getPreferredColorThemeSettingsToReset(
	colorScheme: ColorScheme | undefined
): (ThemeSettings.PREFERRED_LIGHT_THEME | ThemeSettings.PREFERRED_DARK_THEME)[] {
	if (colorScheme === ColorScheme.LIGHT) {
		return [ThemeSettings.PREFERRED_DARK_THEME];
	}
	if (colorScheme === ColorScheme.DARK) {
		return [ThemeSettings.PREFERRED_LIGHT_THEME];
	}
	return [ThemeSettings.PREFERRED_LIGHT_THEME, ThemeSettings.PREFERRED_DARK_THEME];
}

/**
 * Migrates legacy theme settings IDs to their current equivalents.
 * Theme IDs were simplified: "Default" prefix was removed from built-in themes,
 * and "Experimental" prefix was replaced when VS Code themes became GA.
 */
export function migrateThemeSettingsId(settingsId: string): string {
	switch (settingsId) {
		case 'Default Dark Modern': return 'Dark Modern';
		case 'Default Light Modern': return 'Light Modern';
		case 'Default Dark+': return 'Dark+';
		case 'Default Light+': return 'Light+';
		case 'Experimental Dark':
		case 'VS Code Dark':
			return ThemeSettingDefaults.COLOR_THEME_DARK;
		case 'Experimental Light':
		case 'VS Code Light':
			return ThemeSettingDefaults.COLOR_THEME_LIGHT;
	}
	return settingsId;
}

export const COLOR_THEME_DARK_INITIAL_COLORS = {
	'actionBar.toggledBackground': '#FF000024',
	'activityBar.activeBorder': '#FF0000',
	'activityBar.background': '#050505',
	'activityBar.border': '#1F1F1F',
	'activityBar.foreground': '#FFFFFF',
	'activityBar.inactiveForeground': '#737373',
	'activityBarBadge.background': '#FF0000',
	'activityBarBadge.foreground': '#FFFFFF',
	'badge.background': '#FF0000',
	'badge.foreground': '#FFFFFF',
	'button.background': '#FF0000',
	'button.border': '#FF0000',
	'button.foreground': '#FFFFFF',
	'button.hoverBackground': '#E00000',
	'button.secondaryBackground': '#1C1C1C',
	'button.secondaryForeground': '#FFFFFF',
	'button.secondaryHoverBackground': '#2A2A2A',
	'chat.slashCommandBackground': '#FF000024',
	'chat.slashCommandForeground': '#FF4D4D',
	'chat.editedFileForeground': '#FF8080',
	'checkbox.background': '#0F0F0F',
	'checkbox.border': '#4A4A4A',
	'debugToolBar.background': '#0D0D0D',
	'descriptionForeground': '#8C8C8C',
	'dropdown.background': '#0F0F0F',
	'dropdown.border': '#2E2E2E',
	'dropdown.foreground': '#FFFFFF',
	'dropdown.listBackground': '#0F0F0F',
	'editor.background': '#000000',
	'editor.findMatchBackground': '#FF00004D',
	'editor.foreground': '#F2F2F2',
	'editor.inactiveSelectionBackground': '#FFFFFF18',
	'editor.selectionBackground': '#FF000033',
	'editor.selectionHighlightBackground': '#FF000022',
	'editorGroup.border': '#1F1F1F',
	'editorGroupHeader.tabsBackground': '#080808',
	'editorGroupHeader.tabsBorder': '#1F1F1F',
	'editorGutter.addedBackground': '#D4D4D4',
	'editorGutter.deletedBackground': '#FF4D4D',
	'editorGutter.modifiedBackground': '#A3A3A3',
	'editorIndentGuide.activeBackground1': '#737373',
	'editorIndentGuide.background1': '#262626',
	'editorLineNumber.activeForeground': '#FFFFFF',
	'editorLineNumber.foreground': '#525252',
	'editorOverviewRuler.border': '#1F1F1F',
	'editorWidget.background': '#0D0D0D',
	'errorForeground': '#FF4D4D',
	'focusBorder': '#FF0000',
	'foreground': '#F2F2F2',
	'icon.foreground': '#A3A3A3',
	'input.background': '#0F0F0F',
	'input.border': '#2E2E2E',
	'input.foreground': '#FFFFFF',
	'input.placeholderForeground': '#737373',
	'inputOption.activeBackground': '#FF000028',
	'inputOption.activeBorder': '#FF0000',
	'keybindingLabel.foreground': '#F2F2F2',
	'list.activeSelectionIconForeground': '#FFFFFF',
	'list.dropBackground': '#FF00001F',
	'menu.background': '#0D0D0D',
	'menu.border': '#262626',
	'menu.foreground': '#F2F2F2',
	'menu.selectionBackground': '#FF0000',
	'menu.separatorBackground': '#262626',
	'notificationCenterHeader.background': '#141414',
	'notificationCenterHeader.foreground': '#FFFFFF',
	'notifications.background': '#0D0D0D',
	'notifications.border': '#262626',
	'notifications.foreground': '#F2F2F2',
	'panel.background': '#060606',
	'panel.border': '#1F1F1F',
	'panelInput.border': '#2E2E2E',
	'panelTitle.activeBorder': '#FF0000',
	'panelTitle.activeForeground': '#FFFFFF',
	'panelTitle.inactiveForeground': '#8C8C8C',
	'peekViewEditor.background': '#080808',
	'peekViewEditor.matchHighlightBackground': '#FF000033',
	'peekViewResult.background': '#080808',
	'peekViewResult.matchHighlightBackground': '#FF000033',
	'pickerGroup.border': '#262626',
	'ports.iconRunningProcessForeground': '#D4D4D4',
	'progressBar.background': '#FF0000',
	'quickInput.background': '#0D0D0D',
	'quickInput.foreground': '#F2F2F2',
	'settings.dropdownBackground': '#0F0F0F',
	'settings.dropdownBorder': '#2E2E2E',
	'settings.headerForeground': '#FFFFFF',
	'settings.modifiedItemIndicator': '#FF0000',
	'sideBar.background': '#080808',
	'sideBar.border': '#1F1F1F',
	'sideBar.foreground': '#E5E5E5',
	'sideBarSectionHeader.background': '#0D0D0D',
	'sideBarSectionHeader.border': '#1F1F1F',
	'sideBarSectionHeader.foreground': '#FFFFFF',
	'sideBarTitle.foreground': '#FFFFFF',
	'statusBar.background': '#050505',
	'statusBar.border': '#1F1F1F',
	'statusBar.debuggingBackground': '#B80000',
	'statusBar.debuggingForeground': '#FFFFFF',
	'statusBar.focusBorder': '#FF0000',
	'statusBar.foreground': '#E5E5E5',
	'statusBar.noFolderBackground': '#050505',
	'statusBarItem.focusBorder': '#FF0000',
	'statusBarItem.prominentBackground': '#FF0000',
	'statusBarItem.remoteBackground': '#FF0000',
	'statusBarItem.remoteForeground': '#FFFFFF',
	'tab.activeBackground': '#000000',
	'tab.activeBorder': '#000000',
	'tab.activeBorderTop': '#FF0000',
	'tab.activeForeground': '#FFFFFF',
	'tab.border': '#161616',
	'tab.hoverBackground': '#121212',
	'tab.inactiveBackground': '#080808',
	'tab.inactiveForeground': '#8C8C8C',
	'tab.lastPinnedBorder': '#262626',
	'tab.selectedBackground': '#141414',
	'tab.selectedBorderTop': '#FF4D4D',
	'tab.selectedForeground': '#FFFFFF',
	'tab.unfocusedActiveBorder': '#000000',
	'tab.unfocusedActiveBorderTop': '#1F1F1F',
	'tab.unfocusedHoverBackground': '#121212',
	'terminal.foreground': '#F2F2F2',
	'terminal.inactiveSelectionBackground': '#FFFFFF18',
	'terminal.tab.activeBorder': '#FF0000',
	'textBlockQuote.background': '#0A0A0A',
	'textBlockQuote.border': '#262626',
	'textCodeBlock.background': '#0A0A0A',
	'textLink.activeForeground': '#FF8080',
	'textLink.foreground': '#FF4D4D',
	'textPreformat.background': '#1C1C1C',
	'textPreformat.foreground': '#E5E5E5',
	'textSeparator.foreground': '#262626',
	'titleBar.activeBackground': '#050505',
	'titleBar.activeForeground': '#FFFFFF',
	'titleBar.border': '#1F1F1F',
	'titleBar.inactiveBackground': '#050505',
	'titleBar.inactiveForeground': '#737373',
	'welcomePage.progress.foreground': '#FF0000',
	'welcomePage.tileBackground': '#0D0D0D',
	'widget.border': '#292929'
};

export const COLOR_THEME_LIGHT_INITIAL_COLORS = {
	'actionBar.toggledBackground': '#FF000018',
	'activityBar.activeBorder': '#FF0000',
	'activityBar.background': '#F5F5F5',
	'activityBar.border': '#E0E0E0',
	'activityBar.foreground': '#000000',
	'activityBar.inactiveForeground': '#595959',
	'activityBarBadge.background': '#D90000',
	'activityBarBadge.foreground': '#FFFFFF',
	'badge.background': '#D90000',
	'badge.foreground': '#FFFFFF',
	'button.background': '#D90000',
	'button.border': '#D90000',
	'button.foreground': '#FFFFFF',
	'button.hoverBackground': '#B80000',
	'button.secondaryBackground': '#E8E8E8',
	'button.secondaryForeground': '#000000',
	'button.secondaryHoverBackground': '#DCDCDC',
	'chat.slashCommandBackground': '#FF00001A',
	'chat.slashCommandForeground': '#CC0000',
	'chat.editedFileForeground': '#B80000',
	'checkbox.background': '#FFFFFF',
	'checkbox.border': '#A3A3A3',
	'descriptionForeground': '#595959',
	'diffEditor.unchangedRegionBackground': '#F5F5F5',
	'dropdown.background': '#FFFFFF',
	'dropdown.border': '#D4D4D4',
	'dropdown.foreground': '#000000',
	'dropdown.listBackground': '#FFFFFF',
	'editor.background': '#FFFFFF',
	'editor.foreground': '#000000',
	'editor.inactiveSelectionBackground': '#FF000010',
	'editor.selectionBackground': '#FF000026',
	'editor.selectionHighlightBackground': '#FF000015',
	'editorGroup.border': '#E0E0E0',
	'editorGroupHeader.tabsBackground': '#F5F5F5',
	'editorGroupHeader.tabsBorder': '#E0E0E0',
	'editorGutter.addedBackground': '#4A4A4A',
	'editorGutter.deletedBackground': '#CC0000',
	'editorGutter.modifiedBackground': '#737373',
	'editorIndentGuide.activeBackground1': '#A3A3A3',
	'editorIndentGuide.background1': '#E0E0E0',
	'editorLineNumber.activeForeground': '#000000',
	'editorLineNumber.foreground': '#606060',
	'editorOverviewRuler.border': '#E0E0E0',
	'editorSuggestWidget.background': '#F5F5F5',
	'editorWidget.background': '#F5F5F5',
	'errorForeground': '#CC0000',
	'focusBorder': '#CC0000',
	'foreground': '#000000',
	'icon.foreground': '#4A4A4A',
	'input.background': '#FFFFFF',
	'input.border': '#D4D4D4',
	'input.foreground': '#000000',
	'input.placeholderForeground': '#737373',
	'inputOption.activeBackground': '#FF000014',
	'inputOption.activeBorder': '#FF0000',
	'inputOption.activeForeground': '#000000',
	'keybindingLabel.foreground': '#000000',
	'list.activeSelectionBackground': '#FF000014',
	'list.activeSelectionForeground': '#000000',
	'list.activeSelectionIconForeground': '#000000',
	'list.focusAndSelectionOutline': '#CC0000',
	'list.hoverBackground': '#00000008',
	'menu.border': '#E0E0E0',
	'menu.selectionBackground': '#D90000',
	'menu.selectionForeground': '#FFFFFF',
	'notebook.cellBorderColor': '#E0E0E0',
	'notebook.selectedCellBackground': '#FF000018',
	'notificationCenterHeader.background': '#FFFFFF',
	'notificationCenterHeader.foreground': '#000000',
	'notifications.background': '#FFFFFF',
	'notifications.border': '#E0E0E0',
	'notifications.foreground': '#000000',
	'panel.background': '#F5F5F5',
	'panel.border': '#E0E0E0',
	'panelInput.border': '#D4D4D4',
	'panelTitle.activeBorder': '#FF0000',
	'panelTitle.activeForeground': '#000000',
	'panelTitle.inactiveForeground': '#595959',
	'peekViewEditor.matchHighlightBackground': '#FF000026',
	'peekViewResult.background': '#FFFFFF',
	'peekViewResult.matchHighlightBackground': '#FF000026',
	'pickerGroup.border': '#E0E0E0',
	'pickerGroup.foreground': '#595959',
	'ports.iconRunningProcessForeground': '#4A4A4A',
	'progressBar.background': '#D90000',
	'quickInput.background': '#F5F5F5',
	'quickInput.foreground': '#000000',
	'searchEditor.textInputBorder': '#D4D4D4',
	'settings.dropdownBackground': '#FFFFFF',
	'settings.dropdownBorder': '#D4D4D4',
	'settings.headerForeground': '#000000',
	'settings.modifiedItemIndicator': '#FF0000',
	'settings.numberInputBorder': '#D4D4D4',
	'settings.textInputBorder': '#D4D4D4',
	'sideBar.background': '#F5F5F5',
	'sideBar.border': '#E0E0E0',
	'sideBar.foreground': '#000000',
	'sideBarSectionHeader.background': '#F5F5F5',
	'sideBarSectionHeader.border': '#E0E0E0',
	'sideBarSectionHeader.foreground': '#000000',
	'sideBarTitle.foreground': '#000000',
	'statusBar.background': '#F5F5F5',
	'statusBar.border': '#E0E0E0',
	'statusBar.debuggingBackground': '#CC0000',
	'statusBar.debuggingForeground': '#FFFFFF',
	'statusBar.focusBorder': '#CC0000',
	'statusBar.foreground': '#000000',
	'statusBar.noFolderBackground': '#F5F5F5',
	'statusBarItem.compactHoverBackground': '#00000010',
	'statusBarItem.errorBackground': '#CC0000',
	'statusBarItem.focusBorder': '#CC0000',
	'statusBarItem.hoverBackground': '#0000000F',
	'statusBarItem.prominentBackground': '#D90000',
	'statusBarItem.remoteBackground': '#D90000',
	'statusBarItem.remoteForeground': '#FFFFFF',
	'tab.activeBackground': '#FFFFFF',
	'tab.activeBorder': '#F5F5F5',
	'tab.activeBorderTop': '#FF0000',
	'tab.activeForeground': '#000000',
	'tab.border': '#E0E0E0',
	'tab.hoverBackground': '#FFFFFF',
	'tab.inactiveBackground': '#F5F5F5',
	'tab.inactiveForeground': '#606060',
	'tab.lastPinnedBorder': '#D4D4D4',
	'tab.selectedBackground': '#FF000014',
	'tab.selectedBorderTop': '#FF4D4D',
	'tab.selectedForeground': '#000000',
	'tab.unfocusedActiveBorder': '#F5F5F5',
	'tab.unfocusedActiveBorderTop': '#E0E0E0',
	'tab.unfocusedHoverBackground': '#F5F5F5',
	'terminal.foreground': '#000000',
	'terminal.inactiveSelectionBackground': '#F5F5F5',
	'terminal.tab.activeBorder': '#FF0000',
	'terminalCursor.foreground': '#FF0000',
	'textBlockQuote.background': '#F5F5F5',
	'textBlockQuote.border': '#E0E0E0',
	'textCodeBlock.background': '#F5F5F5',
	'textLink.activeForeground': '#CC0000',
	'textLink.foreground': '#CC0000',
	'textPreformat.background': '#00000014',
	'textPreformat.foreground': '#000000',
	'textSeparator.foreground': '#E0E0E0',
	'titleBar.activeBackground': '#F5F5F5',
	'titleBar.activeForeground': '#000000',
	'titleBar.border': '#E0E0E0',
	'titleBar.inactiveBackground': '#F5F5F5',
	'titleBar.inactiveForeground': '#595959',
	'welcomePage.tileBackground': '#F5F5F5',
	'widget.border': '#E0E0E0'
};

export interface IWorkbenchTheme {
	readonly id: string;
	readonly label: string;
	readonly extensionData?: ExtensionData;
	readonly description?: string;
	readonly settingsId: string | null;
}

export interface IWorkbenchColorTheme extends IWorkbenchTheme, IColorTheme {
	readonly settingsId: string;
	readonly tokenColors: ITextMateThemingRule[];
}

export interface IColorMap {
	[id: string]: Color;
}

export interface IWorkbenchFileIconTheme extends IWorkbenchTheme, IFileIconTheme {
}

export interface IWorkbenchProductIconTheme extends IWorkbenchTheme, IProductIconTheme {
	readonly settingsId: string;

	getIcon(icon: IconContribution): IconDefinition | undefined;
}

export type ThemeSettingTarget = ConfigurationTarget | undefined | 'auto' | 'preview';


export interface IWorkbenchThemeService extends IThemeService {
	readonly _serviceBrand: undefined;
	setColorTheme(themeId: string | undefined | IWorkbenchColorTheme, settingsTarget: ThemeSettingTarget): Promise<IWorkbenchColorTheme | null>;
	getColorTheme(): IWorkbenchColorTheme;
	/** Returns the selected theme and user customizations without window-local overlays. */
	getBaseColorTheme(): IWorkbenchColorTheme;
	getColorThemes(): Promise<IWorkbenchColorTheme[]>;
	getMarketplaceColorThemes(publisher: string, name: string, version: string): Promise<IWorkbenchColorTheme[]>;
	readonly onDidColorThemeChange: Event<IWorkbenchColorTheme>;

	/** Applies window-local colors computed from the base theme, without persisting them or changing the selected theme. */
	registerColorThemeOverlay(getColors: (theme: IWorkbenchColorTheme) => IColorMap): IDisposable;

	getPreferredColorScheme(): ColorScheme | undefined;

	setFileIconTheme(iconThemeId: string | undefined | IWorkbenchFileIconTheme, settingsTarget: ThemeSettingTarget): Promise<IWorkbenchFileIconTheme>;
	getFileIconTheme(): IWorkbenchFileIconTheme;
	getFileIconThemes(): Promise<IWorkbenchFileIconTheme[]>;
	getMarketplaceFileIconThemes(publisher: string, name: string, version: string): Promise<IWorkbenchFileIconTheme[]>;
	readonly onDidFileIconThemeChange: Event<IWorkbenchFileIconTheme>;

	setProductIconTheme(iconThemeId: string | undefined | IWorkbenchProductIconTheme, settingsTarget: ThemeSettingTarget): Promise<IWorkbenchProductIconTheme>;
	getProductIconTheme(): IWorkbenchProductIconTheme;
	getProductIconThemes(): Promise<IWorkbenchProductIconTheme[]>;
	getMarketplaceProductIconThemes(publisher: string, name: string, version: string): Promise<IWorkbenchProductIconTheme[]>;
	readonly onDidProductIconThemeChange: Event<IWorkbenchProductIconTheme>;
}

export interface IThemeScopedColorCustomizations {
	[colorId: string]: string;
}

export interface IColorCustomizations {
	[colorIdOrThemeScope: string]: IThemeScopedColorCustomizations | string;
}

export interface IThemeScopedTokenColorCustomizations {
	[groupId: string]: ITextMateThemingRule[] | ITokenColorizationSetting | boolean | string | undefined;
	comments?: string | ITokenColorizationSetting;
	strings?: string | ITokenColorizationSetting;
	numbers?: string | ITokenColorizationSetting;
	keywords?: string | ITokenColorizationSetting;
	types?: string | ITokenColorizationSetting;
	functions?: string | ITokenColorizationSetting;
	variables?: string | ITokenColorizationSetting;
	textMateRules?: ITextMateThemingRule[];
	semanticHighlighting?: boolean; // deprecated, use ISemanticTokenColorCustomizations.enabled instead
}

export interface ITokenColorCustomizations {
	[groupIdOrThemeScope: string]: IThemeScopedTokenColorCustomizations | ITextMateThemingRule[] | ITokenColorizationSetting | boolean | string | undefined;
	comments?: string | ITokenColorizationSetting;
	strings?: string | ITokenColorizationSetting;
	numbers?: string | ITokenColorizationSetting;
	keywords?: string | ITokenColorizationSetting;
	types?: string | ITokenColorizationSetting;
	functions?: string | ITokenColorizationSetting;
	variables?: string | ITokenColorizationSetting;
	textMateRules?: ITextMateThemingRule[];
	semanticHighlighting?: boolean; // deprecated, use ISemanticTokenColorCustomizations.enabled instead
}

export interface IThemeScopedSemanticTokenColorCustomizations {
	[styleRule: string]: ISemanticTokenRules | boolean | undefined;
	enabled?: boolean;
	rules?: ISemanticTokenRules;
}

export interface ISemanticTokenColorCustomizations {
	[styleRuleOrThemeScope: string]: IThemeScopedSemanticTokenColorCustomizations | ISemanticTokenRules | boolean | undefined;
	enabled?: boolean;
	rules?: ISemanticTokenRules;
}

export interface IThemeScopedExperimentalSemanticTokenColorCustomizations {
	[themeScope: string]: ISemanticTokenRules | undefined;
}

export interface IExperimentalSemanticTokenColorCustomizations {
	[styleRuleOrThemeScope: string]: IThemeScopedExperimentalSemanticTokenColorCustomizations | ISemanticTokenRules | undefined;
}

export type IThemeScopedCustomizations =
	IThemeScopedColorCustomizations
	| IThemeScopedTokenColorCustomizations
	| IThemeScopedExperimentalSemanticTokenColorCustomizations
	| IThemeScopedSemanticTokenColorCustomizations;

export type IThemeScopableCustomizations =
	IColorCustomizations
	| ITokenColorCustomizations
	| IExperimentalSemanticTokenColorCustomizations
	| ISemanticTokenColorCustomizations;

export interface ISemanticTokenRules {
	[selector: string]: string | ISemanticTokenColorizationSetting | undefined;
}

export interface ITextMateThemingRule {
	name?: string;
	scope?: string | string[];
	settings: ITokenColorizationSetting;
}

export interface ITokenColorizationSetting {
	foreground?: string;
	background?: string;
	fontStyle?: string; /* [italic|bold|underline|strikethrough] */
	fontFamily?: string;
	fontSize?: number;
	lineHeight?: number;
}

export interface ISemanticTokenColorizationSetting {
	foreground?: string;
	fontStyle?: string; /* [italic|bold|underline|strikethrough] */
	bold?: boolean;
	underline?: boolean;
	strikethrough?: boolean;
	italic?: boolean;
}

export interface ExtensionData {
	extensionId: string;
	extensionPublisher: string;
	extensionName: string;
	extensionIsBuiltin: boolean;
}

export namespace ExtensionData {
	export function toJSONObject(d: ExtensionData | undefined): any {
		return d && { _extensionId: d.extensionId, _extensionIsBuiltin: d.extensionIsBuiltin, _extensionName: d.extensionName, _extensionPublisher: d.extensionPublisher };
	}
	export function fromJSONObject(o: any): ExtensionData | undefined {
		if (o && isString(o._extensionId) && isBoolean(o._extensionIsBuiltin) && isString(o._extensionName) && isString(o._extensionPublisher)) {
			return { extensionId: o._extensionId, extensionIsBuiltin: o._extensionIsBuiltin, extensionName: o._extensionName, extensionPublisher: o._extensionPublisher };
		}
		return undefined;
	}
	export function fromName(publisher: string, name: string, isBuiltin = false): ExtensionData {
		return { extensionPublisher: publisher, extensionId: `${publisher}.${name}`, extensionName: name, extensionIsBuiltin: isBuiltin };
	}
}

export interface IThemeExtensionPoint {
	id: string;
	label?: string;
	description?: string;
	path: string;
	uiTheme?: ThemeTypeSelector;
	_watch: boolean; // unsupported options to watch location
}
