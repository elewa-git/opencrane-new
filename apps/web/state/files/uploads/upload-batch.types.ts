/** @file Describe each selected file from the first upload attempt to confirmed delivery. */

import type { UploadReceipt } from '../../conversations/turns/chat-state';

/** Keep the composer and the upload queue in step as each file becomes available. */
export const UploadStage = {
  /** Wait for the previous file to finish. */
  Queued: 'queued',
  /** Send the file bytes to Server. */
  Uploading: 'uploading',
  /** Wait for a receipt after all bytes have left the browser. */
  Scanning: 'scanning',
  /** Keep Send disabled until delivery appears in the conversation. */
  Preparing: 'preparing',
  /** Permit the next message to include this file. */
  Ready: 'ready',
  /** Let the member retry or remove this file. */
  Failed: 'failed',
} as const;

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
  state: typeof UploadStage[keyof typeof UploadStage];
  /** Explain why the member needs to retry this file. */
  error?: string;
}
