/** @file Recognise an answer that has already been shared so a retry does not share it twice. */
import { ChatStream } from '@opencrane/events-conversations/identity';
import { sha256Hex as digest } from '@opencrane/events-digest';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  childResultPublishedDataSchema, childResultPublished,
} from '@opencrane/events-conversations-children/publication';
import type { ParticipationOptions } from '@opencrane/people-groups/options';
import { PrincipalKind } from '@opencrane/events-envelope';
import { AppendStatus } from '@opencrane/event-store-receipts';

import { PublicationFailure, type Binding, type PublishInput } from './publication.types.ts';
import { PublicationConflict } from './publication-refusal.logic.ts';

/** Return an earlier publication only if the command, person and reviewed text match. */
export function verifySaved(row: StoredEvent, options: ParticipationOptions, binding: Binding,
  input: PublishInput)
{
  const event = row.event;
  const parsed = childResultPublishedDataSchema.safeParse(event.data);
  if (!parsed.success || event.id !== input.id || event.silo !== options.silo ||
      event.subject !== `${ChatStream.Conversation}-${binding.parentConversationId}` ||
      event.type !== childResultPublished ||
      event.principal?.kind !== PrincipalKind.Human || event.principal.id !== binding.publishedBy ||
      parsed.data.publishedBy !== binding.publishedBy ||
      parsed.data.conversationId !== binding.parentConversationId ||
      parsed.data.childConversationId !== binding.childConversationId ||
      parsed.data.reviewDigest !== digest(input.review) ||
      conversationUtteranceSchema.parse(parsed.data) !== input.text)
  {
    throw new PublicationConflict(PublicationFailure.Stale);
  }
  return { status: AppendStatus.Appended, sequence: row.sequence };
}
