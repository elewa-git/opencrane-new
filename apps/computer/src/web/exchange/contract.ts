/** @file Check the request a Computer shell can send to the bridge for a Web fetch. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

const maximumAddressCharacters = 4096;
const url = z.string();
const address = url.max(maximumAddressCharacters);

/** Accept only a conversation identifier and a bounded address from the shell. */
export const inputSchema = z.strictObject({
  conversation: recordIdSchema, url: address,
});

/** Explain why the shell could not receive the page it requested. */
export const WebRefusal = {
  /** The command did not supply a complete, valid request file. */
  InvalidRequest: 'invalid_request',
  /** The bridge could not fetch the page under the current grant. */
  FetchFailed: 'fetch_failed',
  /** The page would leave too little space for other replies. */
  StorageFull: 'storage_full',
  /** The bridge could not save the reply in the shared directory. */
  StorageFailed: 'storage_failed',
} as const;
