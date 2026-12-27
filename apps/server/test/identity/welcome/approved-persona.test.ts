/** @file Check which saved persona an assistant may read after approval or replacement. */

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, it, vi } from 'vitest';

import {
  approvedPersonaReader,
} from '@opencrane/agents-personal-onboarding-persona/approved-persona';
import { envelope } from '@opencrane/event-store/model-event';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { sha256Hex } from '@opencrane/events-digest';
import { conversationKeys } from '@opencrane/projections-conversations-key-custody';

import {
  AccessRole, ActorId, AssistantKind, MessageField, SharedEvent,
} from '../../conversations/examples.ts';
import { MemberRecord } from '../../people/wire/membership.ts';

const silo = 'test';
const personalStream = 'personal-alice';
const personalKey = 'personal:alice';
const firstRevision = 'revision-1';
const membershipRequired = /Active silo membership required/u;
const surveySteps = 4;
const replacement = 'replace';

/** Name the independent event examples that build the member's onboarding history. */
const PersonaEvent = {
  /** Record one encrypted response. */
  Saved: 'onboarding.survey_step_saved',
  /** Replace the proposed persona while preserving earlier approvals. */
  Revised: 'onboarding.persona_revised',
  /** Select the revision that the assistant may read. */
  Approved: 'onboarding.persona_approved',
} as const;

let nats: Awaited<ReturnType<typeof natsFixture>>;
let directory: string;
let keys: ReturnType<typeof conversationKeys>;
let read: ReturnType<typeof approvedPersonaReader>;

/** Write each step as the member whose private history the reader checks. */
async function append(
  type: typeof PersonaEvent[keyof typeof PersonaEvent], data: EventPayload, id: string,
)
{
  const principal = { kind: MessageField.Human, id: ActorId.Alice };
  const record = { silo, subject: personalStream, type, data, id, commandId: id, principal };
  const event = serverEvent(record);
  await nats.seed([event]);
}

/** Give Alice her own key and assistant before she starts the survey. */
async function start()
{
  nats = await natsFixture();
  directory = mkdtempSync(`${tmpdir()}/approved-persona-`);
  keys = conversationKeys(directory);
  keys.provision(silo, personalKey);
  const identity = {
    memberId: ActorId.Alice,
    email: 'alice@example.test',
    displayName: 'Alice',
    role: AccessRole.Member,
  };
  const owner = { assistantId: 'assistant', ownerId: ActorId.Alice, kind: AssistantKind.Personal };
  const member = envelope(silo, 'member-alice', MemberRecord.Joined, identity);
  const assistant = envelope(silo, 'assistant-assistant', SharedEvent.AssistantCreated, owner);
  await nats.seed([member, assistant]);
  const options = { silo, store: nats.store, keys };
  read = approvedPersonaReader(options);
}

/** Close the event store and delete the test keys after each scenario. */
async function close()
{
  await nats?.close();
  if (directory) {
    rmSync(directory, { recursive: true, force: true });
  }
}

beforeEach(start);
afterEach(close);

/** Store a replacement persona encrypted with the member's own key. */
async function revision(text: string, number: number)
{
  const encrypted = keys.encrypt(silo, personalKey, text);
  const data = {
    schemaVersion: 1, memberId: ActorId.Alice, generation: 1, revision: number,
    rendererVersion: 'persona-v1', mode: replacement, encrypted: encrypted.ciphertext,
    encryptedDigest: sha256Hex(Buffer.from(encrypted.ciphertext, 'base64')),
    keyRef: encrypted.keyId,
  };
  await append(PersonaEvent.Revised, data, `revision-${number}`);
}

/** Complete the survey before sending a revision for approval. */
async function survey()
{
  for (let step = 1; step <= surveySteps; step++) {
    const encrypted = keys.encrypt(silo, personalKey, JSON.stringify({ step }));
    const data = {
      schemaVersion: 1, memberId: ActorId.Alice, generation: 1, step, ...encrypted,
      ciphertextDigest: sha256Hex(Buffer.from(encrypted.ciphertext, 'base64')),
    };
    await append(PersonaEvent.Saved, data, `step-${step}`);
  }
}

