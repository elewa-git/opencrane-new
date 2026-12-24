/** @file Bind a private Recall receipt to the caller who may authorise its tools. */

import type { z } from 'zod';
import type { RecallMessage, recallReceipt } from '@opencrane/events/recall-receipt';
import type { PrivateThreadBinding } from '../../turns/threads/thread-loads.types.ts';

/** Identify the owner of the private thread before attaching a session. */
export type RecallOwner = Omit<PrivateThreadBinding, 'session' | 'tools' | 'grant' | 'checkTools'>;

type Receipt = z.output<typeof recallReceipt>;

/** Identity that Computer sends before Server releases the reviewed tools. */
export type RecallPending = Omit<Receipt, 'type'> & {
  /** Ask Server to check this thread. This receipt alone grants no access. */
  type: typeof RecallMessage.Pending;
};
