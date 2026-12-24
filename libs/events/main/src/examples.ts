import { modelUsageSchema } from '@opencrane/events-models-usage';
import { conversationProseSchema } from '@opencrane/events-conversations-prose';
import { z } from 'zod';
import { centsSchema, digestSchema } from '@opencrane/events-fields';
import { fileUploadedDataSchema } from './file-events.ts';

// Retain readable message prose in the conversation event.
export const messagePostedDataSchema = z
  .object({
    conversationId: z.string().min(1),
    authorId: z.string().min(1),
    authorKind: z.enum(['human', 'agent', 'system']),
    utterance: conversationProseSchema,
    contentType: z.enum(['text', 'markdown']),
    attachmentIds: z.array(fileUploadedDataSchema.shape.fileId).max(100).optional(),
    executionMode: z.literal('memory_free').optional(),
    chatGptPlanRef: digestSchema.optional(),
  })
  .strict();

export type MessagePostedData = z.infer<typeof messagePostedDataSchema>;

// effect.observed — the gateway saw a real outbound call complete, and
// this is trusted evidence (as opposed to a computer's own self-report).
export const effectObservedDataSchema = z
  .object({
    permitId: z.string().min(1),
    computerId: z.string().min(1),
    // The tool that was called, e.g. "odoo.read" or a model name.
    tool: z.string().min(1),
    // What the call reached: a model, an MCP server, or a web domain.
    destination: z.string().min(1),
    // Integer euro cents, like budget.reserved and budget.settled: this is the
    // event the budget actor turns into budget.settled (settledCents), so it
    // has to be the same whole-cents shape, not a float in euros.
    costCents: centsSchema,
    outcome: z.enum(['success', 'error']),
    usage: modelUsageSchema.optional(),
  })
  .strict();

export type EffectObservedData = z.infer<typeof effectObservedDataSchema>;
