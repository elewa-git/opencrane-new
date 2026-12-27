import { z } from 'zod';

/** Limit the grant store to its private directory and registered audience. */
export interface CredentialClient {
  directory: string;
  clientId: string;
}

const required = ['openid', 'offline_access', 'resource.invoke', 'chatgpt.tokens.use.direct'];

export const credential = z.strictObject({
  consentId: z.hex().length(64),
  scopes: z.array(z.string()).refine(values => required.every(scope => values.includes(scope))),
  subject: z.string().min(1), email: z.email().max(320).optional(),
  accessToken: z.string().min(1), refreshToken: z.string().min(1), expiresAt: z.int(),
  revoked: z.literal(true).optional(),
});
export type Credential = z.infer<typeof credential>;

export { required };
