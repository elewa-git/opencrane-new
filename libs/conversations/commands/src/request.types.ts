/** @file Distinguish proposed chat fields from commands ready for access checks. */
import type { z } from 'zod';

import type { chatInput } from './request.ts';

/** Read only the fields that belong to one of the supported requests. */
type ProposedCommand = z.input<typeof chatInput>;

/** Select an assistant request before filling in the default session mode. */
type AssistantStart = Extract<ProposedCommand, { assistantId: string }>;

/** Select a post before the member's requested execution mode has been checked. */
type IncomingPost = Extract<ProposedCommand, { text: string }>;

/** Check a proposed session mode before accepting an assistant choice. */
type AssistantSubmission = Omit<AssistantStart, 'mode'> & {
  mode?: string | undefined;
};

/** Check the requested execution mode before the message can reach a Computer. */
type MessageSubmission = Omit<IncomingPost, 'executionMode'> & {
  executionMode?: string | undefined;
};

/** Accept a proposed mode from a caller before checking the whole command. */
export type ChatSubmission = ProposedCommand | AssistantSubmission | MessageSubmission;

/** Keep the exact validated choices for access checks, retries and writes. */
export type ChatCommand = z.infer<typeof chatInput>;
