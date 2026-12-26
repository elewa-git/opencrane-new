/** @file Stop a private turn or erase completed text after a member or assistant loses a grant. */

import '../../../support/memory/delivery/observation/process.ts';
import '../../../support/memory/delivery/observation/socket.ts';
import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';
import type { Data } from 'ws';

import { memoryContextRecordedEventSchema } from '@opencrane/events/memory-context';
import { memberAuthorisation } from '@opencrane/authz/members';
import { readChatFacts } from '@opencrane/conversations/chat-summary';

import {
  ActorId, GrantResource, AccessRole, SessionFrame,
} from '../../../conversations/examples.ts';
import { DeliveryExample } from '../examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { NativeTool } from '../../tools/native-examples.ts';
import { PollExample } from '../../../support/memory/delivery/polling/examples.ts';
import {
  nats, computer, link, frameSchema, readMessage, iam, scopeId, flush, append,
  useDelivery,
  observeFrames,
} from '../../../support/memory/delivery/polling/installation.ts';
import {
  poll, targetInterrupt, otherTurn, completionBeforePoll, loseAccess, accessReceipt,
  accessEvidence,
} from '../../../support/memory/delivery/polling/turns.ts';

useDelivery();

type AccessLoss = Parameters<typeof loseAccess>[0];

/** Keep an unacknowledged private message available for a replay check. */
async function pendingPrivateReply()
{
  const send = link.socket.send.bind(link.socket);

  /** Suppress acknowledgements so the Computer retains unconfirmed output. */
  function holdAcknowledgements(data: Data)
  {
    if (typeof data === 'string') {
      const decoded = readMessage(data);
      const frame = frameSchema.parse(decoded);
      if (frame.type === ContextExample.Acknowledged && !('token' in frame))
        return;
    }
    send(data);
  }
  const sendSpy = observeFrames(link.socket);
  sendSpy.mockImplementation(holdAcknowledgements);
  computer.channel.notification({ method: 'item/agentMessage/delta',
    params: { threadId: PollExample.Thread, itemId: 'reply', delta: 'access-private-canary' } });
  await flush();
  await link.settled();

  /** Confirm the Computer will no longer replay that private message. */
  async function cleared()
  {
    let replayed = false;

    /** Look for an unintended replay of private text. */
    function inspect(raw: Buffer)
    {
      const message = raw.toString();
      if (message.includes('access-private-canary'))
        replayed = true;
    }
    link.socket.on('message', inspect);
    computer.channel.notification({ method: 'item/agentMessage/delta',
      params: { threadId: PollExample.Thread, itemId: 'late', delta: 'access-private-canary' } });
    send(JSON.stringify({ type: SessionFrame.Resume, since: 0 }));
    await flush();
    assert.equal(replayed, false);
  }
  return cleared;
}

/** Revoke a loaded turn when the requester loses membership. */
async function removesLoadedRequester()
{
  const cleared = await pendingPrivateReply();
  await append('member-alice', 'member.removed', { memberId: ActorId.Alice, removedBy: ActorId.Owner });
  await poll();
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const memoryContextCheck = expect(facts.memoryContext);
  memoryContextCheck.toMatchObject({ status: ContextExample.Invalidated, reason: PollExample.AccessChanged,
    references: [{ scopeId, memoryId: DeliveryExample.Fact, revision: 1 }], executionAvailable: false });
  assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  assert.equal(computer.grants.has(PollExample.Thread), false);
  await cleared();
}
it('withdraws loaded personal memory when its saved requester is removed', removesLoadedRequester);

/** Withdraw a turn after loss of a required member or assistant grant. */
async function losesRequiredGrant(kind: typeof DeliveryExample.Read | typeof GrantResource.ToolServer,
  granteeKind: string)
{
  await otherTurn(ActorId.Bob);
  const cleared = await pendingPrivateReply();
  const granteeId = granteeKind === AccessRole.Member ? ActorId.Alice : NativeTool.Assistant;
  await loseAccess(kind, granteeKind, granteeId);
  await Promise.all([poll(), poll()]);
  await poll();
  await accessEvidence();
  await cleared();
  assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  assert.equal(computer.grants.has(PollExample.Thread), false);
  assert.equal(computer.grants.has('thread-2'), true);
  const callsCheck = expect(computer.calls);
  callsCheck.not.toContain('turn/interrupt:thread-2');
}
it.each([[DeliveryExample.Read, AccessRole.Member], [DeliveryExample.Read, NativeTool.Assistant],
  [GrantResource.ToolServer, AccessRole.Member], [GrantResource.ToolServer, NativeTool.Assistant]] as const)(
  'withdraws after the required %s grant for %s is revoked', losesRequiredGrant);

/** Erase completed private output when a required grant is withdrawn. */
async function completedAccessLoss(kind: AccessLoss, replace: boolean)
{

  /** Remove the selected permission before checking the completed turn. */
  async function remove()
  {
    await loseAccess(kind);
  }
  await completionBeforePoll(replace, false, undefined, remove);
  await accessEvidence(true);
}
it.each([[AccessRole.Member, false], [AccessRole.Member, true], [DeliveryExample.Read, false],
  [DeliveryExample.Read, true], [GrantResource.ToolServer, false], [GrantResource.ToolServer,
    true]] as const)(
  'clears completed output after %s loss, replacement=%s', completedAccessLoss);

