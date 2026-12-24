/** @file Check the access, tool explanations and departure details shown to a reviewer. */
import { z } from 'zod';

const checkedGrant = z.enum(['allowed', 'denied', 'unavailable']);
const source = z.object({
  kind: z.enum(['direct', 'group', 'assistant']), groupId: z.string().optional(),
  granteeKind: z.string().optional(), granteeId: z.string().optional(),
  groupName: z.string().optional(), eventId: z.string(), sequence: z.int().positive(),
  recordedAt: z.iso.datetime().optional(),
}).strict();
const toolExplanationSchema = z.object({
  assistantId: z.string(), toolName: z.string(), checkedAt: z.iso.datetime(),
  person: checkedGrant, assistant: checkedGrant, actsFor: checkedGrant,
  profile: z.enum(['not_required', 'absent_on_version', 'unsupported_history', 'unavailable']),
  mode: z.enum(['allow', 'ask', 'block']).nullable(),
  review: z.enum(['current', 'unavailable']), publication: z.literal('unavailable'),
  freshness: z.enum(['current', 'unavailable']),
  policySequence: z.int().nonnegative(), policyRevision: z.int().nonnegative(),
  catalogueCheckedAt: z.iso.datetime().nullable(), catalogueExpiresAt: z.iso.datetime().nullable(),
  availability: z.literal('unavailable'), reasons: z.array(z.string()),
}).strict();
const detailedToolAccessExplanation = toolExplanationSchema.extend({
  serverId: z.string(), requesterId: z.string(), sources: z.array(source),
  complete: z.boolean(), unavailableSections: z.array(z.string()), reviewRevision: z.string(),
}).strict();
const missingGrantExplanation = z.object({
  serverId: z.string(), requesterId: z.string(), assistantId: z.string(), toolName: z.string(),
  checkedAt: z.iso.datetime(), person: checkedGrant, assistant: checkedGrant, actsFor: checkedGrant,
  reasons: z.array(z.string()), complete: z.literal(false), availability: z.literal('unavailable'),
}).strict();
/** Reject private grant or policy details in a missing-grant reply. */
export const toolAccessExplanationSchema = z.union([
  detailedToolAccessExplanation, missingGrantExplanation,
]);
/** Describe the safe reply to a request to explain one tool. */
export type ToolAccessExplanation = z.infer<typeof toolAccessExplanationSchema>;
/** Describe the checked tool information a reviewer can see for one grant. */
export type ToolExplanation = z.infer<typeof toolExplanationSchema>;

const accessRow = z.object({
  resourceType: z.string(), resourceId: z.string(), label: z.string().optional(),
  relation: z.enum(['use', 'acts_for']), sources: z.array(source),
  eligibility: z.object({
    person: checkedGrant,
    assistants: z.array(z.object({ assistantId: z.string(), grant: checkedGrant }).strict()),
    availability: z.literal('unavailable'),
    toolExplanations: z.array(toolExplanationSchema).max(50).optional(),
    toolExplanationTotal: z.int().nonnegative().nullable().optional(),
  }).strict(),
}).strict();
/** Keep the review time and missing checks with the list of recorded grants. */
export const memberAccessSchema = z.object({
  checkedAt: z.iso.datetime(), complete: z.boolean(), unavailableSections: z.array(z.string()),
  rows: z.array(accessRow),
}).strict();
const versionAbsence = z.object({
  status: z.enum(['absent_on_version', 'unsupported_history', 'unavailable']), message: z.string(),
}).strict();
/** Require the checked positions and removal decision for a departure review. */
export const memberDepartureSchema = memberAccessSchema.omit({ rows: true }).extend({
  memberSequence: z.int().nonnegative(), ownershipSequence: z.int().nonnegative(),
  reviewRevision: z.string(), accessLost: z.array(accessRow),
  ownedSharedWork: z.array(z.string()), routines: versionAbsence,
  personalConnections: versionAbsence,
  personalComputer: z.array(z.object({
    assistantId: z.string(), computerId: z.string().nullable(), status: z.string(),
  }).strict()),
  retainedHistory: z.object({
    count: z.int().nonnegative(), firstAt: z.string().nullable(), lastAt: z.string().nullable(),
  }).strict().nullable(),
  permissions: z.object({ remove: z.boolean() }).strict(),
}).strict();
/** Describe one resource, how access arose and which permissions were checked. */
export type MemberAccessRow = z.infer<typeof accessRow>;
