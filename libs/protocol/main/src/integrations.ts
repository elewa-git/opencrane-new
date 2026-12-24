/** @file Check integration settings and saved tool policies before the browser displays them. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { grantStateSchema } from '@opencrane/events-grants/changes';
import { granteeKindSchema } from '@opencrane/events-grants/recipients';
import { hostedImageCheckedSchema } from '@opencrane/events';
import { mcpConfigurationObservationSchema } from '@opencrane/events-tools-gateway';
import {
  ToolMode,
  accountModeSchema,
  toolModeSchema,
} from '@opencrane/events-tools-catalogue/modes';
import { mcpPublicationIntentDataSchema } from '@opencrane/events-tools-catalogue/publication';
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import { z } from 'zod';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';
import { projectionState as factProgress } from '@opencrane/protocol-record-receipts/progress';
import { toolGrantMembershipSchema } from '@opencrane/protocol-tools-access/membership';

export const sharedStateKindSchema = z.enum([
  'not_configured', 'draft', 'checking', 'needs_input', 'ready',
  'failed', 'unknown', 'access_changed', 'disabled',
]);

export const integrationRowSchema = z.object({
  serverId: z.string().min(1),
  name: z.string().min(1),
  source: z.object({
    kind: z.enum(['catalogue', 'remote_url', 'package']),
    label: z.string().min(1),
    detail: z.string().min(1),
  }).strict(),
  version: z.string().min(1),
  accountModel: z.string().min(1),
  toolsAllowed: z.number().int().nonnegative(),
  toolsTotal: z.number().int().nonnegative().nullable(),
  status: z.object({
    kind: sharedStateKindSchema,
    label: z.string().min(1),
    detail: z.string().min(1),
    safeToRetry: z.boolean().optional(),
  }).strict(),
}).strict();

export const integrationsResponseSchema = z.object({
  rows: z.array(integrationRowSchema),
  loadedAt: z.iso.datetime({ offset: true }),
}).strict();

export const integrationsRefusalSchema = z.object({
  status: z.literal('refused'),
  reason: z.enum(['no_session', 'wrong_silo', 'admin_required']),
  requiredRole: z.literal('Owner or Admin').optional(),
}).strict();

export type SharedStateKind = z.infer<typeof sharedStateKindSchema>;
export type IntegrationRow = z.infer<typeof integrationRowSchema>;
export type IntegrationsResponse = z.infer<typeof integrationsResponseSchema>;

const freeOfCharge = z.literal(0);
const suggestedMode = z.enum([ToolMode.Allow, ToolMode.Ask]);
const policyTool = z.object({
  name: z.string(),
  revision: z.string(),
  reviewed: z.boolean(),
  readOnly: z.boolean(),
  costCents: freeOfCharge.optional(),
  mode: toolModeSchema,
  suggestion: suggestedMode,
});

/** Read a server policy with its saved choices and the narrower suggestions shown at review. */
export const toolPolicySchema = z.object({
  silo: z.string().nullable().default(null), serverId: z.string().nullable().default(null),
  connectionId: z.string().nullable(), accountMode: accountModeSchema.nullable(),
  identityTool: z.string().min(1).max(128).optional(),
  startupReviewRequired: z.boolean().optional(), rejected: z.boolean().optional(),
  published: z.boolean(),
  driftHeld: z.boolean().optional(), reviewRevision: z.int().positive().optional(),
  publication: mcpPublicationIntentDataSchema.optional(),
  publicationRevision: z.int().positive().optional(),
  hostedRun: mcpServerDiscoveredDataSchema.shape.hostedRun.optional(),
  admissionExpiresAt: z.iso.datetime().optional(),
  configurationObservation: mcpConfigurationObservationSchema.optional(),
  sequence: z.int().nonnegative(),
  policyRevision: z.int().nonnegative().default(0),
  catalogue: mcpServerDiscoveredDataSchema.nullable().default(null),
  previousCatalogue: mcpServerDiscoveredDataSchema.nullable().default(null),
  checkedAt: z.iso.datetime().nullable().default(null),
  expiresAt: z.iso.datetime().nullable().default(null),
  tools: z.array(policyTool),
});
export type ToolPolicy = z.infer<typeof toolPolicySchema>;

export type ToolModeCommand = {
  commandId: string;
  connectionId: string | null;
  toolName: string;
  toolRevision: string;
  mode: ToolPolicy['tools'][number]['mode'];
  expectedSequence: number;
};

/** Read the reply status without trusting the nested policy before its own check. */
export const toolPolicyReplySchema = z.object({
  status: z.string(),
  policy: z.custom<object>(z.util.isObject).optional(),
});

/** An appended tool choice must include a complete saved policy. */
export function readSavedToolPolicy(rawReply: z.input<typeof toolPolicyReplySchema>): ToolPolicy
{
  const status = appendReceiptSchema.shape.status;
  if (!rawReply?.policy || !status.safeParse(rawReply.status).success)
    throw new Error('The save reply did not include a policy');
  return toolPolicySchema.parse(rawReply.policy);
}

export const hostedAdmissionSchema = z.strictObject({
  ...hostedImageCheckedSchema.shape,
  queuedAt: z.iso.datetime(),
  status: z.enum(['checking', 'rejected', 'unavailable', 'admitted', 'expired']),
  checks: hostedImageCheckedSchema.shape.checks.optional(),
});


const factId = recordIdSchema;
const factDate = z.iso.datetime({ offset: true });
const savedGrantFact = z.strictObject({
  granteeKind: granteeKindSchema, granteeId: factId,
  state: grantStateSchema, eventId: factId, eventTime: factDate,
  sequence: z.int().positive(), iam: factProgress, projection: factProgress,
  membershipStatus: toolGrantMembershipSchema,
});
const savedPublicationFact = z.strictObject({
  status: z.enum(['disabled', 'applying', 'unknown', 'ready']),
  changeRef: factId.optional(), requestedAt: factDate.optional(), observedAt: factDate.optional(),
  generation: z.int().positive().optional(),
  recordDigest: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  stage: z.enum(['read', 'preparation', 'observation', 'receipt']).optional(),
  reason: z.enum(['unavailable', 'not_prepared', 'not_current', 'deadline', 'not_observed']).optional(),
});
/** Check the installation and account facts shown with an integration's access settings. */
export const integrationFactsSchema = z.strictObject({
  serverId: factId, loadedAt: factDate,
  installed: z.strictObject({
    status: z.literal('registered'), eventId: factId, recordedAt: factDate,
    sequence: z.int().positive(),
  }),
  connected: z.strictObject({
    status: z.enum(['unknown', 'no_account_required', 'verification_unavailable']),
    accountMode: accountModeSchema.nullable(),
    connectionId: factId.nullable(), checkedAt: factDate.nullable(),
  }),
  allowedFor: z.strictObject({
    basis: z.literal('saved_grants'), complete: z.boolean(), grantTotal: z.int().nonnegative().nullable(),
    sequence: z.int().nonnegative(), projection: factProgress, iam: factProgress,
    grants: z.array(savedGrantFact).max(100),
  }),
  availability: z.strictObject({
    status: z.literal('unavailable'), reason: z.literal('requester_assistant_required'),
    policy: z.enum(['current', 'unavailable']), sequence: z.int().nonnegative(),
    reviewRevision: z.int().positive().nullable(), checkedAt: factDate.nullable(),
    expiresAt: factDate.nullable(), publication: savedPublicationFact,
  }),
});
