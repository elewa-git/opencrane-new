/** @file Check the hosted plan approval and OAuth registration before sign-in. */

import { isAbsolute } from 'node:path';
import { z } from 'zod';

const registration = {
  approvedForHostedPlan: z.literal(true),
  clientId: z.string().regex(/^[\w.-]{1,256}$/u).refine(id => id !== 'dynamic_agent_client'),
  redirectUri: z.string().max(512),
  directory: z.string().refine(isAbsolute),
  encryptionKey: z.string().length(44),
};
/** Require a secret only for a client registered to authenticate with one. */
const client = z.discriminatedUnion('tokenEndpointAuthMethod', [
  z.strictObject({ ...registration, tokenEndpointAuthMethod: z.literal('none') }),
  z.strictObject({ ...registration, tokenEndpointAuthMethod: z.literal('client_secret_basic'),
    clientSecret: z.string().min(1).max(4096) }),
]);

export { client };
