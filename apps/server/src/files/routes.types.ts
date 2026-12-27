/** @file Describe the chat and storage services that Server supplies to its file routes. */
import type { Client } from 'minio/dist/esm/minio.mjs';

import type { FileOptions as SubmissionOptions } from '@opencrane/files-submission/options';

import type { ChatOptions } from '../chat/options.ts';

/** Let Server authorise file requests, submit uploads and stream permitted downloads. */
export interface FileOptions extends Omit<ChatOptions, 'keys'>, SubmissionOptions
{
  /** Read the saved object only after checking the member’s current file access. */
  objects: Client;
}
