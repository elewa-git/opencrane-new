/** @file Run one CI test group and warm the web build cache for browser and image fixtures. */

import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { testArguments } from './fixture-tests.mjs';

/**
 * Stream npm output to the job log and return a failing status if npm was interrupted.
 * Let a launch error stop the job before it can start the next step.
 */
function runNpm(argumentsList) {
  const executionOptions = { stdio: 'inherit' };
  const result = spawnSync('npm', argumentsList, executionOptions);
  if (result.error) {
    throw result.error;
  }
  return result.status ?? 1;
}

const group = process.argv[2];
const argumentsList = testArguments(group);
const directoryOptions = { recursive: true };
mkdirSync('.tools/ci', directoryOptions);
if (group === 'fixtures-image' || group === 'fixtures-browser') {
  // Warm Angular's compiler cache before tests start their own short-lived servers.
  const buildArguments = ['run', 'build', '-w', 'apps/web', '--', '--configuration=development'];
  const buildStatus = runNpm(buildArguments);
  if (buildStatus !== 0) {
    process.exit(buildStatus);
  }
}
const npmArguments = ['test', '--', ...argumentsList];
process.exit(runNpm(npmArguments));
