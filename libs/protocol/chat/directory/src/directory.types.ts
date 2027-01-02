/** @file Describe the two kinds of entry in a member’s conversation list. */
import type { z } from 'zod';

import type { chatConversationSchema } from '@opencrane/protocol-conversations/rows';
import type { welcomeListRowSchema } from './directory.ts';

/** Describe the setup entry shown alongside a member’s conversations. */
export type WelcomeListRow = z.infer<typeof welcomeListRowSchema>;

/** Describe an ordinary conversation the member can open from the list. */
export type ChatConversation = z.infer<typeof chatConversationSchema>;
