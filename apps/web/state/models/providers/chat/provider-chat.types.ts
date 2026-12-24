/** @file Match each chat setup request with the route and positions needed to check it. */

import type { z } from 'zod';
import type { providerDrainStatusSchema, providerChatBindingsSchema } from '@opencrane/protocol-models-chat-default';

/** Take the paused flag and safe revision from the same read. */
export type Drain = z.output<typeof providerDrainStatusSchema>;

/** Use the last saved choice across providers when changing the chat default. */
export type Bindings = z.output<typeof providerChatBindingsSchema>;

/** Send each change to the route that checks its positions. */
export const ChatPath = {
  /** Read or change the current default. */
  Bindings: 'bindings',
  /** Pause new calls and check whether earlier calls have finished. */
  Drain: 'drain',
  /** Enable member chats after the pause. */
  SwitchOn: 'switch-on',
} as const;

/** Limit chat setup requests to the routes used by the provider service. */
export type ChatPath = typeof ChatPath[keyof typeof ChatPath];
