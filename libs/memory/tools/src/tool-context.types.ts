/** @file Describe the turn and permitted tool call checked by the signed request verifier. */

import type { JSONWebKeySet } from 'jose';
import type { z } from 'zod';

import type { memoryContextClaims } from './tool-context.ts';

/** A signed request must name the issuer whose public keys the service trusts. */
export type MemoryIssuer = {
  /** Check the signature against these trusted public keys. */
  jwks: JSONWebKeySet;
  /** Accept only tokens that name this issuer. */
  issuer: string;
};

/** Describe the fields bound to a single Memory tool request. */
export type MemoryContext = z.infer<typeof memoryContextClaims>;

/** Identify the exact policy and backend chosen for this authorised call. */
export type MemoryDispatch = MemoryContext['dispatch'];

/** Bind the request to one live turn in the signed computer session. */
export type ThreadIdentity = Pick<MemoryContext, 'silo' | 'requester' | 'assistant' | 'computer' |
  'generation' | 'conversation' | 'turn' | 'thread'>;
