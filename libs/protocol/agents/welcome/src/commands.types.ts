/** @file Describe the saved welcome and the changes a member can make to it. */

import type { z } from 'zod';
import type { welcomeCommandSchema } from './welcome-commands.ts';
import type { savedWelcomeSchema, welcomeArchiveCommandSchema } from './welcome.ts';

/** Use the operation to distinguish a start from an answer to a saved question. */
export type WelcomeCommand = z.input<typeof welcomeCommandSchema>;

/** Apply an archive choice to the last position the member saw. */
export type WelcomeArchiveCommand = z.input<typeof welcomeArchiveCommandSchema>;

/** Use these checked fields to reopen the current welcome after a reload. */
export type SavedWelcome = z.infer<typeof savedWelcomeSchema>;
