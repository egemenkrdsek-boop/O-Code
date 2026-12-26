/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { registerMainProcessRemoteService } from '../../../../platform/ipc/electron-browser/services.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { IOCodeRustCoreService, IRustCoreStatus, OCODE_RUST_CORE_IPC_CHANNEL } from '../../../../platform/ocode/common/ocodeRustCore.js';

// Renderer-side proxy for the main-process Rust core daemon service.
registerMainProcessRemoteService(IOCodeRustCoreService, OCODE_RUST_CORE_IPC_CHANNEL);

export const OCODE_COMMAND_RUST_CORE_STATUS = 'ocode.rustCore.status';

function formatRustCoreStatus(status: IRustCoreStatus): string {
	if (!status.available) {
		return localize(
			'ocode.rustCore.unavailable',
			'O Code Rust Core Engine: Unavailable | Binary: {0} | Version: {1} | Error: {2}',
			status.binaryPath ?? localize('ocode.rustCore.notFound', 'Not Found'),
			status.version ?? localize('ocode.rustCore.unknown', 'Unknown'),
			status.error ?? localize('ocode.rustCore.unknownError', 'Unknown Error'),
		);
	}
	const rtt = typeof status.rttMs === 'number'
		? localize('ocode.rustCore.rttValue', '{0} ms', status.rttMs.toFixed(2))
		: localize('ocode.rustCore.unknown', 'Unknown');
	const binaryPath = status.binaryPath ?? localize('ocode.rustCore.bundled', 'Bundled');
	const build = status.build
		? localize('ocode.rustCore.buildValue', '{0} ({1}/{2})', status.build.profile, status.build.os, status.build.arch)
		: localize('ocode.rustCore.unknown', 'Unknown');
	const pid = typeof status.pid === 'number'
		? String(status.pid)
		: localize('ocode.rustCore.notRunning', 'Not Running');
	const memorySafe = status.memorySafe && status.unsafeCodeForbidden
		? localize('ocode.rustCore.memorySafeGuaranteed', 'Yes (#![forbid(unsafe_code)])')
		: localize('ocode.rustCore.no', 'No');
	return localize(
		'ocode.rustCore.available',
		'O Code Rust Core Engine: Online | Version: {0} | Memory-Safe: {1} | ZDR: {2} | Ping RTT: {3} | PID: {4} | Restarts: {5} | Build: {6} | Binary: {7} | Loaded Crates ({8}): {9}',
		status.version ?? '1.152.0',
		memorySafe,
		status.zdr,
		rtt,
		pid,
		String(status.restarts),
		build,
		binaryPath,
		String(status.modules.length),
		status.modules.join(', '),
	);
}

registerAction2(class InspectRustCoreStatusAction extends Action2 {
	constructor() {
		super({
			id: OCODE_COMMAND_RUST_CORE_STATUS,
			title: localize2('ocode.rustCore.status.title', "Inspect Rust Core Engine"),
			category: localize2('ocode.category', "O Code"),
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const rustCoreService = accessor.get(IOCodeRustCoreService);
		const notificationService = accessor.get(INotificationService);
		let status: IRustCoreStatus;
		try {
			status = await rustCoreService.ping();
		} catch (error) {
			notificationService.notify({
				severity: Severity.Error,
				source: 'O Code Rust Core',
				message: localize(
					'ocode.rustCore.inspectFailed',
					'O Code Rust Core Engine: Inspection Failed - {0}',
					error instanceof Error ? error.message : String(error),
				),
			});
			return;
		}
		notificationService.notify({
			severity: status.available ? Severity.Info : Severity.Warning,
			source: 'O Code Rust Core',
			message: formatRustCoreStatus(status),
		});
	}
});
