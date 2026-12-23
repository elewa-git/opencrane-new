import type {
  MemoryCorrectionCommand,
  MemoryForgetCommand,
  MemorySaveCommand,
} from '@opencrane/protocol';

/** A decision applies only to the revision shown during review. */
export interface MemoryRevision
{
  scopeId: string;
  memoryId: string;
  revision: number;
}

export type MemoryCommand = MemorySaveCommand | MemoryCorrectionCommand | MemoryForgetCommand;

export const ChangeStatus = {
  Checked: 'checked',
  AccessLost: 'access',
  Conflict: 'conflict',
  Invalid: 'invalid',
  Busy: 'busy',
  Unconfirmed: 'unconfirmed',
} as const;

/** Keep a missing confirmation distinct from a refusal or a safe retry. */
export type ChangeResponse<Body> =
  | { status: typeof ChangeStatus.Checked; body: Body }
  | { status: typeof ChangeStatus.Busy; retryAfter: number }
  | { status: typeof ChangeStatus.AccessLost }
  | { status: typeof ChangeStatus.Conflict }
  | { status: typeof ChangeStatus.Invalid }
  | { status: typeof ChangeStatus.Unconfirmed };
