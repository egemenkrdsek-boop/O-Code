/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Disposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { arch, platform } from '../../../../base/common/process.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { ConfigurationTarget, IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ConfigurationScope, Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import {
	buildZdrRequestHeaders,
	getOCodeZdrPolicySummary,
	IOCodeBackendHealth,
	IOCodeUpdateInfo,
	OCODE_ZDR_POLICY,
	OCodeUpdatePlatform,
	resolveSupabaseEndpoint,
} from '../../../../platform/ocode/common/ocodeBackend.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { IQuickInputService, IQuickPickItem } from '../../../../platform/quickinput/common/quickInput.js';
import { asJson, IRequestService, NO_FETCH_TELEMETRY } from '../../../../platform/request/common/request.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IStatusbarEntryAccessor, IStatusbarService, StatusbarAlignment } from '../../../services/statusbar/browser/statusbar.js';

export const OCODE_CONFIGURATION_SECTION = 'ocode';
export const OCODE_SETTING_SUPABASE_URL = 'ocode.backend.supabaseUrl';
export const OCODE_SETTING_SUPABASE_ANON_KEY = 'ocode.backend.supabaseAnonKey';
export const OCODE_SETTING_ZERO_DATA_RETENTION = 'ocode.privacy.zeroDataRetention';

export const OCODE_COMMAND_SHOW_ZDR_POLICY = 'ocode.showZdrPolicy';
export const OCODE_COMMAND_CHECK_BACKEND_STATUS = 'ocode.checkBackendStatus';
export const OCODE_COMMAND_CHECK_UPDATES = 'ocode.checkUpdates';

export const OCODE_STATUS_BAR_ENTRY_ID = 'status.ocode.zeroDataRetention';

// O Code logo palette.
const OCODE_PALETTE_BLACK = '#000000';
const OCODE_PALETTE_WHITE = '#FFFFFF';

const OCODE_CATEGORY_LABEL = localize2('ocode.category', 'O Code');

interface IRawHealthResponse {
	readonly status?: string;
	readonly product?: string;
	readonly policy?: string;
	readonly dataStored?: boolean;
	readonly telemetryAccepted?: boolean;
	readonly timestamp?: string;
}

interface IRawUpdateManifest {
	readonly url?: string;
	readonly name?: string;
	readonly version?: string;
	readonly productVersion?: string;
	readonly sha256hash?: string;
	readonly zdr?: boolean;
	readonly updateAvailable?: boolean;
}

function resolveUpdatePlatform(): OCodeUpdatePlatform {
	if (platform === 'darwin') {
		return arch === 'arm64' ? 'darwin-arm64' : 'darwin-x64';
	}
	if (platform === 'win32') {
		return 'win32-x64';
	}
	return 'linux-x64';
}

function toVerifiedBackendHealth(payload: IRawHealthResponse | null): IOCodeBackendHealth | undefined {
	if (
		!payload
		|| payload.status !== 'ok'
		|| payload.product !== 'O Code'
		|| payload.policy !== OCODE_ZDR_POLICY
		|| payload.dataStored !== false
		|| payload.telemetryAccepted !== false
		|| typeof payload.timestamp !== 'string'
	) {
		return undefined;
	}

	return {
		status: 'ok',
		product: 'O Code',
		policy: OCODE_ZDR_POLICY,
		dataStored: false,
		telemetryAccepted: false,
		timestamp: payload.timestamp,
		endpointConfigured: true,
		mode: 'stateless-supabase',
	};
}

function toVerifiedUpdateInfo(payload: IRawUpdateManifest | null): IOCodeUpdateInfo | undefined {
	if (
		!payload
		|| payload.zdr !== true
		|| typeof payload.version !== 'string'
		|| typeof payload.productVersion !== 'string'
	) {
		return undefined;
	}

	return {
		url: typeof payload.url === 'string' ? payload.url : '',
		name: typeof payload.name === 'string' ? payload.name : payload.version,
		version: payload.version,
		productVersion: payload.productVersion,
		sha256hash: typeof payload.sha256hash === 'string' ? payload.sha256hash : '',
		zdr: true,
		platform: resolveUpdatePlatform(),
		updateAvailable: payload.updateAvailable,
	};
}

