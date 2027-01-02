/** @file Supply an isolated signing key and wait for the real Ops dispatcher to stop in tests. */
import type { ChildProcess } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';

const privateFormat = 'pkcs8';
const publicFormat = 'spki';

/** Write a disposable key in the directory the caller removes at the end of the test. */
export async function workerSigningKey(directory: string)
{
  const privateKeyEncoding = { type: privateFormat, format: 'pem' } as const;
  const publicKeyEncoding = { type: publicFormat, format: 'pem' } as const;
  const options = { namedCurve: 'P-256', privateKeyEncoding, publicKeyEncoding };
  const pair = generateKeyPairSync('ec', options);
  const filename = `${directory}/key.pem`;
  await writeFile(filename, pair.privateKey);
  return filename;
}

/** Wait for exit and let callers inspect the code and signal on the child itself. */
export async function dispatcherExit(child: ChildProcess): Promise<void>
{
  await once(child, 'exit');
}

/** Recognise a readiness file that has not appeared or that the dispatcher has removed. */
export function missingReadinessFile(error: Error)
{
  const missingFile = 'ENOENT';
  return 'code' in error && error.code === missingFile;
}
