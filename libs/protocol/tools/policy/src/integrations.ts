/** @file Check integration settings and saved tool policies before the browser displays them. */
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
/** Describe the saved modes and the catalogue an admin can review for one tool server. */
export type ToolPolicy = z.infer<typeof toolPolicySchema>;

/** Request a mode change for one revision of a tool on the reviewed connection. */
export type ToolModeCommand = {
  /** Identify this save so a repeated request can be recognised. */
  commandId: string;
  /** Identify the reviewed connection, or use null when there is none. */
  connectionId: string | null;
  /** Select the tool by its name in the reviewed catalogue. */
  toolName: string;
  /** Keep the choice tied to the version the admin saw. */
  toolRevision: string;
  /** Choose whether to allow, ask about or block calls to this tool. */
  mode: ToolPolicy['tools'][number]['mode'];
  /** Reject the change if the saved policy has advanced since the review. */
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
