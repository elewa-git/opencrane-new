import type { ChatGptResult } from '@opencrane/protocol';

/** Only the initial sign-in request can cause a redirect. Keep it out of the plan display. */
export type Status = Exclude<ChatGptResult, { status: 'redirect' }>;

/** A read, consent or disconnect uses the same private connection. */
export type Action = 'status' | 'start' | 'disconnect';

/** Return to the page where the member started consent. */
export type ReturnPage = 'spending' | 'account';
