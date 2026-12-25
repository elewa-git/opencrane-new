/** @file Check identifiers before they become part of a conversation or its event subject. */
import { z } from 'zod';

const maximumIdentifierLength = 200;
const reservedProviderPrefix = 'provider-';
const identifier = z.string();
const nonEmpty = identifier.min(1);
const bounded = nonEmpty.max(maximumIdentifierLength);

/** Accept one chat identifier without spaces or characters that could change a NATS subject. */
export const chatIdSchema = bounded.regex(/^[^.*>\s]+$/u);

/** Keep the prefix for provider records out of user conversations. */
function isUserConversation(id: string)
{
  return !id.startsWith(reservedProviderPrefix);
}

/** Require a chat identifier outside the reserved provider namespace. */
export const conversationId = chatIdSchema.refine(isUserConversation, 'Reserved conversation prefix');
