/** @file Check the same computer status in inventory rows and shared assistant choices. */
import { z } from 'zod';

import { ComputerStatus } from './status.ts';

/** Reject a chat recovery indicator or an unrecognised status in a computer reply. */
export const computerStatusSchema = z.enum(ComputerStatus);
