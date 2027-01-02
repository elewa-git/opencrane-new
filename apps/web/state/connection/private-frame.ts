/** @file Exclude private replies and their clearance messages from retained browser history. */
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';
import { privateOutputClearedSchema, privateReplySchema } from '@opencrane/protocol-chat-feed';

/** Keep a checked private answer and its withdrawal out of every retained chat history. */
export function isPrivateFrame(message: ServerMessage)
{
  return message.type === privateReplySchema.shape.type.value
    || message.type === privateOutputClearedSchema.shape.type.value;
}
