/** @file Keep a valid release during routine catalogue renewal and revoke changed tool access. */

import '../../../support/memory/delivery/observation/process.ts';
import '../../../support/memory/delivery/initial/mocks.ts';
import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';

import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { grantStream } from '@opencrane/authz/members';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { catalogueEvidence, toolEvidence } from '@opencrane/models-runtime-fixture/catalogue';
import { initialMemoryAccess } from '@opencrane/memory-initial-delivery/access';

import { canary, scopeId } from '../../../support/memory/delivery/initial-delivery-example.ts';
import { ActorId } from '../../../conversations/examples.ts';
import { DeliveryExample } from '../examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { NativeTool } from '../../tools/native-examples.ts';
import { InitialExample, InitialTiming } from '../../../support/memory/delivery/initial/examples.ts';
import {
  setup, options, keys, useInitialMemory, fact, prepare, state,
} from '../../../support/memory/delivery/initial/installation.ts';

useInitialMemory();

/** Replace the captured catalogue with a changed version. */
async function changeCapturedCatalogue(kind: string, previousSchemaDigest: string)
{
  const policy = await readToolPolicy(options.store, 'test', DeliveryExample.Server);
  const changedTool = toolEvidence({ name: NativeTool.Recall, reviewed: true, costCents: 0,
    readOnly: true });
  let tools = [changedTool];
  if (kind === InitialExample.ToolRemoved) {
    tools = [];
  }
  const catalogue = { ...policy.catalogue!, ...catalogueEvidence(tools) };
  assert.notEqual(catalogue.schemaDigest, previousSchemaDigest);
  const change = { serverId: DeliveryExample.Server, previousSchemaDigest,
    newSchemaDigest: catalogue.schemaDigest, catalogue };
  await setup.append(DeliveryExample.Catalogue, 'mcp.tools_changed', change);
  const current = await readToolPolicy(options.store, 'test', DeliveryExample.Server);
  const catalogueCheck = expect(current.catalogue);
  catalogueCheck.toMatchObject(catalogue);
  return catalogue.schemaDigest;
}

/** Distinguish a harmless renewal from a change that invalidates a load. */
async function catalogueChangeAfterLoad(kind: string)
{
  await fact();
  const pending = await prepare();
  const policy = await readToolPolicy(options.store, 'test', DeliveryExample.Server);
  const renewal = { serverId: DeliveryExample.Server, outcome: InitialExample.Unchanged,
    schemaDigest: policy.catalogue!.schemaDigest,
    checkedAt: new Date().toISOString(), expiresAt: policy.expiresAt! };

  /** Change a selected fact, permission or catalogue as the case requires. */
  async function change()
  {
    if (kind === InitialExample.Failed || kind === InitialExample.Recovered) {
      const failure = { serverId: DeliveryExample.Server, outcome: InitialExample.Failed,
        checkedAt: renewal.checkedAt,
        reason: DeliveryExample.Unavailable };
      await setup.append(DeliveryExample.Catalogue, 'mcp.catalogue_checked', failure);
    }
    if (kind === InitialExample.Expired) {
      renewal.checkedAt = new Date(Date.now() - InitialTiming.CatalogueAgeMs).toISOString();
      renewal.expiresAt = new Date(Date.now() - 1).toISOString();
    }
    if (kind === InitialExample.WrongDigest) {
      renewal.schemaDigest = 'f'.repeat(64);
    }
    if (kind === InitialExample.ToolRemoved || kind === InitialExample.ToolChanged) {
      renewal.schemaDigest = await changeCapturedCatalogue(kind, renewal.schemaDigest);
    }
    if (kind === InitialExample.Unpublished) {
      const unpublished = { serverId: DeliveryExample.Server, unpublishedBy: ActorId.Alice };
      await setup.append(DeliveryExample.Catalogue, 'mcp.server_unpublished', unpublished);
    }
    if (kind === InitialExample.Revoked) {
      const revoked = { resourceType: DeliveryExample.Read, resourceId: scopeId,
        granteeKind: NativeTool.Assistant, granteeId: NativeTool.Assistant, revokedBy: ActorId.Alice };
      await setup.append(grantStream(DeliveryExample.Read, scopeId), 'grant.revoked', revoked);
    }
    if (kind === DeliveryExample.Removed) {
      const removed = { memberId: ActorId.Alice, removedBy: ActorId.Alice };
      await setup.append(InitialExample.Member, 'member.removed', removed);
    }
    if (kind !== InitialExample.Failed) {
      await setup.append(DeliveryExample.Catalogue, 'mcp.catalogue_checked', renewal);
    }
  }
  const append = options.store.append.bind(options.store);
  let changed = false;

  /** Apply the competing catalogue change after recording loaded facts. */
  async function changeAfterLoad(command: Parameters<typeof append>[0])
  {
    // Make the record durable before changing access so confirmation must still refuse its text.
    const result = await append(command);
    const record = memoryContextRecordedEventSchema.safeParse(command.event);
    if (!changed && record.success && record.data.data.action === ContextExample.Loaded) {
      changed = true;
      await change();
    }
    return result;
  }
  const appendSpy = vi.spyOn(options.store, 'append');
  appendSpy.mockImplementation(changeAfterLoad);
  if (kind === InitialExample.Unchanged) {
    const loadResult = expect(pending.load());
    await loadResult.resolves.toEqual({ status: ContextExample.Loaded, dispatch: 'disabled' });
    const consume = vi.fn<(block: string) => void>();
    await pending.consume(consume);
    const consumeCalls = expect(consume);
    consumeCalls.toHaveBeenCalledExactlyOnceWith(expect.stringContaining(canary));
  } else {
    let refusal: string | typeof MemberAccessRefused = InitialExample.ContextUnavailable;
    if (kind === DeliveryExample.Removed) {
      refusal = MemberAccessRefused;
    }
    const rejection = expect(pending.load());
    await rejection.rejects.toThrow(refusal);
    const consume = vi.fn<(block: string) => void>();
    const rejectionAgain = expect(pending.consume(consume));
    await rejectionAgain.rejects.toThrow(refusal);
    const consumeCheck = expect(consume);
    consumeCheck.not.toHaveBeenCalled();
  }
  assert.equal(changed, true);
  assert.equal((await state())?.initialLoaded, true);
}
it.each([InitialExample.Unchanged, InitialExample.Failed, InitialExample.Expired,
  InitialExample.WrongDigest, InitialExample.Unpublished,
  InitialExample.Revoked, DeliveryExample.Removed, InitialExample.Recovered,
    InitialExample.ToolRemoved, InitialExample.ToolChanged])(
  'checks catalogue renewal and %s access after saving the loaded record',
  catalogueChangeAfterLoad);

