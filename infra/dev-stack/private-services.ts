/**
 * @file Run Approver beside the existing budget leader until they have separate deployments.
 * Keep both application entry points independent of each other's source.
 */

import { startDecision } from '../../apps/approver/src/main.ts';
import { runPrivateServices } from '../../apps/server/src/models-main.ts';

import type { ApproverServices } from '../../apps/server/src/models-main.types.ts';

/** Connect the installed services to the listener after the budget leader takes its lease. */
function openApprover(services: ApproverServices)
{
  const { actor, identity, binding, port, providers, dispatchOptions, egress } = services;
  return startDecision(actor, identity, binding, port, providers, dispatchOptions, egress);
}

await runPrivateServices(openApprover);
