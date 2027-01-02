import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { sha256Hex } from '@opencrane/events-digest';
import { conversationKeys, onboardingKeyIdentity } from '@opencrane/projections-conversations-key-custody';
import { readSurvey } from '@opencrane/projections-people-settings';
import { database } from '@opencrane/projections-database/testing';
import { openMemberKeyArchive, restoreMemberKeys }
  from './pilot-member-keys.ts';
import { pilotBackupFixture } from './pilot-restore-fixture.ts';
import { replayPilotTables } from './pilot-restore-database.ts';
import { restorePilotBackup, type PilotRestoreTarget } from './pilot-restore.ts';

const silo = 'dev';
const memberId = 'alice';
const personalIdentity = onboardingKeyIdentity(memberId);
const identity = { schemaVersion: 1, memberId, generation: 1 };
const answers = [
  { step: 1, preferredName: 'Alice', pronouns: 'she/her' },
  { step: 2, workDescription: 'Prepare weekly reports', groupIds: [] },
  { step: 3, tone: 'direct', length: 'brief', citations: true },
  { step: 4, tasks: ['draft_documents'], ownTask: null },
];
const persona = 'Help Alice prepare a brief weekly report with sources.';
const welcomeAnswer = 'Prepare the weekly report on Friday.';

function personalEvent(type: string, data: EventPayload, id: string): EventEnvelope {
  const fields = { id, commandId: id, type, silo, subject: `personal-${memberId}`,
    time: '2026-11-30T12:00:00Z', principal: { kind: 'human' as const, id: memberId }, data };
  const event = serverEvent(fields);
  const parsed = parseEventByType(event);
  expect(parsed.success).toBe(true);
  if (!parsed.success) {
    throw new Error('Onboarding fixture event is invalid');
  }
  return parsed.event;
}

function encryptedText(keys: ReturnType<typeof conversationKeys>, text: string) {
  const value = keys.encrypt(silo, personalIdentity, text);
  const bytes = Buffer.from(value.ciphertext, 'base64');
  return { encrypted: value.ciphertext, keyRef: value.keyId, encryptedDigest: sha256Hex(bytes) };
}

function onboardingEvents(keys: ReturnType<typeof conversationKeys>) {
  const events: EventEnvelope[] = [];
  for (const answer of answers) {
    const value = keys.encrypt(silo, personalIdentity, JSON.stringify(answer));
    const bytes = Buffer.from(value.ciphertext, 'base64');
    const data = { ...identity, step: answer.step, ...value, ciphertextDigest: sha256Hex(bytes) };
    events.push(personalEvent('onboarding.survey_step_saved', data, `step-${answer.step}`));
  }
  const revised = { ...identity, revision: 1, rendererVersion: 'persona-v1', mode: 'generate',
    ...encryptedText(keys, persona) };
  events.push(personalEvent('onboarding.persona_revised', revised, 'persona-1'));
  const approved = { ...identity, revision: 1, revisionId: 'persona-1' };
  events.push(personalEvent('onboarding.persona_approved', approved, 'approval-1'));
  const welcome = { ...identity, welcomeId: 'welcome-1', scriptVersion: 'welcome-v1',
    variant: 'assistant', assignmentStatus: 'assigned', revision: 1,
    revisionId: 'persona-1', assistantId: 'assistant' };
  events.push(personalEvent('onboarding.welcome_started', welcome, 'welcome-1'));
  const answer = { ...identity, welcomeId: 'welcome-1', scriptVersion: 'welcome-v1',
    stepId: 'weekly_help', stepNumber: 1, ...encryptedText(keys, welcomeAnswer) };
  events.push(personalEvent('onboarding.welcome_answer_recorded', answer, 'answer-1'));
  return events;
}

async function onboardingFixture() {
  const source = await natsFixture();
  onTestFinished(source.close);
  const content = await database('pg');
  onTestFinished(content.close);
  const directory = await mkdtemp('/tmp/pilot-onboarding-');
  async function clean() {
    await rm(directory, { recursive: true, force: true });
  }
  onTestFinished(clean);
  const personal = join(directory, 'personal');
  const memory = join(directory, 'memory');
  await mkdir(personal, { mode: 0o700 });
  await mkdir(memory, { mode: 0o700 });
  const keys = conversationKeys(personal);
  keys.provision(silo, personalIdentity);
  const events = onboardingEvents(keys);
  const directories = { personal, memory };
  return { source, content, directory, directories, keys, events };
}

