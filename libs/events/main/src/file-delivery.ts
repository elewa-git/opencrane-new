/** @file Define the messages exchanged by Server and Computer while delivering one upload. */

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

/** Tell the sender whether delivery wrote bytes or preserved an existing workspace copy. */
export const FileDeliveryOutcome = {
  /** Store the verified upload under its workspace name. */
  Saved: 'saved',
  /** Leave the workspace copy untouched when it already exists. */
  KeptExisting: 'kept_existing',
} as const;

/** Identify uploaded formats that supply text for the assistant's prompt. */
export const AttachmentMime = {
  /** Read the converted text from the neighbouring Markdown file. */
  Pdf: 'application/pdf',
  /** Read the uploaded bytes directly as text. */
  PlainText: 'text/plain',
} as const;
