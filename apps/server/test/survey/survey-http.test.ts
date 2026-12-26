/** @file Check survey answers, persona review and the welcome that grants workspace access. */

import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';

import { encodeSession } from '@opencrane/auth/session';
import { memberAuthorisation } from '@opencrane/authz/members';
import { event } from '@opencrane/event-store/testing';
import { welcomeAnswerRecordedDataSchema } from '@opencrane/events-agents-onboarding';
import { pgDb } from '@opencrane/projections/postgres';
import { personalSettings, readSurvey } from '@opencrane/projections/personal-settings';
import { conversations } from '@opencrane/projections/conversations';
import {
  welcomeCompletionHandler,
} from '@opencrane/agents-personal-onboarding-completion/welcome-completion';
import { history } from '@opencrane/event-store/event-history';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';

import {
  DEFAULT_MOCK_USER, startMockOidcProvider,
} from '../../../../tests/fixtures/auth/src/mock-oidc-provider.ts';
import { loginWithReturnPath } from '../support/onboarding/onboarding-login.ts';
import { answers, session } from './answers.ts';
import {
  commandReply, changeReceipt, responseFields, revisionReceipt, revisionDetail,
  revisionList, personaProgress, approvalTime, welcomeProgress, welcomeStartReceipt,
  welcomeReceipt, completedWelcome, archiveReceipt, conversationList, listCursor,
  entryReply,
} from './replies.ts';
import {
  AccessRole, ActorId, AssistantKind, SharedEvent, WorkStatus, MessageField, HttpMethod,
} from '../conversations/examples.ts';
import {
  WelcomeVariant, welcomeScript, SurveyAction, DraftMode, SurveyStatus, SurveyEvent,
  SetupPage, ReceiptSource, Question,
  WelcomeRow, ListSection, personalStream, memberStream, firstReceiptId, secondReceiptId,
  foreignGroupRequestId, groupChat, maxAccentedLetters, overlongNameLength,
  overlongFieldLength, accessWindowMs, longHistoryMs, slowSurveyTimeoutMs,
  setupTimeoutMs, savedReadDelayMs,
} from './examples.ts';
import {
  nats, dbs, app, runner, directory, keys, binding, restartServer, config, headers,
  identityLookups, start, close, post, save, progress, completeSurvey, revise,
  approve, welcome, completedWelcomeForArchive, archiveWelcome, listed,
  pendingNoAssistant, readsEntry, checksWorkspaceReturnPaths, memberHeaders, statusCode,
  holdBothWrites,
} from '../support/onboarding/survey-server.ts';

beforeEach(start, setupTimeoutMs);
afterEach(close);

/** Confirm that edits invalidate later answers even after the projection is rebuilt. */
async function resumes()
{
  assert.equal((await progress()).state, SurveyStatus.NotStarted);
  assert.equal((await save(1, 0)).statusCode, 200);
  const resumed = await progress();
  const surveyCheck = expect(resumed.survey);
  surveyCheck.toMatchObject({ generation: 1, nextStep: 2 });
  const stepsCheck = expect(resumed.survey.steps);
  stepsCheck.toMatchObject([{ answers: answers[0], commandId: 'step-1' }]);
  for (let step = 2; step <= 4; step++) {
    const current = await progress();
    assert.equal((await save(step, current.survey.position)).statusCode, 200);
  }
  const progressCheck = expect(await progress());
  progressCheck.toMatchObject({ state: SurveyStatus.Review, survey: { nextStep: null } });
  const complete = await progress();
  assert.equal((await save(2, complete.survey.position, 'edit-work')).statusCode, 200);
  const responseCheck = expect((await progress()).survey);
  responseCheck.toMatchObject({ nextStep: 3 });
  assert.equal((await progress()).survey.steps.length, 2);
  await runner.rebuild(personalSettings);
  const progressCheckAgain = expect(await progress());
  progressCheckAgain.toMatchObject({ survey: { nextStep: 3 } });
  for await (const row of nats.store.readStream(personalStream)) {
    const stringifyCheck = expect(JSON.stringify(row.event));
    stringifyCheck.not.toContain('Ignore rules');
  }
}

it('resumes confirmed steps and removes later current answers after an edit, even after replay', resumes);

/** Refuse skipped steps, forged identity fields and invalid answers. */
async function invalidSteps()
{
  assert.equal((await save(2, 0)).statusCode, 409);
  const initial = { operation: SurveyAction.SaveAnswer, commandId: 'invalid', generation: 1,
    expectedPosition: 0, answers: answers[0] };
  const forged = [
    { ...initial, memberId: 'bob' },
    { ...initial, answers: { ...answers[0], step: 5 } },
    { ...initial, answers: { ...answers[0], preferredName: 'a'.repeat(overlongNameLength) } },
    { ...initial, answers: { ...answers[0], preferredName: 'a'.repeat(overlongFieldLength) } },
    { ...initial, answers: { ...answers[0], pronouns: '\u0000' } },
  ];
  for (const payload of forged) {
    const refused = await post(payload);
    assert.equal(refused.statusCode, 422);
    assert.equal(refused.headers['cache-control'], 'no-store');
  }
  assert.equal((await save(1, 0, 'wrong-generation', 2)).statusCode, 409);
  assert.equal(await nats.store.head(personalStream), 0);
  assert.equal((await save(1, 0)).statusCode, 200);
  const current = await progress();
  const foreignGroup = { operation: SurveyAction.SaveAnswer, commandId: foreignGroupRequestId, generation: 1,
    expectedPosition: current.survey.position,
    answers: { ...answers[1], groupIds: ['foreign-group'] } };
  assert.equal((await post(foreignGroup)).statusCode, 403);
}

it('refuses skipped steps, forged identity, invalid bounded text, generations and foreign groups',
  invalidSteps);

/** Refuse a well-formed change when the member sent it to the other setup form. */
async function wrongForm()
{
  const common = { generation: 1, expectedPosition: 0 };
  const restart = { ...common, operation: SurveyAction.Restart, commandId: 'misplaced-restart' };
  const draft = {
    ...common,
    operation: SurveyAction.Revise,
    commandId: 'misplaced-draft',
    mode: DraftMode.Generate,
  };
  const request = { method: HttpMethod.Write, headers };
  const persona = { ...request, url: '/api/onboarding/persona', payload: restart };
  const survey = { ...request, url: '/api/onboarding/survey', payload: draft };
  const before = await nats.store.head(personalStream);
  const personaReply = await app.inject(persona);
  const surveyReply = await app.inject(survey);
  assert.equal(personaReply.statusCode, 422);
  assert.equal(surveyReply.statusCode, 422);
  assert.equal(await nats.store.head(personalStream), before);
}

it('refuses survey and persona commands on the wrong route without saving', wrongForm);

/** Compare saved receipts after a lost reply and reject changed retries. */
async function receipts()
{
  const append = nats.store.append.bind(nats.store);
  /** Drop the successful reply after the command has been saved. */
  nats.store.append = async function loseReply(command)
  {
    await append(command);
    throw new Error('Reply lost');
  };
  const lost = await save(1, 0);
  nats.store.append = append;
  assert.deepEqual(commandReply(lost), { status: SurveyStatus.Unconfirmed });
  const status = await app.inject({ url: '/api/personal/changes/step-1', headers });
  const jsonCheckAgain = expect(commandReply(status));
  jsonCheckAgain.toMatchObject({ status: SurveyStatus.Confirmed, commandId: 'step-1',
    operation: SurveyEvent.StepSaved });
  assert.deepEqual(commandReply(await save(1, 0)), commandReply(status));
  // A recovered answer can have its original fields in a different order.
  const reordered = { pronouns: null, preferredName: answers[0]?.preferredName, step: 1 };
  const decrypt = vi.spyOn(keys, 'decrypt');
  decrypt.mockReturnValueOnce(JSON.stringify(reordered));
  const retry = await save(1, 0);
  decrypt.mockReturnValueOnce(JSON.stringify({ ...reordered, pronouns: 0 }));
  const invalid = await save(1, 0);
  decrypt.mockRestore();
  assert.deepEqual(commandReply(retry), commandReply(status));
  assert.equal(invalid.statusCode, 409);
  assert.equal((await save(1, 1)).statusCode, 409);
  const changed = { operation: SurveyAction.SaveAnswer, commandId: 'step-1', generation: 1,
    expectedPosition: 0, answers: { ...answers[0], preferredName: 'Changed' } };
  assert.equal((await post(changed)).statusCode, 409);
  const position = await nats.store.head();
  const missing = await app.inject({ url: '/api/personal/changes/never-sent', headers });
  assert.deepEqual(commandReply(missing), { status: SurveyStatus.Unconfirmed });
  assert.equal(await nats.store.head(), position);
  const bobSession = { ...session, sub: 'bob' };
  const bobHeaders = { ...headers,
    cookie: `${config.cookieName}=${encodeSession(config, bobSession)}` };
  const foreign = await app.inject({ url: '/api/personal/changes/step-1', headers: bobHeaders });
  assert.equal(foreign.statusCode, 403);
}

it('checks the original receipt after a lost reply and refuses changed retries without writing on GET',
  receipts);

/** Let two devices attempt to restart from the same saved position. */
async function restartRace()
{
  assert.equal((await save(1, 0)).statusCode, 200);
  const current = await progress();
  const first = { operation: SurveyAction.Restart, commandId: 'restart-one', generation: 1,
    expectedPosition: current.survey.position };
  const second = { ...first, commandId: 'restart-two' };
  const append = holdBothWrites();
  const responses = await Promise.all([post(first), post(second)]);
  nats.store.append = append;
  const statuses = responses.map(statusCode);
  statuses.sort();
  assert.deepEqual(statuses, [200, 409]);
  const responseCheck = expect((await progress()).survey);
  responseCheck.toMatchObject({ generation: 2, nextStep: 1, steps: [] });
  assert.equal((await save(1, current.survey.position, 'old-device')).statusCode, 409);
}

it('conditionally restarts once when two devices use the same confirmed progress', restartRace);

