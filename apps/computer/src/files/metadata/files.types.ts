/** @file Describe files entering a Computer and scanner results leaving its workspace. */

/** Metadata that describes the completed file expected by the receiver. */
export interface WorkspaceFile
{
  /** Conversation that owns the upload. */
  conversationId: string;
  /** Identity assigned to the transferred file. */
  fileId: string;
  /** Checked workspace name. */
  name: string;
  /** Expected length in bytes. */
  size: number;
  /** Expected digest of the complete file. */
  sha256: string;
}

/** A file ready to transfer or a record explaining why it was refused. */
export type Artifact = {
  /** Identity of the refused workspace file. */
  id: string;
  /** Reason the workspace scanner excluded this file. */
  reason: string
} | {
  /** Identity used for subsequent reads. */
  id: string;
  /** File name to offer in the conversation. */
  name: string;
  /** Length of the file in bytes. */
  size: number;
  /** Digest used to check the transferred contents. */
  sha256: string
};
