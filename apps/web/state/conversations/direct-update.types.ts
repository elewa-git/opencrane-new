import type { ChatRow } from '@opencrane/protocol';

/** Describe how a direct conversation should respond to a checked server message. */
export type DirectUpdate =
  | { kind: 'ignore' }
  | { kind: 'access_changed' }
  | { kind: 'reload' }
  | { kind: 'invalid' }
  | { kind: 'append'; row: ChatRow };
