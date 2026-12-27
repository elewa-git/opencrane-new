/** @file Recheck membership and resource grants before the first turn receives private data. */

import '../../../support/memory/delivery/observation/process.ts';
import '../../../support/memory/delivery/initial/mocks.ts';
import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';

import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { memoryRights } from '@opencrane/models-decisions-memory/context';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { history } from '@opencrane/event-store/event-history';
import { initialMemoryAccess } from '@opencrane/memory-initial-delivery/access';

import { claims, scopeId } from '../../../support/memory/delivery/initial-delivery-example.ts';
import { ActorId, GrantResource, AccessRole } from '../../../conversations/examples.ts';
import { DeliveryExample } from '../examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { NativeTool } from '../../tools/native-examples.ts';
import { InitialExample, InitialTiming } from '../../../support/memory/delivery/initial/examples.ts';
import {
  setup, options, keys, useInitialMemory, fact, prepare, state, recallRequest,
} from '../../../support/memory/delivery/initial/installation.ts';

useInitialMemory();

/** Count the checks made for a successful preparation and load. */
async function oneDecisionPerCommand()
{
  await fact();
  const auth = memberAuthorisation(options.binding);
  const check = vi.spyOn(auth, 'check');
  const use = vi.spyOn(auth, 'use');
  const actsFor = vi.spyOn(auth, 'actsFor');
  const conversation = vi.spyOn(auth, 'conversation');
  const pending = await prepare();
  const checkCalls = expect(check);
  checkCalls.toHaveBeenCalledExactlyOnceWith(ActorId.Alice, AccessRole.Member);
  const actsForCalls = expect(actsFor);
  actsForCalls.toHaveBeenCalledExactlyOnceWith(ActorId.Alice, NativeTool.Assistant);
  const conversationCalls = expect(conversation);
  conversationCalls.toHaveBeenCalledExactlyOnceWith(ActorId.Alice, 'conversation', 'post');
  const callsCheck = expect(use.mock.calls);
  callsCheck.toEqual([
    [NativeTool.Person, ActorId.Alice, GrantResource.ToolServer, DeliveryExample.Server],
    [NativeTool.Assistant, NativeTool.Assistant, GrantResource.ToolServer, DeliveryExample.Server],
    [NativeTool.Person, ActorId.Alice, DeliveryExample.Read, scopeId],
    [NativeTool.Assistant, NativeTool.Assistant, DeliveryExample.Read, scopeId],
  ]);
  check.mockClear();
  use.mockClear();
  actsFor.mockClear();
  conversation.mockClear();
  const loadResult = expect(pending.load());
  await loadResult.resolves.toEqual({ status: ContextExample.Loaded, dispatch: 'disabled' });
  const checkCallsAgain = expect(check);
  checkCallsAgain.toHaveBeenCalledExactlyOnceWith(ActorId.Alice, AccessRole.Member);
  const useCalls = expect(use);
  useCalls.toHaveBeenCalledTimes(4);
  const actsForCallsAgain = expect(actsFor);
  actsForCallsAgain.toHaveBeenCalledExactlyOnceWith(ActorId.Alice, NativeTool.Assistant);
  const conversationCallsAgain = expect(conversation);
  conversationCallsAgain.toHaveBeenCalledExactlyOnceWith(ActorId.Alice, 'conversation', 'post');
  assert.equal((await state())?.initialLoaded, true);
}
it('keeps one membership and permission decision per successful command', oneDecisionPerCommand);

