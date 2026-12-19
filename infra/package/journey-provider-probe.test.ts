import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { qualificationRequestCountScript, wrongKeyStatusScript } from './provider-probe.ts';

const execute = promisify(execFile);

async function readsNativeFetchStatus(): Promise<void> {
  const nativeReply = `
async function refuseCredential() {
  return new Response('{"error":"invalid_key"}', { status: 401 });
}
globalThis.fetch = refuseCredential;`;
  const script = nativeReply + '\n' + wrongKeyStatusScript;
  const pending = execute(process.execPath, ['--input-type=module', '-e', script]);
  const credential = 'fixture-wrong-credential';
  const standardInput = pending.child.stdin;
  assert(standardInput, 'The probe needs private stdin');
  standardInput.end(JSON.stringify(credential));
  const result = await pending;
  assert.deepEqual(JSON.parse(result.stdout), { status: 401 });
  assert.equal(result.stdout.includes(credential), false);
  assert.equal(result.stderr.includes(credential), false);
}

test('the private wrong-key probe reads HTTP 401 from a native Fetch response',
  readsNativeFetchStatus);

function countReply(status: number, body: string) {
  const script = `
globalThis.fetch = async function qualificationCount(url) {
  if (url !== 'http://model-qualification:43003/journey-counts') throw new Error('Wrong counter');
  return new Response(${JSON.stringify(body)}, { status: ${status} });
};
` + qualificationRequestCountScript;
  return execute(process.execPath, ['--input-type=module', '-e', script]);
}

async function readsOnlyQualificationCount() {
  const result = await countReply(200, '{"modelRequests":5,"other":"private-fixture-value"}');
  assert.equal(result.stdout, '5\n');
  await assert.rejects(countReply(503, '{"modelRequests":5}'), /request count unavailable/u);
  await assert.rejects(countReply(200, '{"modelRequests":0.5}'),
    /Invalid qualification request count/u);
  await assert.rejects(countReply(200, '{"modelRequests":-1}'),
    /Invalid qualification request count/u);
}
test('the packaged qualification probe returns only a valid stand-in request count',
  readsOnlyQualificationCount);

const modelsFixture = `#!/bin/sh
[ "$1" = --context=fixture ] && [ "$2" = -n ] && [ "$3" = fixture ] || exit 97
if [ "$4" = get ] && [ "$5" = pods ]; then
  printf '%s' 'discovery failed' >"$PROVIDER_JOURNEY_FIXTURE/pod-check"
  cat "$PROVIDER_JOURNEY_FIXTURE/model-qualification-key" >&2
  exit 1
fi
if [ "$4" = exec ] && [ "$5" = -i ] && [ "$6" = deployment/server ] && [ "$8" = server ]; then
  cat > /dev/null
  echo 0
  exit 0
fi
[ "$4" = exec ] && [ "$5" = deployment/server ] && [ "$6" = -c ] || exit 98
[ "$7" = models ] && [ "$8" = -- ] && [ "$9" = node ] || exit 99
shift 8
exec "$@" 2>"$PROVIDER_JOURNEY_FIXTURE/models.stderr"
`;

const marker = 'synthetic-qualification-credential';

async function checkDriverFailure(fixture: string, qualification: boolean, check: string,
  budget: boolean) {
  const env = { DEV_STACK_ID: '1', PROVIDER_JOURNEY_FIXTURE: fixture,
    PATH: `${fixture}:${process.env['PATH']}`, PACKAGE_PROVIDER_MODE: '1',
    PACKAGE_PROVIDER_QUALIFICATION: qualification ? '1' : '0',
    MODEL_UPSTREAM: 'model-qualification:43003' };
  await writeFile(join(fixture, 'kubectl'), modelsFixture, { mode: 0o700 });
  const preload = join(import.meta.dirname, 'provider-journey-refusal.fixture.mjs');
  const driver = join(import.meta.dirname, 'provider-journey.test.mjs');
  const args = ['--experimental-strip-types', '--import', preload, driver];
  if (budget) args.push('--budget');
  function refused(error: unknown) {
    assert(error instanceof Error);
    assert(!error.message.includes(marker));
    return error.message.includes('FAIL packaged provider journey during ' + check);
  }
  await assert.rejects(execute(process.execPath, args, { env }), refused);
  const output = budget ? 'package-budget-journey' : 'package-provider-journey';
  const saved = await readFile(join(fixture, output, 'result.json'), 'utf8');
  assert(!saved.includes(marker));
  const result = JSON.parse(saved) as { status: string; outcomes: { check: string }[] };
  assert.equal(result.status, 'FAIL');
  assert.equal(result.outcomes.length, 1);
  assert.equal(result.outcomes[0]?.check, check);
}

async function refusesBeforeProviderSetup(budget: boolean): Promise<void> {
  // Keep even a failed run inside the fixture, where Git can still identify the source.
  const fixture = await mkdtemp(join(import.meta.dirname, '.provider-journey-refusal-'));
  try {
    await checkDriverFailure(fixture, false, 'verify qualification', budget);
    const modelsError = await readFile(join(fixture, 'models.stderr'), 'utf8');
    assert.match(modelsError, /The running package has qualification disabled/u);
    const setupMarker = readFile(join(fixture, 'model-qualification-wrong-key'), 'utf8');
    await assert.rejects(setupMarker, { code: 'ENOENT' });
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
}

async function refuseBudgetJourney(): Promise<void> {
  await refusesBeforeProviderSetup(true);
}

async function refuseFirstReplyJourney(): Promise<void> {
  await refusesBeforeProviderSetup(false);
}

test('the budget journey checks the stand-in before provider setup', refuseBudgetJourney);
test('the first reply journey checks the stand-in before provider setup', refuseFirstReplyJourney);

async function requiresLogsBeforeLogin(): Promise<void> {
  const fixture = await mkdtemp(join(import.meta.dirname, '.provider-journey-logs-'));
  try {
    const passwordFile = join(fixture, 'test-password');
    await writeFile(passwordFile, 'synthetic-test-password', { mode: 0o600 });
    const user = { passwordFile };
    const users = { owner: user, member: user, 'without-assistant': user };
    await writeFile(join(fixture, 'zitadel.json'), JSON.stringify({ users }));
    await writeFile(join(fixture, 'model-qualification-key'), marker, { mode: 0o600 });
    await checkDriverFailure(fixture, true, 'check previous container logs', true);
    assert.equal(await readFile(join(fixture, 'pod-check'), 'utf8'), 'discovery failed');
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
}

test('missing pod evidence stops the packaged driver before browser sign-in', requiresLogsBeforeLogin);
