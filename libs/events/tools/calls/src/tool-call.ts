/** @file Check tool names and call identifiers before an agent or gateway saves a report. */
import type { z } from 'zod';

const maximumTextLength = 200;
const excludedCharacters = /\p{C}/u;

/** Require a non-empty provider ID or tool name with no control or private-use characters. */
export function isToolCallText(value: z.core.util.JSONType | undefined): value is string
{
  if (typeof value !== 'string')
    return false;

  if (value.length < 1 || value.length > maximumTextLength)
    return false;

  return !excludedCharacters.test(value);
}
