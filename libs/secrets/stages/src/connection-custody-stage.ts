/** @file Check which operation and account a pending credential belongs to. */

import { z } from 'zod';

const identifierTextSchema = z.string();
const nonEmptyIdentifierSchema = identifierTextSchema.min(1);
/** Keep operation and account identifiers within the storage limit. */
export const connectionIdentifierSchema = nonEmptyIdentifierSchema.max(200);
const digestTextSchema = z.string();
const digestSchema = digestTextSchema.regex(/^[a-f0-9]{64}$/u);
const integerSchema = z.int();
const positiveIntegerSchema = integerSchema.positive();
const nonNegativeIntegerSchema = integerSchema.nonnegative();
const stageFields = {
  siloId: connectionIdentifierSchema,
  userId: connectionIdentifierSchema,
  serverId: connectionIdentifierSchema,
  connectionId: connectionIdentifierSchema,
  profileId: connectionIdentifierSchema,
  purpose: z.enum(['personal', 'validation']),
  generation: positiveIntegerSchema,
  endpointDigest: digestSchema,
  operationId: connectionIdentifierSchema,
  expectedSequence: nonNegativeIntegerSchema,
  appendUntil: positiveIntegerSchema,
  attemptId: connectionIdentifierSchema.optional(),
  attemptDigest: digestSchema.optional(),
};
const stageSchema = z.strictObject(stageFields);
/** Describe a member’s sign-in attempt, key check or active credential. */
export type ConnectionStage = z.infer<typeof stageSchema>;
const personalOwnerFields = { userId: true } as const;
const stageWithoutPersonalOwnerSchema = stageSchema.omit(personalOwnerFields);
const companyStageFields = {
  ownerKind: z.literal('company'),
  purpose: z.literal('company'),
  custodianId: connectionIdentifierSchema,
  registrationRevision: positiveIntegerSchema,
  optInRevision: positiveIntegerSchema,
};
const companyStageSchema = stageWithoutPersonalOwnerSchema.extend(companyStageFields);
/** Bind an organisation credential to the custodian and policy revisions. */
export type CompanyConnectionStage = z.infer<typeof companyStageSchema>;
/** Allow storage to check both personal and organisation credentials. */
export type CustodyStage = ConnectionStage | CompanyConnectionStage;
/** Check the ownership fields before looking up a pending credential. */
export const custodyStageSchema = z.union([stageSchema, companyStageSchema]);
