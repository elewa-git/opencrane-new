import { privateOutputClearedSchema, privateReplySchema, type ServerMessage } from '@opencrane/protocol';

/** Keep a checked private answer and its withdrawal out of every retained chat history. */
export function isPrivateFrame(message: ServerMessage)
{
  return message.type === privateReplySchema.shape.type.value
    || message.type === privateOutputClearedSchema.shape.type.value;
}