/** Act on an explicit denial even if another permission is unavailable. */
async function completedMixedDenial(deniedKind: typeof NativeTool.Person | typeof NativeTool.Assistant)
{

  /** Remove the selected permission before checking the completed turn. */
  async function remove()
  {
    await loseAccess(DeliveryExample.Read);
    const auth = memberAuthorisation(iam);

    /** Answer the permission check for the selected participant. */
    function permission(kind: typeof NativeTool.Person | typeof NativeTool.Assistant): ReturnType<typeof auth.use>
    {
      if (kind === deniedKind) {
        const denied = { allowed: false, status: PollExample.Current };
        return Promise.resolve(denied);
      }
      const unavailable = { allowed: false as const, status: DeliveryExample.Unavailable,
        error: new Error('private-iam-canary') };
      return Promise.resolve(unavailable);
    }
    const use = vi.spyOn(auth, 'use');
    use.mockImplementation(permission);
  }
  await completionBeforePoll(false, false, undefined, remove);
  await accessEvidence(true);
}
it.each([NativeTool.Person, NativeTool.Assistant] as const)(
  'clears completed output after confirmed %s denial despite another unavailable permission',
  completedMixedDenial);

/** Withdraw completed output after the assistant becomes inactive. */
async function completedInactiveAssistant(removeMember: boolean)
{

  /** Remove the selected permission before checking the completed turn. */
  async function remove()
  {
    if (removeMember)
      await loseAccess(AccessRole.Member);
    const settings = { assistantId: NativeTool.Assistant, changedBy: ActorId.Alice,
      changedFields: ['active'], active: false };
    await append('assistant-assistant', 'assistant.settings_changed', settings);
  }
  await completionBeforePoll(false, false, undefined, remove);
  await accessEvidence(true);
}
it.each([false, true])(
  'clears completed output after assistant deactivation, saved requester removed=%s',
  completedInactiveAssistant);

/** Keep the output while access cannot be confirmed either way. */
async function unavailableCompletedOutput()
{
  const send = link.socket.send.bind(link.socket);
  let stops = 0;
  let replayed = false;

  /** Suppress acknowledgements so the Computer retains unconfirmed output. */
  function holdAcknowledgements(data: Data)
  {
    if (typeof data === 'string') {
      const decoded = readMessage(data);
      const frame = frameSchema.parse(decoded);
      if (frame.type === ContextExample.Acknowledged && !('token' in frame))
        return;
      if (frame.type === PollExample.Stop)
        stops++;
    }
    send(data);
  }
  const sending = observeFrames(link.socket);
  sending.mockImplementation(holdAcknowledgements);
  computer.channel.notification({ method: 'item/agentMessage/delta',
    params: { threadId: PollExample.Thread, itemId: 'reply', delta: 'completed-private-canary' } });
  await flush();
  await link.settled();
  computer.finish(PollExample.Thread);
  await flush();
  await link.settled();
  const unavailable = { allowed: false as const, status: DeliveryExample.Unavailable,
    error: new Error('fixture IAM unavailable') };
  const auth = memberAuthorisation(iam);
  const permissions = vi.spyOn(auth, 'use');
  permissions.mockResolvedValue(unavailable);
  const accessReceiptCheck = expect(await accessReceipt());
  accessReceiptCheck.toEqual({ status: DeliveryExample.Unavailable });
  await poll();

  /** Look for an unintended replay of private text. */
  function inspect(raw: Buffer)
  {
    const message = raw.toString();
    if (message.includes('completed-private-canary'))
      replayed = true;
  }
  link.socket.on('message', inspect);
  send(JSON.stringify({ type: SessionFrame.Resume, since: 0 }));
  await flush();
  await link.settled();
  const cold = { readStream: nats.store.readStream.bind(nats.store), clock: nats.store.clock };
  const facts = await readChatFacts(cold, 'test', ContextExample.ChatId, ContextExample.TurnId);
  assert.equal(stops, 0);
  assert.equal(replayed, true);
  assert.equal(facts.memoryContext?.status, ContextExample.Ended);
  for (const encoded of facts.memoryContext.events.values()) {
    const event = memoryContextRecordedEventSchema.parse(JSON.parse(encoded));
    assert.notEqual(event.data.action, ContextExample.Invalidated);
  }
}
it('keeps completed output when only permission availability is lost',
  unavailableCompletedOutput);

/** Act on saved removal while the assistant check is unavailable. */
async function removedMemberWithUnavailableAssistant()
{

  /** Remove the selected permission before checking the completed turn. */
  async function remove()
  {
    await loseAccess(AccessRole.Member);
    const auth = memberAuthorisation(iam);

    /** Answer the permission check for the selected participant. */
    function permission(kind: typeof NativeTool.Person | typeof NativeTool.Assistant): ReturnType<typeof auth.use>
    {
      if (kind === NativeTool.Person) {
        const allowed = { allowed: true, status: PollExample.Current };
        return Promise.resolve(allowed);
      }
      const unavailable = { allowed: false as const, status: DeliveryExample.Unavailable,
        error: new Error('fixture assistant permission unavailable') };
      return Promise.resolve(unavailable);
    }
    const permissions = vi.spyOn(auth, 'use');
    permissions.mockImplementation(permission);
  }
  await completionBeforePoll(false, false, undefined, remove);
  await accessEvidence(true);
}
it('clears completed output after saved member removal despite unavailable assistant permission',
  removedMemberWithUnavailableAssistant);
