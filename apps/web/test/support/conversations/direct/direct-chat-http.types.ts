import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import type { z } from 'zod';
import type { submittedObject } from './direct-chat-command.validator';

/** Keep the JSON payload and cancellation signal seen by the test server. */
export interface RequestRecord
{
  /** The relative or absolute address passed to fetch. */
  url: string;
  /** Use GET when the caller omitted a method. */
  method: string;
  /** Keep all submitted fields so assertions can reject unexpected ones. */
  body?: z.output<typeof submittedObject>;
  /** Track whether a superseded read was cancelled. */
  signal: AbortSignal | null | undefined;
}

/** Let individual scenarios hold an operation or substitute its response. */
export type ReplyOverride = (request: RequestRecord) => Response | Promise<Response> | undefined;

/** Include partial replies and missing fields in fixtures that exercise refusals. */
export type DirectFixtureReply = Record<string, z.JSONType | ChatRow[] | undefined>;
