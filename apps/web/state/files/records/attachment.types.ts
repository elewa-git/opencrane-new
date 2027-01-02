/** @file Describe the saved files that can appear in a conversation and its preview. */

import type { z } from 'zod';
import type { uploadReceipt } from './saved-upload';

/** Use the saved scan result to explain a warning on a file upload. */
export type UploadReceipt = z.infer<typeof uploadReceipt>;

/** Keep an uploaded file with the conversation that grants access to it. */
export interface ChatAttachment extends UploadReceipt
{
  /** Link the attachment to the message that included it. */
  turnId?: string | undefined;
  /** Fetch the file only in the conversation that owns it. */
  conversationId: string;
  /** Display the name supplied when the file was uploaded. */
  name: string;
  /** Show the file size in bytes. */
  size: number;
  /** Choose the appropriate preview for this media type. */
  mime: string;
  /** Identify who supplied this file. */
  uploadedBy: string;
  /** Keep the capture details when the file came from a computer screen. */
  screenshot?: {
    /** Identify the computer that supplied the image. */
    computerId: string;
    /** Distinguish captures taken before and after a restart. */
    generation: number;
    /** Show when the screen was captured. */
    capturedAt: string;
    /** Use the original width in pixels for the image preview. */
    width: number;
    /** Use the original height in pixels for the image preview. */
    height: number;
  } | undefined;
  /** Open the original file through the conversation. */
  path: string;
  /** Use the text version when the member requests a readable preview. */
  textPath: string;
}