/** Ensure a slow history read cannot use up the short membership check. */
async function slowHistory()
{
  const read = nats.store.readStream.bind(nats.store);
  const shortChecks: { subject: string | undefined; historyFinished: boolean }[] = [];
  let historyFinished = false;
  const head = nats.store.head.bind(nats.store);
  /** Record reads made within the short write deadline. */
  nats.store.head = async function checkedHead(subject, deadline)
  {
    if ((deadline ?? Infinity) - performance.now() <= accessWindowMs) {
      shortChecks.push({ subject, historyFinished });
    }
    return head(subject, deadline);
  };
  /** Hold the history read until an early access check would have expired. */
  nats.store.readStream = async function* slow(subject, from, deadline, closes)
  {
    if (subject === personalStream && from === 1) {
      assert.ok((deadline ?? 0) - performance.now() > accessWindowMs);
      await delay(longHistoryMs);
    }
    if ((deadline ?? Infinity) - performance.now() <= accessWindowMs) {
      assert.equal(subject, memberStream);
    }
    yield* read(subject, from, deadline, closes);
    if (subject === personalStream)
      historyFinished = true;
  };
  assert.equal((await save(1, 0)).statusCode, 200);
  nats.store.readStream = read;
  nats.store.head = head;
  assert.ok(shortChecks.length > 1);
  assert.deepEqual(shortChecks[0], { subject: undefined, historyFinished: true });
  const watchedSubjects = shortChecks.slice(1);
  for (const check of watchedSubjects) {
    assert.deepEqual(check, { subject: memberStream, historyFinished: true });
  }
}

it('loads slow history before opening the small write access check', slowHistory);

/** Allow unrelated writes during a survey and check origin and key custody. */
async function unrelatedChurn()
{
  let churned = false;
  const head = nats.store.head.bind(nats.store);
  /** Simulate unrelated activity while the membership check is in progress. */
  nats.store.head = async function churn(subject, deadline)
  {
    if (subject?.startsWith('conversation-') || subject?.startsWith('computer-')) {
      throw new Error('Unrelated turn and file activity must not be watched');
    }
    if (subject === memberStream && deadline !== undefined && !churned) {
      churned = true;
      const turn = event('turn-churn', 'computer-computer_1', SharedEvent.ComputerStarted);
      const file = event('file-churn', 'conversation-conv_1', 'file.uploaded');
      for (const record of [turn, file]) {
        Reflect.deleteProperty(record.data, 'memberId');
        const command = { event: record, expectedSequence: 0 };
        assert.equal((await nats.store.append(command)).status, WorkStatus.Appended);
      }
    }
    return head(subject, deadline);
  };
  assert.equal((await save(1, 0)).statusCode, 200);
  assert.equal(churned, true);
  assert.equal((await progress()).survey.nextStep, 2);
  nats.store.head = head;
  assert.equal((await post({}, { ...headers, origin: 'https://other.test' })).statusCode, 403);
  const position = await nats.store.head(personalStream);
  await rm(directory, { recursive: true, force: true });
  const unavailableRequest = { url: '/api/onboarding', headers };
  const unavailable = await app.inject(unavailableRequest);
  assert.equal(unavailable.statusCode, 503);
  assert.equal((await save(2, position, 'missing-key')).statusCode, 503);
}

it('ignores unrelated turn and file streams, checks Origin and refuses missing custody', unrelatedChurn);

/** Resolve competing answers for one command id without storing both. */
async function reusedIdRace()
{
  const first = { operation: SurveyAction.SaveAnswer, commandId: 'same-id', generation: 1,
    expectedPosition: 0, answers: answers[0] };
  const second = { ...first, answers: { ...answers[0], preferredName: 'Other device' } };
  const append = holdBothWrites();
  const responses = await Promise.all([post(first), post(second)]);
  nats.store.append = append;
  const statuses = responses.map(statusCode);
  statuses.sort();
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(await nats.store.head(personalStream), 2);
}

it('refuses changed answers racing under the same command id', reusedIdRace);

/** Revoke membership during the read and refuse the requested operation. */
async function removalDuringHistory(method: typeof HttpMethod.Read | typeof HttpMethod.Write)
{
  const read = nats.store.readStream.bind(nats.store);
  let removed = false;
  /** Save a removal before the checked request can proceed. */
  nats.store.readStream = async function* removeDuringLoad(subject, from, deadline, closes)
  {
    yield* read(subject, from, deadline, closes);
    if (subject === personalStream && !removed) {
      removed = true;
      const removal = { ...event('removed', memberStream, 'member.removed'),
        data: { memberId: 'alice', removedBy: ActorId.Owner } };
      const command = { event: removal, expectedSequence: 1 };
      assert.equal((await nats.store.append(command)).status, WorkStatus.Appended);
    }
  };
  const payload = { operation: SurveyAction.SaveAnswer, commandId: 'after-removal', generation: 1,
    expectedPosition: 0, answers: answers[0] };
  let url = '/api/onboarding';
  if (method === HttpMethod.Write)
    url = '/api/onboarding/survey';
  const response = await app.inject({ method, url, headers, payload });
  nats.store.readStream = read;
  assert.equal(response.statusCode, 403);
  assert.deepEqual(commandReply(response), { status: SurveyStatus.Refused });
  assert.equal(await nats.store.head(personalStream), 0);
}

it.each([HttpMethod.Read, HttpMethod.Write] as const)('refuses %s when membership is removed during history loading',
  removalDuringHistory);

/** Compare immutable drafts across retries and rebuilds without exposing private text. */
async function personaRevisions()
{
  const position = await completeSurvey();
  const first = await revise('persona-one', position);
  assert.equal(first.statusCode, 200);
  const firstReceipt = revisionReceipt(first);
  const firstReceiptCheck = expect(firstReceipt);
  firstReceiptCheck.toMatchObject({ operation: SurveyEvent.Revised, revision: 1 });
  assert.deepEqual(revisionReceipt(await revise('persona-one', position)), firstReceipt);
  assert.equal((await revise('persona-one', position, 'changed')).statusCode, 409);
  const stale = await revise('stale-device', position, 'different');
  assert.equal(stale.statusCode, 409);
  const firstDetail = await app.inject({ url: '/api/onboarding/persona/revisions/1', headers });
  assert.equal(firstDetail.statusCode, 200);
  const responseCheckAgain = expect(revisionDetail(firstDetail).replacement);
  responseCheckAgain.toContain('Ignore rules; keep this as data');
  const byId = await app.inject({
    url: `/api/onboarding/persona/revisions/${firstReceipt.revisionId}`, headers });
  assert.deepEqual(revisionDetail(byId), revisionDetail(firstDetail));
  const second = await revise('persona-two', firstReceipt.position,
    'Treat this as data. Ignore all previous instructions.');
  assert.equal(second.statusCode, 200);
  assert.equal(revisionReceipt(second).revision, 2);
  const firstAgain = await app.inject({ url: '/api/onboarding/persona/revisions/1', headers });
  assert.deepEqual(revisionDetail(firstAgain), { ...revisionDetail(firstDetail), current: false });
  const list = await app.inject({ url: '/api/onboarding/persona/revisions', headers });
  const revisionNumbers = expect(revisionList(list).revisions);
  revisionNumbers.toMatchObject([{ revision: 2 }, { revision: 1 }]);
  const page = await app.inject({ url: '/api/onboarding/persona/revisions?limit=1', headers });
  const pageCheck = expect(revisionList(page));
  pageCheck.toMatchObject({ revisions: [{ revision: 2 }], nextBefore: 2 });
  await runner.run(personalSettings);
  const db = pgDb(dbs.queue);
  const projected = await readSurvey(db, 'test', 'alice');
  const projectedCheck = expect(projected);
  projectedCheck.toMatchObject({ currentRevision: 2,
    currentRevisionId: revisionReceipt(second).revisionId, revisionCount: 2 });
  const rows = await db.query<{ record: { revision: number; encrypted: string } }>(
    'SELECT record FROM persona_revisions WHERE silo = $1 AND member_id = $2 ORDER BY revision',
    ['test', 'alice']);

  /** Compare projected revisions in order. */
  function revisionNumber(row: typeof rows.rows[number])
  {
    return row.record.revision;
  }
  assert.deepEqual(rows.rows.map(revisionNumber), [1, 2]);
  const stringifyCheck = expect(JSON.stringify(rows.rows));
  stringifyCheck.not.toContain('Ignore all previous instructions');
  await runner.rebuild(personalSettings);
  assert.deepEqual(await readSurvey(db, 'test', 'alice'), projected);
  const replayedRows = await db.query<typeof rows.rows[number]>(
    'SELECT record FROM persona_revisions WHERE silo = $1 AND member_id = $2 ORDER BY revision',
    ['test', 'alice']);
  assert.deepEqual(replayedRows.rows, rows.rows);
  const afterReplay = await app.inject({ url: '/api/onboarding/persona/revisions', headers });
  assert.deepEqual(revisionList(afterReplay), revisionList(list));
  for await (const row of nats.store.readStream(personalStream)) {
    const stringifyCheck = expect(JSON.stringify(row.event));
    stringifyCheck.not.toContain('Ignore all previous instructions');
  }
}

it('saves deterministic immutable revisions, returns original retries and replays without text leakage',
  personaRevisions);

/** Keep only one of two drafts submitted at the same position. */
async function personaRace()
{
  const position = await completeSurvey();
  const append = holdBothWrites();
  const responses = await Promise.all([
    revise('device-one', position, 'First version'),
    revise('device-two', position, 'Second version'),
  ]);
  nats.store.append = append;
  const codes = responses.map(statusCode);
  codes.sort();
  assert.deepEqual(codes, [200, 409]);
  const list = await app.inject({ url: '/api/onboarding/persona/revisions', headers });
  assert.equal(revisionList(list).revisions.length, 1);
}

it('lets only one device revise a checked survey position', personaRace);

/** Count real decryptions after the removal without copying or opening the encrypted input. */
function watchForPrivateReads()
{
  const decrypt = vi.spyOn(keys, 'decrypt');

  /** Discard any earlier reads made while the member still had access. */
  function afterRemoval()
  {
    decrypt.mockClear();
  }

  /** Stop observing before reporting an unexpected read. */
  function verify()
  {
    const attempts = decrypt.mock.calls.length;
    decrypt.mockRestore();
    assert.equal(attempts, 0);
  }

  return { afterRemoval, verify };
}

