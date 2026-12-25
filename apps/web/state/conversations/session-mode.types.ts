/** @file Use the composer modes accepted by Protocol for both pending and saved messages. */

import { sessionDefaultsSchema } from '@opencrane/protocol-conversations/session-defaults';

/** Offer the modes checked by the server without treating a browser choice as permission. */
export const SessionExecutionMode = sessionDefaultsSchema.shape.executionMode.enum;

/** Keep draft and transcript modes in step with the checked session defaults. */
export type SessionExecutionMode = typeof SessionExecutionMode[keyof typeof SessionExecutionMode];
