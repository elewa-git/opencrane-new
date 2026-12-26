/** @file Check that an assistant can use a member’s key only while its owner permits it. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { decodeJwt } from 'jose';
import { expect, it, onTestFinished } from 'vitest';

import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import type { PersonalTurnSelection } from '@opencrane/auth/tokens';
import { memberAuthorisation } from '@opencrane/authz/members';
import { history } from '@opencrane/event-store/event-history';
import { envelope } from '@opencrane/event-store/model-event';
import { changeConnectionSelection } from '@opencrane/models/connection-selection';
import { fixture } from '@opencrane/models/testing';
import { connectMcpCatalogue } from '@opencrane/projections/postgres';
import { savePersonalKey } from '@opencrane/tools-credentials-personal/save';
import { personalConnectionNeeds } from '@opencrane/tools-accounts/personal/needs';
import { turnToolReaders } from '@opencrane/tools-offers/turn-readers';
import { buildTurnTools } from '@opencrane/tools-offers/turn-tools';

import { releaseTurnCredentials } from '../../../src/chat/credentials/turn-credentials.ts';
import type { TurnCredentials } from '../../../src/chat/credentials/turn-credentials.types.ts';
import { AccountCommand, AccountHint, keySaveWindowMs, stagedKey } from '../account-examples.ts';
import { ActorId, AssistantKind, Execution } from '../../conversations/examples.ts';
import { personalKeyFixture } from '../../support/connections/personal-key.ts';

/** Revoke and restore assistant consent while preserving the old selection history. */
async function consentControlsTools()
{
  const runtime = await fixture();
  onTestFinished(runtime.close.bind(runtime));
  const setup = await personalKeyFixture(runtime);
  const policy = await setup.publish();
  assert.ok(policy.connectionId);
  await setup.project();
  if (!runtime.databaseUrl)
    throw new Error('Missing fixture database URL');
  const catalogue = connectMcpCatalogue(runtime.databaseUrl);
  onTestFinished(catalogue.close);
  await setup.grant(ActorId.Alice);
  await setup.grant(ActorId.Bob);
  await setup.grant('assistant', 'assistant');
  const other = envelope('test', 'assistant-other', 'assistant.created', {
    assistantId: 'other', ownerId: ActorId.Bob, kind: AssistantKind.Personal,
  });
  await setup.nats.seed([other]);
  const auth = memberAuthorisation(setup.binding);
  await auth.handler.handle(other, setup.db);
  await setup.grant('other', 'assistant');
  /** Return a private reference to the saved account without exposing the key. */
  function stage()
  {
    return Promise.resolve(stagedKey);
  }
  const saved = await savePersonalKey(setup.nats.store, setup.binding, ActorId.Alice,
    { custody: { stage }, db: setup.db, verify: setup.verify }, {
      command: { action: AccountCommand.Create, serverId: setup.serverId, connectionId: policy.connectionId,
        profileId: AccountCommand.Profile, changeRef: randomUUID(), expectedSequence: 0,
        expectedGeneration: 0, appendUntil: Date.now() + keySaveWindowMs },
      material: setup.accounts[0].key,
    });
  const command = { action: AccountCommand.Select, serverId: setup.serverId, connectionId: policy.connectionId,
    profileId: AccountCommand.Profile, profileRevision: saved.sequence, expectedSequence: 0,
    changeRef: randomUUID() };
  const initial = await changeConnectionSelection(setup.nats.store, setup.binding, ActorId.Alice, command);
  const options = { silo: 'test', store: setup.nats.store, binding: setup.binding, db: setup.db };
  const readers = turnToolReaders(options);
  /** Build the tools for one assistant and the member who requested this turn. */
  async function offered(assistantId: string, requesterId: string = ActorId.Alice)
  {
    return buildTurnTools({ rows: [{ serverId: setup.serverId }], requesterId,
      assistantId, baseMessageBytes: 0, ...readers });
  }
  assert.equal((await offered('assistant')).length, 1);
  await assertIssuedSelections(runtime, catalogue, [{ serverId: setup.serverId,
    profileId: AccountCommand.Profile, selectionRevision: initial.sequence }]);
  assert.deepEqual(await offered('other'), []);
  const old = await history(setup.nats.store,
    `connection-selection-alice-${setup.serverId}`, 'test');
  const original = expect(old[0]?.event.data);
  original.not.toHaveProperty('allowedAssistantIds');
  const disabled = await changeConnectionSelection(setup.nats.store, setup.binding, ActorId.Alice, {
    ...command, expectedSequence: initial.sequence, changeRef: randomUUID(), allowedAssistantIds: [],
  });
  assert.ok(disabled.sequence > initial.sequence);
  assert.deepEqual(await offered('assistant'), []);
  await assertIssuedSelections(runtime, catalogue, []);
  const config = testAuthConfig({ expectedOrgId: 'org-acme' });
  const hint = { serverId: setup.serverId, name: 'OpenCrane demo' };
  const missing = await personalConnectionNeeds(options, ActorId.Alice, 'assistant', config);
  assert.deepEqual(missing, [{ ...hint, reason: AccountHint.Setup }]);
  const installed = { ...options, personalKeys: { custody: { stage }, db: setup.db, verify: setup.verify } };
  const needs = await personalConnectionNeeds(installed, ActorId.Alice, 'assistant', config);
  assert.deepEqual(needs, [{ ...hint, reason: AccountHint.Withheld }]);
  const restored = await changeConnectionSelection(setup.nats.store, setup.binding, ActorId.Alice, {
    ...command, expectedSequence: disabled.sequence, changeRef: randomUUID(),
    allowedAssistantIds: ['assistant', 'other'],
  });
  assert.equal((await offered('assistant')).length, 1);
  assert.equal((await offered('other')).length, 1);
  assert.deepEqual(await offered('other', ActorId.Bob), []);
  const preserved = await changeConnectionSelection(setup.nats.store, setup.binding, ActorId.Alice, {
    ...command, expectedSequence: restored.sequence, changeRef: randomUUID(),
  });
  assert.ok(preserved.sequence > restored.sequence);
  const rows = await history(setup.nats.store,
    `connection-selection-alice-${setup.serverId}`, 'test');
  assert.equal(rows.length, 4);
  const latest = expect(rows.at(-1)?.event.data);
  latest.toMatchObject({ allowedAssistantIds: ['assistant', 'other'] });
  assert.deepEqual(rows[0], old[0]);
}
it('offers tools only with owner consent, keeps old events and preserves the list on selection',
  consentControlsTools, 120_000);

/** Check the turn pass carries exactly the permitted profile revisions. */
async function assertIssuedSelections(runtime: Awaited<ReturnType<typeof fixture>>,
  catalogue: ReturnType<typeof connectMcpCatalogue>, expected: PersonalTurnSelection[])
{
  const options = { silo: 'test', store: runtime.nats.store, binding: runtime.binding,
    catalogue };
  const context = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
  const report = { conversationId: 'conversation', turnId: 'turn', threadId: 'thread' };
  const turn = { ...report, requesterId: ActorId.Alice, task: 'chat_turn' as const,
    executionMode: Execution.MemoryFree };
  const acknowledgement: TurnCredentials = {};
  /** Fail if the Memory-free turn tries to deliver saved context. */
  function delivered()
  {
    throw new Error('Memory-free turn needs no initial delivery');
  }
  const credentialDelivery = {
    report, binding: turn,
    acknowledgement, deliverInitial: delivered,
  };
  await releaseTurnCredentials(options, context, runtime.tokens, credentialDelivery);
  assert.equal(acknowledgement.refused, undefined);
  assert.ok(acknowledgement.token);
  const claims = decodeJwt(acknowledgement.token);
  assert.deepEqual(claims['personalSelections'], expected);
}