/** Refresh an unchanged catalogue during preparation or release. */
async function renewalDuringInitialBoundary(boundary: string)
{
  await fact();
  const policy = await readToolPolicy(options.store, 'test', DeliveryExample.Server);
  const renewal = { serverId: DeliveryExample.Server, outcome: InitialExample.Unchanged,
    schemaDigest: policy.catalogue!.schemaDigest,
    checkedAt: new Date().toISOString(), expiresAt: policy.expiresAt! };
  let renewed = false;

  /** Save a fresh catalogue check for the active Memory connection. */
  async function renew()
  {
    if (renewed) {
      return;
    }
    renewed = true;
    await setup.append(DeliveryExample.Catalogue, 'mcp.catalogue_checked', renewal);
  }
  if (boundary === InitialExample.Preparation) {
    const append = options.store.append.bind(options.store);

    /** Wait for evidence of preparation before refreshing the catalogue. */
    async function renewAfterPreparation(command: Parameters<typeof append>[0])
    {
      // Save preparation first to test the access change before its final confirmation returns.
      const result = await append(command);
      const record = memoryContextRecordedEventSchema.safeParse(command.event);
      if (record.success && record.data.data.action === ContextExample.Prepared) {
        await renew();
      }
      return result;
    }
    const appendSpy = vi.spyOn(options.store, 'append');
    appendSpy.mockImplementation(renewAfterPreparation);
  }
  const pending = await prepare();
  await pending.load();
  if (boundary === InitialExample.Release) {
    keys.observe(renew);
  }
  const consume = vi.fn<(block: string) => void>();
  await pending.consume(consume);
  assert.equal(renewed, true);
  const consumeCalls = expect(consume);
  consumeCalls.toHaveBeenCalledExactlyOnceWith(expect.stringContaining(canary));
}
it.each([InitialExample.Preparation, InitialExample.Release])(
  'validates unchanged catalogue renewal during initial %s', renewalDuringInitialBoundary);

/** Keep a stale access decision invalid after recovery. */
async function failedCatalogueCannotRestoreSnapshot()
{
  const access = await initialMemoryAccess(options, ActorId.Alice,
    performance.now() + InitialTiming.ReadTimeoutMs);
  access.include(DeliveryExample.Catalogue);
  const policy = await readToolPolicy(options.store, 'test', DeliveryExample.Server);
  const checkedAt = new Date().toISOString();
  const failure = { serverId: DeliveryExample.Server, outcome: InitialExample.Failed, checkedAt,
    reason: DeliveryExample.Unavailable };
  await setup.append(DeliveryExample.Catalogue, 'mcp.catalogue_checked', failure);
  const renewal = { serverId: DeliveryExample.Server, outcome: InitialExample.Unchanged,
    schemaDigest: policy.catalogue!.schemaDigest, checkedAt, expiresAt: policy.expiresAt! };
  await setup.append(DeliveryExample.Catalogue, 'mcp.catalogue_checked', renewal);
  const current = await readToolPolicy(options.store, 'test', DeliveryExample.Server);
  assert.equal(current.published, true);
  const policyRevisionResult = expect(current.policyRevision);
  policyRevisionResult.toBeGreaterThan(policy.policyRevision);
  const rejection = expect(access.confirm());
  await rejection.rejects.toThrow('Authority changed');
}
it('refuses an older access decision after a failed catalogue check is renewed',
  failedCatalogueCannotRestoreSnapshot);
