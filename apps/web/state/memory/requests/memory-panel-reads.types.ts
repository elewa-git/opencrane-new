/** @file Describe what a Web store can do after reading a Memory reply. */
import type { ReadableMemoryDetail } from '@opencrane/protocol-memory-reads/types';

/** Distinguish local read outcomes from access statuses in a saved fact. */
export const ReadOutcome = {
  /** The reply passed validation and belongs to this request. */
  Checked: 'ok',
  /** Clear private state because the member cannot read this collection. */
  AccessLost: 'access',
  /** Discard stale text after a fact becomes unavailable. */
  Missing: 'missing',
  /** The server refused the submitted search or page. */
  Invalid: 'invalid',
  /** Restart the list because its cursor can no longer be used. */
  Conflict: 'conflict',
  /** A temporary permission delay allows a bounded retry. */
  Applying: 'applying',
  /** No reliable reply was received. Keep its contents out of the panel. */
  Unavailable: 'unavailable',
} as const;

/** A missing fact has no displayable text. An unavailable read may still recover. */
export type DetailRead =
  | {
      /** A checked detail can replace the current fact. */
      kind: typeof ReadOutcome.Checked;
      /** Show only the fields that remain readable. */
      detail: ReadableMemoryDetail;
    }
  | {
      /** Stop showing the entire collection. */
      kind: typeof ReadOutcome.AccessLost;
    }
  | {
      /** Remove this fact from the current review. */
      kind: typeof ReadOutcome.Missing;
      /** Explain why the saved text can no longer be shown. */
      reason: string;
    }
  | UnavailableRead;

/** The reader could not safely use the reply. */
export type UnavailableRead = {
  /** Leave the contents hidden and allow a new request. */
  kind: typeof ReadOutcome.Unavailable;
};

/** Only a validated success carries the body expected by the caller. */
export type JsonRead<Body> =
  | {
      /** The caller's validator accepted the response. */
      kind: typeof ReadOutcome.Checked;
      /** Use the output of the supplied validator. */
      body: Body;
    }
  | {
      /** Access to the requested data has ended. */
      kind: typeof ReadOutcome.AccessLost;
    }
  | {
      /** The request needs different input. */
      kind: typeof ReadOutcome.Invalid;
    }
  | {
      /** The list needs a new cursor. */
      kind: typeof ReadOutcome.Conflict;
    }
  | UnavailableRead;

/** Wait only while the permissions change is still in progress. */
export type ApplyingRead = {
  /** Identify the delay separately from an ordinary service outage. */
  kind: typeof ReadOutcome.Applying;
  /** Respect the retry interval within the current visit's deadline. */
  retryAfterMs: number;
};
