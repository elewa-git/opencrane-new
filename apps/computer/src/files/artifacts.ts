/** @file Compare workspace files before and after a turn and read accepted artifacts. */

import { messageJsonSchema } from '@opencrane/protocol-json';
import { jsonObject } from '../json/message.ts';
import type { JsonValue } from '../json/message.types.ts';
import { MAX_UPLOAD_BYTES } from './file-rules.ts';
import { workspaceProcess } from './files.ts';
import type { Artifact } from './metadata/files.types.ts';

const scannerPath = '/app/src/files/artifacts.py';
const maxSnapshotEntries = 128;
// The scanner may add one refusal after the sixteen publishable files.
const maxScannerEntries = 17;
const digestPattern = /^[a-f0-9]{64}$/u;

/** Capture a bounded set of file identities and signatures before execution. */
export async function artifactSnapshot()
{
  const args = ['/opt/python/bin/python', scannerPath, '/workspace', '--snapshot'];
  const result = await workspaceProcess(args, Buffer.alloc(0));
  if (result.exitCode !== 0)
    throw new Error('Artifact snapshot unavailable');
  const value = jsonObject(JSON.parse(result.output.toString()));
  const snapshot: Record<string, string> = {};
  const entries = Object.entries(value);
  if (entries.length > maxSnapshotEntries)
    throw new Error('Invalid artifact snapshot');
  for (const [id, signature] of entries) {
    if (!digestPattern.test(id) || typeof signature !== 'string'
      || !digestPattern.test(signature))
      throw new Error('Invalid artifact snapshot');
    snapshot[id] = signature;
  }
  return snapshot;
}

/** Check which files changed since the supplied snapshot. */
export async function artifactList(before: Record<string, string>)
{
  const args = ['/opt/python/bin/python', scannerPath, '/workspace'];
  const input = Buffer.from(`${JSON.stringify(before)}\n`);
  const result = await workspaceProcess(args, input);
  if (result.exitCode !== 0)
    throw new Error('Artifact list unavailable');
  return parseArtifacts(JSON.parse(result.output.toString()));
}

/** Read one portion of a workspace file after validating its identity and offset. */
export async function readArtifact(id: string, offset: number)
{
  if (!digestPattern.test(id) || !Number.isSafeInteger(offset) || offset < 0
    || offset >= MAX_UPLOAD_BYTES)
    throw new Error('Artifact read refused');
  const args = ['/opt/python/bin/python', scannerPath, '/workspace', id, String(offset)];
  const result = await workspaceProcess(args, Buffer.alloc(0));
  if (result.exitCode !== 0)
    throw new Error('Artifact read unavailable');
  return result.output;
}

/** Require a bounded list of scanner results. */
export function parseArtifacts<Input>(input: Input): Artifact[]
{
  const value = messageJsonSchema.parse(input);
  if (!Array.isArray(value) || value.length > maxScannerEntries)
    throw new Error('Invalid artifacts');
  return value.map(parseArtifact);
}

/** Check one file descriptor or refusal before it leaves the workspace. */
function parseArtifact(value: JsonValue): Artifact
{
  const file = jsonObject(value);
  const id = file['id'];
  if (typeof id !== 'string' || !digestPattern.test(id))
    throw new Error('Invalid artifact');
  const reason = file['reason'];
  if (typeof reason === 'string' && /^[a-z_]{1,40}$/u.test(reason))
    return { id, reason };
  const name = file['name'];
  const size = file['size'];
  const sha256 = file['sha256'];
  if (typeof name !== 'string' || typeof size !== 'number' || typeof sha256 !== 'string') {
    throw new Error('Invalid artifact');
  }
  return { id, name, size, sha256 };
}
