/** @file Keep one role's private key and its expected peer's public identity together. */

import type { WebsiteService } from './roles.ts';

/** Bind the two peers to one operation in a single installation. */
export interface WebsiteEndpoint
{
  /** Select the intended listener and its only allowed client role. */
  service: (typeof WebsiteService)[keyof typeof WebsiteService];
  /** Omit only for isolated loopback connections. Use one DNS label for a private Service. */
  namespace?: string;
}

/** Present only this service's certificate and key, trusting a single installation authority. */
export interface WebsiteCredentials
{
  /** Public authority dedicated to one hop in this installation. */
  ca: Buffer;
  /** Certificate of the local role. */
  cert: Buffer;
  /** Private key of the local role. */
  key: Buffer;
}

/** Pin the opposite role's verified public certificate before processing a permission request. */
export interface WebsiteIdentity
{
  /** Use these credentials to prove this service's identity. */
  local: WebsiteCredentials;
  /** Require this peer's certificate in addition to checking the issuer. */
  peer: Buffer;
}
