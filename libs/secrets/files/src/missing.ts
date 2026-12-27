/** @file Distinguish absent private files from storage or permission failures. */

import { z } from 'zod';

/** Only a missing file allows a reader to treat a private record as absent. */
export const missingFile = z.object({ code: z.literal('ENOENT') });
