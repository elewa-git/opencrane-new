/** @file Check the hosted plan approval and OAuth registration before sign-in. */

import { isAbsolute } from 'node:path';

import { z } from 'zod';

/** Match the authentication method that OpenAI registered for the hosted application. */
export const ClientAuthentication = {
  /** Public clients use a verifier without a shared secret. */
  Public: 'none',
  /** Confidential clients also authenticate with a secret in the Basic header. */
  Confidential: 'client_secret_basic',
} as const;

const dynamicAgentClient = 'dynamic_agent_client';
const maximumRedirectLength = 512;
const encodedKeyLength = 44;
const maximumSecretLength = 4096;

/** Keep the dynamic agent registration out of the hosted sign-in flow. */
function isHostedClient(id: string)
{
  return id !== dynamicAgentClient;
}

const text = z.string();
const clientId = text.regex(/^[\w.-]{1,256}$/u);
const nonEmptySecret = text.min(1);
const registration = {
  approvedForHostedPlan: z.literal(true),
  clientId: clientId.refine(isHostedClient),
  redirectUri: text.max(maximumRedirectLength),
  directory: text.refine(isAbsolute),
  encryptionKey: text.length(encodedKeyLength),
};

const publicClient = z.strictObject({
  ...registration,
  tokenEndpointAuthMethod: z.literal(ClientAuthentication.Public),
});
const confidentialClient = z.strictObject({
  ...registration,
  tokenEndpointAuthMethod: z.literal(ClientAuthentication.Confidential),
  clientSecret: nonEmptySecret.max(maximumSecretLength),
});

/** Require a secret only for a client registered to authenticate with one. */
export const client = z.discriminatedUnion('tokenEndpointAuthMethod', [
  publicClient, confidentialClient,
]);
