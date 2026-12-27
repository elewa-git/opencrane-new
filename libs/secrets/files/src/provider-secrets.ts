/** @file Publish the first complete file for a private reference and support safe retries. */

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rm, link } from 'node:fs/promises';
import { z } from 'zod';

const secretReference = z.string().regex(/^secret:provider-[a-f0-9]{64}$/u);
const existingSecret = z.object({ code: z.literal('EEXIST') });

/** Keep one private value per reference in a caller-selected directory. */
export interface ProviderSecrets {
  /** Publish a complete value without replacing an earlier file at this reference. */
  save(reference: string, value: string): Promise<void>;
  /** Unlink a retired copy after the caller has checked that it is no longer active. */
  remove(reference: string): Promise<void>;
  /** Read an existing value or report the filesystem failure to the authorised caller. */
  read(reference: string): Promise<string>;
}
/** The existing dev secret-store pattern: exclusive creation and a private directory. */
export function providerSecrets(directory: string): ProviderSecrets {
  /** Accept only provider references before constructing a file path. */
  function path(reference: string) {
    const checked = secretReference.parse(reference);
    return `${directory}/${checked.slice('secret:provider-'.length)}`;
  }
  /** Publish a complete file without replacing a key already stored by another writer. */
  async function publish(temporaryPath: string, destinationPath: string) {
    try {
      await link(temporaryPath, destinationPath);
    } catch (error) {
      const exists = existingSecret.safeParse(error);
      if (!exists.success) {
        throw error;
      }
      // The first complete write wins without reading or comparing the stored key.
    }
  }
  /** Finish the private write before making the key available to readers. */
  async function save(reference: string, value: string) {
    const destinationPath = path(reference);
    const temporaryPath = `${destinationPath}-${randomUUID()}`;
    await mkdir(directory, { recursive: true, mode: 0o700 });
    try {
      await writeFile(temporaryPath, value, { flag: 'wx', mode: 0o600 });
      // Linking within this directory publishes complete bytes and never replaces another key.
      await publish(temporaryPath, destinationPath);
    } catch (error) {
      throw new Error('Secret store unavailable', { cause: error });
    } finally {
      await rm(temporaryPath, { force: true });
    }
  }
  /** Read the key for a checked provider reference. */
  async function read(reference: string) {
    return readFile(path(reference), 'utf8');
  }
  /** Allow cleanup to retry after a key has already been removed. */
  async function remove(reference: string) {
    await rm(path(reference), { force: true });
  }
  return { save, read, remove };
}
