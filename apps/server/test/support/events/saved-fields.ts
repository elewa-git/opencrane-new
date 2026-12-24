/** @file Copy a saved record so Server tests can change one field before replay. */
import { z } from 'zod';

/** Read a mutable copy of the saved fields before a test alters a valid event. */
export const savedEventFields = z.record(z.string(), z.json());
