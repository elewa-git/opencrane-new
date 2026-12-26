/** @file Bind a personal profile change to the member's access and reviewed server revision. */

import type { authorityFence } from '@opencrane/authz/checks/authority';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

/** Require both the provider and its own account identifier before treating two accounts as equal. */
export type AccountIdentity = {
  /** Identify the provider that assigned this subject. */
  issuer: string;
  /** Identify the account within that provider. */
  subject: string;
};

/** Recheck the caller's grants and return their stream positions and existing deadline. */
export type ConnectionAccessCheck = () => Promise<Awaited<ReturnType<typeof authorityFence>>>;

/** Supply the prepared profile change and the conditions that still have to hold at append time. */
export interface ConnectionAppend
{
  /** Keep the original command conditions even when repeating a request. */
  input: {
    /** Identify the tool server whose configuration the member reviewed. */
    serverId: string;
    /** Refuse new writes at or after this Unix timestamp in milliseconds. */
    appendUntil: number;
    /** Require this last position on the member's profile stream. */
    expectedSequence: number;
  };
  /** Save the reference to the staged credential, keeping its value out of the log. */
  event: EventEnvelope;
  /** Require the reviewed registration to remain current. */
  server: {
    /** Refuse a write once the server checks expire, in Unix milliseconds. */
    expiresAt: number;
    /** Reject any later event on the server stream. */
    sequence: number;
  };
  /** Return the existing receipt only when the saved change matches this request. */
  original?: StoredEvent | undefined;
  /** Carry additional permissions into the member and administrative checks. */
  confirmAccess?: ConnectionAccessCheck | undefined;
}
