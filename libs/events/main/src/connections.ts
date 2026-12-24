/** @file Check changes to personal and company accounts used to connect to tool servers. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import type { EventEnvelope } from './envelope.ts';

const id = z.string().min(1);
const digestSchema = z.string().regex(/^[0-9a-f]{64}$/u);
const secretRefSchema = z
  .string()
  .regex(
    /^secret:[A-Za-z0-9_-]+$/,
    'secretRef must be an opaque reference, e.g. "secret:<id>", never the credential value itself',
  );

// Keep old profiles readable. Require all activation details together for new generations.
const connectionId = recordIdSchema;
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

/** Identify the OAuth attempt opened for a personal connection. */
export const connectionOAuthStartedDataSchema = z.strictObject({
  userId: connectionId, serverId: connectionId, connectionId, profile: connectionId,
  attemptId: digestSchema, attemptDigest: digestSchema, stateDigest: digestSchema,
  secretRef: secretRefSchema, uid: connectionId, resourceVersion: connectionId,
  expectedSequence: z.literal(0), appendUntil: z.int().positive(),
});

/** Record which worker has claimed the OAuth consent or refresh exchange. */
export const connectionOAuthExchangeClaimedDataSchema = z.strictObject({
  userId: connectionId, serverId: connectionId, connectionId, profile: connectionId,
  attemptId: digestSchema, workerId: connectionId, purpose: z.enum(['consent', 'refresh']),
  secretRef: secretRefSchema, uid: connectionId, resourceVersion: connectionId,
  expectedSequence: z.int().positive(), appendUntil: z.int().positive(),
});

/** Identify the revoked personal profile and who revoked it. */
export const connectionRevokedDataSchema = z
  .object({ userId: id, serverId: id, profile: id, revokedBy: id,
    expectedSequence: z.int().nonnegative().optional(),
    reason: z.literal('owner_requested').optional() })
  .strict();

/** Require the administrator and profile position that authorised disabling access. */
export const connectionDisabledDataSchema = z.strictObject({
  userId: connectionId, serverId: connectionId, profile: connectionId,
  disabledBy: connectionId, expectedSequence: z.int().nonnegative(),
  reason: z.literal('admin_disabled'),
});

/** Close a pending credential change when its time to append has passed. */
export const connectionOperationClosedDataSchema = z.strictObject({
  userId: connectionId, serverId: connectionId, profile: connectionId,
  operationId: connectionId, generation: z.int().positive(),
  expectedSequence: z.int().nonnegative(), appendUntil: z.int().positive(),
  reason: z.literal('append_deadline_passed'),
});

const selectionFields = { userId: connectionId, serverId: connectionId, connectionId,
  expectedSequence: z.int().nonnegative() };
/** Check a profile choice or clear the recorded choice for a member. */
export const connectionSelectedDataSchema = z.union([
  z.strictObject({ ...selectionFields, action: z.literal('select'),
    profileId: connectionId, profileRevision: z.int().positive(),
    ownerKind: z.literal('personal').optional(),
    allowedAssistantIds: z.array(connectionId).max(100).optional() }),
  z.strictObject({ ...selectionFields, action: z.literal('select'),
    profileId: connectionId, profileRevision: z.int().positive(), ownerKind: z.literal('company'),
    siloId: connectionId, generation: z.int().positive(), accountDigest: digestSchema }),
  z.strictObject({ ...selectionFields, action: z.literal('clear') }),
]);

/** Record whether a company account is enabled for the specified server registration. */
export const companyOptInSetDataSchema = z.strictObject({
  serverId: connectionId, connectionId, registrationRevision: z.int().positive(),
  enabled: z.boolean(), changedBy: connectionId, expectedSequence: z.int().nonnegative(),
});

/** Bind an OAuth refresh to the settings, scopes and generation it started with. */
export const connectionRefreshStartedDataSchema = z.strictObject({
  userId: connectionId, serverId: connectionId, connectionId, profile: connectionId,
  attemptId: digestSchema, configurationDigest: digestSchema,
  generation: z.int().positive(), expectedSequence: z.int().positive(),
  scopes: z.array(z.string().regex(/^[\x21\x23-\x5b\x5d-\x7e]{1,200}$/u)).max(64),
});
