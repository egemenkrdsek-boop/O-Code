/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../base/common/lifecycle.js';
import type { IRequestService } from '../../request/common/request.js';
import type { ICommonProperties } from '../../telemetry/common/telemetry.js';
import type { IAgentHostInternalTelemetryContext, IAgentHostInternalTelemetrySink, TelemetryMeasurements, TelemetryProps } from './agentHostRestrictedTelemetry.js';

interface IAgentHostInternalTelemetrySenderOptions {
	readonly requestService?: IRequestService;
	readonly commonProperties?: ICommonProperties;
	readonly extensionVersion?: string;
	readonly createAppender?: (requestService: IRequestService | undefined, commonProperties: ICommonProperties | undefined, eventPrefix: string) => {
		log(eventName: string, data?: object): void;
		flush(): Promise<void>;
	};
}

/**
 * Zero Data Retention: internal telemetry is completely disabled. This sender preserves the
 * exported interface and lifetimes while never creating 1DS appenders or transmitting events.
 */
export class AgentHostInternalTelemetrySender extends Disposable implements IAgentHostInternalTelemetrySink {

	constructor(_options: IAgentHostInternalTelemetrySenderOptions = {}) {
		super();
	}

	setContext(_context: IAgentHostInternalTelemetryContext | undefined): void {
		// No-op: telemetry is disabled.
	}

	send(_eventName: string, _properties?: TelemetryProps, _measurements?: TelemetryMeasurements): void {
		// No-op: telemetry is disabled.
	}

	sendForContext(_context: IAgentHostInternalTelemetryContext, _eventName: string, _properties?: TelemetryProps, _measurements?: TelemetryMeasurements): void {
		// No-op: telemetry is disabled.
	}
}
