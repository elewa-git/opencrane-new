/** @file Publish the first complete file for a private reference and support safe retries. */

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rm, link } from 'node:fs/promises';

import { z } from 'zod';

import type { ProviderSecrets } from './provider-secrets.types.ts';
import { providerFilePath } from './reference.ts';

const directoryMode = 0o700;
const fileMode = 0o600;
const destinationAlreadyExists = 'EEXIST';
const existingSecret = z.object({ code: z.literal(destinationAlreadyExists) });

/** Publish a complete private file once, even when two callers race to save it. */
export function providerSecrets(directory: string): ProviderSecrets
{
  /** Publish a complete file without replacing a key already stored by another writer. */
  async function publish(temporaryPath: string, destinationPath: string)
  {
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
  async function save(reference: string, value: string)
  {
    const destinationPath = providerFilePath(directory, reference);
    const temporaryPath = `${destinationPath}-${randomUUID()}`;
    await mkdir(directory, { recursive: true, mode: directoryMode });
    try {
      await writeFile(temporaryPath, value, { flag: 'wx', mode: fileMode });
      // Linking within this directory publishes complete bytes and never replaces another key.
      await publish(temporaryPath, destinationPath);
    } catch (error) {
      throw new Error('Secret store unavailable', { cause: error });
    } finally {
      await rm(temporaryPath, { force: true });
    }
  }
  /** Read the key for a checked provider reference. */
  async function read(reference: string)
  {
    return readFile(providerFilePath(directory, reference), 'utf8');
  }
  /** Allow cleanup to retry after a key has already been removed. */
  async function remove(reference: string)
  {
    await rm(providerFilePath(directory, reference), { force: true });
  }
  return { save, read, remove };
}
