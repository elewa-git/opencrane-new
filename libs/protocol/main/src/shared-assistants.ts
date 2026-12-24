import { z } from 'zod';
import { messageJsonSchema } from './message-json.ts';

const assistantRowSchema = z.object({
  assistantId: z.string(), ownerId: z.string(), kind: z.literal('team'),
  computerId: z.string().nullable(), generation: z.number(),
  status: z.enum(['claiming', 'starting', 'ready', 'suspended', 'lost', 'retired']),
  changedAt: z.string(), name: z.string().optional(), grants: z.array(z.object({
    resourceType: z.enum(['model', 'mcp_server']), resourceId: z.string(),
  })).optional(), payingGroupId: z.string().optional(), canStartSession: z.boolean(),
  busy: z.boolean(),
}).catchall(messageJsonSchema);
const sharedAssistantListSchema = z.object({ rows: z.array(assistantRowSchema) });

// The member picker reads the same list without keeping administrative grants or extra fields.
const sessionFields = assistantRowSchema.omit({ grants: true });
const sessionAssistant = z.object(sessionFields.shape);
export const sessionAssistantListSchema = z.object({ rows: z.array(sessionAssistant) });
export const SessionAssistantStatus = sessionAssistant.shape.status.enum;

const sharedAssistantModelsSchema = z.object({ models: z.array(z.object({
  id: z.string(), retired: z.boolean().optional(),
}).catchall(messageJsonSchema)) });
const sharedAssistantReceiptSchema = z.object({ status: z.literal('appended'), assistantId: z.string(),
  sequence: z.number(), changeId: z.string() });
const sharedAssistantChangeSchema = sharedAssistantReceiptSchema.extend({ projection: z.object({
  content: z.enum(['current', 'applying']), iam: z.enum(['current', 'applying']),
}) });
type SharedAssistantGrant = { resourceType: 'model' | 'mcp_server'; resourceId: string };
type SharedAssistantRow = z.infer<typeof assistantRowSchema>;
type SharedAssistantCreateCommand = { commandId: string; assistantId: string; groupId: string;
  payingGroupId: string; name: string; grants: SharedAssistantGrant[] };

export {
  sharedAssistantListSchema, sharedAssistantModelsSchema,
  sharedAssistantReceiptSchema, sharedAssistantChangeSchema,
  type SharedAssistantRow, type SharedAssistantGrant, type SharedAssistantCreateCommand,
};
