/** @file Check references a browser recovers from storage before it asks for tool status. */

import { recordIdPattern } from '@opencrane/events/ids';

/** Reject malformed references before putting them in a status request. */
export function isPublicationIdentifier(value: string | null): value is string
{
  return typeof value === 'string' && recordIdPattern.test(value);
}
