/** @file Check Computer replay fields and count the queries used to recover them. */

import { vi } from 'vitest';
import { z } from 'zod';
import type { Query } from '@opencrane/projections/db';
import { threadRequest } from '../shared-assistant-messages.ts';

/** Expect one text item in the first turn, with no extra input or tools. */
export const textInputTag = 'text';

// Preserve extra fields so the exact delivery check can detect an unexpected disclosure.
const inputFields = z.object({
  type: z.literal(textInputTag),
  text: z.string(),
  text_elements: z.array(z.json()),
});
const textInput = inputFields.catchall(z.json());

/** Retain all message fields so the test sees unexpected private context. */
export const replayedInput = z.object({ input: z.array(textInput) });

/** Identify both the target thread and the requested provider model. */
export const selectedThread = threadRequest.extend({ model: z.string() });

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
