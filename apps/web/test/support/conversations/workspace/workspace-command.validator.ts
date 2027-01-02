import { chatGptPlanOfferIdSchema } from '@opencrane/protocol-models-chatgpt/plan';
import { chatRowSchema, chatSubscribeSchema } from '@opencrane/protocol-chat-feed';
import { z } from 'zod';
import { readStateCommand } from '../conversation-change';
import { messageCommand } from '../workspace-message';

// A new session needs two chat ids even when the setup screen has no assigned assistant yet.
const chatId = chatSubscribeSchema.shape.conversationId;
const startSession = z.strictObject({
  id: messageCommand.shape.id,
  conversationId: chatId,
  assistantId: chatId,
  mode: z.literal('agent_session'),
});

const stopTurn = z.strictObject({
  id: messageCommand.shape.id,
  stopTurnId: chatRowSchema.shape.data.shape.turnId.unwrap(),
});

const sendMessage = messageCommand.extend({
  executionMode: z.literal('memory_free').optional(),
  useChatGptPlan: z.literal(true).optional(),
  chatGptPlanOfferId: chatGptPlanOfferIdSchema.optional(),
}).strict();

const messageRoute = /^\/api\/conversations\/[^/]+\/messages$/;
const stateRoute = /^\/api\/conversations\/[^/]+\/state$/;

const submitMessage = z.union([sendMessage, stopTurn]);

/** Check the actual JSON from the browser before a test can claim a request was sent. */
function readBody<Command>(body: string, schema: z.ZodType<Command>): Command
{
  return schema.parse(JSON.parse(body));
}

/** Identify the assistant and conversation used by a new upload or message. */
export function readSessionCreation(body: string)
{
  return readBody(body, startSession);
}

/** Require a message for a test that expects text or attachments to be sent. */
export function readPostedMessage(body: string)
{
  return readBody(body, sendMessage);
}

/** Reject the wrong command for a route before returning a simulated receipt. */
export function readWorkspacePost(path: string, body: string)
{
  if (path === '/api/conversations')
    return readSessionCreation(body);
  if (messageRoute.test(path))
    return readBody(body, submitMessage);
  if (stateRoute.test(path))
    return readStateCommand(body);
  throw new Error('Unexpected workspace command route');
}
