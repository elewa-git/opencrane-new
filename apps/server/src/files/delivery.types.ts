/** @file Describe the file frames Server sends and the outcome Computer acknowledges. */

import type { FileFrame } from '@opencrane/events/file-delivery';
import type {
  fileDeliveredDataSchema,
  fileUploadedDataSchema,
} from '@opencrane/events/file-events';
import type { z } from 'zod';

/** Send exactly the file whose size, ownership and digest the chat bridge checked. */
export type DeliveryFile = z.output<typeof fileUploadedDataSchema>;

/** An older computer can omit the outcome, but the bridge always returns one. */
export type DeliveryOutcome = NonNullable<z.output<typeof fileDeliveredDataSchema>['outcome']>;

/** Only the computer can send a receipt. */
export type OutgoingFileFrame =
  | ({ type: typeof FileFrame.Begin } & DeliveryFile)
  | { type: typeof FileFrame.Chunk; offset: number; bytes: string }
  | { type: typeof FileFrame.End };
