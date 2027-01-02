/** @file Check names and sizes before accepting files in a Computer workspace. */

import { recordIdPattern } from '@opencrane/events-fields/ids';
/** Maximum number of bytes accepted in a single upload. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** These checks keep untrusted identifiers and names inside their intended upload paths. */
export function isSafeId(value: string) {
  return recordIdPattern.test(value);
}

/** Reject names that could change the intended destination. */
export function isSafeFileName(value: string) {
  return /^[\w][\w .()-]{0,119}$/u.test(value);
}
