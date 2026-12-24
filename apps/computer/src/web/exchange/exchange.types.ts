/** @file Describe the shell request and the success or refusal that the bridge publishes. */
import type { z } from 'zod';

import type { WebFetchResult } from '../web-fetch.types.ts';
import type { inputSchema } from './contract.ts';

/** Validated page request from the command line. */
export type WebRequest = z.infer<typeof inputSchema>;
/** Fetch one authorised page or reject with a failure. */
export type WebRequestHandler = (input: WebRequest) => Promise<WebFetchResult>;

/** Reasons that a Web command may receive a refusal. */
export type WebRefusalReason = 'invalid_request' | 'fetch_failed' | 'storage_full' | 'storage_failed';
/** Successful page data or a failure safe to display. */
export type WebReply = {
  /** Page returned by the approved site. */
  result: WebFetchResult
} | {
  /** Reason the page could not be returned. */
  reason: WebRefusalReason;
  /** Explanation for the person using the command. */
  error: string
};
