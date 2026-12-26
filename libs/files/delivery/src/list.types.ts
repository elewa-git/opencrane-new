/** @file Describe file list access and the rows needed to verify uploaded files. */
import type { fileUploadedDataSchema } from '@opencrane/events/file-events';
import type { ParticipationOptions } from '@opencrane/people/group-options';

/** Read saved uploads and projection progress for the silo after Server checks membership. */
export type FileListOptions = Pick<ParticipationOptions, 'store' | 'db' | 'silo'>;

/** Match the two projection positions to the latest upload still missing from the list. */
export type UploadProgress = {
  /** Read the last position processed by the file projection. */
  applied: string;
  /** Read the last position processed by the conversation projection. */
  projected: string;
  /** Identify the latest upload between those positions or null if there is none. */
  upload: string | null;
};

/** Use the projected path to locate an upload and verify it against its saved event. */
export type UploadRow = {
  /** PostgreSQL returns the event position as a decimal string. */
  position: string;
  /** Check the projected data with the upload schema before using its file name or ID. */
  data: ReturnType<typeof fileUploadedDataSchema.parse>;
};
