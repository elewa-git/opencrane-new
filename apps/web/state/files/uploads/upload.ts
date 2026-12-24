/** @file Send one attachment and wait for its checked receipt and the updated Files list. */

import { z } from 'zod';
import { fileUploadReceiptSchema } from '@opencrane/protocol-record-receipts';
import { fileRefusalWords, malwareRefusal } from '../file-refusal-words.ts';
import { fetchConversationRead } from '../../conversations/direct/requests/chat-api';
import type { UploadReceipt } from '../../conversations/turns/chat-state';

const uploadDeadlineMs = 120_000;
const uploadLimitBytes = 20 * 1024 * 1024;
const tooLarge = 'File too large. Maximum size is 20 MiB.';
const uploadRefusals: Record<number, string> = {
  400: 'Invalid filename or empty file.',
  413: tooLarge,
  415: 'File type is unsupported or does not match its contents.',
  422: malwareRefusal,
  401: 'Sign in to upload files.',
  403: 'You cannot attach files to this session.',
};
const unavailable = 'Upload unavailable. Retry when the connection returns.';

const refusalDetails = z.object({ reason: z.string() });

/** Reject a file that exceeds the server limit before creating a conversation for it. */
export function checkUploadSize(file: File): void
{
  if (file.size > uploadLimitBytes)
    throw new Error(tooLarge);
}

/** Explain recognised refusals and fall back to the HTTP status for unreadable replies. */
function uploadRefusal(xhr: XMLHttpRequest)
{
  const fallback = uploadRefusals[xhr.status] ?? unavailable;
  if (xhr.status !== 400 && xhr.status !== 415)
    return fallback;
  try {
    const details = refusalDetails.parse(JSON.parse(xhr.responseText));
    return fileRefusalWords(details.reason, fallback);
  } catch {
    return fallback;
  }
}

/** Validate the complete save before passing the file details to the composer. */
function savedUpload(body: string): UploadReceipt
{
  const saved = fileUploadReceiptSchema.parse(JSON.parse(body));
  const receipt: UploadReceipt = { fileId: saved.fileId };
  if (saved.scanWarning !== undefined)
    receipt.scanWarning = saved.scanWarning;
  return receipt;
}

/** Keep the file and request key for a retry until the server confirms the upload. */
export function sendUpload(conversation: string, file: File, key: string,
  progress: (percent: number) => void)
{
  const xhr = new XMLHttpRequest();
  const applying = new AbortController();
  const url = `/api/conversations/${encodeURIComponent(conversation)}/files`;
  const completed = new Promise<UploadReceipt>(startUpload);

  /** Send the selected bytes once and pass the saved receipt to the composer. */
  function startUpload(resolve: (receipt: UploadReceipt) => void, reject: (error: Error) => void)
  {
    /** Update the percentage only when the browser knows the total transfer size. */
    function reportProgress(event: ProgressEvent)
    {
      if (event.lengthComputable) {
        progress(Math.round(event.loaded / event.total * 100));
      }
    }
    /** Keep the warning from the original response while waiting for the saved files. */
    async function confirmUpload()
    {
      try {
        const saved = savedUpload(xhr.responseText);
        // Keep Ready pending until the saved upload can appear in the file list.
        const response = await fetchConversationRead(url, { signal: applying.signal });
        await response.body?.cancel();
        applying.signal.throwIfAborted();
        if (!response.ok)
          throw new Error('File list unavailable');
        resolve(saved);
      } catch {
        reject(new Error('Upload acknowledgement unavailable. Retry.'));
      }
    }
    /** Check the file list after a save or pass the refusal to the composer. */
    function receiveUpload()
    {
      if (xhr.status === 201) {
        void confirmUpload();
        return;
      }
      const refusal = uploadRefusal(xhr);
      reject(new Error(refusal));
    }
    /** Keep a failed or interrupted transfer available for a retry. */
    function failUpload()
    {
      reject(new Error(unavailable));
    }
    xhr.open('POST', url);
    xhr.timeout = uploadDeadlineMs;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', file.name);
    xhr.setRequestHeader('Idempotency-Key', key);
    xhr.upload.onprogress = reportProgress;
    xhr.onload = receiveUpload;
    xhr.onerror = failUpload;
    xhr.ontimeout = failUpload;
    xhr.onabort = failUpload;
    xhr.send(file);
  }
  /** Cancel the transfer and any check still waiting for the saved file. */
  function abort()
  {
    applying.abort();
    xhr.abort();
  }
  return { completed, abort };
}