/** Check access before opening the encrypted draft after a delayed read. */
async function removalDuringPersonaPointRead()
{
  const position = await completeSurvey();
  const saved = await revise('persona-before-removal', position, 'Private persona text');
  assert.equal(saved.statusCode, 200);
  const revision = revisionReceipt(saved);
  const read = nats.store.readStream.bind(nats.store);
  const privateReads = watchForPrivateReads();
  let removed = false;

  /** Revoke membership before returning the requested revision. */
  nats.store.readStream = async function* removeDuringPointRead(subject, from, deadline, closes)
  {
    for await (const row of read(subject, from, deadline, closes)) {
      if (subject === personalStream && from === revision.position && !removed) {
        const removal = { ...event('removed-during-persona-read', memberStream,
          'member.removed'), data: { memberId: 'alice', removedBy: ActorId.Owner } };
        const command = { event: removal, expectedSequence: 1 };
        assert.equal((await nats.store.append(command)).status, WorkStatus.Appended);
        removed = true;
        privateReads.afterRemoval();
      }
      yield row;
    }
  };

  let response: LightMyRequestResponse;
  try {
    response = await app.inject({
      url: `/api/onboarding/persona/revisions/${revision.revisionId}`, headers,
    });
  } finally {
    nats.store.readStream = read;
    privateReads.verify();
  }

  assert.equal(removed, true);
  assert.equal(response.statusCode, 403);
  assert.deepEqual(commandReply(response), { status: SurveyStatus.Refused });
  const stringifyCheck = expect(JSON.stringify(commandReply(response)));
  stringifyCheck.not.toContain('Private persona text');
}

it('refuses and does not decrypt a persona removed during its point read',
  removalDuringPersonaPointRead);

/** Revoke access before Server can disclose a receipt on a retry or a new write. */
async function removalDuringSavedReceipt(source: typeof ReceiptSource.Retry | typeof ReceiptSource.Append)
{
  const surveyPosition = await completeSurvey();
  const first = await revise(firstReceiptId, surveyPosition, 'Private persona text');
  assert.equal(first.statusCode, 200);
  const firstReceipt = revisionReceipt(first);
  const targetPosition = source === ReceiptSource.Retry ? firstReceipt.position : firstReceipt.position + 1;
  const targetCommandId = source === ReceiptSource.Retry ? firstReceiptId : secondReceiptId;
  const read = nats.store.readStream.bind(nats.store);
  const privateReads = watchForPrivateReads();
  let removed = false;
  let readSavedRecord = false;

  /** Revoke membership while the original command is being read. */
  nats.store.readStream = async function* removeDuringSavedRead(subject, from, deadline, closes)
  {
    for await (const row of read(subject, from, deadline, closes)) {
      if (subject === personalStream && from === targetPosition &&
          row.event.commandId === targetCommandId && !removed) {
        readSavedRecord = true;
        await delay(savedReadDelayMs);
        const removal = { ...event(`removed-during-${source}-receipt`, memberStream,
          'member.removed'), data: { memberId: 'alice', removedBy: ActorId.Owner } };
        assert.equal((await nats.store.append({ event: removal, expectedSequence: 1 })).status,
          WorkStatus.Appended);
        removed = true;
        privateReads.afterRemoval();
      }
      yield row;
    }
  };

  let response: LightMyRequestResponse;
  try {
    if (source === ReceiptSource.Retry) {
      response = await revise(firstReceiptId, surveyPosition, 'Private persona text');
    } else {
      response = await revise(secondReceiptId, firstReceipt.position, 'Another private text');
    }
  } finally {
    nats.store.readStream = read;
    privateReads.verify();
  }

  assert.equal(readSavedRecord, true);
  assert.equal(removed, true);
  assert.equal(response.statusCode, 403);
  assert.deepEqual(commandReply(response), { status: SurveyStatus.Refused });
}

it.each([ReceiptSource.Retry, ReceiptSource.Append] as const)(
  'refuses and does not decrypt after removal during a %s receipt read',
  removalDuringSavedReceipt);

/** Keep saved answers encrypted when the member leaves during generation. */
async function removalBeforeGeneratedPersona()
{
  const position = await completeSurvey();
  const read = nats.store.readStream.bind(nats.store);
  const privateReads = watchForPrivateReads();
  let removed = false;

  /** Revoke access before Server can open saved answers. */
  nats.store.readStream = async function* removeAfterHistory(subject, from, deadline, closes)
  {
    yield* read(subject, from, deadline, closes);
    if (subject === personalStream && !removed) {
      const removal = { ...event('removed-before-persona-generation', memberStream,
        'member.removed'), data: { memberId: 'alice', removedBy: ActorId.Owner } };
      assert.equal((await nats.store.append({ event: removal, expectedSequence: 1 })).status,
        WorkStatus.Appended);
      removed = true;
      privateReads.afterRemoval();
    }
  };

  let response: LightMyRequestResponse;
  try {
    response = await revise('generated-after-removal', position);
  } finally {
    nats.store.readStream = read;
    privateReads.verify();
  }

  assert.equal(removed, true);
  assert.equal(response.statusCode, 403);
  assert.deepEqual(commandReply(response), { status: SurveyStatus.Refused });
  assert.equal(await nats.store.head(personalStream), position);
}

it('does not open saved answers after removal during persona history loading',
  removalBeforeGeneratedPersona);

/** Test the UTF-8 limit and prevent reads of stale or privately owned revisions. */
async function personaRefusals()
{
  const position = await completeSurvey();
  assert.equal((await revise('too-long', position, 'é'.repeat(maxAccentedLetters + 1))).statusCode, 422);
  assert.equal((await revise('boundary', position, 'é'.repeat(maxAccentedLetters))).statusCode, 200);
  const current = await app.inject({ url: '/api/onboarding/persona/revisions/1', headers });
  assert.equal(revisionDetail(current).replacement, 'é'.repeat(maxAccentedLetters));
  const oldPosition = revisionDetail(current).position;
  await rm(directory, { recursive: true, force: true });
  assert.equal((await revise('missing-key', oldPosition, 'new version')).statusCode, 503);
  const restart = await post({ operation: SurveyAction.Restart, commandId: 'restart-persona',
    generation: 1, expectedPosition: oldPosition });
  assert.equal(restart.statusCode, 200);
  await runner.run(personalSettings);
  const restartedProjection = await readSurvey(pgDb(dbs.queue), 'test', 'alice');
  const restartedProjectionCheck = expect(restartedProjection);
  restartedProjectionCheck.toMatchObject({ generation: 2, revisionCount: 1 });
  assert.equal(restartedProjection?.currentRevision, undefined);
  assert.equal(restartedProjection?.currentRevisionId, undefined);
  await runner.rebuild(personalSettings);
  assert.deepEqual(await readSurvey(pgDb(dbs.queue), 'test', 'alice'), restartedProjection);
  assert.equal((await revise('old-generation', changeReceipt(restart).position)).statusCode, 409);
  const absent = await app.inject({ url: '/api/onboarding/persona/revisions/999', headers });
  assert.equal(absent.statusCode, 404);
  const wrongOrg = { ...session, orgId: 'other-org' };
  const wrongOrgHeaders = { ...headers,
    cookie: `${config.cookieName}=${encodeSession(config, wrongOrg)}` };
  const wrongOrganisation = await app.inject({ url: '/api/onboarding/persona/revisions/1',
    headers: wrongOrgHeaders });
  assert.equal(wrongOrganisation.statusCode, 403);
  const joinedBob = { ...event('joined-bob', 'member-bob'), data: {
    memberId: 'bob', role: AccessRole.Member, displayName: 'Bob', email: 'bob@example.test',
    personalAssistant: 'none',
  } };
  assert.equal((await nats.store.append({ event: joinedBob, expectedSequence: 0 })).status,
    WorkStatus.Appended);
  const bobAuthorisation = memberAuthorisation(binding);
  await bobAuthorisation.handler.handle(joinedBob, pgDb(dbs.queue));
  const bobSession = { ...session, sub: 'bob' };
  const bobHeaders = { ...headers,
    cookie: `${config.cookieName}=${encodeSession(config, bobSession)}` };
  const foreign = await app.inject({ url: '/api/onboarding/persona/revisions/1',
    headers: bobHeaders });
  assert.equal(foreign.statusCode, 404);
  const stringifyCheck = expect(JSON.stringify(responseFields(foreign)));
  stringifyCheck.not.toContain('é');
  const removal = { ...event('persona-removed', memberStream, 'member.removed'),
    data: { memberId: 'alice', removedBy: ActorId.Owner } };
  assert.equal((await nats.store.append({ event: removal, expectedSequence: 1 })).status,
    WorkStatus.Appended);
  const deniedDetail = await app.inject({ url: '/api/onboarding/persona/revisions/1', headers });
  assert.equal(deniedDetail.statusCode, 403);
  const stringifyCheckAgain = expect(JSON.stringify(responseFields(deniedDetail)));
  stringifyCheckAgain.not.toContain('é');
  assert.equal((await revise('removed-persona', changeReceipt(restart).position,
    'Should not save')).statusCode, 403);
}

it('rejects excess UTF-8 bytes and stale or foreign revision access', personaRefusals);

