/**
 * @file Wire the gateway, its relay listener and Approver into the current budget leader.
 * Leave each application in charge of its own sockets.
 */

import { startGateway } from '../../apps/agent-gateway/src/main.ts';
import { createRelayListener } from '../../apps/agent-gateway/src/relay-listener.ts';
import { startDecision } from '../../apps/approver/src/main.ts';
import { runBudget } from '../../apps/budget/src/main.ts';
import { runPrivateServices } from '../../apps/server/src/models-main.ts';

const relayHost = { createListener: createRelayListener };
await runPrivateServices(startDecision, relayHost, startGateway, runBudget);
