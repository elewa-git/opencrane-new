/** @file Check which operation and account a pending credential belongs to. */

import { z } from 'zod';

import { companyStage, personalStage, validationStage } from './connection-custody-values.ts';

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
  purpose: z.enum([personalStage, validationStage]),
  generation: positiveIntegerSchema,
  endpointDigest: digestSchema,
  operationId: connectionIdentifierSchema,
  expectedSequence: nonNegativeIntegerSchema,
  appendUntil: positiveIntegerSchema,
  attemptId: connectionIdentifierSchema.optional(),
  attemptDigest: digestSchema.optional(),
};
const stageSchema = z.strictObject(stageFields);
const personalOwnerFields = { userId: true } as const;
const stageWithoutPersonalOwnerSchema = stageSchema.omit(personalOwnerFields);
const companyStageFields = {
  ownerKind: z.literal(companyStage),
  purpose: z.literal(companyStage),
  custodianId: connectionIdentifierSchema,
  registrationRevision: positiveIntegerSchema,
  optInRevision: positiveIntegerSchema,
};
const companyStageSchema = stageWithoutPersonalOwnerSchema.extend(companyStageFields);
/** Check the ownership fields before looking up a pending credential. */
export const custodyStageSchema = z.union([stageSchema, companyStageSchema]);
