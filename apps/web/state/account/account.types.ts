import type { AccountResponse } from '@opencrane/protocol';

/** Expose the private details only while the current account is ready. */
export type AccountState =
  | { kind: 'loading' | 'signed-out' | 'refused' | 'failed' }
  | { kind: 'ready'; details: AccountResponse };

/** Decide whether a refused card may remain in view during a fresh read. */
export type AccountRead = 'open' | 'chatgpt-refused' | 'budget-refused';
