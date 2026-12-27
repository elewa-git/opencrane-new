/** @file Check the silo and conversation packed into the name of a cached access summary. */
import { z } from 'zod';

const readerIdentityFields = [z.string(), z.string()] as const;

/** Read the silo first and the conversation second. */
export const readerIdentity = z.tuple(readerIdentityFields);
