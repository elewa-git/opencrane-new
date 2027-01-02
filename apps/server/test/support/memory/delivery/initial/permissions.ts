/** @file Issue a signed turn credential and measure the cost of checking permissions. */

import { vi } from 'vitest';

import { grantStream } from '@opencrane/authz/members';

import type { TurnCredentials } from '../../../../../src/chat/credentials/turn-credentials.types.ts';
import { releaseTurnCredentials } from '../../../../../src/chat/credentials/turn-credentials.ts';
import {
  bridgeContext, scopeId,
} from '../initial-delivery-example.ts';
import { ActorId, GrantResource, MessageField, Execution } from '../../../../conversations/examples.ts';
import { DeliveryExample } from '../../../../memory/delivery/examples.ts';
import { NativeTool } from '../../../../memory/tools/native-examples.ts';
import { InitialExample } from './examples.ts';
import { setup, options } from './installation.ts';

/** Model the cost of looking up the latest position of each access stream. */
export function chargeAccessPositions(includeMembership: boolean, latencyMs: number)
{
  const read = options.store.head.bind(options.store);
  const delayedSubjects = new Set(['assistant-assistant', DeliveryExample.Catalogue,
    grantStream(GrantResource.ToolServer, DeliveryExample.Server), grantStream(DeliveryExample.Read,
      scopeId)]);
  if (includeMembership) {
    delayedSubjects.add(InitialExample.Ownership);
    delayedSubjects.add(InitialExample.Member);
  }
  let now = performance.now();

  /** Report the simulated elapsed time for the current read. */
  function clock()
  {
    return now;
  }

  /** Advance the simulated clock for each position lookup. */
  async function slowAccessPosition(...args: Parameters<typeof read>)
  {
    const started = now;
    const position = await read(...args);
    if (args[0] !== undefined && delayedSubjects.has(args[0])) {
      // Charge elapsed time once for reads that overlap, and separately for sequential reads.
      now = Math.max(now, started + latencyMs);
    }
    return position;
  }
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockImplementation(clock);
  const headSpy = vi.spyOn(options.store, 'head');
  headSpy.mockImplementation(slowAccessPosition);

  /** Move the test clock forward by the measured cost. */
  function advance(milliseconds: number)
  {
    now += milliseconds;
  }
  return advance;
}

/** Describe the original restricted turn selected for the Computer. */
export const admitted = { conversationId: 'conversation', turnId: 'turn', threadId: 'thread',
  requesterId: ActorId.Alice, model: 'gpt-6-luna', task: 'chat_turn' as const,
  executionMode: Execution.Restricted };

/** Seed the user message referenced by the turn credential. */
export async function credentialMessage(text: string = InitialExample.Question)
{
  const data = { conversationId: 'conversation', authorId: ActorId.Alice, authorKind: MessageField.Human,
    contentType: MessageField.Text, utterance: text };
  const saved = await setup.append(InitialExample.Conversation, 'message.posted', data);
  const message = { ...saved, id: 'turn', commandId: 'turn' };
  await setup.nats.seed([message]);
}

/** Ask Server to issue the first credential or renew an existing one. */
export async function credentials(acknowledgement: TurnCredentials,
  executionMode: typeof Execution.Restricted | typeof NativeTool.MemoryFree = Execution.Restricted,
    replay = false)
{
  const bridgeOptions = { ...options };
  const turn = { ...admitted, executionMode };

  /** Capture the exact private input or credential released to the Computer. */
  function release(reply: TurnCredentials)
  {
    Object.assign(acknowledgement, reply);
  }
  const credentialDelivery = {
    report: { ...admitted, replay }, binding: turn,
    acknowledgement, deliverInitial: release,
  };
  await releaseTurnCredentials(bridgeOptions, bridgeContext, setup.tokens, credentialDelivery);
}
