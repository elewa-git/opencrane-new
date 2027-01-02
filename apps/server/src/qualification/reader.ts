/** @file Supply the local container check used before Server releases private Memory. */

import { execFileSync } from 'node:child_process';

import type { z } from 'zod';

import { readDeploymentQualification as verifyDeployment }
  from '@opencrane/isolation-qualification/deployment';

import { runInContainer } from './container-process.ts';

const inspectionOptions = {
  encoding: 'utf8',
  input: '',
  timeout: 120_000,
  killSignal: 'SIGKILL',
  maxBuffer: 65_536,
  stdio: 'pipe',
} as const;

/** Retain both output streams locally. Return only the fields the supplied validator accepts. */
function inspect<Reply>(args: string[], validator: z.ZodType<Reply>): Reply
{
  const command = ['--host', 'unix:///var/run/docker.sock', ...args];
  const output = execFileSync('/usr/bin/docker', command, inspectionOptions);
  return validator.parse(JSON.parse(output));
}

/** Inspect only the container selected by the protected deployment configuration. */
function inspectContainer<Reply>(containerId: string, validator: z.ZodType<Reply>): Reply
{
  return inspect(['inspect', '--type', 'container', containerId], validator);
}

/** Read the image identity and revision using the container's image digest. */
function inspectImage<Reply>(imageId: string, validator: z.ZodType<Reply>): Reply
{
  return inspect(['image', 'inspect', imageId], validator);
}

/** Identify the local Docker host without returning the rest of the engine settings. */
function inspectHost<Reply>(validator: z.ZodType<Reply>): Reply
{
  return inspect(['info', '--format', '{{json .ID}}'], validator);
}

/** Return only the fields that pass the schema chosen by Isolation. */
function runProbe<Reply>(
  containerId: string,
  args: string[],
  validator: z.ZodType<Reply>,
): Promise<Reply>
{
  return runInContainer(containerId, args, '', validator);
}

/** Use the same local installation checks at collection time and before admitting private work. */
export const deploymentReader = {
  /** Read the configured container without executing a command in it. */
  container: inspectContainer,
  /** Read the revision label from the installed image. */
  image: inspectImage,
  /** Identify the host that owns this installation. */
  host: inspectHost,
  /** Ask the running service for the identity of its event stream. */
  probe: runProbe,
};

/** Recheck the installed result for this silo before admitting a private request. */
export function readDeploymentQualification(silo: string)
{
  return verifyDeployment(silo, deploymentReader);
}
