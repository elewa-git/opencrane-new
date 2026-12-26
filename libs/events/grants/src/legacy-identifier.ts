/** @file Preserve the text used to look up grants and team receipts from older records. */
import { z } from 'zod';

/** Reproduce earlier grant and team receipt lookups. Use recordIdSchema for new record ids. */
export const legacyIdentifierTextSchema = z.preprocess(String, z.string());