export class OCodeContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.ocode';

	private readonly statusbarEntry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());

	constructor(
		@IStatusbarService private readonly statusbarService: IStatusbarService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
		super();

		this.enforceZeroDataRetentionPolicy();
		this.registerStatusBarEntry();

		this._register(this.configurationService.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration(OCODE_SETTING_ZERO_DATA_RETENTION)) {
				this.enforceZeroDataRetentionPolicy();
			}
		}));
	}

	private enforceZeroDataRetentionPolicy(): void {
		const configured = this.configurationService.getValue<boolean>(OCODE_SETTING_ZERO_DATA_RETENTION);
		if (configured !== true) {
			void this.configurationService.updateValue(OCODE_SETTING_ZERO_DATA_RETENTION, true, ConfigurationTarget.USER);
		}
	}

	private registerStatusBarEntry(): void {
		const text = localize('ocode.statusBar.text', '$(shield) Zero Data Retention');
		const tooltip = localize('ocode.statusBar.tooltip', 'O Code Zero Data Retention Policy Active — Click to View Details');

		this.statusbarEntry.value = this.statusbarService.addEntry({
			name: localize('ocode.statusBar.name', 'O Code Zero Data Retention'),
			text,
			ariaLabel: tooltip,
			tooltip,
			command: OCODE_COMMAND_SHOW_ZDR_POLICY,
			color: OCODE_PALETTE_WHITE,
			backgroundColor: OCODE_PALETTE_BLACK,
			showInAllWindows: true,
		}, OCODE_STATUS_BAR_ENTRY_ID, StatusbarAlignment.RIGHT, 100.4);
	}
}

async function showZdrPolicy(accessor: ServicesAccessor): Promise<void> {
	const quickInputService = accessor.get(IQuickInputService);
	const policy = getOCodeZdrPolicySummary();

	const items: IQuickPickItem[] = [
		{
			id: 'telemetry',
			label: localize('ocode.zdr.telemetryLabel', 'Telemetry: Disabled'),
			detail: localize('ocode.zdr.telemetryDetail', 'No telemetry, usage analytics, or origin tracking is collected by O Code.'),
		},
		{
			id: 'crashReporting',
			label: localize('ocode.zdr.crashLabel', 'Crash Reporting: Disabled'),
			detail: localize('ocode.zdr.crashDetail', 'No crash dumps or error reports leave your device.'),
		},
		{
			id: 'promptRetention',
			label: localize('ocode.zdr.promptLabel', 'Prompt and Code Retention: Disabled'),
			detail: localize('ocode.zdr.promptDetail', 'Prompts, chat history, and source code are never stored by O Code.'),
		},
		{
			id: 'backendMode',
			label: localize('ocode.zdr.backendLabel', 'Supabase Backend Mode: Stateless Zero Retention'),
			detail: localize('ocode.zdr.backendDetail', 'Requests are processed in ephemeral memory only with strict policy {0}.', policy.policy),
		},
		{
			id: 'extensionsGallery',
			label: localize('ocode.zdr.extensionsLabel', 'Extensions Gallery: Open VSX with Auto-Updates'),
			detail: localize('ocode.zdr.extensionsDetail', 'Extensions update automatically from Open VSX without storing installed extension lists.'),
		},
		{
			id: 'rustCore',
			label: localize('ocode.zdr.rustCoreLabel', 'Rust Core Engine: Memory-Safe (#![forbid(unsafe_code)])'),
			detail: localize('ocode.zdr.rustCoreDetail', 'The native O Code Rust Core Engine runs with unsafe code forbidden at compile time and keeps zero disk state.'),
		},
	];

	await quickInputService.pick(items, {
		title: localize('ocode.zdr.pickerTitle', 'O Code Zero Data Retention Policy'),
		placeHolder: localize('ocode.zdr.placeholder', 'O Code Zero Data Retention Policy Active'),
		canPickMany: false,
	});
}

