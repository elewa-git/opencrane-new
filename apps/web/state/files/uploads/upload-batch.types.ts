/** @file Describe each selected file from the first upload attempt to confirmed delivery. */

import type { UploadReceipt } from '../../conversations/chat-state';

/** Preserve the original request when only the response was lost. */
export interface PendingUpload {
  /** Keep the selected bytes until this attempt can be resolved. */
  file: File;
  /** Distinguish files with identical names and repeat the same request safely. */
  key: string;
  /** Restrict this upload to its original conversation. */
  conversation: string;
}

/** Keep a rejected attempt available for an explicit retry. */
export interface UploadFailure extends PendingUpload {
  /** Show the refusal beside the file that caused it. */
  error: string;
}

/** Track what the composer can display and which files it may send. */
export interface UploadChip extends Partial<UploadReceipt> {
  /** Distinguish files with identical names and repeat the same request safely. */
  key: string;
  /** Display the original filename beside its progress. */
  name: string;
  /** Show how much of the upload the browser has sent as a percentage. */
  progress: number;
  /** Require delivery before the file can accompany a message. */
  state: 'queued' | 'uploading' | 'scanning' | 'preparing' | 'ready' | 'failed';
  /** Explain why the member needs to retry this file. */
  error?: string;
}
