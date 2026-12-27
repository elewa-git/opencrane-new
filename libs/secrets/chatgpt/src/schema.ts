/** @file Define the ChatGPT grant that a member links to their account. */
import { z } from 'zod';

/** Limit the grant store to its private directory and registered audience. */
export interface CredentialClient {
  /** Locate the private folder that holds the grant files. */
  directory: string;
  /** Bind each saved grant to this registered client. Another client cannot open it. */
  clientId: string;
}

/** List the permissions without which a grant is unusable. */
const required = ['openid', 'offline_access', 'resource.invoke', 'chatgpt.tokens.use.direct'];

/** Check a grant before saving it or using it. Refuse one that lacks a required permission. */
export const credential = z.strictObject({
  consentId: z.hex().length(64),
  scopes: z.array(z.string()).refine(values => required.every(scope => values.includes(scope))),
  subject: z.string().min(1), email: z.email().max(320).optional(),
  accessToken: z.string().min(1), refreshToken: z.string().min(1), expiresAt: z.int(),
  revoked: z.literal(true).optional(),
});
/** Carry a member's private tokens. Never log this or return it to a browser. */
export type Credential = z.infer<typeof credential>;

export { required };
