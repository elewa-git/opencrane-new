/** @file Start the local tools that check a registered image for the Ops dispatcher. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { ImageToolOptions } from '@opencrane/tools-images-contracts/scan';
import type { Attempt, Configuration } from '@opencrane/tools-images-contracts/settings/types';
import { independentChecks as checkInputs } from '@opencrane/tools-images-inputs/checks';

const execute = promisify(execFile);

/** Start an offline tool without opening a shell and reject any failed invocation. */
function runTool(binary: string, args: string[], options: ImageToolOptions)
{
  return execute(binary, args, options);
}

/** Run the checks with their own verified files, arguments, environment and deadlines. */
export function independentChecks(config: Configuration, attempt: Attempt, repository: string)
{
  return checkInputs(config, attempt, repository, runTool);
}