async function checkBackendStatus(accessor: ServicesAccessor): Promise<void> {
	const configurationService = accessor.get(IConfigurationService);
	const requestService = accessor.get(IRequestService);
	const notificationService = accessor.get(INotificationService);

	const configuredUrl = configurationService.getValue<string>(OCODE_SETTING_SUPABASE_URL) ?? '';
	const healthEndpoint = resolveSupabaseEndpoint(configuredUrl, 'health');
	if (!healthEndpoint) {
		notificationService.info(localize(
			'ocode.backend.localOnlyStatus',
			'O Code Backend Status: Local-Only Zero-Retention Mode — No stateless Supabase endpoint is configured. All processing remains on-device with Zero Data Retention.'
		));
		return;
	}

	const anonKey = configurationService.getValue<string>(OCODE_SETTING_SUPABASE_ANON_KEY)?.trim() ?? '';
	const headers = buildZdrRequestHeaders(anonKey ? {
		'apikey': anonKey,
		'Authorization': `Bearer ${anonKey}`,
	} : undefined);

	try {
		const response = await requestService.request({
			type: 'GET',
			url: healthEndpoint,
			headers,
			disableCache: true,
			logUrl: false,
			callSite: NO_FETCH_TELEMETRY,
			timeout: 10000,
		}, CancellationToken.None);

		if (response.res.statusCode !== 200) {
			notificationService.warn(localize(
				'ocode.backend.httpError',
				'O Code Backend Status: Backend Returned HTTP {0}. Local-Only Zero-Retention Mode Remains Active.',
				String(response.res.statusCode ?? 'Unknown')
			));
			return;
		}

		const payload = await asJson<IRawHealthResponse>(response);
		const health = toVerifiedBackendHealth(payload);
		if (!health) {
			notificationService.warn(localize(
				'ocode.backend.zdrVerificationFailed',
				'O Code Backend Status: ZDR Verification Failed — The configured endpoint did not confirm Strict Zero Data Retention. Disconnect it or verify the deployment.'
			));
			return;
		}

		notificationService.info(localize(
			'ocode.backend.onlineStatus',
			'O Code Backend Status: Online Zero-Retention Backend — Telemetry: Disabled | Data Stored: No | Mode: Stateless Supabase | Policy: {0}',
			health.policy
		));
	} catch {
		notificationService.warn(localize(
			'ocode.backend.offlineStatus',
			'O Code Backend Status: Backend Unreachable — Local-Only Zero-Retention Mode Remains Active. No User Data Was Stored.'
		));
	}
}

async function checkUpdates(accessor: ServicesAccessor): Promise<void> {
	const commandService = accessor.get(ICommandService);
	const configurationService = accessor.get(IConfigurationService);
	const requestService = accessor.get(IRequestService);
	const notificationService = accessor.get(INotificationService);
	const productService = accessor.get(IProductService);

	let extensionUpdateCheckTriggered = false;
	try {
		await commandService.executeCommand('workbench.extensions.action.checkForUpdates');
		extensionUpdateCheckTriggered = true;
	} catch {
		extensionUpdateCheckTriggered = false;
	}

	const configuredUrl = configurationService.getValue<string>(OCODE_SETTING_SUPABASE_URL) ?? '';
	const updatesEndpoint = resolveSupabaseEndpoint(configuredUrl, 'updates');
	if (!updatesEndpoint) {
		if (extensionUpdateCheckTriggered) {
			notificationService.info(localize(
				'ocode.updates.localOnly',
				'O Code Updates: Local-Only Zero-Retention Mode — Extension update check started via Open VSX with Auto-Updates. No stateless Supabase endpoint is configured, so app update manifest checks remain local-only.'
			));
		} else {
			notificationService.warn(localize(
				'ocode.updates.localOnlyUnavailable',
				'O Code Updates: App Update Manifest Check Skipped — No stateless Supabase endpoint is configured and the extension update check could not be started.'
			));
		}
		return;
	}

	const platformKey = resolveUpdatePlatform();
	const currentVersion = productService.version || '1.152.0';
	const url = `${updatesEndpoint}?platform=${encodeURIComponent(platformKey)}&version=${encodeURIComponent(currentVersion)}`;
	const anonKey = configurationService.getValue<string>(OCODE_SETTING_SUPABASE_ANON_KEY)?.trim() ?? '';
	const headers = buildZdrRequestHeaders(anonKey ? {
		'apikey': anonKey,
		'Authorization': `Bearer ${anonKey}`,
	} : undefined);

	try {
		const response = await requestService.request({
			type: 'GET',
			url,
			headers,
			disableCache: true,
			logUrl: false,
			callSite: NO_FETCH_TELEMETRY,
			timeout: 10000,
		}, CancellationToken.None);

		if (response.res.statusCode !== 200) {
			notificationService.warn(localize(
				'ocode.updates.httpError',
				'O Code Updates: App Update Check Unavailable — Backend returned HTTP {0}. Extension updates still use Open VSX with Auto-Updates.',
				String(response.res.statusCode ?? 'Unknown')
			));
			return;
		}

		const payload = await asJson<IRawUpdateManifest>(response);
		const update = toVerifiedUpdateInfo(payload);
		if (!update) {
			notificationService.warn(localize(
				'ocode.updates.zdrVerificationFailed',
				'O Code Updates: ZDR Verification Failed — The update endpoint did not confirm Zero Data Retention. The app update manifest was ignored.'
			));
			return;
		}

		const extensionStatus = extensionUpdateCheckTriggered
			? localize('ocode.updates.extensionsTriggered', 'Open VSX Update Check Started')
			: localize('ocode.updates.extensionsAvailable', 'Open VSX with Auto-Updates');

		if (update.updateAvailable === true || (update.updateAvailable === undefined && update.version !== currentVersion)) {
			notificationService.info(localize(
				'ocode.updates.available',
				'O Code Updates: App Update Available — Latest Version: {0} | Current Version: {1} | Extensions: {2} | ZDR: Verified',
				update.productVersion,
				currentVersion,
				extensionStatus
			));
		} else {
			notificationService.info(localize(
				'ocode.updates.upToDate',
				'O Code Updates: Update Check Complete — Latest App Version: {0} | Current Version: {1} | Extensions: {2} | ZDR: Verified',
				update.productVersion,
				currentVersion,
				extensionStatus
			));
		}
	} catch {
		notificationService.warn(localize(
			'ocode.updates.unreachable',
			'O Code Updates: App Update Check Unavailable — Unable to reach the stateless backend. Extension updates still use Open VSX with Auto-Updates.'
		));
	}
}

