/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerMainProcessRemoteService } from '../../../../platform/ipc/electron-browser/services.js';
import { IOCodeEngineProcessService, OCODE_ENGINES_IPC_CHANNEL } from '../../../../platform/ocode/common/ocodeEnginesTypes.js';

registerMainProcessRemoteService(IOCodeEngineProcessService, OCODE_ENGINES_IPC_CHANNEL);
