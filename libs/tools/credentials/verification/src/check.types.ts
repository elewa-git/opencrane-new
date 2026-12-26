/** @file Describe the single private request available to the member's key settings route. */

import type { z } from 'zod';

import type { checkRequest, keyCheckReference } from './check.ts';

/** Keep the unsaved credential inside the authenticated exchange with Gateway. */
export type KeyCheck = z.infer<typeof checkRequest>;

/** Give Approver the connection revision and member, with no access to the candidate. */
export type KeyCheckReference = z.infer<typeof keyCheckReference>;

/** Resolve to a checked account subject or reject before the candidate can enter storage. */
export type CheckPersonalKey = (input: KeyCheck) => Promise<string>;

/** Load each role's own private key with its certificate and the dedicated installation CA. */
export interface KeyCheckTls
{
  /** Trust only certificates for this installation's key checks. */
  ca: Buffer;
  /** Present the certificate for the current role. */
  cert: Buffer;
  /** Prove the current role without sharing its private key with the peer. */
  key: Buffer;
  /** Refuse obsolete TLS protocols on both ends. */
  minVersion: 'TLSv1.3';
}

/** Let Gateway reach one reviewed identity tool while Approver controls final release. */
export interface IdentityPermit
{
  /** Connect only to the registered HTTPS address approved for this connection. */
  readonly locator: string;
  /** Let the verification agent request this read-only, free tool alone. */
  readonly toolName: string;
  /** Send the digest of the catalogue on which the administrator based the review. */
  readonly catalogueRevision: string;
  /** Never send the key at or after the reviewed publication expires, even after a slow handshake. */
  readonly expiresAt: number;
  /** Recheck access and the registration after resolving the address, before sending the key. */
  readonly confirm: () => Promise<void>;
  /** Close the pending approval if lookup fails before confirmation can run. */
  readonly close?: () => void;
  /** Cancel address resolution if the authenticated Approver stops responding. */
  readonly signal?: AbortSignal;
}

/** Refuse stale or unauthorised references before Gateway resolves an MCP address. */
export type ApproveIdentity = (reference: KeyCheckReference) => Promise<IdentityPermit>;

/** Bind the approved tool to the member and registration without sending its address. */
export interface ReviewedIdentityPermit extends IdentityPermit
{
  /** Compare independent reads of the published tool and connection at both ends. */
  readonly reviewDigest: string;
}

/** Run the full permission check and supply the digest for an authenticated peer. */
export type ReviewIdentity = (reference: KeyCheckReference) => Promise<ReviewedIdentityPermit>;

/** Load only the role's own leaf key, certificate and dedicated approval authority. */
export type ApprovalCredentials = Pick<KeyCheckTls, 'ca' | 'cert' | 'key'>;
