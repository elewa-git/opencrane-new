/** @file Open the connection store from a checked private mount when one is installed. */

import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { missingFile } from '@opencrane/secrets-files/missing';

import { connectionCustody } from './connection-custody.ts';

/** Require a configured directory for the local recovery records. */
const directoryPath = z.string();

/** Read only the proxy, journal and keyring settings the connection store understands. */
const configurationSchema = z.strictObject({
  apiUrl: z.string(),
  namespace: z.string(),
  journalDirectory: directoryPath.min(1),
  currentKeyId: z.string(),
  keys: z.record(z.string(), z.base64()),
});

/** Keep the private file path, contents and keyring out of service startup errors. */
const unavailable = 'Connection custody configuration unavailable';

/** Preserve the failed step without copying a path, private JSON or a validation issue. */
const SettingsFailure = {
  /** Distinguish an unreadable mount from an absent one. */
  Read: 'Could not read the settings file',
  /** The private file does not contain a JSON document. */
  Parse: 'Could not parse the settings document',
  /** The document or keyring failed a check required to open the store. */
  Invalid: 'Invalid connection store settings',
} as const;

/** Keep only a fixed description of the failed step on the startup error. */
function configurationFailure(cause: typeof SettingsFailure[keyof typeof SettingsFailure])
{
  return new Error(unavailable, { cause });
}

/** Check the entire document before decoding private keys for the store. */
function openStore(contents: string)
{
  const config = configurationSchema.parse(JSON.parse(contents));
  const keys: Record<string, Buffer> = {};
  for (const [name, value] of Object.entries(config.keys))
    keys[name] = Buffer.from(value, 'base64');
  const keyring = { currentKeyId: config.currentKeyId, keys };
  return connectionCustody(config.apiUrl, config.namespace, keyring, config.journalDirectory);
}

/** Leave the store disabled only when the optional file is absent. Reject a broken mount. */
export async function connectionCustodyFromFile(filename: string)
{
  let contents: string;
  try
  {
    contents = await readFile(filename, 'utf8');
  }
  catch (error)
  {
    const absent = missingFile.safeParse(error);
    if (absent.success)
      return undefined;
    // Filesystem errors can identify the location of the private keyring.
    throw configurationFailure(SettingsFailure.Read);
  }
  try
  {
    return openStore(contents);
  }
  catch (error)
  {
    if (error instanceof SyntaxError)
      throw configurationFailure(SettingsFailure.Parse);
    throw configurationFailure(SettingsFailure.Invalid);
  }
}
