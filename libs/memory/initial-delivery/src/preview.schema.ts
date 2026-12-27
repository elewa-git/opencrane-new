/** @file Check the request for a preview and the saved records used to prepare it. */
import { z } from 'zod';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemoryFactKind } from '@opencrane/protocol-memory-reads/values';

const identifier = recordIdSchema;

/** Require the same conversation and turn that were admitted for this Computer. */
export const previewParams = z.strictObject({ conversationId: identifier, turnId: identifier });

/** Accept only a chat with an assistant and record who created it. */
export const sessionSchema = z.object({
  mode: z.literal(ConversationMode.Assistant), createdBy: identifier, assistantId: identifier,
});
/** Find out whether the assistant is personal or belongs to a team, and who owns it. */
export const assistantSchema = z.object({
  kind: z.enum(Object.values(AssistantKind)), ownerId: identifier,
});
/** Check who started the turn and which computer runs it. Only restricted turns receive facts. */
export const startSchema = z.object({
  computerId: identifier, conversationId: identifier, requesterId: identifier, threadId: identifier,
  executionMode: z.literal(TurnExecutionMode.Restricted),
});
const generationNumber = z.int();
/** Identify the current generation of the computer, so facts never go to an earlier one. */
export const lifecycleSchema = z.object({
  computerId: identifier, generation: generationNumber.positive(),
});
const text = z.string();
/** Check a row from the fact table before its text is opened. */
export const candidateSchema = z.object({
  memory_id: identifier,
  revision: z.coerce.number(),
  kind: z.enum(Object.values(MemoryFactKind)),
  ciphertext: text,
  key_id: text,
  expires_at: text.nullable(),
});