/** Follow the saved revocation before a delayed projection catches up. */
async function revokedCheckedPermission()
{
  const deadline = performance.now() + InitialTiming.ReadTimeoutMs;
  const access = await initialMemoryAccess(options, ActorId.Alice, deadline);
  const parsed = recallRequest('permission-confirmation');
  const rights = await memoryRights(options.store, options.binding, claims, parsed,
    deadline, undefined, undefined, access);
  const revoked = { resourceType: DeliveryExample.Read, resourceId: scopeId,
    granteeKind: NativeTool.Assistant, granteeId: NativeTool.Assistant, revokedBy: ActorId.Alice };
  await setup.append(grantStream(DeliveryExample.Read, scopeId), 'grant.revoked', revoked);
  const auth = memberAuthorisation(options.binding);
  const lagging = await auth.use(NativeTool.Assistant, NativeTool.Assistant, DeliveryExample.Read, scopeId);
  assert.equal(lagging.allowed, true);
  const rejection = expect(rights.confirm(performance.now() + InitialTiming.AccessDeadlineMs));
  await rejection
    .rejects.toThrow(InitialExample.ContextUnavailable);
}
it('refuses a revoked checked permission while its read table still allows it',
  revokedCheckedPermission);

/** Preserve a membership refusal when a catalogue lookup fails. */
async function removalBeforeCatalogueFailure()
{
  await setup.append(InitialExample.Member, 'member.removed', { memberId: ActorId.Alice,
    removedBy: ActorId.Alice });
  const read = options.store.readStream.bind(options.store);
  let catalogueRead = false;

  /** Simulate the failed catalogue read. */
  async function* unavailable(...args: Parameters<typeof read>)
  {
    if (args[0] === DeliveryExample.Catalogue) {
      catalogueRead = true;
      throw new Error('Private catalogue failure');
    }
    yield* read(...args);
  }
  const readStreamSpy = vi.spyOn(options.store, 'readStream');
  readStreamSpy.mockImplementation(unavailable);
  const rejection = expect(prepare());
  await rejection.rejects.toThrow(MemberAccessRefused);
  assert.equal(catalogueRead, false);
  assert.equal(await state(), undefined);
}
it('keeps saved removal ahead of a catalogue outage', removalBeforeCatalogueFailure);

/** Recheck the member after a role change during the initial snapshot. */
async function demotionDuringSnapshot()
{
  const query = options.db.query.bind(options.db);
  let changed = false;
  type RowData = Awaited<ReturnType<typeof query>>['rows'][number];
  /** Forward the original database parameters before changing the member's role. */
  async function demote<Row extends RowData, Args extends Parameters<typeof query>>(
    ...args: Args
  )
  {
    const result = await query<Row>(args[0], args[1], args[2]);
    if (!changed && args[0].includes('projection_generations')) {
      changed = true;
      const event = await setup.append(InitialExample.Member, 'member.role_changed', {
        memberId: ActorId.Alice, previousRole: ActorId.Owner, newRole: AccessRole.Member,
          changedBy: ActorId.Alice,
      });
      await setup.auth.handler.handle(event, setup.db);
    }
    return result;
  }
  const querySpy = vi.spyOn(options.db, 'query');
  querySpy.mockImplementation(demote);
  const rejection = expect(prepare());
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  assert.equal(changed, true);
  assert.equal(await state(), undefined);
}
it('refuses an applied demotion during the first snapshot read', demotionDuringSnapshot);

/** Reject supplied readiness even when the actual private directory would pass. */
async function removalDuringCatalogueFailure()
{
  const read = options.store.readStream.bind(options.store);

  /** Simulate the failed catalogue read. */
  async function* unavailable(...args: Parameters<typeof read>)
  {
    if (args[0] === DeliveryExample.Catalogue) {
      await setup.append(InitialExample.Member, 'member.removed', { memberId: ActorId.Alice,
        removedBy: ActorId.Alice });
      throw new Error('Private catalogue failure');
    }
    yield* read(...args);
  }
  const readStreamSpy = vi.spyOn(options.store, 'readStream');
  readStreamSpy.mockImplementation(unavailable);
  const rejection = expect(prepare());
  await rejection.rejects.toThrow(MemberAccessRefused);
  assert.equal(await state(), undefined);
}
it('keeps removal saved during a failed catalogue read', removalDuringCatalogueFailure);

