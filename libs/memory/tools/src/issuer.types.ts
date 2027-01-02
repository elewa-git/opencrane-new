/** @file Define the public keys and issuer that Server trusts for Memory tool requests. */

import type { JSONWebKeySet } from 'jose';

/** A signed request must name the issuer whose public keys the service trusts. */
export type MemoryIssuer = {
  /** Check the signature against these trusted public keys. */
  jwks: JSONWebKeySet;
  /** Accept only tokens that name this issuer. */
  issuer: string;
};
