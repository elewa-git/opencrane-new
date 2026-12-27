/** @file Give the dispatcher separate operations for queued cleanup and scheduled scans. */

import { connectionCustodyFromFile } from '@opencrane/secrets/connection-custody-file';
import type {
  ConnectionCleanupStore, ConnectionScanStore,
} from '@opencrane/tools-accounts/options';

/** Keep the store private and bind both jobs to the same journal and keyring. */
export async function openConnectionMaintenance(filename: string)
{
  const store = await connectionCustodyFromFile(filename);
  if (!store)
    return undefined;

  const cleanup: ConnectionCleanupStore = {
    recover: store.recover.bind(store),
    remove: store.remove.bind(store),
    retire: store.retire.bind(store),
  };
  const scan: ConnectionScanStore = {
    ...cleanup,
    candidates: store.candidates.bind(store),
  };
  return { cleanup, scan };
}
