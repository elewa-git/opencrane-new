/** @file Check reviewed updates that a member shares with the parent conversation. */
import { z } from 'zod';

import { MessageContentType } from '@opencrane/events-conversations-turns/fields';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { event } from '@opencrane/events-definitions';

/** Distinguish a reviewed final result from a progress update. */
export const ChildPublicationKind = {
  /** Require a reference to the result in the child conversation. */
  Final: 'final',
  /** Allow an update written directly by the person sharing progress. */
  Interim: 'interim',
} as const;

const integer = z.int();
const text = z.string();
const publication = z.strictObject({
  conversationId: chatIdSchema,
  publishedBy: chatIdSchema,
  childConversationId: chatIdSchema,
  reviewDigest: text.regex(/^[a-f0-9]{64}$/u),
  utterance: messagePostedDataSchema.shape.utterance,
  contentType: z.literal(MessageContentType.Text),
});

const sourcedPublication = publication.extend({
  publicationKind: z.enum(ChildPublicationKind),
  resultEventId: chatIdSchema,
  resultPosition: integer.positive(),
  turnId: chatIdSchema,
});

const humanInterimPublication = publication.extend({
  publicationKind: z.literal(ChildPublicationKind.Interim),
});

/** Require a complete result reference unless a person sends an interim update. */
export const childResultPublishedDataSchema = z.union([
  sourcedPublication, humanInterimPublication,
]);

const example = {
  conversationId: 'parent',
  publishedBy: 'alice',
  childConversationId: 'child',
  publicationKind: ChildPublicationKind.Final,
  resultEventId: 'result',
  resultPosition: 2,
  turnId: 'turn',
  reviewDigest: 'a'.repeat(64),
  utterance: 'Reviewed child result',
  contentType: MessageContentType.Text,
} as const;

/** Identify a child result that a person published to the parent conversation. */
export const childResultPublished = 'conversation.child_result_published';

/** Register a reviewed, plain text update on the immediate parent. */
export const childPublicationEvent = event(
  childResultPublished,
  'conversation',
  'A person published reviewed child text to its immediate parent.',
  childResultPublishedDataSchema,
  example,
);
