/** @file Describe a reviewed Memory revision and the results of a change request. */
import type {
  MemoryCorrectionCommand,
  MemoryForgetCommand,
} from '@opencrane/protocol-memory-changes/types';
import type { MemorySaveCommand } from '@opencrane/protocol-memory-save/types';

/** A decision applies only to the revision shown during review. */
export interface MemoryRevision
{
  /** Identify the collection whose permissions apply. */
  scopeId: string;
  /** Identify the fact shown when the review opened. */
  memoryId: string;
  /** Accept a change only when it follows this revision. */
  revision: number;
}

/** Send a save, correction or removal with its original command id. */
export type MemoryCommand = MemorySaveCommand | MemoryCorrectionCommand | MemoryForgetCommand;

/** Tell each store whether a change reply can be used and what to do next. */
export const ChangeStatus = {
  /** The reply passed validation. The caller must still match it to the request. */
  Checked: 'checked',
  /** Clear protected state because the target is no longer accessible. */
  AccessLost: 'access',
  /** Read the latest revision before requesting another change. */
  Conflict: 'conflict',
  /** Allow the person to correct a rejected draft. */
  Invalid: 'invalid',
  /** The service explicitly asked the caller to wait. */
  Busy: 'busy',
  /** Check the original command id before assuming the change failed. */
  Unconfirmed: 'unconfirmed',
} as const;

/** Keep a missing confirmation distinct from a refusal or a safe retry. */
export type ChangeResponse<Body> =
  | {
      /** The caller may inspect the checked result. */
      status: typeof ChangeStatus.Checked;
      /** Use the value returned by this operation’s validator. */
      body: Body
    }
  | {
      /** The service confirmed a temporary delay. */
      status: typeof ChangeStatus.Busy;
      /** Wait this many seconds before retrying the same save. */
      retryAfter: number
    }
  | {
      /** Discard private details immediately. */
      status: typeof ChangeStatus.AccessLost
    }
  | {
      /** The reviewed version is out of date. */
      status: typeof ChangeStatus.Conflict
    }
  | {
      /** The submitted change failed validation. */
      status: typeof ChangeStatus.Invalid
    }
  | {
      /** There is no reliable receipt for this command. */
      status: typeof ChangeStatus.Unconfirmed
    };
