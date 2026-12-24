/** @file Compare workspace files before and after a turn and read accepted artifacts. */

import { record } from '../codex/http.ts';
import { workspaceProcess } from './files.ts';

/** Capture a bounded set of file identities and signatures before execution. */
export async function artifactSnapshot() {
  const args = ['/opt/python/bin/python', '/app/src/files/artifacts.py', '/workspace', '--snapshot'];
  const result = await workspaceProcess(args, Buffer.alloc(0));
  if (result.exitCode !== 0) throw new Error('Artifact snapshot unavailable');
  const value = record(JSON.parse(result.output.toString()) as unknown);
  const snapshot: Record<string, string> = {};
  const entries = Object.entries(value);
  if (entries.length > 128) throw new Error('Invalid artifact snapshot');
  for (const [id, signature] of entries) {
    if (!/^[a-f0-9]{64}$/u.test(id) || typeof signature !== 'string'
  || !/^[a-f0-9]{64}$/u.test(signature)) throw new Error('Invalid artifact snapshot');
    snapshot[id] = signature;
  }
  return snapshot;
}

/** Check which files changed since the supplied snapshot. */
export async function artifactList(before: Record<string, string>) {
  const args = ['/opt/python/bin/python', '/app/src/files/artifacts.py', '/workspace'];
  const input = Buffer.from(`${JSON.stringify(before)}\n`);
  const result = await workspaceProcess(args, input);
  if (result.exitCode !== 0) throw new Error('Artifact list unavailable');
  return parseArtifacts(JSON.parse(result.output.toString()) as unknown);
}

/** Read one portion of a workspace file after validating its identity and offset. */
export async function readArtifact(id: string, offset: number) {
  if (!/^[a-f0-9]{64}$/u.test(id) || !Number.isSafeInteger(offset) || offset < 0
    || offset >= 20 * 1024 * 1024) throw new Error('Artifact read refused');
  const args = ['/opt/python/bin/python', '/app/src/files/artifacts.py', '/workspace', id, String(offset)];
  const result = await workspaceProcess(args, Buffer.alloc(0));
  if (result.exitCode !== 0) throw new Error('Artifact read unavailable');
  return result.output;
}

/** A file ready to transfer or a record explaining why it was refused. */
export type Artifact = {
  /** Identity of the refused workspace file. */
  id: string;
  /** Reason the workspace scanner excluded this file. */
  reason: string
} | {
  /** Identity used for subsequent reads. */
  id: string;
  /** File name to offer in the conversation. */
  name: string;
  /** Length of the file in bytes. */
  size: number;
  /** Digest used to check the transferred contents. */
  sha256: string
};

/** Require a bounded list of scanner results. */
export function parseArtifacts(value: unknown): Artifact[] {
  if (!Array.isArray(value) || value.length > 17) throw new Error('Invalid artifacts');
  return value.map(parseArtifact);
}

/** Check one file descriptor or refusal before it leaves the workspace. */
function parseArtifact(value: unknown): Artifact {
  const file = record(value);
  const id = file['id'];
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/u.test(id)) throw new Error('Invalid artifact');
  const reason = file['reason'];
  if (typeof reason === 'string' && /^[a-z_]{1,40}$/u.test(reason)) return { id, reason };
  const name = file['name'];
  const size = file['size'];
  const sha256 = file['sha256'];
  if (typeof name !== 'string' || typeof size !== 'number' || typeof sha256 !== 'string') {
    throw new Error('Invalid artifact');
  }
  return { id, name, size, sha256 };
}