const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
configurationRegistry.registerConfiguration({
	id: OCODE_CONFIGURATION_SECTION,
	title: localize('ocode.configuration.title', 'O Code'),
	type: 'object',
	properties: {
		[OCODE_SETTING_SUPABASE_URL]: {
			type: 'string',
			default: '',
			scope: ConfigurationScope.APPLICATION,
			markdownDescription: localize(
				'ocode.backend.supabaseUrl.description',
				'Optional Supabase Project URL for the stateless Zero Data Retention O Code backend (for example, `https://your-project.supabase.co`). Edge Functions process requests in memory only and never store prompts, code, telemetry, or identifiers.'
			),
		},
		[OCODE_SETTING_SUPABASE_ANON_KEY]: {
			type: 'string',
			default: '',
			scope: ConfigurationScope.APPLICATION,
			markdownDescription: localize(
				'ocode.backend.supabaseAnonKey.description',
				'Optional Supabase anon key used only to call stateless Zero Data Retention Edge Functions such as `health` and `updates`. Never use a service role key or commit keys to source control.'
			),
		},
		[OCODE_SETTING_ZERO_DATA_RETENTION]: {
			type: 'boolean',
			default: true,
			scope: ConfigurationScope.APPLICATION,
			restricted: true,
			managedSettingsPresentation: () => true,
			policyValueDescription: () => localize(
				'ocode.privacy.zeroDataRetention.policyDescription',
				'Enforced read-only guarantee. O Code always applies Zero Data Retention.'
			),
			markdownDescription: localize(
				'ocode.privacy.zeroDataRetention.description',
				'Enforced read-only Zero Data Retention guarantee. O Code disables telemetry and crash reporting, strips machine identifiers from backend requests, and stores zero user data. This setting is always `true`.'
			),
		},
	},
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_SHOW_ZDR_POLICY,
			title: localize2('ocode.showZdrPolicy.title', 'Show Zero Data Retention Policy'),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	run(accessor: ServicesAccessor): Promise<void> {
		return showZdrPolicy(accessor);
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_CHECK_BACKEND_STATUS,
			title: localize2('ocode.checkBackendStatus.title', 'Check Backend Status'),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	run(accessor: ServicesAccessor): Promise<void> {
		return checkBackendStatus(accessor);
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_CHECK_UPDATES,
			title: localize2('ocode.checkUpdates.title', 'Check for Extension and App Updates'),
			category: OCODE_CATEGORY_LABEL,
			f1: true,
		});
	}

	run(accessor: ServicesAccessor): Promise<void> {
		return checkUpdates(accessor);
	}
});

registerWorkbenchContribution2(OCodeContribution.ID, OCodeContribution, WorkbenchPhase.AfterRestored);
