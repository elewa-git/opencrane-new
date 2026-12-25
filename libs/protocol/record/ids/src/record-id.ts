/** @file Validate record references from links, form fields and browser storage. */

import { recordIdPattern } from '@opencrane/events-fields/ids';

/** Accept only a present ID in the exact format used for saved records. */
export function isRecordId(value: string | null | undefined): value is string
{
  return typeof value === 'string' && recordIdPattern.test(value);
}
