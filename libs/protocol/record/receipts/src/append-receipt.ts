/** @file Check save receipts and apply the file contract before and after an upload. */

import { z } from 'zod';
import { fileUploadedDataSchema, maximumFileBytes } from '@opencrane/events-files';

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

/** Let Web refuse an oversized file before creating a conversation to receive it. */
export function exceedsUploadLimit(bytes: number): boolean
{
  return bytes > maximumFileBytes;
}
