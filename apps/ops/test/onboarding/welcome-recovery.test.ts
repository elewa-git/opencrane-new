import assert from 'node:assert/strict';

import { afterEach, beforeEach, it, vi } from 'vitest';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { parseEventByType } from '@opencrane/events/parse';
import { event, natsFixture } from '@opencrane/event-store/testing';
import {
  welcomeCompletionHandler,
} from '@opencrane/agents-personal-onboarding-completion/welcome-completion';
import { HandlerRuntime } from '@opencrane/handlers/queue';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { createLogger } from '@opencrane/observability';
import { database } from '../../../../libs/projections/main/test/database.ts';
import { until } from '@opencrane/handlers/testing';
import {
  recoverWelcomeCompletion,
} from '@opencrane/agents-personal-onboarding-completion/welcome-recovery';
import { reactionWorker } from '../workers/reaction-worker.ts';

// Keep these examples independent of the production queue, script and status names.
const personalStream = 'personal-alice';
const completionEvent = 'onboarding.completed';
const queueName = 'complete-welcome';
const jobRetry = 'retry';
const welcomeScript = 'welcome-v1';
const serverSource = 'opencrane-server';
const human = 'human';
const member = { kind: human, id: 'alice' } as const;
const noAssignment = 'not_requested';
const withoutAssistant = 'no_assistant';
const acknowledgement = 'continue_to_workspace';
const recoveryTimeoutMs = 60_000;
const expectedFailure = /Welcome recovery job differs from saved answer/u;

let nats: Awaited<ReturnType<typeof natsFixture>>;
let storage: Awaited<ReturnType<typeof database>>;
const logger = createLogger('welcome-recovery-test', { level: 'silent' });

async function save(event: EventEnvelope, expectedSequence: number)
{
  const command = { event, expectedSequence };
  const result = await nats.store.append(command);
  assert.equal(result.status, 'appended');
}

async function setup()
{
  nats = await natsFixture();
  storage = await database('pg');
  const joined = event('joined');
  const started = { ...event('welcome-start', personalStream, 'onboarding.welcome_started'),
    source: serverSource, principal: member,
    data: { schemaVersion: 1, memberId: member.id, generation: 1,
      welcomeId: 'welcome-one', scriptVersion: welcomeScript, variant: withoutAssistant,
      assignmentStatus: noAssignment, revision: null, revisionId: null,
      assistantId: null } };
  const answerExample = event('welcome-answer', personalStream,
    'onboarding.welcome_answer_recorded');
  const answer = { ...answerExample, source: serverSource,
    principal: member,
    data: { ...answerExample.data, schemaVersion: 1, memberId: member.id, generation: 1,
      welcomeId: 'welcome-one', scriptVersion: welcomeScript,
      stepId: acknowledgement, stepNumber: 1 } };
  await save(joined, 0);
  await save(started, 0);
  const personalPosition = await nats.store.head(personalStream);
  await save(answer, personalPosition);
}

beforeEach(setup);

async function cleanup()
{
  vi.restoreAllMocks();
  await storage?.close();
  await nats?.close();
}

afterEach(cleanup);

function runtime(retryLimit = 2)
{
  const handler = welcomeCompletionHandler(nats.store);
  return new HandlerRuntime({ db: storage.db, logger, silo: 'test',
    handlers: [handler], retryLimit, retryDelay: 1 });
}

async function completionCount()
{
  let count = 0;
  for await (const row of nats.store.readStream(personalStream)) {
    if (row.event.type === completionEvent)
      count++;
  }
  return count;
}

