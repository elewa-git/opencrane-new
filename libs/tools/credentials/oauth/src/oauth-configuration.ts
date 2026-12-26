/** @file Check the operator settings shared by personal and company sign-in. */
import { z } from 'zod';

import { recordIdSchema as id } from '@opencrane/events-fields/ids';
import { sha256HexOfJson } from '@opencrane/events-digest';

export { digestSchema, scopes };

/** Check the format of the saved endpoint and session digests. */
const digestSchema = z.string().regex(/^[a-f0-9]{64}$/u);
/** Accept only characters permitted in a single OAuth permission name. */
const scope = z.string().regex(/^[\x21\x23-\x5b\x5d-\x7e]{1,200}$/u);
/** Keep the same limit for configured and requested permissions. */
const scopes = z.array(scope).max(64);
/** Use the reviewed tool name to find its required permissions. */
const toolName = z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/u);

/** Check operator settings before comparing a saved account or starting sign-in. */
export const oauthConfigurationSchema = z.strictObject({
  serverId: id, connectionId: id, endpointDigest: digestSchema, policyRevision: z.int().positive(),
  issuer: z.string().max(2048), consentEndpoint: z.string().max(2048),
  redirectUri: z.string().max(2048), clientId: id,
  tokenEndpoint: z.string().max(2048).optional(),
  revocationEndpoint: z.string().max(2048).optional(),
  identityVerification: z.strictObject({ algorithm: z.literal('RS256'),
    publicKey: z.string().min(1).max(8192) }).optional(),
  protocolScopes: scopes, toolScopes: z.record(toolName, scopes),
});

/** Bind public operator settings, including the configured identity verifier, to a generation. */
export function oauthConfigurationDigest(configuration: z.infer<typeof oauthConfigurationSchema>) {
  return sha256HexOfJson(configuration);
}
