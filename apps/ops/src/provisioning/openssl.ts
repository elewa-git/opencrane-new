/** @file Run OpenSSL when the installer issues credentials for this silo's event store. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);

/** Run the issuer's arguments without a shell and wait for OpenSSL to finish writing files. */
export async function runOpenSsl(...args: string[]): Promise<void>
{
  await execute('openssl', args);
}
