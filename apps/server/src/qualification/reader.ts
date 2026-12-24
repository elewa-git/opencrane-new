/** @file Supply the local container check used before Server releases private Memory. */

import type { z } from 'zod';

import { readDeploymentQualification as verifyDeployment }
  from '@opencrane/isolation/protection/deployment';

import { runInContainer } from './container-process.ts';

/** Return only the fields that pass the schema chosen by Isolation. */
export async function runProbe<Reply>(
  containerId: string,
  args: string[],
  validator: z.ZodType<Reply>,
): Promise<Reply>
{
  return validator.parse(await runInContainer(containerId, args));
}

/** Recheck the installed result for this silo before admitting a private request. */
export function readDeploymentQualification(silo: string)
{
  return verifyDeployment(silo, runProbe);
}
