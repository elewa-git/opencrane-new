/**
 * @file Wire the gateway listener and Approver into the current budget leader.
 * Leave each application in charge of its own sockets.
 */

import { createRelayListener } from '../../apps/agent-gateway/src/relay-listener.ts';
import { startDecision } from '../../apps/approver/src/main.ts';
import { runPrivateServices } from '../../apps/server/src/models-main.ts';

const relayHost = { createListener: createRelayListener };
await runPrivateServices(startDecision, relayHost);
