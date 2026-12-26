/** @file Check the creation and refresh of personal and company tool accounts. */
import { z } from 'zod';

import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { id } from '@opencrane/events-fields';
import { recordIdSchema as connectionId } from '@opencrane/events-fields/ids';

import {
  ConnectionOwner,
  digestSchema,
  expectedSequenceSchema,
  revisionSchema,
  scopesSchema,
  timestampSchema,
} from './identifiers.ts';
import { secretRefSchema } from './secret-reference.ts';

/** Name the changes that save a credential reference for an account. */
export const AccountEventType = {
  /** Record a new personal or company account. */
  Created: 'connection.created',
  /** Replace a credential reference for an existing account. */
  Refreshed: 'connection.refreshed',
} as const;

/** Explain how a credential became available for this generation. */
export const ActivationReason = {
  /** Store the first bearer token supplied by the owner. */
  BearerCreate: 'bearer_create',
  /** Replace the bearer token for a previously saved account. */
  BearerRotation: 'bearer_rotation',
  /** Save the account verified during the sign-in exchange. */
  OAuthConfirmed: 'oauth_confirmed',
} as const;

const maximumIssuerLength = 2048;
const maximumToolNameLength = 128;
const firstGeneration = 1;
const nextGeneration = firstGeneration + 1;
const emptyStream = 0;
const integer = z.int();
const text = z.string();
const url = z.url();
const personal = z.literal(ConnectionOwner.Personal);
const company = z.literal(ConnectionOwner.Company);
const confirmed = z.literal(ActivationReason.OAuthConfirmed);

const activationFields = z.strictObject({
  connectionId,
  ownerKind: personal,
  purpose: personal,
  generation: revisionSchema,
  uid: connectionId,
  resourceVersion: connectionId,
  endpointDigest: digestSchema,
  operationId: connectionId,
  changedBy: connectionId,
  expectedSequence: expectedSequenceSchema,
  appendUntil: timestampSchema,
});

/** Require the same printable account identifier in a verified reply and a saved activation. */
export const connectionSubjectSchema = text.regex(/^[\x21-\x7e]{1,255}$/u);

const connectionAccountSchema = z.strictObject({
  issuer: url.max(maximumIssuerLength),
  subject: connectionSubjectSchema,
  scopes: scopesSchema,
  expiresAt: timestampSchema,
});

const verification = z.strictObject({
  toolName: id.max(maximumToolNameLength),
  toolRevision: digestSchema,
  account: connectionAccountSchema,
});

const bearerActivationSchema = activationFields.extend({
  reason: z.enum([ActivationReason.BearerCreate, ActivationReason.BearerRotation]),
  verification: verification.optional(),
});

const canRefresh = z.boolean();
const oauthActivationSchema = activationFields.extend({
  reason: confirmed,
  configurationDigest: digestSchema.optional(),
  refreshable: canRefresh.optional(),
  account: connectionAccountSchema,
});

const connectionActivationSchema = z.discriminatedUnion('reason', [
  bearerActivationSchema,
  oauthActivationSchema,
]);

const personalProfile = z.object({
  userId: id,
  serverId: id,
  profile: id,
  secretRef: secretRefSchema,
  activation: connectionActivationSchema.optional(),
});

/** Accept personal profiles saved before activation details were recorded. */
export const connectionCreatedDataSchema = personalProfile.strict();

/** Require activation details before a saved personal profile can identify a credential generation. */
export const personalCreationSchema = connectionCreatedDataSchema.required({ activation: true });

/** Read a personal activation only from its own profile stream. Return null on mismatch. */
export function personalConnectionCreation(event: EventEnvelope)
{
  if (event.type !== AccountEventType.Created)
    return null;

  const parsed = personalCreationSchema.safeParse(event.data);
  if (!parsed.success)
    return null;

  const profile = parsed.data;
  const stream = `connection-${profile.userId}-${profile.serverId}-${profile.profile}`;
  if (event.subject !== stream)
    return null;

  return profile;
}

const companyActivation = activationFields.extend({
  ownerKind: company,
  purpose: company,
  generation: z.literal(firstGeneration),
  expectedSequence: z.literal(emptyStream),
  reason: z.literal(ActivationReason.BearerCreate),
  registrationRevision: revisionSchema,
  optInRevision: revisionSchema,
});

/** Check the first company credential against its registration and opt-in revisions. */
export const companyConnectionCreatedDataSchema = z.strictObject({
  siloId: connectionId,
  custodianId: connectionId,
  serverId: connectionId,
  profile: connectionId,
  secretRef: secretRefSchema,
  activation: companyActivation,
});

const verifiedActivation = companyActivation.extend({
  reason: confirmed,
  configurationDigest: digestSchema,
  account: connectionAccountSchema,
});

/** Require the verified account and OAuth settings for a company connection. */
export const companyConnectionVerifiedDataSchema = companyConnectionCreatedDataSchema.extend({
  activation: verifiedActivation,
});

/** Accept a personal account, a company bearer token or a verified company sign-in. */
export const connectionCreatedRecordSchema = z.union([
  connectionCreatedDataSchema,
  companyConnectionCreatedDataSchema,
  companyConnectionVerifiedDataSchema,
]);

const refreshedActivation = companyActivation.extend({
  generation: integer.min(nextGeneration),
  expectedSequence: revisionSchema,
  reason: z.literal(ActivationReason.BearerRotation),
});

/** Require the previous company profile position when rotating a bearer token. */
export const companyConnectionRefreshedDataSchema = companyConnectionCreatedDataSchema.extend({
  activation: refreshedActivation,
});

/** Read a refreshed personal profile, including older records without activation details. */
export const connectionRefreshedDataSchema = connectionCreatedDataSchema.extend({
  activation: connectionActivationSchema.optional(),
});

const refreshedAccount = z.union([connectionActivationSchema, refreshedActivation]);
const refreshFields = connectionRefreshedDataSchema.extend({
  userId: id.optional(),
  siloId: connectionId.optional(),
  custodianId: connectionId.optional(),
  activation: refreshedAccount.optional(),
});

/** Report all invalid fields using the rules for the recorded owner. */
function checkRefreshedRecord(
  value: z.infer<typeof refreshFields>,
  context: z.RefinementCtx,
)
{
  const isCompany = 'siloId' in value || 'custodianId' in value;
  const schema = isCompany ? companyConnectionRefreshedDataSchema : connectionRefreshedDataSchema;
  const result = schema.safeParse(value);
  if (!result.success)
  {
    for (const issue of result.error.issues)
    {
      const forwarded = { ...issue };
      context.addIssue(forwarded);
    }
  }
}

/** Accept a personal or company refresh and keep field names visible to the event checks. */
export const connectionRefreshedRecordSchema = refreshFields.superRefine(checkRefreshedRecord);
