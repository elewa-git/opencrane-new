/** @file Describe the exact private copy that a credential operation can create or recover. */

import type { CustodyStatus } from '@opencrane/secrets-stages/values';

import type { connectionStageJournal } from './connection-stage-journal.ts';

type Journal = ReturnType<typeof connectionStageJournal>;

/** Use the same verified name, UID and version as the record read back during recovery. */
export type ConnectionIdentity = NonNullable<Awaited<ReturnType<Journal['identity']>>>;

/** Report what the store confirmed about one version of a credential. */
export interface Result
{
  /** Distinguish confirmed creation or recovery from conflicts and inconclusive replies. */
  status: typeof CustodyStatus[keyof typeof CustodyStatus];
  /** Only a confirmed object can be referenced by a command that saves the connection. */
  identity?: ConnectionIdentity;
}

/** Keep earlier keys available while new credentials use the current key. */
export interface Keyring
{
  /** Select the key used to verify newly stored material. */
  currentKeyId: string;
  /** Look up private verification bytes by the key ID recorded with a generation. */
  keys: Readonly<Record<string, Buffer>>;
}
