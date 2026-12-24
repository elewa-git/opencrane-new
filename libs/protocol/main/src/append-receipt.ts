/** @file Check the event position returned after a save and the file identity for an attachment. */

import { z } from 'zod';
import { fileUploadedDataSchema } from '@opencrane/events';

/** Confirm that a command was recorded and can be checked at a positive stream position. */
export const appendReceiptSchema = z.object({
  status: z.literal('appended'),
  sequence: z.int().positive(),
});

/** Identify the saved upload or screenshot and preserve any warning from the scanner. */
export const fileUploadReceiptSchema = appendReceiptSchema.extend({
  fileId: fileUploadedDataSchema.shape.fileId,
  scanWarning: fileUploadedDataSchema.shape.scanWarning,
});
