import { chatChangeSchema, chatStateCommandSchema } from '@opencrane/protocol/chat';
import type { z } from 'zod';

/** Check the submitted join and position before inspecting a read or archive request. */
export function readStateCommand(body: string)
{
  return chatStateCommandSchema.parse(JSON.parse(body));
}

/** Show whether the original change and the permissions it needs have caught up. */
export function savedChatChangeResponse(change: z.output<typeof chatChangeSchema>): Response
{
  return Response.json(chatChangeSchema.parse(change));
}

/** Simulate a refused or missing change with no details about the conversation. */
export function failedChatChangeResponse(status: number): Response
{
  return new Response('{}', { status });
}