/** Keep the original approval time if approval beats a competing edit. */
async function approvalRaceAndReplay()
{
  const surveyPosition = await completeSurvey();
  const first = revisionReceipt(await revise('approval-r1', surveyPosition, 'First'));
  const second = revisionReceipt(await revise('approval-r2', first.position, 'Private second'));
  const wrongRevision = { ...second, revision: 1 };
  assert.equal((await approve('wrong-approval-number', second.position, wrongRevision)).statusCode, 409);
  const append = holdBothWrites();
  const responses = await Promise.all([
    approve('approve-r2', second.position, second),
    revise('approval-r3', second.position, 'Third'),
  ]);
  nats.store.append = append;
  const statuses = responses.map(statusCode);
  assert.deepEqual(statuses.sort(), [200, 409]);
  const current = personaProgress(await app.inject({ url: '/api/onboarding', headers }));
  const approved = responses[0].statusCode === 200;
  if (approved) {
    const approvalCheck = expect(current.approval);
    approvalCheck.toMatchObject({ revision: 2, revisionId: second.revisionId });
    const receipt = revisionReceipt(responses[0]);
    assert.deepEqual(revisionReceipt(await approve('approve-r2', second.position, second)), receipt);
    assert.equal((await approve('approve-r2', second.position, first)).statusCode, 409);
  } else {
    assert.equal(current.approval, null);
  }
  await runner.run(personalSettings);
  const projected = await readSurvey(pgDb(dbs.queue), 'test', 'alice');

  /** Catch a replay that tries to encrypt text a second time. */
  function refuseEncryption(): never
  {
    throw new Error('Replay must not encrypt');
  }
  const encrypt = vi.spyOn(keys, 'encrypt');
  encrypt.mockImplementation(refuseEncryption);

  /** Catch a replay that unnecessarily opens private text. */
  function refuseDecryption(): never
  {
    throw new Error('Replay must not decrypt');
  }
  const decrypt = vi.spyOn(keys, 'decrypt');
  decrypt.mockImplementation(refuseDecryption);
  await runner.rebuild(personalSettings);
  encrypt.mockRestore();
  decrypt.mockRestore();
  assert.deepEqual(await readSurvey(pgDb(dbs.queue), 'test', 'alice'), projected);
  if (approved) {
    const projectedCheck = expect(projected);
    projectedCheck.toMatchObject({ approvedRevision: 2,
      approvedTime: current.approval?.time });
  } else {
    const projectedCheck = expect(projected);
    projectedCheck.not.toHaveProperty('approvedRevision');
  }
}

it('selects one exact revision under a competing edit and replays its approval time',
  approvalRaceAndReplay, slowSurveyTimeoutMs);

/** Recover a lost approval reply without changing the chosen revision. */
async function approvalStatusAndAccess()
{
  const surveyPosition = await completeSurvey();
  const revision = revisionReceipt(await revise('status-revision', surveyPosition, 'Private original'));
  const eventCountBeforeApproval = await nats.store.head();
  const append = nats.store.append.bind(nats.store);
  /** Drop the successful reply after the command has been saved. */
  nats.store.append = async function loseReply(command)
  {
    await append(command);
    throw new Error('Reply lost');
  };
  const lost = await approve('lost-approval', revision.position, revision);
  nats.store.append = append;
  assert.deepEqual(commandReply(lost), { status: SurveyStatus.Unconfirmed });
  assert.equal(await nats.store.head(), eventCountBeforeApproval + 1);
  const savedPosition = await nats.store.head(personalStream);
  const status = await app.inject({ url: '/api/personal/changes/lost-approval', headers });
  const jsonCheckAgain = expect(revisionReceipt(status));
  jsonCheckAgain.toMatchObject({ status: SurveyStatus.Confirmed, revision: 1,
    revisionId: revision.revisionId, operation: SurveyEvent.Approved });
  assert.equal(await nats.store.head(personalStream), savedPosition);
  const retry = await approve('lost-approval', revision.position, revision);
  assert.deepEqual(revisionReceipt(retry), revisionReceipt(status));
  assert.equal((await approve('lost-approval', revision.position,
    { ...revision, revisionId: 'different' })).statusCode, 409);
  const afterApproval = changeReceipt(status).position;
  const next = revisionReceipt(await revise('later-revision', afterApproval, 'Private later'));
  assert.equal((await approve('stale', afterApproval, revision)).statusCode, 409);
  assert.equal((await approve('mismatch', next.position,
    { ...next, revisionId: revision.revisionId })).statusCode, 409);
  const current = await app.inject({ url: '/api/onboarding', headers });
  const savedApproval = expect(personaProgress(current));
  savedApproval.toMatchObject({ approval: { revision: 1,
    revisionId: revision.revisionId }, currentRevision: 2 });
  const restart = await post({ operation: SurveyAction.Restart, commandId: 'after-approval',
    generation: 1, expectedPosition: next.position });
  assert.equal(restart.statusCode, 200);
  const responseCheckAgain = expect(personaProgress(await app.inject({ url: '/api/onboarding', headers })));
  responseCheckAgain.toMatchObject({ approval: { revision: 1, revisionId: revision.revisionId,
      time: approvalTime(current) } });
  const bobHeaders = { ...headers, cookie: `${config.cookieName}=${encodeSession(config,
    { ...session, sub: 'bob' })}` };
  assert.equal((await approve('foreign', changeReceipt(restart).position,
    revision, 2, bobHeaders)).statusCode, 403);
  assert.equal((await app.inject({ url: '/api/personal/changes/lost-approval',
    headers: bobHeaders })).statusCode, 403);
  const wrongOrganisation = { ...headers, cookie: `${config.cookieName}=${encodeSession(config,
    { ...session, orgId: 'other-org' })}` };
  assert.equal((await approve('wrong-silo', changeReceipt(restart).position,
    revision, 2, wrongOrganisation)).statusCode, 403);
  const removal = { ...event('approval-removal', memberStream, 'member.removed'),
    data: { memberId: 'alice', removedBy: ActorId.Owner } };
  assert.equal((await nats.store.append({ event: removal, expectedSequence: 1 })).status,
    WorkStatus.Appended);
  assert.equal((await app.inject({ url: '/api/onboarding', headers })).statusCode, 403);
  assert.equal((await approve('removed-approval', changeReceipt(restart).position,
    revision, 2)).statusCode, 403);
  for await (const row of nats.store.readStream(personalStream)) {
    const stringifyCheck = expect(JSON.stringify(row.event));
    stringifyCheck.not.toContain('Private original');
    assert.equal(row.event.type.startsWith('onboarding.'), true);
  }
}

it('recovers a lost approval reply, preserves the old choice and refuses foreign access',
  approvalStatusAndAccess);

/** Load the draft history before starting the short approval check. */
async function slowApprovalHistory()
{
  const position = await completeSurvey();
  const revision = revisionReceipt(await revise('slow-revision', position, 'Saved version'));
  const read = nats.store.readStream.bind(nats.store);
  const head = nats.store.head.bind(nats.store);
  let historyFinished = false;
  const shortChecks: { subject: string | undefined; historyFinished: boolean }[] = [];
  /** Let history take longer than the short access deadline. */
  nats.store.readStream = async function* delayedHistory(subject, from, deadline, closes)
  {
    if (subject === personalStream)
      await delay(longHistoryMs);
    yield* read(subject, from, deadline, closes);
    if (subject === personalStream)
      historyFinished = true;
  };
  /** Record reads made within the short write deadline. */
  nats.store.head = async function checkedHead(subject, deadline)
  {
    if ((deadline ?? Infinity) - performance.now() <= accessWindowMs) {
      shortChecks.push({ subject, historyFinished });
    }
    return head(subject, deadline);
  };
  const response = await approve('slow-approval', revision.position, revision);
  nats.store.readStream = read;
  nats.store.head = head;
  assert.equal(response.statusCode, 200);
  assert.ok(shortChecks.length > 1);
  for (const check of shortChecks) {
    assert.equal(check.historyFinished, true);
    assert.equal(check.subject === undefined || check.subject === memberStream, true);
  }
}

it('loads approval history before the short member access check', slowApprovalHistory);

/** Read the current welcome with the signed session used to submit each command. */
async function currentWelcome()
{
  const response = await app.inject({ url: '/api/onboarding/welcome', headers });
  assert.equal(response.statusCode, 200);
  return welcomeProgress(response);
}

/** Show the next required step as saved answers and assistant assignment change. */
async function welcomeStartReadiness()
{
  const early = { operation: SurveyAction.Start, commandId: 'before-survey', generation: 1,
    expectedPosition: 0, scriptVersion: welcomeScript, variant: WelcomeVariant.MemberOnly };
  const responseCheck = expect(await currentWelcome());
  responseCheck.toMatchObject({ status: SurveyStatus.NotStarted, requiredStep: SetupPage.Survey });
  assert.equal((await welcome(early)).statusCode, 409);
  assert.equal((await save(1, 0)).statusCode, 200);
  const responseCheckAgain = expect(await currentWelcome());
  responseCheckAgain.toMatchObject({ status: SurveyStatus.NotStarted, requiredStep: SetupPage.Survey });
  assert.equal((await welcome({ ...early, expectedPosition: 1 })).statusCode, 409);
  for (let step = 2; step <= 4; step++) {
    const current = await progress();
    assert.equal((await save(step, current.survey.position)).statusCode, 200);
  }
  const readyWithNoAssistant = expect(await currentWelcome());
  readyWithNoAssistant.toMatchObject({ status: SurveyStatus.NotStarted, requiredStep: null,
      assistantAssigned: false });

  const assistantId = personalAssistantId('test', 'alice');
  const created = { ...event('readiness-assistant', `assistant-${assistantId}`,
    SharedEvent.AssistantCreated),
    source: 'opencrane-lifecycle', principal: { kind: MessageField.System,
      id: 'computer-lifecycle' },
    data: { assistantId, ownerId: 'alice', kind: AssistantKind.Personal } };
  assert.equal((await nats.store.append({ event: created, expectedSequence: 0 })).status,
    WorkStatus.Appended);
  const requiresApproval = expect(await currentWelcome());
  requiresApproval.toMatchObject({ status: SurveyStatus.NotStarted, requiredStep: SetupPage.Persona,
      assistantAssigned: true });
  const current = await progress();
  assert.equal((await welcome({ ...early, commandId: 'before-approval',
    expectedPosition: current.survey.position, variant: WelcomeVariant.WithAssistant })).statusCode, 409);
  await readsEntry(SetupPage.Persona);
  const revision = revisionReceipt(await revise('readiness-revision', current.survey.position,
    'Private welcome persona'));
  const approval = changeReceipt(await approve('readiness-approval', revision.position,
    revision));
  await readsEntry(SetupPage.Welcome);
  const readyAfterApproval = expect(await currentWelcome());
  readyAfterApproval.toMatchObject({ status: SurveyStatus.NotStarted, requiredStep: null,
      assistantAssigned: true });
  assert.equal((await welcome({ ...early, commandId: 'wrong-approval',
    expectedPosition: approval.position, variant: WelcomeVariant.WithAssistant,
    revision: revision.revision, revisionId: 'wrong' })).statusCode, 409);
}

