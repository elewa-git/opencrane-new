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

/** Describe what a virus scan established before a file could enter a workspace. */
export const FileScanResult = {
  /** The scanner found no malware using a current virus list. */
  Clean: 'clean',
  /** Reject a file in which the scanner detected malware. */
  Infected: 'infected',
  /** The scanner found no malware, but its virus list was out of date. */
  Outdated: 'outdated',
} as const;

/** Preserve the reason a document failed inspection without storing its contents. */
export const DocumentRefusal = {
  /** The service does not accept this file format. */
  UnsupportedFormat: 'unsupported_type',
  /** The contents do not match the declared format. */
  ContentMismatch: 'content_mismatch',
  /** The document can run a macro. */
  Macros: 'macros',
  /** An embedded object cannot be inspected safely. */
  EmbeddedObject: 'embedded_object',
  /** The document refers to an external resource. */
  ExternalLink: 'external_link',
  /** Encryption prevented inspection. */
  Encrypted: 'encrypted',
  /** The document exceeds the permitted byte count. */
  TooLarge: 'too_large',
  /** The document contains too many entries to inspect. */
  TooManyParts: 'too_many_parts',
  /** The reader could not verify the document structure. */
  InvalidFile: 'invalid_file',
  /** A name could lead outside the expected directory. */
  UnsafeName: 'unsafe_name',
} as const;
