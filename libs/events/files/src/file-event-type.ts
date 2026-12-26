/** @file Name the file records used by access checks, conversation readers and replay. */

/** Distinguish the scan result from the Computer’s later acknowledgement. */
export const FileEventType = {
  /** Bind a turn to the list of files it is about to publish. */
  PublicationStarted: 'agent.file_publication_started',
  /** Describe the change to a workspace path or report a publication refusal. */
  Changed: 'agent.file_changed',
  /** Record a scanned file and its storage location. */
  Uploaded: 'file.uploaded',
  /** Report a failed scan without making the file available. */
  Rejected: 'file.rejected',
  /** Confirm that the Computer handled the file without overwriting edits. */
  Delivered: 'file.delivered',
} as const;

/** Describe what the assistant did to a workspace file during one turn. */
export const FileChangeType = {
  /** Record that the file appeared at this path. */
  Created: 'created',
  /** Record an edit to the existing file. */
  Modified: 'modified',
  /** Mark a file as removed, including when publication was refused. */
  Deleted: 'deleted',
} as const;
