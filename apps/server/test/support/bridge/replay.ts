/** @file Check Computer replay fields and count the queries used to recover them. */

import type { Query } from '@opencrane/projections';
import { vi } from 'vitest';
import { z } from 'zod';
import { threadRequest } from '../shared-assistant-messages.ts';

// Preserve extra fields so the exact delivery check can detect an unexpected disclosure.
const textInput = z.object({
  type: z.literal('text'),
  text: z.string(),
  text_elements: z.array(z.json()),
}).catchall(z.json());
export const replayedInput = z.object({ input: z.array(textInput) });
export type ReplayedInput = z.output<typeof replayedInput>['input'];

export const selectedThread = threadRequest.extend({ model: z.string() });
export type SelectedThread = z.output<typeof selectedThread>;

/** Repeat the same report and then change the text to check sequence reuse. */
export interface ReplayedReport
{
  sequence: number;
  previousSequence: number;
  conversationId: string;
  turnId: string;
  assistantId: string;
  type: string;
  messageId: string;
  text: string;
}

type QueryArguments = Parameters<Query['query']>;

/** Count one pass when the bridge looks for conversations to deliver. */
export function isConversationQuery(call: Pick<QueryArguments, 0>): boolean
{
  return call[0].includes("type IN ('conversation.created'");
}

/** Observe four complete passes and stop before the fifth can change the read counts. */
export function observeFourPasses(db: Query, stop: AbortController, reason: string)
{
  const query = db.query.bind(db);
  let pass = 0;

  /** Forward the original parameter values and deadline to PostgreSQL. */
  async function countPass<Parameter>(
    ...args: [sql: string, values?: Parameter[], options?: QueryArguments[2]]
  )
  {
    if (isConversationQuery(args))
    {
      pass++;
      if (pass === 5)
      {
        stop.abort();
        throw new Error(reason);
      }
    }
    return query(...args);
  }

  const queries = vi.spyOn(db, 'query');
  queries.mockImplementation(countPass);

  /** Attribute each stream read to the poll that started it. */
  function currentPass(): number
  {
    return pass;
  }
  return currentPass;
}
