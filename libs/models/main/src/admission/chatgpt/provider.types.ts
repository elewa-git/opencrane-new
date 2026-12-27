/** @file Tie a personal plan sign-in and renewal to the approved client registration. */

import type { z } from 'zod';

import type { Credential } from '@opencrane/secrets/chatgpt-schema';

import type { client } from './registration.ts';

/** Use the registered authentication method to decide whether a client secret is available. */
export type Client = z.infer<typeof client>;

/** Use the saved sign-in values when exchanging one authorisation code. */
export interface IdentityAttempt
{
  /** Reject an identity token that belongs to a different sign-in attempt. */
  nonce: string;
  /** Prove that the client that requested this code also received it. */
  verifier: string;
}

/** Replace the saved grant only after a successful renewal for the same account. */
export type Renewal =
  | {
    /** The provider confirmed a replacement grant. */
    outcome: 'renewed';
    /** Keep the replacement tokens inside the models process. */
    credential: Credential;
  }
  | {
    /** The member must sign in again before personal requests can resume. */
    outcome: 'revoked';
  }
  | {
    /** Leave the saved grant in place when the provider cannot confirm renewal. */
    outcome: 'unavailable';
  };
