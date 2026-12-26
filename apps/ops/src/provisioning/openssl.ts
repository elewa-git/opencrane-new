/** @file Run OpenSSL when the installer issues credentials for this silo's private services. */
import { execFile } from 'node:child_process';
import { resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);

/** Run the issuer's arguments without a shell and wait for OpenSSL to finish writing files. */
export async function runOpenSsl(...args: string[]): Promise<void>
{
  await execute('openssl', args);
}

/** Keep the package directory private while using the regular certificate signing requests. */
export function privateCertificateIssuer(directory: string)
{
  const cwd = resolve(directory);
  const prefix = cwd + sep;

  /** Pass only the path relative to the issuer's private working directory. */
  function relativeFile(argument: string)
  {
    if (argument.startsWith(prefix))
      return argument.slice(prefix.length);
    return argument;
  }

  /** Keep subject names and flags unchanged and resolve filenames in the issuer directory. */
  async function issue(...args: string[]): Promise<void>
  {
    const options = { cwd };
    const argumentsForIssuer = args.map(relativeFile);
    await execute('openssl', argumentsForIssuer, options);
  }
  return issue;
}
