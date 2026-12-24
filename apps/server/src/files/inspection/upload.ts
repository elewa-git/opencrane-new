/** @file Give every Server upload the same document inspection worker. */

import { inspectFile } from '@opencrane/files-submission/inspection';
import type { FileOptions } from '@opencrane/files-submission/options';
import { uploadFile as submitFile, type UploadInput } from '@opencrane/files-submission/upload';

/** Supply the worker when Server accepts either an attachment or an assistant file. */
export function withInspection(options: FileOptions)
{
  return { ...options, inspectFile };
}

/** Inspect member attachments and screenshots before scanning or storing their bytes. */
export function uploadFile(options: FileOptions, memberId: string, conversationId: string,
  input: UploadInput)
{
  const submission = withInspection(options);
  return submitFile(submission, memberId, conversationId, input);
}
