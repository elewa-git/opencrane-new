/** @file Check reviewed updates that a member shares with the parent conversation. */
import { z } from 'zod';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { event } from '@opencrane/events-definitions';

const publication = z.strictObject({
  conversationId: chatIdSchema, publishedBy: chatIdSchema, childConversationId: chatIdSchema,
  reviewDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  utterance: messagePostedDataSchema.shape.utterance, contentType: z.literal('text'),
});
const sourcedPublication = publication.extend({
  publicationKind: z.enum(['final', 'interim']), resultEventId: chatIdSchema,
  resultPosition: z.int().positive(), turnId: chatIdSchema,
});
const humanInterimPublication = publication.extend({ publicationKind: z.literal('interim') });
/** Require a complete result reference unless a person sends an interim update. */
export const childResultPublishedDataSchema = z.union([
  sourcedPublication, humanInterimPublication,
]);
const example = { conversationId: 'parent', publishedBy: 'alice', childConversationId: 'child',
  publicationKind: 'final' as const, resultEventId: 'result', resultPosition: 2, turnId: 'turn',
  reviewDigest: 'a'.repeat(64), utterance: 'Reviewed child result',
  contentType: 'text' as const };
/** Register a reviewed, plain text update on the immediate parent. */
export const childPublicationEvent = event('conversation.child_result_published', 'conversation',
  'A person published reviewed child text to its immediate parent.',
  childResultPublishedDataSchema, example);
