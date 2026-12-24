import type {
  fileDeliveredDataSchema,
  fileUploadedDataSchema,
} from '@opencrane/events/file-events';
import type { z } from 'zod';

/** Send exactly the file whose size, ownership and digest the chat bridge checked. */
export type DeliveryFile = z.output<typeof fileUploadedDataSchema>;

/** An older computer can omit the outcome, but the bridge always returns one. */
export type DeliveryOutcome = NonNullable<z.output<typeof fileDeliveredDataSchema>['outcome']>;

/** Distinguish the transfer messages from other traffic on the shared socket. */
export const FileFrame = {
  /** Identify the upload before sending its bytes. */
  Begin: 'file_begin',
  /** Carry the next block of bytes and its offset in the original file. */
  Chunk: 'file_chunk',
  /** Ask the computer to check the complete file. */
  End: 'file_end',
  /** Confirm the digest and whether the computer kept an existing copy. */
  Received: 'file_received',
} as const;

/** Only the computer can send a receipt. */
export type OutgoingFileFrame =
  | ({ type: typeof FileFrame.Begin } & DeliveryFile)
  | { type: typeof FileFrame.Chunk; offset: number; bytes: string }
  | { type: typeof FileFrame.End };