/** Keep an established refusal even if a later lookup would fail. */
async function establishedRemovalSurvives()
{
  await setup.append(InitialExample.Member, 'member.removed', { memberId: ActorId.Alice,
    removedBy: ActorId.Alice });
  const read = options.store.readStream.bind(options.store);
  let membershipReads = 0;

  /** Fail a read that occurs after membership has been withdrawn. */
  async function* unavailableAfterRemoval(...args: Parameters<typeof read>)
  {
    if (args[0] === InitialExample.Member) {
      membershipReads += 1;
      if (membershipReads > 1)
        throw new Error('Membership history unavailable');
    }
    yield* read(...args);
  }
  const readStreamSpy = vi.spyOn(options.store, 'readStream');
  readStreamSpy.mockImplementation(unavailableAfterRemoval);
  const rejection = expect(prepare());
  await rejection.rejects.toThrow(MemberAccessRefused);
  assert.equal(membershipReads, 1);
  assert.equal(await state(), undefined);
}
it('never replaces an established membership refusal with another read', establishedRemovalSurvives);

/** Preserve the refusal found while checking the loaded references. */
async function nestedMembershipRefusal()
{
  await fact();
  const pending = await prepare();
  await pending.load();
  const deadline = performance.now() + InitialTiming.ReadTimeoutMs;
  const access = await initialMemoryAccess(options, ActorId.Alice, deadline);
  const rows = await history(options.store, InitialExample.Conversation, 'test');
  const memory = await prepareLoadedMemory(options.store, options.binding, claims,
    rows, deadline, access);
  await setup.append(InitialExample.Member, 'member.removed', { memberId: ActorId.Alice,
    removedBy: ActorId.Alice });
  const fresh = await authorityFence(options.store, performance.now());
  const rejection = expect(memory.confirm(fresh));
  await rejection.rejects.toThrow(MemberAccessRefused);
}
it('preserves saved removal discovered while confirming loaded references', nestedMembershipRefusal);

/** Withdraw a permission or key at the final directory check. */
async function changesDuringLastKeyCheck(kind: string)
{
  const pending = await prepare();
  let observations = 0;

  /** Record which operation has reached the last key check. */
  async function observe()
  {
    observations += 1;
    if (observations === 3 && kind === InitialExample.Access) {
      const saved = await setup.append(InitialExample.Member, 'member.role_changed', {
        memberId: ActorId.Alice, previousRole: ActorId.Owner, newRole: AccessRole.Member,
          changedBy: ActorId.Alice,
      });
      await setup.auth.handler.handle(saved, setup.db);
    }
  }
  keys.observe(observe);
  const head = options.store.head.bind(options.store);

  /** Change the selected permission or key before release. */
  async function withdraw(...args: Parameters<typeof head>)
  {
    if (observations === 3 && kind === InitialExample.Keys && args[0] === InitialExample.Member) {
      keys.makeDirectoryPublic();
    }
    return head(...args);
  }
  const headSpy = vi.spyOn(options.store, 'head');
  headSpy.mockImplementation(withdraw);
  const rejection = expect(pending.load());
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  assert.equal(observations, 3);
  assert.equal((await state())?.initialLoaded, false);
}
it.each([InitialExample.Access, InitialExample.Keys])(
  'refuses %s changes in the final key and access checks before saving',
  changesDuringLastKeyCheck);

/** Read membership again only if its stream position changed. */
async function confirmsCapturedMembership()
{
  const access = await initialMemoryAccess(options, ActorId.Alice,
    performance.now() + InitialTiming.ReadTimeoutMs);
  const reads = vi.spyOn(options.store, 'readStream');
  await access.confirm();

  /** Count requests for the member’s saved history. */
  function membershipRead(args: Parameters<typeof options.store.readStream>)
  {
    return args[0] === InitialExample.Member || args[0] === InitialExample.Ownership;
  }
  const membershipReads = reads.mock.calls.filter(membershipRead);
  assert.equal(membershipReads.length, 0);
  await setup.append(InitialExample.Member, 'member.removed', { memberId: ActorId.Alice,
    removedBy: ActorId.Alice });
  const rejection = expect(access.confirm());
  await rejection.rejects.toThrow(MemberAccessRefused);
}
it('confirms unchanged membership by position and reads a saved removal when it changes',
  confirmsCapturedMembership);
