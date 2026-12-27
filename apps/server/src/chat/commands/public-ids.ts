/** @file Keep internal routine session ids out of public chat requests. */
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import { isPublicChatId } from '@opencrane/conversations-sessions-access/public-id';
import { chatIdSchema as id } from '@opencrane/events-conversations/ids';

const publicChatId = id.refine(isPublicChatId, 'Reserved routine session prefix');

/** Refuse a reserved conversation or command id in the URL before reading chat history. */
export const parameters = z.object({
  conversationId: publicChatId.optional(), commandId: publicChatId.optional(),
});
const publicCommandIds = z.object({ id: publicChatId, conversationId: publicChatId.optional() });

/** Reject internal session ids in a submitted command after checking the caller's access. */
export function validatePublicCommandIds(request: FastifyRequest)
{
  if (request.method === 'POST') {
    publicCommandIds.parse(request.body);
  }
}
