/** @file Let Server check the current Pod and deliver a short-lived credential via Kubernetes. */
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

import { SandboxClient as Sandbox } from '@opencrane/isolation/workloads/kubernetes';

const execute = promisify(execFile);

/** Keep command lifetimes in Server while Isolation owns the Pod and credential checks. */
export class SandboxClient extends Sandbox
{
  /** Read one bounded response from the configured computer namespace. */
  protected override query(...request: Parameters<Sandbox['query']>)
  {
    return execute('kubectl', ...request);
  }

  /** Keep the request out of the command arguments by opening a pipe for standard input. */
  protected override openInput(...request: Parameters<Sandbox['openInput']>)
  {
    return spawn('kubectl', ...request);
  }
}