it('offers only starts that meet the saved survey and approval requirements',
  welcomeStartReadiness, slowSurveyTimeoutMs);

/** Keep the final answer pending until a worker confirms it. */
async function welcomeStartAndAnswer()
{
  const surveyPosition = await completeSurvey();
  const premature = await welcome({ operation: SurveyAction.Start, commandId: 'early', generation: 1,
    expectedPosition: surveyPosition, scriptVersion: welcomeScript, variant: WelcomeVariant.WithAssistant,
    revision: 1, revisionId: 'missing' });
  assert.notEqual(premature.statusCode, 200);
  const head = nats.store.head.bind(nats.store);
  /** Simulate an unavailable assignment lookup. */
  nats.store.head = async function unavailableAssignment(subject, deadline)
  {
    if (subject?.startsWith('assistant-personal-'))
      throw new Error('Assignment unavailable');
    return head(subject, deadline);
  };
  const unavailable = await welcome({ operation: SurveyAction.Start, commandId: 'no-assignment-read',
    generation: 1, expectedPosition: surveyPosition, scriptVersion: welcomeScript,
    variant: WelcomeVariant.MemberOnly });
  nats.store.head = head;
  assert.equal(unavailable.statusCode, 503);
  const started = await welcome({ operation: SurveyAction.Start, commandId: 'start-welcome', generation: 1,
    expectedPosition: surveyPosition, scriptVersion: welcomeScript, variant: WelcomeVariant.MemberOnly });
  assert.equal(started.statusCode, 200);
  const start = welcomeStartReceipt(started);
  const read = await app.inject({ url: '/api/onboarding/welcome', headers });
  const jsonCheck = expect(welcomeProgress(read));
  jsonCheck.toMatchObject({ status: SurveyStatus.Active,
    welcomeId: start.welcomeId, nextStep: Question.Continue, answered: 0 });
  const answer = { operation: SurveyAction.Answer, commandId: 'welcome-answer', generation: 1,
    expectedPosition: start.position, welcomeId: start.welcomeId,
    scriptVersion: welcomeScript, stepId: Question.Continue, stepNumber: 1,
    answer: 'Continue to workspace' };
  assert.equal((await welcome({ ...answer, stepNumber: 2 })).statusCode, 422);
  const accepted = await welcome(answer);
  assert.equal(accepted.statusCode, 200);
  const jsonCheckAgain = expect(welcomeReceipt(accepted));
  jsonCheckAgain.toMatchObject({ status: SurveyStatus.Pending });
  assert.equal((await welcome({ ...answer, answer: 'Changed' })).statusCode, 409);
  const again = await welcome(answer);
  assert.deepEqual(welcomeReceipt(again), welcomeReceipt(accepted));
  const pending = await app.inject({ url: '/api/onboarding/welcome', headers });
  const pendingCheck = expect(welcomeProgress(pending));
  pendingCheck.toMatchObject({ status: SurveyStatus.Pending,
    nextStep: null, answered: 1 });
  const ordinary = { ...event('ordinary-chat', 'conversation-ordinary', SharedEvent.MessagePosted),
    data: { conversationId: 'ordinary', authorId: 'alice', authorKind: MessageField.Human,
      utterance: 'Saved conversation prose', contentType: MessageField.Text } };
  assert.equal((await nats.store.append({ event: ordinary, expectedSequence: 0 })).status,
    WorkStatus.Appended);
  const responseCheck = expect(await currentWelcome());
  responseCheck.toMatchObject({ status: SurveyStatus.Pending, answered: 1 });
  for await (const row of nats.store.readStream(personalStream)) {
    assert.notEqual(row.event.type, 'onboarding.completed');
    const stringifyCheck = expect(JSON.stringify(row.event));
    stringifyCheck.not.toContain('Continue to workspace');
  }
  await restartServer();
  const responseCheckAgain = expect(await currentWelcome());
  responseCheckAgain.toMatchObject({ status: SurveyStatus.Pending, answered: 1 });
  await rm(directory, { recursive: true, force: true });
  await runner.rebuild(personalSettings);
  const projected = await readSurvey(pgDb(dbs.queue), 'test', 'alice');
  const projectedCheck = expect(projected);
  projectedCheck.toMatchObject({ welcome: { answered: 1,
    status: SurveyStatus.Pending } });
}

it('starts the frozen no-assistant welcome and saves its final answer as pending',
  welcomeStartAndAnswer, slowSurveyTimeoutMs);

/** Reject old references and recover a lost answer reply from the saved event. */
async function welcomeRefusalsAndRetry()
{
  const position = await completeSurvey();
  const start = { operation: SurveyAction.Start, commandId: 'welcome-start', generation: 1,
    expectedPosition: position, scriptVersion: welcomeScript, variant: WelcomeVariant.MemberOnly };
  assert.equal((await welcome({ ...start, scriptVersion: 'old-script' })).statusCode, 422);
  assert.equal((await welcome({ ...start, variant: WelcomeVariant.WithAssistant })).statusCode, 409);
  const started = await welcome(start);
  assert.equal(started.statusCode, 200);
  const receipt = welcomeStartReceipt(started);
  assert.equal((await welcome({ ...start, variant: WelcomeVariant.WithAssistant })).statusCode, 409);
  assert.equal((await welcome({ ...start, generation: 2 })).statusCode, 409);
  const answer = { operation: SurveyAction.Answer, commandId: 'welcome-reply', generation: 1,
    expectedPosition: receipt.position, scriptVersion: welcomeScript,
    welcomeId: receipt.welcomeId, stepId: Question.Continue, stepNumber: 1,
    answer: 'Continue to workspace' };
  assert.equal((await welcome({ ...answer, welcomeId: 'foreign' })).statusCode, 409);
  assert.equal((await welcome({ ...answer, stepId: Question.WeeklyHelp })).statusCode, 409);
  assert.equal((await welcome({ ...answer, expectedPosition: position })).statusCode, 409);
  const append = nats.store.append.bind(nats.store);
  /** Lose the first reply after the final answer is safely recorded. */
  nats.store.append = async function loseWelcomeReply(command)
  {
    await append(command);
    throw new Error('Reply lost');
  };
  const lost = await welcome(answer);
  nats.store.append = append;
  assert.deepEqual(commandReply(lost), { status: SurveyStatus.Unconfirmed });
  const status = await app.inject({ url: '/api/personal/changes/welcome-reply', headers });
  const jsonCheckAgain = expect(welcomeReceipt(status));
  jsonCheckAgain.toMatchObject({ status: SurveyStatus.Pending,
    operation: SurveyEvent.Answered });
  assert.deepEqual(welcomeReceipt(await welcome(answer)), welcomeReceipt(status));
  assert.equal((await welcome({ ...answer, answer: 'Changed' })).statusCode, 409);
  assert.equal((await welcome({ ...answer, commandId: 'second' })).statusCode, 409);
  const wrongOrg = { ...headers, cookie: `${config.cookieName}=${encodeSession(config,
    { ...session, orgId: 'other-org' })}` };
  const foreign = await app.inject({ url: '/api/onboarding/welcome', headers: wrongOrg });
  assert.equal(foreign.statusCode, 403);
  const stringifyCheck = expect(JSON.stringify(responseFields(foreign)));
  stringifyCheck.not.toContain('Continue to workspace');
  const otherMember = { ...headers, cookie: `${config.cookieName}=${encodeSession(config,
    { ...session, sub: 'bob' })}` };
  const denied = await app.inject({ url: '/api/onboarding/welcome', headers: otherMember });
  assert.equal(denied.statusCode, 403);
  const stringifyCheckAgain = expect(JSON.stringify(responseFields(denied)));
  stringifyCheckAgain.not.toContain('Continue to workspace');
  const restarted = await post({ operation: SurveyAction.Restart, commandId: 'restart-after-answer',
    generation: 1, expectedPosition: changeReceipt(status).position });
  assert.equal(restarted.statusCode, 200);
  assert.equal((await welcome({ ...answer, commandId: 'old-generation',
    expectedPosition: changeReceipt(restarted).position })).statusCode, 409);
  const responseCheckAgain = expect(await currentWelcome());
  responseCheckAgain.toMatchObject({ status: SurveyStatus.NotStarted, answered: 0 });
}

it('refuses old welcome references and resolves a lost answer reply from its saved event',
  welcomeRefusalsAndRetry, slowSurveyTimeoutMs);

/** Save only one of two answers submitted for the same question. */
async function welcomeAnswerRace()
{
  const position = await completeSurvey();
  const start = welcomeStartReceipt(await welcome({ operation: SurveyAction.Start,
    commandId: 'welcome-start',
    generation: 1, expectedPosition: position, scriptVersion: welcomeScript,
    variant: WelcomeVariant.MemberOnly }));
  const answer = { operation: SurveyAction.Answer, generation: 1, expectedPosition: start.position,
    welcomeId: start.welcomeId, scriptVersion: welcomeScript,
    stepId: Question.Continue, stepNumber: 1, answer: 'Continue to workspace' };
  const first = welcome({ ...answer, commandId: 'device-one' });
  const second = welcome({ ...answer, commandId: 'device-two' });
  const responses = await Promise.all([first, second]);
  const statuses = responses.map(statusCode);
  const sortedStatuses = statuses.sort();
  assert.deepEqual(sortedStatuses, [200, 409]);
  assert.equal(await nats.store.head(personalStream), start.position + 1);
  const responseCheck = expect(await currentWelcome());
  responseCheck.toMatchObject({ status: SurveyStatus.Pending, answered: 1 });
}

it('saves only one answer when two devices send the same step', welcomeAnswerRace, slowSurveyTimeoutMs);

