import { z } from 'zod';

/** Reproduce earlier grant and team receipt lookups. Use recordIdSchema for new record ids. */
export const legacyIdentifierTextSchema = z.preprocess(String, z.string());
