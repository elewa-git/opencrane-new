/** @file Describe what the credential fixtures give to a scan and what a test can observe. */

import type { Db } from '@opencrane/projections/db';
import type { ConnectionScanCounts } from '@opencrane/tools-accounts/options';

import type { fixture } from '../custody.ts';

/** Reopen private copies in the existing journal and keep the same profile lock. */
export interface ScanInput
{
  /** Serialise maintenance with the save that may own this copy. */
  db: Pick<Db, 'lock'>;
  /** Reopen the test service after an interrupted scan. */
  store: Pick<Awaited<ReturnType<typeof fixture>>, 'restart'>;
}

/** Record the public page counts and the fixed message received from one scan. */
export interface ScanRecord
{
  /** Capture both the candidates examined and the copies deleted. */
  counts: ConnectionScanCounts;
  /** Let tests check that a report contains no private identifiers. */
  message: string;
}
