/** @file Check text shared by events before PostgreSQL stores it in JSONB. */
import { z } from 'zod';

/** Reject NUL characters and unpaired UTF-16 surrogates without changing valid text. */
function isStorageSafeText(value: string): boolean {
  // JSONB cannot store NUL or unpaired UTF-16 surrogates. Valid pairs remain allowed.
  return !value.includes('\u0000') && !/[\ud800-\udfff]/u.test(value);
}

/** Check storage compatibility before applying the length limit for an individual field. */
export const storageSafeTextSchema = z.string().refine(isStorageSafeText,
  'Text contains characters that cannot be stored');
