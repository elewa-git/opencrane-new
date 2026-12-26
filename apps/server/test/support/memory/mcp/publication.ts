/** @file Exercise the last access check and read the saved receipt after a Memory change. */

import assert from 'node:assert/strict';
import { expect, vi } from 'vitest';
import { encodeSession } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { grantStream } from '@opencrane/authz/members';
import * as correctionCommands from '@opencrane/memory-changes/correct';
import * as forgetCommands from '@opencrane/memory-changes/forget';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { AccessCase, ActorId, WorkStatus } from '../../../conversations/examples.ts';
import { ContextExample } from '../../../memory/context/examples.ts';
import { DeliveryExample } from '../../../memory/delivery/examples.ts';
import { ordinaryMemberExample } from '../../../memory/examples.ts';
import {
  MemoryEvent,
  MemoryExample,
  MemoryScope,
  MemoryStream,
  MemoryTool,
} from '../../../memory/mcp/examples.ts';
import { memoryFixtureDirectory } from '../facts/memory-directory.ts';
import { eventTypeSchema } from './contracts.ts';
import { app, memberId, route, scopeId, setup } from './fixture.ts';
import { changeRequest, changeToken, saveHumanCorrection, sendChange } from './requests/change.ts';
import type { ChangeOperation, ChangedClaims } from './requests/change.types.ts';
import { coldLookupClock } from './requests/recall.ts';
import { contextRecord, seedEvidence } from './requests/remember.ts';

/** Read receipts created by an assistant separately from member commands. */
const agentCommands = 'agent-changes';
/** Query the change submitted in the current test turn. */
const receiptId = 'change';
/** Add a source an assistant cannot supply. */
const forgedSources = 'sources';
/** Use the fact being corrected as its own dependency. */
const targetRevision = 'target revision';
/** Mix evidence from a separate collection into the loaded context. */
const mixedRequest = 'mixed';
/** Replace the requester on an otherwise valid signed change. */
const wrongRequester = 'requester';
/** Change the target after obtaining a proof for the earlier revision. */
const staleProof = 'stale';
/** Withdraw the write grant before submission. */
const lostAccess = 'lost access';