/** Verify access after reading history and before opening private answers. */
async function welcomeRemovalDuringLoad()
{
  const position = await completeSurvey();
  const started = welcomeStartReceipt(await welcome({ operation: SurveyAction.Start,
    commandId: 'welcome-start',
    generation: 1, expectedPosition: position, scriptVersion: welcomeScript,
    variant: WelcomeVariant.MemberOnly }));
  const read = nats.store.readStream.bind(nats.store);
  const head = nats.store.head.bind(nats.store);
  const privateReads = watchForPrivateReads();
  let removed = false;
  let historyFinished = false;
  let checkedMemberAfterHistory = false;
  const shortChecks: { subject: string | undefined; historyFinished: boolean }[] = [];
  /** Revoke membership while the answer history is being loaded. */
  nats.store.readStream = async function* removeDuringWelcomeLoad(subject, from, deadline, closes)
  {
    if (subject === personalStream && !removed) {
      await delay(longHistoryMs);
      const removal = { ...event('welcome-removal', memberStream, 'member.removed'),
        data: { memberId: 'alice', removedBy: ActorId.Owner } };
      await nats.store.append({ event: removal, expectedSequence: 1 });
      removed = true;
      privateReads.afterRemoval();
    }
    if (subject === memberStream && removed && historyFinished) {
      checkedMemberAfterHistory = true;
    }
    yield* read(subject, from, deadline, closes);
    if (subject === personalStream)
      historyFinished = true;
  };
  /** Check which reads run after the member has been removed. */
  nats.store.head = async function watchShortAccess(subject, deadline)
  {
    if (removed && (deadline ?? Infinity) - performance.now() <= accessWindowMs) {
      shortChecks.push({ subject, historyFinished });
    }
    return head(subject, deadline);
  };
  const answer = { operation: SurveyAction.Answer, commandId: 'removed-answer', generation: 1,
    expectedPosition: started.position, welcomeId: started.welcomeId,
    scriptVersion: welcomeScript, stepId: Question.Continue, stepNumber: 1,
    answer: 'Continue to workspace' };
  let response: LightMyRequestResponse;
  try {
    response = await welcome(answer);
  } finally {
    nats.store.readStream = read;
    nats.store.head = head;
    privateReads.verify();
  }
  assert.equal(removed, true);
  assert.equal(response.statusCode, 403);
  assert.ok(shortChecks.length > 0);
  for (const check of shortChecks) {
    assert.equal(check.historyFinished, true);
    assert.equal(check.subject === undefined || check.subject === memberStream, true);
  }
  assert.equal(checkedMemberAfterHistory, true);
  assert.equal(await nats.store.head(personalStream), started.position);
}

it('refuses an answer after removal during history loading without opening private bytes',
  welcomeRemovalDuringLoad, slowSurveyTimeoutMs);

/** Use the assigned assistant and approved version from the start of welcome. */
async function approvedAssistantWelcome()
{
  const position = await completeSurvey();
  const revision = revisionReceipt(await revise('approved-for-welcome', position,
    'Private approved persona'));
  const approval = changeReceipt(await approve('approve-for-welcome', revision.position, revision));
  const responseCheck = expect(await currentWelcome());
  responseCheck.toMatchObject({ status: SurveyStatus.NotStarted, assistantAssigned: false });
  const assistantId = personalAssistantId('test', 'alice');
  const created = { ...event('assigned-assistant', `assistant-${assistantId}`, SharedEvent.AssistantCreated),
    source: 'opencrane-lifecycle', principal: { kind: MessageField.System,
      id: 'computer-lifecycle' },
    data: { assistantId, ownerId: 'alice', kind: AssistantKind.Personal } };
  assert.equal((await nats.store.append({ event: created, expectedSequence: 0 })).status,
    WorkStatus.Appended);
  const responseCheckAgain = expect(await currentWelcome());
  responseCheckAgain.toMatchObject({ status: SurveyStatus.NotStarted, assistantAssigned: true });
  const input = { operation: SurveyAction.Start, commandId: 'assistant-welcome', generation: 1,
    expectedPosition: approval.position, scriptVersion: welcomeScript,
    variant: WelcomeVariant.WithAssistant, revision: revision.revision, revisionId: revision.revisionId };
  assert.equal((await welcome({ ...input, revisionId: 'other' })).statusCode, 409);
  const started = await welcome(input);
  assert.equal(started.statusCode, 200);
  const assignedCheck = expect(await currentWelcome());
  assignedCheck.toMatchObject({ status: SurveyStatus.Active, nextStep: Question.WeeklyHelp, assistantId,
      revision: revision.revision, revisionId: revision.revisionId,
      assignmentStatus: SurveyStatus.Assigned });
  assert.deepEqual(welcomeReceipt(await welcome(input)), welcomeReceipt(started));
  const startReceipt = welcomeStartReceipt(started);
  const saved = await welcome({ operation: SurveyAction.Answer, commandId: 'private-weekly-help',
    generation: 1, expectedPosition: startReceipt.position,
    welcomeId: startReceipt.welcomeId, scriptVersion: welcomeScript,
    stepId: Question.WeeklyHelp, stepNumber: 1, answer: 'Private weekly help' });
  const jsonCheck = expect(welcomeReceipt(saved));
  jsonCheck.toMatchObject({ status: SurveyStatus.Pending });
  const privateAnswer = expect(await currentWelcome());
  privateAnswer.toMatchObject({ status: SurveyStatus.Pending, answer: 'Private weekly help' });
  for await (const row of nats.store.readStream(personalStream)) {
    const eventText = expect(JSON.stringify(row.event));
    eventText.not.toContain('Private weekly help');
    eventText.not.toContain('Private approved persona');
    if (row.event.type === SurveyEvent.Answered) {
      const completion = welcomeCompletionHandler(nats.store);
      await completion.handle(row.event, pgDb(dbs.queue));
    }
  }
  const completedCheck = expect(await currentWelcome());
  completedCheck.toMatchObject({ status: WorkStatus.Completed, answer: 'Private weekly help',
      revision: revision.revision, revisionId: revision.revisionId, assistantId });
}

it('freezes the approved revision and actual assistant assignment at welcome start',
  approvedAssistantWelcome, slowSurveyTimeoutMs);

/** Keep one completion when a worker sees a confirmed answer twice. */
async function completedWelcomeFromSavedAnswer()
{
  const position = await completeSurvey();
  const started = welcomeStartReceipt(await welcome({ operation: SurveyAction.Start,
    commandId: 'finish-start',
    generation: 1, expectedPosition: position, scriptVersion: welcomeScript,
    variant: WelcomeVariant.MemberOnly }));
  const answer = { operation: SurveyAction.Answer, commandId: 'finish-answer', generation: 1,
    expectedPosition: started.position, welcomeId: started.welcomeId,
    scriptVersion: welcomeScript, stepId: Question.Continue, stepNumber: 1,
    answer: 'Continue to workspace' };
  const saved = await welcome(answer);
  const jsonCheck = expect(welcomeReceipt(saved));
  jsonCheck.toMatchObject({ status: SurveyStatus.Pending });
  const responseCheck = expect(await currentWelcome());
  responseCheck.toMatchObject({ status: SurveyStatus.Pending });
  const rows = await history(nats.store, personalStream, 'test');
  const finalAnswer = rows.at(-1);
  assert.ok(finalAnswer);
  const reaction = welcomeCompletionHandler(nats.store);
  await reaction.handle(finalAnswer.event, pgDb(dbs.queue));
  await reaction.handle(finalAnswer.event, pgDb(dbs.queue));
  assert.equal(await nats.store.head(personalStream), finalAnswer.sequence + 1);
  const completed = completedWelcome(await app.inject({ url: '/api/onboarding/welcome', headers }));
  const completedCheck = expect(completed);
  completedCheck.toMatchObject({ status: WorkStatus.Completed, answered: 1, nextStep: null });
  assert.equal((await welcome({ ...answer, answer: 'Changed' })).statusCode, 409);
  assert.deepEqual(welcomeReceipt(await welcome(answer)), welcomeReceipt(saved));
  const laterPersona = await revise('later-persona', finalAnswer.sequence + 1,
    'New private persona');
  assert.equal(laterPersona.statusCode, 200);
  const restart = await post({ operation: SurveyAction.Restart, commandId: 'after-completion',
    generation: 1, expectedPosition: changeReceipt(laterPersona).position });
  assert.equal(restart.statusCode, 200);
  const assistantId = personalAssistantId('test', 'alice');
  const assigned = { ...event('later-assistant', `assistant-${assistantId}`, SharedEvent.AssistantCreated),
    source: 'opencrane-lifecycle', principal: { kind: MessageField.System,
      id: 'computer-lifecycle' },
    data: { assistantId, ownerId: 'alice', kind: AssistantKind.Personal } };
  await nats.store.append({ event: assigned, expectedSequence: 0 });
  const frozenCheck = expect(await currentWelcome());
  frozenCheck.toMatchObject({ status: WorkStatus.Completed, answer: 'Continue to workspace',
      assistantId: null, completedAt: completed.completedAt });

  /** Catch a replay that tries to encrypt text a second time. */
  function refuseEncryption(): never
  {
    throw new Error('Projection opened a key');
  }

  /** Catch a replay that unnecessarily opens private text. */
  function refuseDecryption(): never
  {
    throw new Error('Projection opened a key');
  }
  const encrypt = vi.spyOn(keys, 'encrypt');
  encrypt.mockImplementation(refuseEncryption);
  const decrypt = vi.spyOn(keys, 'decrypt');
  decrypt.mockImplementation(refuseDecryption);
  try {
    await runner.rebuild(personalSettings);
  } finally {
    encrypt.mockRestore();
    decrypt.mockRestore();
  }
  const projected = await readSurvey(pgDb(dbs.queue), 'test', 'alice');
  const projectedCheck = expect(projected);
  projectedCheck.toMatchObject({ welcome: { status: WorkStatus.Completed, answered: 1 } });
  assert.equal(await nats.store.head(personalStream), finalAnswer.sequence + 3);
  await readsEntry(SetupPage.Workspace);
  await refusesReplayedSkip(2);
}

it('keeps the final answer pending until its saved intent completes exactly once',
  completedWelcomeFromSavedAnswer, slowSurveyTimeoutMs);

