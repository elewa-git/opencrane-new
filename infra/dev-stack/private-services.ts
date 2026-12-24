/**
 * @file Wire the gateway, its relay listener and Approver into the current budget leader.
 * Leave each application in charge of its own sockets.
 */

import { startGateway } from '../../apps/agent-gateway/src/main.ts';
import { createRelayListener } from '../../apps/agent-gateway/src/relay-listener.ts';
import { startToolListener } from '../../apps/agent-gateway/src/tool-listener.ts';
import { startDecision } from '../../apps/approver/src/main.ts';
import { runBudget } from '../../apps/budget/src/main.ts';
import { runPrivateServices } from '../../apps/server/src/models-main.ts';

import type { ApproverServices, PrivateListeners } from '../../apps/server/src/models-main.types.ts';

/** Keep tool delivery in Agent Gateway and pass only its permit operations to Approver. */
async function startListeners(services: ApproverServices): Promise<PrivateListeners>
{
  const tools = await startToolListener(services.actor, services.dispatchOptions);
  try
  {
    const settings = { ...services, permits: tools.permits };
    const decision = await startDecision(settings);

    /** Stop issuing new permits and release the tool port even if Approver fails to stop. */
    async function close(): Promise<void>
    {
      try
      {
        await decision.close();
      }
      finally
      {
        await tools.close();
      }
    }

    return { ...decision, dispatchUrl: tools.url, close };
  }
  catch (error)
  {
    await tools.close();
    throw error;
  }
}

const relayHost = { createListener: createRelayListener };
await runPrivateServices(startListeners, relayHost, startGateway, runBudget);