async function exhaustedAnswer()
{
  const first = runtime();
  await first.start();
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream(personalStream))
    rows.push(row);
  const savedAnswer = rows.at(-1)!.event;
  const handler = first.options.handlers[0]!;
  async function enqueue(transaction: Parameters<typeof handler.handle>[1])
  {
    await first.enqueue(handler, savedAnswer, transaction);
  }
  await storage.db.transaction(enqueue);
  const originalAppend = nats.store.append.bind(nats.store);
  async function unavailableAppend(command: Parameters<typeof nats.store.append>[0])
  {
    const saved = parseEventByType(command.event);
    if (saved.success && saved.event.type === completionEvent) {
      throw new Error('event store unavailable');
    }
    return originalAppend(command);
  }
  const outage = vi.spyOn(nats.store, 'append');
  outage.mockImplementation(unavailableAppend);
  await first.work(1);
  async function exhausted()
  {
    return (await first.deadLetters(queueName)).length === 1;
  }
  await until(exhausted);
  const failed = (await first.deadLetters(queueName))[0]!;
  assert.equal(outage.mock.calls.length, 3);
  assert.equal(await completionCount(), 0);
  await first.stop();
  outage.mockRestore();

  const restarted = runtime();
  await restarted.start();
  try {
    assert.equal(await recoverWelcomeCompletion(restarted, nats.reader), 1);
    const jobs = await storage.db.query<{ id: string; state: string }>(
      "SELECT id, state FROM pgboss.job WHERE name='complete-welcome'");
    assert.deepEqual(jobs.rows, [{ id: failed.id, state: jobRetry }]);
    await restarted.work(1);
    async function completed()
    {
      return (await completionCount()) === 1;
    }
    await until(completed);
    assert.equal(await recoverWelcomeCompletion(restarted, nats.reader), 0);
    assert.equal(await completionCount(), 1);
  } finally {
    await restarted.stop();
  }
}

it('retries an exhausted welcome answer from events after a real runtime restart',
  exhaustedAnswer, recoveryTimeoutMs);

async function missingJob()
{
  const first = runtime();
  await first.start();
  await first.stop();
  const restarted = runtime();
  await restarted.start();
  try {
    assert.equal(await recoverWelcomeCompletion(restarted, nats.reader), 1);
    assert.equal(await recoverWelcomeCompletion(restarted, nats.reader), 0);
    await restarted.work(1);
    async function completed()
    {
      return (await completionCount()) === 1;
    }
    await until(completed);
    assert.equal(await recoverWelcomeCompletion(restarted, nats.reader), 0);
  } finally {
    await restarted.stop();
  }
}

it('restores a missing answer job from saved events without duplicate completion',
  missingJob, recoveryTimeoutMs);

async function changedJob()
{
  const worker = runtime();
  await worker.start();
  try {
    assert.equal(await recoverWelcomeCompletion(worker, nats.reader), 1);
    const changed = await storage.db.query(
      `UPDATE pgboss.job SET data = data || '{"extra": true}'::jsonb
         WHERE name = 'complete-welcome' RETURNING id`,
    );
    assert.equal(changed.rows.length, 1);
    const recovery = recoverWelcomeCompletion(worker, nats.reader);
    await assert.rejects(recovery, expectedFailure);
    assert.equal(await completionCount(), 0);
  } finally {
    await worker.stop();
  }
}

it('refuses a queued welcome job with extra fields even if the answer id matches',
  changedJob);

async function workerStartupRecovery()
{
  const setup = await reactionWorker(true);
  const savedEvents: EventEnvelope[] = [event('joined')];
  for await (const row of nats.store.readStream(personalStream)) {
    savedEvents.push(row.event);
  }
  await setup.nats.seed(savedEvents);
  await setup.start();
  async function queuedAnswer()
  {
    const jobs = await setup.storage.queue.query<{ id: string }>(
      "SELECT id FROM pgboss.job WHERE name='complete-welcome'",
    );
    return jobs.rows.length === 1;
  }
  await until(queuedAnswer);
  const queued = await setup.storage.queue.query<{ id: string }>(
    "SELECT id FROM pgboss.job WHERE name='complete-welcome'",
  );
  const jobId = queued.rows[0]!.id;
  await setup.storage.queue.query(
    "UPDATE pgboss.job SET state='failed', retry_count=5 WHERE id=$1", [jobId]);
  await setup.stop();

  await setup.start();
  const recovered = await setup.storage.queue.query<{ id: string; state: string }>(
    "SELECT id, state FROM pgboss.job WHERE name='complete-welcome'",
  );
  assert.deepEqual(recovered.rows, [{ id: jobId, state: jobRetry }]);
  await setup.stop();
}

it('retries a failed welcome job when the real dispatcher worker restarts',
  workerStartupRecovery, recoveryTimeoutMs);
