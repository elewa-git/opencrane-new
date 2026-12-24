/**
 * @file Run Approver beside the existing budget leader until they have separate deployments.
 * Keep both application entry points independent of each other's source.
 */

import { startDecision } from '../../apps/approver/src/main.ts';
import { runPrivateServices } from '../../apps/server/src/models-main.ts';

await runPrivateServices(startDecision);
