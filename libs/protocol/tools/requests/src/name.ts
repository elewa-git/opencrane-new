/** @file Check the catalogue name that identifies a tool before any agent uses it. */

import { z } from 'zod';

const text = z.string();
const unsafeNames = new Set(['constructor', '__proto__']);

/** Prevent a tool name from replacing a built-in property on a JavaScript object. */
function _safeName(name: string)
{
  return !unsafeNames.has(name);
}

const nameFormat = text.regex(/^[a-zA-Z0-9_.-]{1,128}$/u);

/** Accept the same tool names during discovery and an authorised identity check. */
export const toolNameSchema = nameFormat.refine(_safeName);
