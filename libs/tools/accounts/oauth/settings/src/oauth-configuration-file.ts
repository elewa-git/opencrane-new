/**
 * @file Read the operator's sign-in settings for tool servers from a file.
 * The file is read on every check, so an edit takes effect without a restart.
 */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';

const identifier = recordIdSchema;

/** Read current operator settings on each check so a changed file closes old calls. */
export function oauthConfigurationFromFile(filename: string | undefined) {
  return /** Read one server’s settings. */ async function loadConfiguration(serverId: string) {
    identifier.parse(serverId);
    if (!filename) {
      throw new Error('OAuth configuration unavailable');
    }
    try {
      const raw = await readFile(filename, 'utf8');
      const configurations: unknown = JSON.parse(raw);
      const records = z.record(identifier, z.unknown()).parse(configurations);
      if (records[serverId] === undefined) {
        return undefined;
      }
      return oauthConfigurationSchema.parse(records[serverId]);
    } catch {
      throw new Error('OAuth configuration unavailable');
    }
  };
}
