/** @file Check the operator settings shared by personal and company sign-in. */
import { z } from 'zod';

import { digestSchema, scopesSchema } from '@opencrane/events-connections/identifiers';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { toolNameFormat } from '@opencrane/protocol-tools-requests/name';

const maximumAddressLength = 2048;
const maximumPublicKeyLength = 8192;
const identityAlgorithm = 'RS256';

const text = z.string();
const address = text.max(maximumAddressLength);
const optionalAddress = address.optional();
const integer = z.int();
const policyRevision = integer.positive();
const nonEmptyKey = text.min(1);
const publicKey = nonEmptyKey.max(maximumPublicKeyLength);
const algorithm = z.literal(identityAlgorithm);
const verifierFields = { algorithm, publicKey };
const verifier = z.strictObject(verifierFields);

const configurationFields = {
  serverId: recordIdSchema,
  connectionId: recordIdSchema,
  endpointDigest: digestSchema,
  policyRevision,
  issuer: address,
  consentEndpoint: address,
  redirectUri: address,
  clientId: recordIdSchema,
  tokenEndpoint: optionalAddress,
  revocationEndpoint: optionalAddress,
  identityVerification: verifier.optional(),
  protocolScopes: scopesSchema,
  toolScopes: z.record(toolNameFormat, scopesSchema),
};

/** Check operator settings before comparing a saved account or starting sign-in. */
export const oauthConfigurationSchema = z.strictObject(configurationFields);

/** Bind public operator settings, including the configured identity verifier, to a generation. */
export function oauthConfigurationDigest(
  configuration: z.infer<typeof oauthConfigurationSchema>,
): string
{
  return sha256HexOfJson(configuration);
}
