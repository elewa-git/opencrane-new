/** @file Check the access, tool explanations and departure details shown to a reviewer. */
import { z } from 'zod';

import {
  CheckedGrant, HistoryStatus, ProfileStatus, ReviewStatus, maximumToolExplanations,
} from './review-values.ts';

/** Distinguish a personal grant from access through a group or assistant. */
const grantSources = ['direct', 'group', 'assistant'] as const;
/** Separate permission to use a resource from permission to act for an assistant. */
const relations = ['use', 'acts_for'] as const;
/** Describe how the reviewed policy treats a tool call. */
const toolModes = ['allow', 'ask', 'block'] as const;

const text = z.string();
const optionalText = text.optional();
const nullableText = text.nullable();
const messages = z.array(text);
const integer = z.int();
const count = integer.nonnegative();
const timestamp = z.iso.datetime();
const nullableTime = timestamp.nullable();
const checkedGrant = z.enum(CheckedGrant);
const toolMode = z.enum(toolModes);
const review = z.enum(ReviewStatus);
const unavailable = z.literal(ReviewStatus.Unavailable);

const source = z.strictObject({
  kind: z.enum(grantSources),
  groupId: optionalText,
  granteeKind: optionalText,
  granteeId: optionalText,
  groupName: optionalText,
  eventId: text,
  sequence: integer.positive(),
  recordedAt: timestamp.optional(),
});
const sources = z.array(source);

const toolExplanationSchema = z.strictObject({
  assistantId: text,
  toolName: text,
  checkedAt: timestamp,
  person: checkedGrant,
  assistant: checkedGrant,
  actsFor: checkedGrant,
  profile: z.enum(ProfileStatus),
  mode: toolMode.nullable(),
  review,
  publication: unavailable,
  freshness: review,
  policySequence: count,
  policyRevision: count,
  catalogueCheckedAt: nullableTime,
  catalogueExpiresAt: nullableTime,
  availability: unavailable,
  reasons: messages,
});

const detailedToolAccessExplanation = toolExplanationSchema.extend({
  serverId: text,
  requesterId: text,
  sources,
  complete: z.boolean(),
  unavailableSections: messages,
  reviewRevision: text,
});
const missingGrantExplanation = z.strictObject({
  serverId: text,
  requesterId: text,
  assistantId: text,
  toolName: text,
  checkedAt: timestamp,
  person: checkedGrant,
  assistant: checkedGrant,
  actsFor: checkedGrant,
  reasons: messages,
  complete: z.literal(false),
  availability: unavailable,
});

/** Reject private grant or policy details in a missing-grant reply. */
export const toolAccessExplanationSchema = z.union([
  detailedToolAccessExplanation, missingGrantExplanation,
]);

const assistantGrant = z.strictObject({ assistantId: text, grant: checkedGrant });
const explanations = z.array(toolExplanationSchema);
const page = explanations.max(maximumToolExplanations);
const total = count.nullable();
const eligibility = z.strictObject({
  person: checkedGrant,
  assistants: z.array(assistantGrant),
  availability: unavailable,
  toolExplanations: page.optional(),
  toolExplanationTotal: total.optional(),
});
const accessRow = z.strictObject({
  resourceType: text,
  resourceId: text,
  label: optionalText,
  relation: z.enum(relations),
  sources,
  eligibility,
});
const rows = z.array(accessRow);

/** Keep the review time and missing checks with the list of recorded grants. */
export const memberAccessSchema = z.strictObject({
  checkedAt: timestamp,
  complete: z.boolean(),
  unavailableSections: messages,
  rows,
});

const versionAbsence = z.strictObject({
  status: z.enum(HistoryStatus),
  message: text,
});
const personalComputer = z.strictObject({
  assistantId: text,
  computerId: nullableText,
  status: text,
});
const retainedHistory = z.strictObject({
  count,
  firstAt: nullableText,
  lastAt: nullableText,
});
const reviewDetails = memberAccessSchema.omit({ rows: true });

/** Require the checked positions and removal decision for a departure review. */
export const memberDepartureSchema = reviewDetails.extend({
  memberSequence: count,
  ownershipSequence: count,
  reviewRevision: text,
  accessLost: rows,
  ownedSharedWork: z.array(text),
  routines: versionAbsence,
  personalConnections: versionAbsence,
  personalComputer: z.array(personalComputer),
  retainedHistory: retainedHistory.nullable(),
  permissions: z.strictObject({ remove: z.boolean() }),
});