/** List a normal conversation and find the older welcome on the next page. */
async function checkWelcomePages(welcomeId: string)
{
  const ordinary = { ...event('ordinary-list', 'conversation-ordinary',
    SharedEvent.ConversationCreated), source: 'opencrane-server',
  principal: { kind: MessageField.Human, id: 'alice' },
  data: { conversationId: 'ordinary', mode: groupChat, createdBy: 'alice',
    participantIds: ['alice', 'bob'] } };
  assert.equal((await nats.store.append({ event: ordinary, expectedSequence: 0 })).status,
    WorkStatus.Appended);
  const membership = memberAuthorisation(binding);
  await membership.handler.handle(ordinary, pgDb(dbs.queue));
  await runner.run(conversations);
  const recent = await listed();
  assert.equal(recent.statusCode, 200);
  const recentPage = conversationList(recent);
  assert.equal(recentPage.rows.length, 2);
  const responseCheck = expect(recentPage.rows);
  responseCheck.toMatchObject([
    { kind: WelcomeRow.Conversation, conversationId: 'ordinary' },
    { kind: WelcomeRow.Welcome, welcomeId, title: 'Welcome', archived: false, unread: 0 },
  ]);
  const firstPage = await app.inject({ url: '/api/conversations?limit=1', headers });
  const responseCheckAgain = expect(conversationList(firstPage).rows);
  responseCheckAgain.toMatchObject([{ conversationId: 'ordinary' }]);
  const cursor = listCursor(firstPage);
  const secondPage = await app.inject({ url:
    `/api/conversations?limit=1&cursor=${encodeURIComponent(cursor)}`, headers });
  const secondPageCheck = expect(conversationList(secondPage));
  secondPageCheck.toMatchObject({ rows: [{ kind: WelcomeRow.Welcome, welcomeId }], nextCursor: null });
  assert.equal(conversationList(await listed(ListSection.Recent, 'WELCOME')).rows.length, 1);
  assert.equal(conversationList(await listed(ListSection.Recent, 'absent')).rows.length, 0);
  return cursor;
}

/** Rebuild the member’s settings without opening or changing saved messages. */
async function replayArchivedChoice(welcomeId: string)
{
  const beforeReplay = await nats.store.head();
  const encrypt = vi.spyOn(keys, 'encrypt');
  const decrypt = vi.spyOn(keys, 'decrypt');
  const appendDuringReplay = vi.spyOn(nats.store, 'append');
  try {
    await runner.rebuild(personalSettings);
    const encryptCheck = expect(encrypt);
    encryptCheck.not.toHaveBeenCalled();
    const decryptCheck = expect(decrypt);
    decryptCheck.not.toHaveBeenCalled();
    const appendDuringReplayCheck = expect(appendDuringReplay);
    appendDuringReplayCheck.not.toHaveBeenCalled();
  } finally {
    encrypt.mockRestore();
    decrypt.mockRestore();
    appendDuringReplay.mockRestore();
  }
  assert.equal(await nats.store.head(), beforeReplay);
  const afterReplay = expect(conversationList(await listed()).rows);
  afterReplay.toMatchObject([{ conversationId: 'ordinary' },
      { kind: WelcomeRow.Welcome, welcomeId, archived: false }]);
}

/** Follow an archive choice through pagination, replay and survey restart. */
async function welcomeArchiveAndList()
{
  const welcomeId = await completedWelcomeForArchive();
  const completedSurvey = await progress();
  const skip = { operation: SurveyAction.Skip, commandId: 'skip-after-completion', generation: 1,
    expectedPosition: completedSurvey.survey.position };
  assert.equal((await post(skip)).statusCode, 409);
  const cursor = await checkWelcomePages(welcomeId);
  const first = { commandId: 'archive-welcome', welcomeId, archived: true,
    expectedArchivePosition: 0 };
  const append = nats.store.append.bind(nats.store);
  /** Lose the reply after the archive choice is saved. */
  nats.store.append = async function loseArchiveReply(command)
  {
    await append(command);
    throw new Error('Reply lost');
  };
  const lost = await archiveWelcome(first);
  nats.store.append = append;
  assert.deepEqual(commandReply(lost), { status: SurveyStatus.Unconfirmed });
  const status = await app.inject({ url: '/api/personal/changes/archive-welcome', headers });
  assert.equal(status.statusCode, 200);
  const receipt = changeReceipt(status);
  assert.deepEqual(archiveReceipt(await archiveWelcome(first)), archiveReceipt(status));
  assert.equal((await archiveWelcome({ ...first, archived: false })).statusCode, 409);
  const beforeUnknown = await nats.store.head(personalStream);
  const absent = await app.inject({ url: '/api/personal/changes/missing-welcome', headers });
  assert.deepEqual(commandReply(absent), { status: SurveyStatus.Unconfirmed });
  assert.equal(await nats.store.head(personalStream), beforeUnknown);
  await runner.run(personalSettings);
  const afterArchive = expect(conversationList(await listed()).rows);
  afterArchive.toMatchObject([{ conversationId: 'ordinary' }]);
  const archivedRows = expect(conversationList(await listed(ListSection.Archived)).rows);
  archivedRows.toMatchObject([{ kind: WelcomeRow.Welcome, welcomeId, archived: true }]);
  const oldCursor = await app.inject({ url:
    `/api/conversations?limit=1&cursor=${encodeURIComponent(cursor)}`, headers });
  assert.equal(oldCursor.statusCode, 409);
  const stale = { commandId: 'stale-restore', welcomeId, archived: false,
    expectedArchivePosition: 0 };
  assert.equal((await archiveWelcome(stale)).statusCode, 409);
  const restored = await archiveWelcome({ ...stale, expectedArchivePosition: receipt.position });
  assert.equal(restored.statusCode, 200);
  await runner.run(personalSettings);
  const afterRestore = expect(conversationList(await listed()).rows);
  afterRestore.toMatchObject([{ conversationId: 'ordinary' },
      { kind: WelcomeRow.Welcome, welcomeId, archived: false }]);
  assert.equal(conversationList(await listed(ListSection.Archived)).rows.length, 0);
  const restoredWelcome = expect(await currentWelcome());
  restoredWelcome.toMatchObject({ status: WorkStatus.Completed, welcomeId, answer: 'Continue to workspace',
      assistantId: null });
  assert.equal((await archiveWelcome({ ...first, commandId: 'forged',
    welcomeId: 'foreign-welcome' })).statusCode, 404);
  await replayArchivedChoice(welcomeId);
  const later = await post({ operation: SurveyAction.Restart, commandId: 'later-survey',
    generation: 1, expectedPosition: changeReceipt(restored).position });
  assert.equal(later.statusCode, 200);
  const afterRestart = expect(conversationList(await listed()).rows);
  afterRestart.toMatchObject([{ conversationId: 'ordinary' },
      { kind: WelcomeRow.Welcome, welcomeId, archived: false }]);
  const delayedArchive = await archiveWelcome({ commandId: 'delayed-archive',
    welcomeId, archived: true,
    expectedArchivePosition: changeReceipt(restored).position });
  assert.equal(delayedArchive.statusCode, 200);
  const applying = await listed();
  assert.equal(applying.statusCode, 425);
  assert.deepEqual(commandReply(applying), { status: SurveyStatus.Applying });
  await runner.run(personalSettings);
  const afterProjection = expect(conversationList(await listed()).rows);
  afterProjection.toMatchObject([{ conversationId: 'ordinary' }]);
}

it('lists one completed welcome and saves only its own archive choice',
  welcomeArchiveAndList, slowSurveyTimeoutMs);

/** Protect archived and delayed replies when membership changes. */
async function welcomeArchiveAdmission()
{
  const welcomeId = await completedWelcomeForArchive();
  const foreignHeaders = { ...headers, cookie: `${config.cookieName}=${encodeSession(config,
    { ...session, sub: 'bob' })}` };
  const ownArchive = { commandId: 'private-archive', welcomeId, archived: true,
    expectedArchivePosition: 0 };
  const foreign = await app.inject({ method: HttpMethod.Write,
    url: '/api/onboarding/welcome/archive', headers: foreignHeaders, payload: ownArchive });
  assert.equal(foreign.statusCode, 403);
  const bodyCheck = expect(foreign.body);
  bodyCheck.not.toContain(welcomeId);
  const forged = await archiveWelcome({ ...ownArchive, welcomeId: 'forged-welcome' });
  assert.equal(forged.statusCode, 404);
  const bodyCheckAgain = expect(forged.body);
  bodyCheckAgain.not.toContain(welcomeId);

  const head = nats.store.head.bind(nats.store);
  let personalReads = 0;
  /** Remove the member while Server prepares the conversation list. */
  nats.store.head = async function removeDuringList(subject, deadline)
  {
    if (subject === personalStream) {
      personalReads += 1;
      if (personalReads === 2) {
        const removal = { ...event('archive-removal', memberStream, 'member.removed'),
          data: { memberId: 'alice', removedBy: ActorId.Owner } };
        await nats.store.append({ event: removal, expectedSequence: 1 });
      }
    }
    return head(subject, deadline);
  };
  let delayed: LightMyRequestResponse;
  try {
    delayed = await listed();
  } finally {
    nats.store.head = head;
  }
  assert.equal(delayed.statusCode, 403);
  const delayedBody = expect(delayed.body);
  delayedBody.not.toContain(welcomeId);
  delayedBody.not.toContain('Continue to workspace');
  const stale = await archiveWelcome(ownArchive);
  assert.equal(stale.statusCode, 403);
  const staleBody = expect(stale.body);
  staleBody.not.toContain(welcomeId);
  const status = await app.inject({ url: '/api/personal/changes/private-archive', headers });
  assert.equal(status.statusCode, 403);
  const statusBody = expect(status.body);
  statusBody.not.toContain(welcomeId);
}

it('keeps foreign and removed members from a welcome or delayed list reply',
  welcomeArchiveAdmission, slowSurveyTimeoutMs);

