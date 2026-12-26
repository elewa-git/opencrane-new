/** @file Keep the time spent loading the document parser separate from inspection time. */

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as threads from 'node:worker_threads';

import { afterEach, beforeEach, it, vi } from 'vitest';

/** Keep the wire value independent of the parser so a renamed refusal breaks the test. */
const ExpectedRefusal = { InvalidFile: 'invalid_file' } as const;

type WorkerEvents = { message: [string | Error]; error: [Error]; exit: [number] };

class TestWorker extends EventEmitter<WorkerEvents>
{
  static current: TestWorker;
  readonly file: URL;
  readonly options: threads.WorkerOptions;
  readonly stopped = Promise.withResolvers<number>();
  terminations = 0;

  constructor(file: URL, options: threads.WorkerOptions)
  {
    super();
    this.file = file;
    this.options = options;
    TestWorker.current = this;
  }

  terminate()
  {
    this.terminations++;
    return this.stopped.promise;
  }
}

function workerModule()
{
  return { ...threads, Worker: TestWorker };
}

vi.doMock('node:worker_threads', workerModule);
const { inspectFile } = await import('../../src/files/inspection/inspect-file.ts');

function startClock()
{
  vi.useFakeTimers();
}

function restoreClock()
{
  vi.useRealTimers();
}

beforeEach(startClock);
afterEach(restoreClock);

async function stopsDuringStartup()
{
  const bytes = Buffer.from('Meeting at ten.');
  const inspection = inspectFile('notes.txt', bytes);
  const current = TestWorker.current;
  const expected = {
    workerData: { name: 'notes.txt', bytes },
    execArgv: ['--experimental-strip-types'],
    resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
  };
  assert.deepEqual(current.options, expected);
  vi.advanceTimersByTime(4999);
  assert.equal(current.terminations, 0);
  vi.advanceTimersByTime(1);
  assert.equal(current.terminations, 1);
  current.stopped.resolve(1);
  await assert.rejects(inspection, { message: 'File inspection timed out or exceeded limits' });
}

it('stops a worker that has not loaded the parser after five seconds', stopsDuringStartup);

async function startsInspectionClockWhenReady()
{
  const inspection = inspectFile('notes.txt', Buffer.from('hello'));
  const current = TestWorker.current;
  vi.advanceTimersByTime(4900);
  current.emit('message', 'ready');
  vi.advanceTimersByTime(1499);
  assert.equal(current.terminations, 0);
  vi.advanceTimersByTime(1);
  assert.equal(current.terminations, 1);
  current.emit('message', 'text/plain');
  current.stopped.resolve(1);
  await assert.rejects(inspection, { message: 'File inspection timed out or exceeded limits' });
}

it('allows 1.5 seconds after readiness and rejects a late result', startsInspectionClockWhenReady);

async function waitsForShutdown()
{
  const inspection = inspectFile('notes.txt', Buffer.from('hello'));
  const current = TestWorker.current;
  current.emit('message', 'ready');
  current.emit('message', 'text/plain');
  current.emit('exit', 1);
  current.emit('error', new Error('late error'));
  assert.equal(current.terminations, 1);
  const pending = 'waiting for worker';
  await Promise.resolve();
  const marker = Promise.resolve(pending);
  const result = await Promise.race([inspection, marker]);
  assert.equal(result, pending);
  current.stopped.resolve(0);
  assert.equal(await inspection, 'text/plain');
  assert.equal(vi.getTimerCount(), 0);
}

it('waits for termination and keeps the first result', waitsForShutdown);

async function hidesPrivateErrors()
{
  const inspection = inspectFile('notes.txt', Buffer.from('hello'));
  const current = TestWorker.current;
  current.emit('message', 'ready');
  current.emit('message', new Error('private filename and parser details'));
  current.stopped.resolve(1);
  const refusal = { message: 'File inspection failed', reason: ExpectedRefusal.InvalidFile };
  await assert.rejects(inspection, refusal);
}

it('keeps parser details out of the refusal', hidesPrivateErrors);

async function lateReadiness()
{
  const inspection = inspectFile('notes.txt', Buffer.from('hello'));
  const current = TestWorker.current;
  vi.advanceTimersByTime(5000);
  current.emit('message', 'ready');
  current.stopped.resolve(0);
  await assert.rejects(inspection, { message: 'File inspection timed out or exceeded limits' });
  assert.equal(vi.getTimerCount(), 0);
  assert.equal(current.terminations, 1);
}

it('a late ready message cannot leave a second deadline after shutdown', lateReadiness);

async function failedTermination()
{
  const inspection = inspectFile('notes.txt', Buffer.from('hello'));
  const current = TestWorker.current;
  current.emit('message', 'text/plain');
  const cause = new Error('shutdown interrupted');
  current.stopped.reject(cause);
  await assert.rejects(inspection, { message: 'File inspection failed', cause });
  assert.equal(vi.getTimerCount(), 0);
}

it('keeps the cause of a failed shutdown without accepting the file', failedTermination);
