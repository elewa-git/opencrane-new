import assert from 'node:assert/strict';
import { ChildProcess } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { test, type TestContext } from 'node:test';
import { monitorJourneyProgress } from './journey-progress.ts';

const minute = 60_000;
const stallLimit = 20 * minute;

function processFixture(context: TestContext) {
  const child = new ChildProcess();
  const stdout = new PassThrough();
  child.stdout = stdout;
  function kill() {
    return true;
  }
  const killed = context.mock.method(child, 'kill', kill);
  const dispose = monitorJourneyProgress(child, stallLimit);
  return { child, stdout, killed, dispose };
}

function acceptsCompletedChecks(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const fixture = processFixture(context);
  try {
    context.mock.timers.tick(19 * minute);
    fixture.stdout.write('PASS browser checks at both widths\n');
    context.mock.timers.tick(2 * minute);
    assert.equal(fixture.killed.mock.callCount(), 0,
      'Completed browser checks must leave time for sign-out and replay');
  } finally {
    fixture.dispose();
  }
}
void test('keeps a progressing journey alive beyond the whole-run limit', acceptsCompletedChecks);

function refusesSilentStall(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const fixture = processFixture(context);
  context.mock.timers.tick(stallLimit);
  assert.equal(fixture.killed.mock.callCount(), 1);
  fixture.dispose();
}
void test('keeps the twenty-minute limit for a stalled journey', refusesSilentStall);

function ignoresNoise(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const fixture = processFixture(context);
  context.mock.timers.tick(19 * minute);
  fixture.stdout.write('Waiting for a missing check\n');
  context.mock.timers.tick(minute);
  assert.equal(fixture.killed.mock.callCount(), 1);
  fixture.dispose();
}
void test('does not treat ordinary output as a completed check', ignoresNoise);

function clearsAfterExit(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const fixture = processFixture(context);
  fixture.child.emit('close', 0);
  context.mock.timers.tick(stallLimit);
  assert.equal(fixture.killed.mock.callCount(), 0);
}
void test('removes its timer when the child exits', clearsAfterExit);
