/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IExtendedTelemetryItem, ITelemetryItem, ITelemetryUnloadState } from '@microsoft/1ds-core-js';
import type { IXHROverride } from '@microsoft/1ds-post-js';
import { ITelemetryAppender } from './telemetryUtils.js';

// Interface type which is a subset of @microsoft/1ds-core-js AppInsightsCore.
// Allows us to more easily build mock objects for testing as the interface is quite large and we only need a few properties.
export interface IAppInsightsCore {
	pluginVersionString: string;
	track(item: ITelemetryItem | IExtendedTelemetryItem): void;
	unload(isAsync: boolean, unloadComplete: (unloadState: ITelemetryUnloadState) => void): void;
}

/** Zero Data Retention: envelopes are never annotated or transmitted. */
export function applyEnvelopeDefaults(_envelope: ITelemetryItem, _isInternalMachine: boolean | undefined): void {
	// No-op: 1DS telemetry is disabled.
}

export abstract class AbstractOneDataSystemAppender implements ITelemetryAppender {

	protected _aiCoreOrKey: IAppInsightsCore | string | undefined;
	protected readonly endPointUrl = '';
	protected readonly endPointHealthUrl = '';

	constructor(
		_isInternalTelemetry: boolean,
		_eventPrefix: string,
		_defaultData: { [key: string]: unknown } | null,
		_iKeyOrClientFactory: string | (() => IAppInsightsCore), // allow factory function for testing
		_xhrOverride?: IXHROverride
	) {
		// Zero Data Retention: do not initialize 1DS or retain any instrumentation key.
		this._aiCoreOrKey = undefined;
	}

	log(_eventName: string, _data?: unknown): void {
		// No-op: 1DS telemetry is disabled.
	}

	flush(): Promise<void> {
		return Promise.resolve(undefined);
	}
}
