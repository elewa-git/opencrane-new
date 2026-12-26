/** @file Ask Kubernetes to inspect or stop a personal tool workload for the Ops worker. */
import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';

import { mcpCommandFailure } from '@opencrane/isolation/workloads/mcp-kubernetes';

const execFile = promisify(execFileCallback);
const commandLimits = { timeout: 10_000, maxBuffer: 2_000_000 };

/** Bound Kubernetes requests and withhold raw command errors from MCP callers. */
export async function kubectl(args: string[], input?: string): Promise<string>
{
  try {
    const pending = execFile('kubectl', args, commandLimits);
    pending.child.stdin?.end(input);
    const result = await pending;
    return result.stdout.trim();
  } catch {
    throw new Error(mcpCommandFailure);
  }
}
