/** @file Keep private filenames compatible with the references stored by earlier installations. */

import { z } from 'zod';

const prefix = 'secret:provider-';
const namePattern = new RegExp('^' + prefix + '[a-f0-9]{64}$', 'u');
const text = z.string();

/** Require exactly one provider reference before accepting a command or opening a file. */
export const providerReferenceSchema = text.regex(namePattern);

/** Use the caller's existing digest or random name for the private copy. */
export function providerReference(name: string)
{
  return prefix + name;
}

/** Verify the entire reference before resolving a filename under the chosen directory. */
export function providerFilePath(directory: string, reference: string)
{
  const checked = providerReferenceSchema.parse(reference);
  const name = checked.slice(prefix.length);
  return `${directory}/${name}`;
}