async function restoresApprovedPersonaAndAnswers() {
  const fixture = await onboardingFixture();
  await fixture.source.seed(fixture.events);
  const options = await pilotBackupFixture(fixture.source.connection,
    { sequence: fixture.events.length, directories: fixture.directories });
  const archiveFile = join(options.directory, options.id, 'member-keys');
  const bytes = await readFile(archiveFile);
  const backup = { id: options.id, silo, sequence: fixture.events.length };
  const archive = openMemberKeyArchive(bytes, backup, options.backupKeyFile);
  await restoreMemberKeys(options.keyDirectories, archive);
  await replayPilotTables(fixture.content.db, fixture.source.store, backup.sequence,
    false, options.keyDirectories.personal);
  const survey = await readSurvey(fixture.content.db, silo, memberId);
  expect(survey).toMatchObject({ approvedRevision: 1, approvedRevisionId: 'persona-1',
    steps: [{ step: 1 }, { step: 2 }, { step: 3 }, { step: 4 }],
    welcome: { revision: 1, revisionId: 'persona-1', answered: 1 } });
  const restored = conversationKeys(options.keyDirectories.personal);
  const savedAnswers = [];
  for (const step of survey!.steps) {
    const text = restored.decrypt(silo, personalIdentity, step);
    savedAnswers.push(JSON.parse(text));
  }
  expect(savedAnswers).toEqual(answers);
  const revisions = await fixture.content.db.query<{
    record: { encrypted: string; keyRef: string; revision: number; eventId: string };
  }>(
    'SELECT record FROM persona_revisions WHERE silo=$1 AND member_id=$2 AND revision=1',
    [silo, memberId]);
  const revised = revisions.rows[0]!.record;
  expect(revised).toMatchObject({ revision: 1, eventId: 'persona-1' });
  const encryptedPersona = { ciphertext: revised.encrypted, keyId: revised.keyRef };
  expect(restored.decrypt(silo, personalIdentity, encryptedPersona)).toBe(persona);
  const answer = survey!.welcome!.answers[0]!;
  const encryptedAnswer = { ciphertext: answer.encrypted, keyId: answer.keyRef };
  expect(restored.decrypt(silo, personalIdentity, encryptedAnswer)).toBe(welcomeAnswer);
  expect(await fixture.source.store.head()).toBe(backup.sequence);
}
it('replays real onboarding events with restored keys and preserves approval and answers',
  restoresApprovedPersonaAndAnswers);

async function refusesPersonalKey(type: string, fault: string) {
  const fixture = await onboardingFixture();
  function matchesType(event: EventEnvelope) {
    return event.type === type;
  }
  const index = fixture.events.findIndex(matchesType);
  const prefix = fixture.events.slice(0, index);
  await fixture.source.seed(prefix);
  await replayPilotTables(fixture.content.db, fixture.source.store, prefix.length,
    false, fixture.directories.personal);
  const before = await readSurvey(fixture.content.db, silo, memberId);
  const event = fixture.events[index]!;
  await fixture.source.seed([event]);
  const sequence = index + 1;
  const options = await pilotBackupFixture(fixture.source.connection,
    { sequence, directories: fixture.directories });
  const value = fixture.keys.encrypt(silo, personalIdentity, 'Locate the personal key');
  const keyPath = join(fixture.directories.personal, value.keyId.slice(4));
  if (fault === 'missing') {
    await rm(keyPath);
  } else {
    await writeFile(keyPath, Buffer.alloc(32, 7), { mode: 0o600 });
  }
  async function unchanged() {
    // Leave store loading to its own tests; exercise replay before opening here.
  }
  async function acquire() {
    return unchanged;
  }
  async function targetIdentity() {
    return { namespace: 'onboarding-test' };
  }
  async function empty() {
    return true;
  }
  async function replay() {
    await replayPilotTables(fixture.content.db, fixture.source.store, sequence,
      false, fixture.directories.personal);
  }
  const open = vi.fn(unchanged);
  const target: PilotRestoreTarget = { acquire, identity: targetIdentity,
    requireIsolated: unchanged, hold: unchanged, empty, keys: unchanged, events: unchanged,
    database: replay, files: unchanged, verify: unchanged, open };
  const cause = fault === 'missing'
    ? { code: 'ENOENT' } : { message: 'Unsupported state or unable to authenticate data' };
  await expect(restorePilotBackup(options, target)).rejects.toMatchObject({
    reason: 'member_keys_unavailable', stage: 'database', cause: { cause },
  });
  expect(open).not.toHaveBeenCalled();
  expect(await readSurvey(fixture.content.db, silo, memberId)).toEqual(before);
  expect(await fixture.source.store.head()).toBe(sequence);
}
const refusals = [
  ['onboarding.survey_step_saved', 'missing'],
  ['onboarding.survey_step_saved', 'wrong'],
  ['onboarding.persona_revised', 'missing'],
  ['onboarding.persona_revised', 'wrong'],
  ['onboarding.welcome_answer_recorded', 'missing'],
  ['onboarding.welcome_answer_recorded', 'wrong'],
];
it.each(refusals)('keeps restore closed for %s with a %s personal key', refusesPersonalKey);
