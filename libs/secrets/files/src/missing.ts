/** @file Distinguish absent private files from storage or permission failures. */

import { z } from 'zod';

/** Node reports this code when the requested file or a parent directory is absent. */
const missingFileCode = 'ENOENT';

/** Only a missing file allows a reader to treat a private record as absent. */
export const missingFile = z.object({ code: z.literal(missingFileCode) });
