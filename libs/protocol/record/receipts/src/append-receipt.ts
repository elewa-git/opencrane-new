/** @file Check the event position returned after a save and the file identity for an attachment. */

import { z } from 'zod';
import { fileUploadedDataSchema } from '@opencrane/events/file-events';

import { appendStatusSchema } from './progress.ts';

const integer = z.int();
const savedPosition = integer.positive();

/** Confirm that a command was recorded and can be checked at a positive stream position. */
export const appendReceiptSchema = z.object({
  status: appendStatusSchema,
  sequence: savedPosition,
});

/** Identify the saved upload or screenshot and preserve any warning from the scanner. */
export const fileUploadReceiptSchema = appendReceiptSchema.extend({
  fileId: fileUploadedDataSchema.shape.fileId,
  scanWarning: fileUploadedDataSchema.shape.scanWarning,
});
