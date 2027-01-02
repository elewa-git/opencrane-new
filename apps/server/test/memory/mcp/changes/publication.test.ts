/** @file Close a turn or revoke membership between preparation and publication. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import { scopeId, setup } from '../../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { ActorId } from '../../../conversations/examples.ts';
import { eventTypeSchema } from '../../../support/memory/mcp/contracts.ts';
import {
  publicationActivity,
  removedBeforePublication,
} from '../../../support/memory/mcp/publication.ts';
import {
  changeRequest,
  changeToken,
  sendChange,
} from '../../../support/memory/mcp/requests/change.ts';
import type { ChangeOperation } from '../../../support/memory/mcp/requests/change.types.ts';
import { ContextExample } from '../../context/examples.ts';
import { DeliveryExample } from '../../delivery/examples.ts';
import { MemoryExample, MemoryStream, MemoryTool } from '../examples.ts';

/** Check which events may prevent the last step of a change. */
const interveningActivity = [ContextExample.Loaded, MemoryExample.Closed,
  DeliveryExample.Unrelated] as const;

async function correctionPublicationActivity(change: typeof interveningActivity[number])
{
  await publicationActivity(change);
}

it.each(interveningActivity)(
  'checks %s conversation activity before publishing a correction', correctionPublicationActivity);

async function closedBeforePublicationWithUnavailableMembership(operation: ChangeOperation)
{
  const request = await changeRequest(operation, false);
  const eventType = operation === MemoryTool.Correct ? DeliveryExample.Corrected : DeliveryExample.Forgotten;
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  let publishing = false;
  let closureSeen = false;
  async function append(command: Parameters<typeof originalAppend>[0])
  {
    const event = eventTypeSchema.parse(command.event);
    if (event.type === eventType) {
      await setup.append('participation-conversation', MemoryExample.ConversationClosed, {
        conversationId: MemoryExample.Conversation, closedBy: ActorId.Alice });
      publishing = true;
    }
    return originalAppend(command);
  }
  async function* readStream(...args: Parameters<typeof originalRead>)
  {
    if (closureSeen && args[0] === MemoryStream.Member) {
      throw new Error('Membership store unavailable');
    }
    for await (const row of originalRead(...args)) {
      if (publishing && row.event.type === MemoryExample.ConversationClosed) {
        closureSeen = true;
      }
      yield row;
    }
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  // Keep the signed deadline valid while testing the saved closure refusal.
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  try {
    const response = await sendChange(request, token);
    assert.equal(closureSeen, true);
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
    assert.equal(response.statusCode, 403, response.body);
    const responseCheck = expect(messageObjectSchema.parse(response.json()));
    responseCheck.toEqual({ status: MemoryExample.Refused });
  } finally {
    vi.useRealTimers();
    reads.mockRestore();
    appends.mockRestore();
  }
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'keeps %s refused after closure when a later membership read is unavailable',
  closedBeforePublicationWithUnavailableMembership);

async function removedBeforeCorrectionPublication(throws: boolean)
{
  await removedBeforePublication(throws);
}

it.each([false, true])(
  'keeps saved removal ahead of publication dependency errors (throws=%s)',
  removedBeforeCorrectionPublication);

async function forgetPublicationActivity(change: typeof interveningActivity[number])
{
  await publicationActivity(change, MemoryTool.Forget);
}

it.each(interveningActivity)(
  'checks %s conversation activity before publishing a Forget', forgetPublicationActivity);

async function removedBeforeForgetPublication(throws: boolean)
{
  await removedBeforePublication(throws, MemoryTool.Forget);
}

it.each([false, true])('keeps Forget refused after saved removal (throws=%s)',
  removedBeforeForgetPublication);
