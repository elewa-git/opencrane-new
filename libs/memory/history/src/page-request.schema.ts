/** @file Set the limits for reading and saving facts and check a search before it runs. */
import { z } from 'zod';

import { memoryRevisionIdentitySchema } from '@opencrane/events-memory-records';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { memorySearchTerms } from '@opencrane/projections-memory-facts/search';

const identifier = recordIdSchema;

/** Accept text from a request or a saved row before stricter limits apply. */
export const text = z.string();

/** Mark a request that lists facts without searching for any words. */
export const emptySearch = '';
const cursorCharacters = 2_000;
const boundedCursor = text.max(cursorCharacters);

/** Keep the page cursor optional so a new query can start at its first match. */
export const readInput = z.strictObject({
  q: text.default(emptySearch), cursor: boundedCursor.optional(),
});

/** Accept only an encoded scope id in the request path. */
export const readParams = z.strictObject({ scopeId: memoryRevisionIdentitySchema.shape.scopeId });

/** Check the optional owner fields before deciding which scopes the member may open. */
export const scopeInput = z.strictObject({
  assistantId: identifier.optional(), groupId: identifier.optional(),
});

/** Keep Memory queries, pages and commands within their published limits. */
export const limits = {
  /** Allow this many UTF-8 bytes in one saved fact. */
  textBytes: 4_096,
  /** Include at most this many whole records or size notices. */
  pageFacts: 20,
  /** Count the final encoded page, including its cursor. */
  pageBytes: 16_384,
  /** Measure the query after Unicode normalisation. */
  queryBytes: 256,
  /** Count each part of a hyphenated term separately. */
  queryTerms: 8,
  /** Bound the original statements and messages behind one fact. */
  sources: 8,
  /** Bound the saved revisions on which one fact may depend. */
  dependencies: 32,
  /** Limit the complete command body before checking it. */
  commandBytes: 16_384,
};

/** Refuse oversized input and use the same literal words as the search index. */
export function searchTerms(query: string)
{
  const normalised = query.normalize('NFC');
  if (Buffer.byteLength(normalised) > limits.queryBytes) {
    throw new z.ZodError([]);
  }
  const groups = memorySearchTerms(normalised);
  const exactWords: string[] = [];
  const exactIdentifiers: string[] = [];
  const prefix: string[] = [];
  for (const group of groups) {
    const words = group.split('-');
    if (words.length === 1) {
      exactWords.push(group);
    } else {
      // The shared tokenizer allows only word characters and internal hyphens here.
      exactIdentifiers.push(`'${group}'`);
    }
    for (const word of words) {
      prefix.push(`${word}:*`);
    }
  }
  if (prefix.length > limits.queryTerms || (query.trim() !== emptySearch && prefix.length === 0)) {
    throw new z.ZodError([]);
  }
  return { exactWords: exactWords.join(' & ') || null,
    exactIdentifiers: exactIdentifiers.join(' & ') || null, prefix: prefix.join(' & ') };
}
