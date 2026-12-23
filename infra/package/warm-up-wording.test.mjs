import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

function readRepositoryText(path) {
  const file = new URL(`../../${path}`, import.meta.url);
  return readFileSync(file, 'utf8');
}

function acceptedJourneyDecision() {
  const receipt = readRepositoryText('docs/process/work-perf-1193-s2/journey.md');
  assert.match(receipt, /Journey on a fresh dev stack: PASS/);
  assert.match(receipt, /desktop PASS at 6\.9 seconds and load 4\.27/);
  assert.match(receipt, /mobile PASS against the 20-second target at 17\.2 seconds/);
  assert.match(receipt, /accepted despite load 6\.83/);
  assert.match(receipt, /in-place update timing is NOT RUN here/);
  assert.match(receipt, /measured at the next operator pilot update/);
  assert.match(receipt, /requirePilotOperator/);
}

function plainWarmUpExplanations() {
  const checkpoints = readRepositoryText('infra/package/scheduled-backup-checkpoints.ts');
  const warmUp = readRepositoryText('infra/dev-stack/package-warm-up.ts');
  const readme = readRepositoryText('infra/package/README.md');
  assert.match(checkpoints,
    /Close both database connections before checking other open connections/);
  assert.match(warmUp, /Load sign-in discovery after the backup restarts the server/);
  assert.match(readme, /tables filled from events to catch up/);
  assert.match(readme, /opens sign-in once/);
  assert.doesNotMatch(readme, /warms sign-in/);
}

test('the journey receipt records the accepted timings and the pending operator update',
  acceptedJourneyDecision);
test('the warm-up explanations name the connections, sign-in request and event tables',
  plainWarmUpExplanations);
