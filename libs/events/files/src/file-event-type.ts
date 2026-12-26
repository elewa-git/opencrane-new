/** @file Name the file records used by access checks, conversation readers and replay. */

/** Distinguish the scan result from the Computer’s later acknowledgement. */
export const FileEventType = {
  /** Bind a turn to the list of files it is about to publish. */
  PublicationStarted: 'agent.file_publication_started',
  /** Record a scanned file and its storage location. */
  Uploaded: 'file.uploaded',
  /** Report a failed scan without making the file available. */
  Rejected: 'file.rejected',
  /** Confirm that the Computer handled the file without overwriting edits. */
  Delivered: 'file.delivered',
} as const;
