/** @file Validate the file and approval replies returned to a current participant. */

import { z } from 'zod';

import { messageObjectSchema } from '@opencrane/protocol-json';
import { approvalCardsSchema } from '@opencrane/protocol-tools-approvals';

/** Keep every returned field when checking the files available to a reader. */
const downloadPath = z.object({ path: z.string() });
const listedFile = downloadPath.and(messageObjectSchema);

/** Check the file list before using the paths offered for download. */
export const listedFiles = z.object({ rows: z.array(listedFile) });

/** Check the approval cards visible to the current reader. */
export const reviews = z.object({ cards: approvalCardsSchema });