/** Connect the command and the receipt check to the same private Memory keys. */
export function correctionOptions()
{
  return { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db, binding: setup.binding,
    feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
}

/** Ask for the saved change receipt using the session of the requesting member. */
export function correctionStatus(namespace = agentCommands, commandId = receiptId)
{
  const config = testAuthConfig();
  const session = { sub: ActorId.Alice, orgId: 'org-acme', roles: [ordinaryMemberExample],
    authTime: 1790856000, exp: 2000000000 };
  const cookie = `${config.cookieName}=${encodeSession(config, session)}`;
  const url = `/api/memory/${scopeId}/${namespace}/${commandId}`;
  return app.inject({ method: 'GET', url, headers: { cookie } });
}

type StatusReply = Pick<Awaited<ReturnType<typeof sendChange>>, 'statusCode'>;

/** Compare the status codes of competing requests without reading their private data. */
export function responseStatus(response: StatusReply)
{
  return response.statusCode;
}

/** Challenge the proof, turn and grants on both changing and removing a fact. */
export const invalidForgetClaims = [
  DeliveryExample.Proof, wrongRequester, DeliveryExample.Thread, DeliveryExample.Generation,
  staleProof, MemoryExample.Expiry, mixedRequest, lostAccess,
] as const;

/** Also try unsupported sources and dependencies on a correction. */
export const invalidCorrections = [
  DeliveryExample.Proof, wrongRequester, DeliveryExample.Thread, DeliveryExample.Generation,
  staleProof, MemoryExample.Expiry, mixedRequest, targetRevision, forgedSources, lostAccess,
] as const;

/** Change one piece of the supporting evidence and verify that nothing was saved. */
export async function invalidChange(change: typeof invalidCorrections[number],
  operation: ChangeOperation = MemoryTool.Correct)
{
  const request = await changeRequest(operation, false);
  const input = request.body.params.arguments;
  if (change === DeliveryExample.Proof) {
    input.recallProof = 'forged-proof';
  }
  if (change === forgedSources) {
    input.sources = [];
  }
  if (change === targetRevision) {
    input.dependsOn = [{ scopeId, memoryId: MemoryExample.Target, revision: 2 }];
  }
  if (change === mixedRequest) {
    const saved = await contextRecord();
    const otherScope = memoryScopeId(MemoryExample.Silo, MemoryScope.Group, AccessCase.Sales);
    await seedEvidence({ ...saved, action: ContextExample.Loaded, delivery: MemoryTool.Recall,
      callDigest: 'c'.repeat(64), dispatchDigest: 'd'.repeat(64), byteCount: 1,
      additions: [{ scopeId: otherScope, memoryId: 'foreign', revision: 1 }],
      scopePositions: [{ scopeId: otherScope, position: 0 }] });
  }
  if (change === forgedSources) {
    const response = await setup.call(request.requestHeaders, request.body, route);
    assert.equal(response.status, 403);
    return;
  }
  const overrides: ChangedClaims = {};
  if (change === wrongRequester) {
    overrides['requester'] = ActorId.Bob;
  }
  if (change === DeliveryExample.Thread) {
    overrides.thread = MemoryExample.OtherThread;
  }
  if (change === DeliveryExample.Generation) {
    overrides['generation'] = 2;
  }
  const token = await changeToken(request, overrides);
  if (change === staleProof) {
    await saveHumanCorrection(MemoryExample.Target);
  }
  if (change === lostAccess) {
    await setup.append(grantStream(DeliveryExample.Write, scopeId), MemoryEvent.GrantRevoked, {
      resourceType: DeliveryExample.Write, resourceId: scopeId, granteeKind: ordinaryMemberExample,
      granteeId: ActorId.Alice, revokedBy: ActorId.Alice });
  }
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const clock = coldLookupClock();
  if (change === MemoryExample.Expiry) {
    clock.advance();
  }
  try {
    const response = await sendChange(request, token);
    assert.equal(response.statusCode, 403, response.body);
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    clock.restore();
  }
}

/** Change the saved turn during publication and check which activity stops a write. */
export async function publicationActivity(
  change: typeof ContextExample.Loaded | typeof MemoryExample.Closed | typeof DeliveryExample.Unrelated,
  operation: ChangeOperation = MemoryTool.Correct)
{
  const request = await changeRequest(operation, false);
  const eventType = operation === MemoryTool.Correct ? DeliveryExample.Corrected : DeliveryExample.Forgotten;
  const prepared = await contextRecord();
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const original = setup.nats.store.append.bind(setup.nats.store);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  let publicationDeadline: number | undefined;
  let checkedTail = false;
  let intercepted = false;
  let publicationResult: Awaited<ReturnType<typeof original>> | undefined;
  async function append(command: Parameters<typeof original>[0])
  {
    const event = eventTypeSchema.parse(command.event);
    if (event.type === eventType) {
      intercepted = true;
      publicationDeadline = command.deadline;
      if (change === MemoryExample.Closed) {
        await setup.append('participation-conversation', MemoryExample.ConversationClosed, {
          conversationId: MemoryExample.Conversation, closedBy: ActorId.Alice });
      } else if (change === ContextExample.Loaded) {
        await seedEvidence({ ...prepared, action: ContextExample.Loaded, reason: MemoryExample.None,
          delivery: MemoryTool.Recall,
          callDigest: 'e'.repeat(64), dispatchDigest: 'f'.repeat(64), byteCount: 1,
          additions: [{ scopeId, memoryId: 'fact_20', revision: 1 }] });
      } else {
        await setup.append('member-unrelated', 'member.invited', {
          memberId: 'unrelated', email: 'unrelated@example.test',
          invitationId: 'unrelated-invitation', role: ordinaryMemberExample, invitedBy: ActorId.Alice });
      }
    }
    const result = await original(command);
    if (event.type === eventType) {
      publicationResult = result;
    }
    return result;
  }
  async function* readStream(...args: Parameters<typeof originalRead>)
  {
    if (intercepted && args[0] === MemoryStream.Conversation) {
      const responseCheck = expect(args[1]);
      responseCheck.toBeGreaterThan(1);
      assert.equal(args[2], publicationDeadline);
      assert.equal(args[3], true);
      checkedTail = true;
    }
    yield* originalRead(...args);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  try {
    const response = await sendChange(request, token);
    assert.equal(intercepted, true);
    assert.equal(checkedTail, true);
    if (change === DeliveryExample.Unrelated) {
      const publicationResultCheck = expect(publicationResult);
      publicationResultCheck.toMatchObject({ status: WorkStatus.Appended });
      assert.equal(response.statusCode, 200, response.body);
      const responseCheck = expect(messageObjectSchema.parse(response.json()));
      responseCheck.toMatchObject({ result: { structuredContent: {
        outcome: DeliveryExample.Accepted, revision: 2 } } });
    } else {
      assert.equal(response.statusCode, 403, response.body);
      assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
    }
  } finally {
    reads.mockRestore();
    appends.mockRestore();
  }
}

/** Revoke membership while the original publication is still in progress. */
export async function removedBeforePublication(throws: boolean,
  operation: ChangeOperation = MemoryTool.Correct)
{
  const request = await changeRequest(operation, false);
  const eventType = operation === MemoryTool.Correct ? DeliveryExample.Corrected : DeliveryExample.Forgotten;
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const original = setup.nats.store.append.bind(setup.nats.store);
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  let removed = false;
  let dependencyFailed = false;
  async function append(command: Parameters<typeof original>[0])
  {
    const event = eventTypeSchema.parse(command.event);
    if (event.type === eventType) {
      await setup.append(MemoryStream.Member, 'member.removed', {
        memberId: ActorId.Alice, removedBy: 'owner' });
      removed = true;
    }
    const result = await original(command);
    if (throws && event.type === eventType && result.status === DeliveryExample.Unavailable) {
      if (!(result.cause instanceof Error)) {
        throw new Error('Missing publication refusal');
      }
      throw result.cause;
    }
    return result;
  }
  async function head(...args: Parameters<typeof originalHead>)
  {
    if (removed && args[0] === MemoryStream.Assistant) {
      dependencyFailed = true;
      throw new Error('Dependency unavailable');
    }
    return originalHead(...args);
  }
  const corrections = operation === MemoryTool.Correct
    ? vi.spyOn(correctionCommands, 'correct') : vi.spyOn(forgetCommands, 'forget');
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  const heads = vi.spyOn(setup.nats.store, 'head');
  heads.mockImplementation(head);
  try {
    const response = await sendChange(request, token);
    assert.equal(response.statusCode, 403, response.body);
    assert.equal(removed, true);
    assert.equal(dependencyFailed, false);
    const correctionsCheck = expect(corrections);
    correctionsCheck.toHaveBeenCalledTimes(1);
    const refused = expect(corrections.mock.results[0]!.value);
    await refused.rejects.toBeInstanceOf(MemberAccessRefused);
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
    const responseCheck = expect(messageObjectSchema.parse(response.json()));
    responseCheck.toEqual({ status: MemoryExample.Refused });
  } finally {
    corrections.mockRestore();
    heads.mockRestore();
    appends.mockRestore();
  }
}
