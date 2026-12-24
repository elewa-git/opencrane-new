/** @file Check the shared assistant replies used by group admins and the private session picker. */
import { z } from 'zod';

import { computerStatusSchema } from '@opencrane/protocol-computers-inventory/status-schema';

import { messageJsonSchema } from '@opencrane/protocol-json';

const text = z.string();
/** A group can share only a team assistant with its members. */
const team = 'team';
/** Grants cover models and tool servers selected by a group admin. */
const resourceKinds = ['model', 'mcp_server'] as const;
const grant = z.object({ resourceType: z.enum(resourceKinds), resourceId: text });
const assistantFields = z.object({
  assistantId: text,
  ownerId: text,
  kind: z.literal(team),
  computerId: text.nullable(),
  generation: z.number(),
  status: computerStatusSchema,
  changedAt: text,
  name: text.optional(),
  grants: z.optional(z.array(grant)),
  payingGroupId: text.optional(),
  canStartSession: z.boolean(),
  busy: z.boolean(),
});
const assistantRowSchema = assistantFields.catchall(messageJsonSchema);

/** Keep the details that a group admin can inspect for each assistant. */
const sharedAssistantListSchema = z.object({ rows: z.array(assistantRowSchema) });

// The member picker reads the same list without keeping administrative grants or extra fields.
const sessionFields = assistantRowSchema.omit({ grants: true });
const sessionAssistant = z.object(sessionFields.shape);
/** Read the member’s choices without keeping administrative grants or extra fields. */
export const sessionAssistantListSchema = z.object({ rows: z.array(sessionAssistant) });

/** List model identifiers and recognise those that can no longer be selected. */
const sharedAssistantModelsSchema = z.object({ models: z.array(z.object({
  id: z.string(), retired: z.boolean().optional(),
}).catchall(messageJsonSchema)) });
/** Identify the saved change before asking whether it has been applied. */
const sharedAssistantReceiptSchema = z.object({ status: z.literal('appended'), assistantId: z.string(),
  sequence: z.number(), changeId: z.string() });
/** Check progress in both the content and permission services. */
const sharedAssistantChangeSchema = sharedAssistantReceiptSchema.extend({ projection: z.object({
  content: z.enum(['current', 'applying']), iam: z.enum(['current', 'applying']),
}) });
/** Describe one resource the assistant may use. */
type SharedAssistantGrant = {
  /** Identify whether the grant covers a model or a tool server. */
  resourceType: 'model' | 'mcp_server';
  /** Link the grant to the resource selected by the admin. */
  resourceId: string
};
/** Describe one checked assistant with its current availability. */
type SharedAssistantRow = z.infer<typeof assistantRowSchema>;
/** Identify the new assistant, its owner and the group that will pay. */
type SharedAssistantCreateCommand = {
  /** Retain the original request identifier if its reply is lost. */
  commandId: string;
  /** Identify the proposed assistant on later status checks. */
  assistantId: string;
  /** Identify the group that will own the assistant. */
  groupId: string;
  /** Identify the group that will pay for its sessions. */
  payingGroupId: string;
  /** Show the member which assistant they can choose. */
  name: string;
  /** Request access only to the resources selected by the admin. */
  grants: SharedAssistantGrant[]
};

export {
  sharedAssistantListSchema, sharedAssistantModelsSchema,
  sharedAssistantReceiptSchema, sharedAssistantChangeSchema,
  type SharedAssistantRow, type SharedAssistantGrant, type SharedAssistantCreateCommand,
};
