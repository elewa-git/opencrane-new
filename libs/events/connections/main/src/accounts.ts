/** @file Check the creation and refresh of personal and company tool accounts. */
import { z } from 'zod';

import type { EventEnvelope } from '@opencrane/events-envelope/types';

import { connectionId, digestSchema, id } from './identifiers.ts';
import { secretRefSchema } from './secret-reference.ts';

// Keep old profiles readable. Require all activation details together for new generations.
const activationFields = z.strictObject({
  connectionId, ownerKind: z.literal('personal'), purpose: z.literal('personal'),
  generation: z.int().positive(), uid: connectionId, resourceVersion: connectionId,
  endpointDigest: digestSchema, operationId: connectionId, changedBy: connectionId,
  expectedSequence: z.int().nonnegative(), appendUntil: z.int().positive(),
});
const connectionAccountSchema = z.strictObject({
    issuer: z.url().max(2048), subject: z.string().regex(/^[\x21-\x7e]{1,255}$/u),
    scopes: z.array(z.string().regex(/^[\x21\x23-\x5b\x5d-\x7e]{1,200}$/u)).max(64),
    expiresAt: z.int().positive(),
});
const bearerActivationSchema = activationFields.extend({
  reason: z.enum(['bearer_create', 'bearer_rotation']),
  verification: z.strictObject({ toolName: z.string().min(1).max(128),
    toolRevision: digestSchema, account: connectionAccountSchema }).optional(),
});
const connectionActivationSchema = z.discriminatedUnion('reason', [
  bearerActivationSchema,
  activationFields.extend({ reason: z.literal('oauth_confirmed'),
    configurationDigest: digestSchema.optional(), refreshable: z.boolean().optional(),
    account: connectionAccountSchema }),
]);
/** Accept personal profiles saved before activation details were recorded. */
export const connectionCreatedDataSchema = z
  .object({ userId: id, serverId: id, profile: id, secretRef: secretRefSchema,
    activation: connectionActivationSchema.optional() })
  .strict();
const personalCreationSchema = connectionCreatedDataSchema.required({ activation: true });

/** Read a personal activation only from its own profile stream. Return null on mismatch. */
export function personalConnectionCreation(event: EventEnvelope) {
  if (event.type !== 'connection.created') return null;
  const parsed = personalCreationSchema.safeParse(event.data);
  if (!parsed.success) return null;
  const profile = parsed.data;
  if (event.subject !== `connection-${profile.userId}-${profile.serverId}-${profile.profile}`) {
    return null;
  }
  return profile;
}

/** Check the first company credential against its registration and opt-in revisions. */
export const companyConnectionCreatedDataSchema = z.strictObject({
  siloId: connectionId, custodianId: connectionId, serverId: connectionId,
  profile: connectionId, secretRef: secretRefSchema,
  activation: activationFields.extend({
    ownerKind: z.literal('company'), purpose: z.literal('company'),
    generation: z.literal(1), expectedSequence: z.literal(0), reason: z.literal('bearer_create'),
    registrationRevision: z.int().positive(), optInRevision: z.int().positive(),
  }),
});

/** Require the verified account and OAuth settings for a company connection. */
export const companyConnectionVerifiedDataSchema = companyConnectionCreatedDataSchema.extend({
  activation: companyConnectionCreatedDataSchema.shape.activation.extend({
    reason: z.literal('oauth_confirmed'), configurationDigest: digestSchema,
    account: z.strictObject({
      issuer: z.url().max(2048), subject: z.string().regex(/^[\x21-\x7e]{1,255}$/u),
      scopes: z.array(z.string().regex(/^[\x21\x23-\x5b\x5d-\x7e]{1,200}$/u)).max(64),
      expiresAt: z.int().positive(),
    }),
  }),
});

/** Require the previous company profile position when rotating a bearer token. */
export const companyConnectionRefreshedDataSchema = companyConnectionCreatedDataSchema.extend({
  activation: companyConnectionCreatedDataSchema.shape.activation.extend({
    generation: z.int().min(2), expectedSequence: z.int().positive(),
    reason: z.literal('bearer_rotation'),
  }),
});

/** Read a refreshed personal profile, including older records without activation details. */
export const connectionRefreshedDataSchema = connectionCreatedDataSchema.extend({
  activation: connectionActivationSchema.optional(),
});

/** Report all invalid fields using the rules for the recorded owner. */
function checkRefreshedRecord(value: object, context: z.RefinementCtx) {
  const isCompany = 'siloId' in value || 'custodianId' in value;
  const schema = isCompany ? companyConnectionRefreshedDataSchema : connectionRefreshedDataSchema;
  const result = schema.safeParse(value);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const forwarded = { ...issue };
      context.addIssue(forwarded);
    }
  }
}
// Keep named fields inspectable while accepting only one complete, strict owner variant.
/** Accept either a personal or company refresh without mixing the two ownership rules. */
export const connectionRefreshedRecordSchema = connectionRefreshedDataSchema.extend({
  userId: id.optional(), siloId: connectionId.optional(), custodianId: connectionId.optional(),
  activation: z.union([connectionActivationSchema,
    companyConnectionRefreshedDataSchema.shape.activation]).optional(),
}).superRefine(checkRefreshedRecord);
