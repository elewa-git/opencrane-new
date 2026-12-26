/** @file Check which saved persona an assistant may read after approval or replacement. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';
import { serverEvent } from '@opencrane/event-store/server-event';
import { envelope } from '@opencrane/event-store/model-event';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { sha256Hex } from '@opencrane/events/digest';
import { conversationKeys } from '@opencrane/projections/keys';
import {
  approvedPersonaReader,
} from '@opencrane/agents-personal-onboarding/persona/approved-persona';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let directory: string;
let keys: ReturnType<typeof conversationKeys>;
let read: ReturnType<typeof approvedPersonaReader>;

async function append(type: string, data: EventPayload, id: string) {
  const event = serverEvent({ silo: 'test', subject: 'personal-alice', type, data,
    id, commandId: id, principal: { kind: 'human', id: 'alice' } });
  await nats.seed([event]);
}

async function start() {
  nats = await natsFixture();
  directory = mkdtempSync(`${tmpdir()}/approved-persona-`);
  keys = conversationKeys(directory);
  keys.provision('test', 'personal:alice');
  const member = envelope('test', 'member-alice', 'member.joined', {
    memberId: 'alice', email: 'alice@example.test', displayName: 'Alice', role: 'member' });
  const assistant = envelope('test', 'assistant-assistant', 'assistant.created', {
    assistantId: 'assistant', ownerId: 'alice', kind: 'personal' });
  await nats.seed([member, assistant]);
  read = approvedPersonaReader({ silo: 'test', store: nats.store, keys });
}
async function close() {
  await nats?.close();
  if (directory) {
    rmSync(directory, { recursive: true, force: true });
  }
}
beforeEach(start);
afterEach(close);

async function revision(text: string, number: number) {
  const encrypted = keys.encrypt('test', 'personal:alice', text);
  await append('onboarding.persona_revised', {
    schemaVersion: 1, memberId: 'alice', generation: 1, revision: number,
    rendererVersion: 'persona-v1', mode: 'replace', encrypted: encrypted.ciphertext,
    encryptedDigest: sha256Hex(Buffer.from(encrypted.ciphertext, 'base64')),
    keyRef: encrypted.keyId }, `revision-${number}`);
}

async function survey() {
  for (let step = 1; step <= 4; step++) {
    const encrypted = keys.encrypt('test', 'personal:alice', JSON.stringify({ step }));
    await append('onboarding.survey_step_saved', {
      schemaVersion: 1, memberId: 'alice', generation: 1, step, ...encrypted,
      ciphertextDigest: sha256Hex(Buffer.from(encrypted.ciphertext, 'base64')) }, `step-${step}`);
  }
}

async function loadsOnlyApprovedRevision() {
  expect(await read('alice', 'assistant')).toBeUndefined();
  await survey();
  await revision('Your name is Willow. Be warm and careful.', 1);
  expect(await read('alice', 'assistant')).toBeUndefined();
  await append('onboarding.persona_approved', {
    schemaVersion: 1, memberId: 'alice', generation: 1, revision: 1,
    revisionId: 'revision-1' }, 'approval');
  expect(await read('alice', 'assistant')).toBe('Your name is Willow. Be warm and careful.');
  await revision('Your name is an unapproved name.', 2);
  expect(await read('alice', 'assistant')).toBe('Your name is Willow. Be warm and careful.');
}
it('loads the approved onboarding persona, with a default until approval', loadsOnlyApprovedRevision);

async function keepsPersonaWithItsOwner() {
  await survey();
  await revision('Your name is Willow.', 1);
  await append('onboarding.persona_approved', {
    schemaVersion: 1, memberId: 'alice', generation: 1, revision: 1,
    revisionId: 'revision-1' }, 'approval');
  const other = envelope('test', 'assistant-other', 'assistant.created', {
    assistantId: 'other', ownerId: 'bob', kind: 'personal' });
  const shared = envelope('test', 'assistant-shared', 'assistant.created', {
    assistantId: 'shared', ownerId: 'alice', kind: 'team' });
  await nats.seed([other, shared]);
  expect(await read('alice', 'other')).toBeUndefined();
  expect(await read('alice', 'shared')).toBeUndefined();
  const removed = envelope('test', 'member-alice', 'member.removed', {
    memberId: 'alice', removedBy: 'owner' });
  await nats.seed([removed]);
  await expect(read('alice', 'assistant')).rejects.toThrow();
}
it('keeps the persona with its owner and refuses a removed member', keepsPersonaWithItsOwner);

async function refusesRemovedMemberWithoutAnApproval() {
  const removed = envelope('test', 'member-alice', 'member.removed', {
    memberId: 'alice', removedBy: 'owner' });
  await nats.seed([removed]);
  await expect(read('alice', 'assistant')).rejects.toThrow('Active silo membership required');
}
it('checks membership even when there is no approved persona',
  refusesRemovedMemberWithoutAnApproval);

async function refusesRemovalDuringThePersonaRead() {
  await survey();
  await revision('Your name is Willow.', 1);
  await append('onboarding.persona_approved', {
    schemaVersion: 1, memberId: 'alice', generation: 1, revision: 1,
    revisionId: 'revision-1' }, 'approval');
  const originalRead = nats.store.readStream.bind(nats.store);
  let removedDuringRead = false;
  async function* readWithRemoval(...args: Parameters<typeof originalRead>) {
    for await (const row of originalRead(...args)) {
      if (args[0] === 'personal-alice' && args[1] === row.sequence
        && row.event.id === 'revision-1') {
        const removed = envelope('test', 'member-alice', 'member.removed', {
          memberId: 'alice', removedBy: 'owner' });
        await nats.seed([removed]);
        removedDuringRead = true;
      }
      yield row;
    }
  }
  const pointRead = vi.spyOn(nats.store, 'readStream').mockImplementation(readWithRemoval);
  const decrypt = vi.spyOn(keys, 'decrypt');
  try {
    await expect(read('alice', 'assistant')).rejects.toThrow('Active silo membership required');
    expect(removedDuringRead).toBe(true);
    expect(decrypt).not.toHaveBeenCalled();
  } finally {
    pointRead.mockRestore();
    decrypt.mockRestore();
  }
}
it('refuses a member removed during the point read before decrypting the persona',
  refusesRemovalDuringThePersonaRead);
