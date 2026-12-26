/** @file Describe welcome requests, saved replies and the refusal that sends a member back. */

import type { z } from 'zod';
import type { welcomeCommandSchema } from './welcome-commands.ts';
import type { savedWelcomeSchema, welcomeArchiveCommandSchema } from './welcome.ts';

/** Use the operation to distinguish a start from an answer to a saved question. */
export type WelcomeCommand = z.input<typeof welcomeCommandSchema>;

/** Apply an archive choice to the last position the member saw. */
export type WelcomeArchiveCommand = z.input<typeof welcomeArchiveCommandSchema>;

/** Use these checked fields to reopen the current welcome after a reload. */
export type SavedWelcome = z.infer<typeof savedWelcomeSchema>;

/** Tell Web why welcome has to resume before personal chat can start. */
export const WelcomeRefusal = {
  /** Require the member to finish the saved welcome before starting a turn. */
  Required: 'welcome_required',
} as const;

/** Identify the refusal that sends a member back to an unfinished welcome. */
export type WelcomeRefusalReason = typeof WelcomeRefusal[keyof typeof WelcomeRefusal];