/** Approve only the first revision so a later edit cannot silently take its place. */
async function approveFirstRevision()
{
  const approval = {
    schemaVersion: 1, memberId: ActorId.Alice, generation: 1, revision: 1, revisionId: firstRevision,
  };
  await append(PersonaEvent.Approved, approval, 'approval');
}

/** Revoke membership in the event log before another attempt to read the private persona. */
async function removeMember()
{
  const removal = { memberId: ActorId.Alice, removedBy: ActorId.Owner };
  const removed = envelope(silo, 'member-alice', MemberRecord.Removed, removal);
  await nats.seed([removed]);
}

/** Keep the default until approval and ignore unapproved replacements. */
async function loadsOnlyApprovedRevision()
{
  const approved = 'Your name is Willow. Be warm and careful.';
  assert.equal(await read(ActorId.Alice, 'assistant'), undefined);
  await survey();
  await revision(approved, 1);
  assert.equal(await read(ActorId.Alice, 'assistant'), undefined);
  await approveFirstRevision();
  assert.equal(await read(ActorId.Alice, 'assistant'), approved);
  await revision('Your name is an unapproved name.', 2);
  assert.equal(await read(ActorId.Alice, 'assistant'), approved);
}

it('loads the approved onboarding persona, with a default until approval', loadsOnlyApprovedRevision);

/** Deny other personal and team assistants access to the approved text. */
async function keepsPersonaWithItsOwner()
{
  await survey();
  await revision('Your name is Willow.', 1);
  await approveFirstRevision();
  const otherOwner = { assistantId: 'other', ownerId: ActorId.Bob, kind: AssistantKind.Personal };
  const teamOwner = { assistantId: 'shared', ownerId: ActorId.Alice, kind: AssistantKind.Team };
  const other = envelope(silo, 'assistant-other', SharedEvent.AssistantCreated, otherOwner);
  const shared = envelope(silo, 'assistant-shared', SharedEvent.AssistantCreated, teamOwner);
  await nats.seed([other, shared]);
  assert.equal(await read(ActorId.Alice, 'other'), undefined);
  assert.equal(await read(ActorId.Alice, 'shared'), undefined);
  await removeMember();
  await assert.rejects(read(ActorId.Alice, 'assistant'), membershipRequired);
}

it('keeps the persona with its owner and refuses a removed member', keepsPersonaWithItsOwner);

/** Even the default persona requires active membership. */
async function refusesRemovedMemberWithoutAnApproval()
{
  await removeMember();
  await assert.rejects(read(ActorId.Alice, 'assistant'), membershipRequired);
}

it('checks membership even when there is no approved persona',
  refusesRemovedMemberWithoutAnApproval);

/** Check membership again between fetching the approved revision and decrypting it. */
async function refusesRemovalDuringThePersonaRead()
{
  await survey();
  await revision('Your name is Willow.', 1);
  await approveFirstRevision();
  const originalRead = nats.store.readStream.bind(nats.store);
  let removedDuringRead = false;

  /** Withdraw membership when the reader reaches the exact saved revision. */
  async function* readWithRemoval(...args: Parameters<typeof originalRead>)
  {
    for await (const row of originalRead(...args)) {
      if (args[0] === personalStream && args[1] === row.sequence && row.event.id === firstRevision) {
        await removeMember();
        removedDuringRead = true;
      }
      yield row;
    }
  }

  const pointRead = vi.spyOn(nats.store, 'readStream');
  pointRead.mockImplementation(readWithRemoval);
  const decrypt = vi.spyOn(keys, 'decrypt');
  try {
    await assert.rejects(read(ActorId.Alice, 'assistant'), membershipRequired);
    assert.equal(removedDuringRead, true);
    assert.equal(decrypt.mock.calls.length, 0);
  } finally {
    pointRead.mockRestore();
    decrypt.mockRestore();
  }
}

it('refuses a member removed during the point read before decrypting the persona',
  refusesRemovalDuringThePersonaRead);
