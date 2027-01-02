/** @file Check a request to withdraw remembered facts from a private turn. */
import { z } from 'zod';
import { recordIdSchema } from '@opencrane/events-fields/ids';

const identifier = recordIdSchema;
/** Require the exact turn and input. Leave out `causeId` when a fact expired or access was lost. */
export const requestSchema = z.strictObject({
  conversationId: identifier, turnId: identifier, threadId: identifier,
  inputGeneration: identifier, causeId: identifier.optional(),
});
