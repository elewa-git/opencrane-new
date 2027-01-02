/** @file Describe the file frames Server sends and the outcome Computer acknowledges. */

import type { FileFrame } from '@opencrane/events-files/delivery';
import type {
  fileDeliveredDataSchema,
  fileUploadedDataSchema,
} from '@opencrane/events-files';
import type { z } from 'zod';

/** Send exactly the file whose size, ownership and digest the chat bridge checked. */
export type DeliveryFile = z.output<typeof fileUploadedDataSchema>;

/** An older computer can omit the outcome, but the bridge always returns one. */
export type DeliveryOutcome = NonNullable<z.output<typeof fileDeliveredDataSchema>['outcome']>;

/** Only the computer can send a receipt. */
export type OutgoingFileFrame =
  | ({
    /** Announce the file before its first bytes. */
    type: typeof FileFrame.Begin;
  } & DeliveryFile)
  | {
    /** Carry the next part of the announced file. */
    type: typeof FileFrame.Chunk;
    /** Give the position of this part, counted in bytes from the start of the file. */
    offset: number;
    /** Carry the part as text because the bridge sends JSON. */
    bytes: string;
  }
  | {
    /** Ask the computer to check the whole file and reply with a receipt. */
    type: typeof FileFrame.End;
  };