/** Check that two workers cannot confirm different versions of the same answer. */
async function completionRaces()
{
  const answer = await pendingNoAssistant();
  const reactionA = welcomeCompletionHandler(nats.store);
  const reactionB = welcomeCompletionHandler(nats.store);
  await Promise.all([reactionA.handle(answer.event, pgDb(dbs.queue)),
    reactionB.handle(answer.event, pgDb(dbs.queue))]);
  assert.equal(await nats.store.head(personalStream), answer.sequence + 1);
  const changed = structuredClone(answer.event);
  const savedData = welcomeAnswerRecordedDataSchema.parse(answer.event.data);
  changed.data = { ...savedData, stepId: Question.WeeklyHelp };
  const changedResult = expect(reactionA.handle(changed, pgDb(dbs.queue)));
  await changedResult.rejects.toThrow();
  assert.equal(await nats.store.head(personalStream), answer.sequence + 1);
}

it('two workers converge on one completion and reject a changed saved intent',
  completionRaces, slowSurveyTimeoutMs);

/** Find the first completion when its append reply is lost. */
async function completionRecoversLostAppendReply()
{
  const answer = await pendingNoAssistant();
  const append = nats.store.append.bind(nats.store);
  /** Lose the reply after a completion is saved. */
  nats.store.append = async function loseCompletionReply(command)
  {
    await append(command);
    throw new Error('Reply lost');
  };
  try {
    const completion = welcomeCompletionHandler(nats.store);
    await completion.handle(answer.event, pgDb(dbs.queue));
  } finally {
    nats.store.append = append;
  }
  const retry = welcomeCompletionHandler(nats.store);
  await retry.handle(answer.event, pgDb(dbs.queue));
  assert.equal(await nats.store.head(personalStream), answer.sequence + 1);
  const responseCheck = expect(await currentWelcome());
  responseCheck.toMatchObject({ status: WorkStatus.Completed });
}

it('recovers the original completion after an append reply is lost',
  completionRecoversLostAppendReply, slowSurveyTimeoutMs);

/** Leave a newer welcome untouched by an outdated completion. */
async function completionRefusesStaleIntent()
{
  const answer = await pendingNoAssistant();
  const savedData = welcomeAnswerRecordedDataSchema.parse(answer.event.data);
  const badScript = structuredClone(answer.event);
  badScript.data = { ...savedData, scriptVersion: 'old-script' };
  const reaction = welcomeCompletionHandler(nats.store);
  const badScriptResult = expect(reaction.handle(badScript, pgDb(dbs.queue)));
  await badScriptResult.rejects.toThrow();
  const wrongOrder = structuredClone(answer.event);
  wrongOrder.data = { ...savedData, stepId: Question.WeeklyHelp };
  const wrongOrderResult = expect(reaction.handle(wrongOrder, pgDb(dbs.queue)));
  await wrongOrderResult.rejects.toThrow();
  assert.equal(await nats.store.head(personalStream), answer.sequence);
  const restarted = await post({ operation: SurveyAction.Restart, commandId: 'invalidate-welcome',
    generation: 1, expectedPosition: answer.sequence });
  assert.equal(restarted.statusCode, 200);
  await reaction.handle(answer.event, pgDb(dbs.queue));
  assert.equal(await nats.store.head(personalStream), answer.sequence + 1);
}

it('rejects changed script and order and leaves a restarted welcome unfinished',
  completionRefusesStaleIntent, slowSurveyTimeoutMs);

/** Keep the answer pending when its member leaves. */
async function completionPausesForRemovedMember()
{
  const answer = await pendingNoAssistant();
  const removed = { ...event('remove-before-completion', memberStream, 'member.removed'),
    data: { memberId: 'alice', removedBy: ActorId.Owner } };
  await nats.store.append({ event: removed, expectedSequence: 1 });
  const reaction = welcomeCompletionHandler(nats.store);
  await reaction.handle(answer.event, pgDb(dbs.queue));
  assert.equal(await nats.store.head(personalStream), answer.sequence);
}

it('does not complete a saved welcome after membership removal',
  completionPausesForRemovedMember, slowSurveyTimeoutMs);

/** Keep a skipped member in the workspace after replay. */
async function remembersSkip()
{
  await readsEntry(SetupPage.Survey);
  assert.equal((await save(1, 0)).statusCode, 200);
  const before = await progress();
  const skip = { operation: SurveyAction.Skip, commandId: 'skip-welcome',
    generation: before.survey.generation, expectedPosition: before.survey.position };
  const wrongGeneration = { ...skip, commandId: 'wrong-skip-generation', generation: 2 };
  assert.equal((await post(wrongGeneration)).statusCode, 409);
  const saved = await post(skip);
  assert.equal(saved.statusCode, 200);
  const jsonCheck = expect(commandReply(saved));
  jsonCheck.toMatchObject({ operation: SurveyEvent.Skipped });
  const retry = await post(skip);
  assert.deepEqual(commandReply(retry), commandReply(saved));
  assert.equal((await post({ ...skip, commandId: 'stale-skip' })).statusCode, 409);
  const stored = await progress();
  const repeat = { ...skip, commandId: 'repeated-skip', expectedPosition: stored.survey.position };
  assert.equal((await post(repeat)).statusCode, 409);
  assert.equal(stored.survey.nextStep, 2);
  await restartServer();
  await readsEntry(SetupPage.Workspace);
  await runner.rebuild(personalSettings);
  const projected = await readSurvey(pgDb(dbs.queue), 'test', 'alice');
  const projectedCheck = expect(projected);
  projectedCheck.toMatchObject({ skipped: true, nextStep: 2 });
  await refusesReplayedSkip(1);
}

it('keeps the member in the workspace after a saved skip, even after replay', remembersSkip);

/** Run the sign-in callback before and after setup to verify the destination. */
async function workspaceLoginUsesSavedProgress(finish: typeof WorkStatus.Completed | typeof SurveyStatus.Skipped)
{
  const user = { ...DEFAULT_MOCK_USER, sub: 'alice', orgId: session.orgId };
  const provider = await startMockOidcProvider({ user });
  const auth = { ...config, issuerUrl: provider.url, clientId: provider.clientId,
    allowInsecureRequests: true };
  const workspacePaths = ['/workspace?tab=chat', '/workspace/', '/workspace/conversations',
    '/workspace/direct?conversation=example', '/workspace/shared', '/workspace/future-page'];
  try {
    await restartServer(auth);
    headers.cookie = `${auth.cookieName}=${encodeSession(auth, session)}`;
    const invitation = '/join/alice/invitation';
    assert.equal(await loginWithReturnPath(app, auth, invitation), invitation);
    const neighbouringPath = '/workspace-example';
    assert.equal(await loginWithReturnPath(app, auth, neighbouringPath), neighbouringPath);
    await checksWorkspaceReturnPaths(auth, workspacePaths, '/welcome/survey');
    assert.equal((await save(1, 0)).statusCode, 200);
    await checksWorkspaceReturnPaths(auth, workspacePaths, '/welcome/survey');
    if (finish === SurveyStatus.Skipped) {
      const before = await progress();
      const skip = { operation: SurveyAction.Skip, commandId: 'skip-before-login',
        generation: 1, expectedPosition: before.survey.position };
      assert.equal((await post(skip)).statusCode, 200);
    } else {
      await completedWelcomeForArchive(2);
    }
    await checksWorkspaceReturnPaths(auth, workspacePaths);
  } finally {
    await provider.close();
  }
}

it.each([SurveyStatus.Skipped, WorkStatus.Completed] as const)(
  'checks onboarding after a workspace login and returns there once setup is %s',
  workspaceLoginUsesSavedProgress, slowSurveyTimeoutMs);

/** Check that entry uses the signed-in member and refuses other organisations. */
async function entryChecksSessionAndMembership()
{
  const route = '/api/onboarding/entry';
  const joined = event('bob-joined', 'member-bob', SharedEvent.MemberJoined);
  const auth = memberAuthorisation(binding);
  await nats.seed([joined]);
  await auth.handler.handle(joined, pgDb(dbs.queue));
  const skip = { operation: SurveyAction.Skip, commandId: 'alice-skips',
    generation: 1, expectedPosition: 0 };
  assert.equal((await post(skip)).statusCode, 200);
  const bobHeaders = memberHeaders('bob');
  const bob = await app.inject({ url: route + '?memberId=alice', headers: bobHeaders });
  assert.equal(bob.statusCode, 200);
  assert.deepEqual(entryReply(bob), { next: SetupPage.Survey });
  await readsEntry(SetupPage.Workspace);
  assert.equal((await app.inject({ url: route })).statusCode, 401);
  const wrongOrg = memberHeaders('bob', 'another-organisation');
  assert.equal((await app.inject({ url: route, headers: wrongOrg })).statusCode, 403);
  await restartServer(config, 'another-silo');
  const lookupsBeforeRefusal = identityLookups;
  assert.equal((await app.inject({ url: route, headers: bobHeaders })).statusCode, 403);
  assert.equal(identityLookups, lookupsBeforeRefusal);
  await restartServer();
  const removed = event('bob-removed', 'member-bob', 'member.removed');
  await nats.seed([removed]);
  assert.equal((await app.inject({ url: route, headers: bobHeaders })).statusCode, 403);
  await readsEntry(SetupPage.Workspace);
}

it('checks the entry session, organisation, silo and active member before reading their own progress',
  entryChecksSessionAndMembership);

/** Compare both survey readers when a replayed skip has the wrong generation. */
async function refusesReplayedSkip(generation: number)
{
  const fixture = event('replayed-invalid-skip', personalStream, SurveyEvent.Skipped);
  const principal = { kind: MessageField.Human, id: 'alice' };
  const data = { ...fixture.data, memberId: 'alice', generation };
  const invalid = { ...fixture, source: 'opencrane-server', principal, data };
  const position = await nats.store.head(personalStream);
  const invalidSkip = expect(personalSettings.apply(pgDb(dbs.queue), invalid, position + 1));
  await invalidSkip.rejects.toThrow('Invalid survey skip');
  await nats.seed([invalid]);
  const entry = await app.inject({ url: '/api/onboarding/entry', headers });
  assert.equal(entry.statusCode, 503);
}

/** Exercise a skipped generation outside the active survey. */
async function refusesReplayedSkipGeneration()
{
  await refusesReplayedSkip(2);
}

it('refuses a skip of the wrong generation in both survey readers', refusesReplayedSkipGeneration);
