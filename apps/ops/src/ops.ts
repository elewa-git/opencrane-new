/** @file Select the requested operator action before the upgrade opens any connections. */
import { OperatorCommand } from './dispatcher/upgrade-options.ts';
import { jobsCommand } from './dispatcher/jobs.ts';

const command = process.argv[2];
if (command === OperatorCommand.Jobs) {
  await jobsCommand(process.argv.slice(3));
} else if (command === OperatorCommand.UpgradeHandlers) {
  await import('./dispatcher/upgrade-handlers.ts');
} else {
  throw new Error('Usage: npm run ops -- upgrade-handlers [options] | jobs [--cancel <id>]');
}
