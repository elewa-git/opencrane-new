/** @file Check the shared assistant replies used by group admins and the private session picker. */
import { z } from 'zod';

import { assistantCreatedDataSchema } from '@opencrane/events-agents';
import { AssistantGrantResource, AssistantKind } from '@opencrane/events-agents/kinds';
import { computerStatusSchema } from '@opencrane/protocol-computers-inventory/status-schema';
import { messageJsonSchema } from '@opencrane/protocol-json';
import {
  appendStatusSchema, projectionProgressSchema,
} from '@opencrane/protocol-record-receipts/progress';

const name = assistantCreatedDataSchema.shape.name.unwrap();

/** Let the creation form use the limits checked when saving an assistant. */
export const sharedAssistantNameLength = {
  /** Measure the name after trimming spaces on both ends. */
  minimum: name.minLength,
  /** Limit the form field and review to the longest name the command accepts. */
  maximum: name.maxLength,
} as const;

const text = z.string();
const optionalText = text.optional();
const flag = z.boolean();
const resourceKinds = Object.values(AssistantGrantResource);

// A saved identifier can predate the checks applied to new grants.
const grant = z.object({ resourceType: z.enum(resourceKinds), resourceId: text });
const grants = z.array(grant);
const assistantFields = z.object({
  assistantId: text,
  ownerId: text,
  kind: z.literal(AssistantKind.Team),
  computerId: text.nullable(),
  generation: z.number(),
  status: computerStatusSchema,
  changedAt: text,
  name: optionalText,
  grants: grants.optional(),
  payingGroupId: optionalText,
  canStartSession: flag,
  busy: flag,
});
const assistantRowSchema = assistantFields.catchall(messageJsonSchema);

/** Keep the details that a group admin can inspect for each assistant. */
export const sharedAssistantListSchema = z.object({ rows: z.array(assistantRowSchema) });

// The member picker reads the same list without keeping administrative grants or extra fields.
const sessionFields = assistantRowSchema.omit({ grants: true });
const sessionAssistant = z.object(sessionFields.shape);
/** Read the member’s choices without keeping administrative grants or extra fields. */
export const sessionAssistantListSchema = z.object({ rows: z.array(sessionAssistant) });

const modelFields = z.object({ id: text, retired: flag.optional() });
const model = modelFields.catchall(messageJsonSchema);

/** List model identifiers and recognise those that can no longer be selected. */
export const sharedAssistantModelsSchema = z.object({ models: z.array(model) });

/** Identify the saved change before asking whether it has been applied. */
export const sharedAssistantReceiptSchema = z.object({
  status: appendStatusSchema,
  assistantId: text,
  sequence: z.number(),
  changeId: text,
});

/** Check progress in both the content and permission services. */
export const sharedAssistantChangeSchema = sharedAssistantReceiptSchema.extend({
  projection: projectionProgressSchema,
});
