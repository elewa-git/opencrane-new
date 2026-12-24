/** @file Read a conversation attachment and release private preview data on close. */

import { computed, signal } from '@angular/core';

import {
  PreviewAction, PreviewKind, PreviewStatus,
  type FilePreview, type PreviewFailure,
} from './file-preview.types';
import { fileUrl } from '../file-url';

const previewLimitBytes = 20 * 1024 * 1024;
const rasterTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
/** Keep active content off the local blob URL used for PDFs and raster images. */
const previewMedia = {
  Svg: 'image/svg+xml',
  Pdf: 'application/pdf',
  Html: 'text/html',
} as const;

/** Distinguish the size limit from an interrupted read without logging a file name. */
const previewErrors = {
  TooLarge: 'too_large',
  ReadFailed: 'read_failed',
} as const;

/** Read a file for one open dialog and release its contents on reload or close. */
export class FilePreviewStore
{
  private request: AbortController | undefined;
  private readonly preview = signal<FilePreview | undefined>(undefined);
  private readonly failure = signal<PreviewFailure | undefined>(undefined);
  private readonly readAt = signal<string | undefined>(undefined);

  /** Say when the member last opened this file successfully. */
  readonly evidenceAt = this.readAt.asReadonly();
  /** Offer another read or a fresh access check after a failed preview. */
  readonly action = computed(this.recoveryAction.bind(this));
  /** Select a viewer only after checking the file response. */
  readonly kind = computed(this.previewKind.bind(this));
  /** Provide plain text to the dialog without treating it as markup. */
  readonly text = computed(this.previewText.bind(this));
  /** Give the viewer an image or PDF address for the current file. */
  readonly url = computed(this.previewUrl.bind(this));
  /** Select the shared notice that matches this read. */
  readonly statusKind = computed(this.readStatus.bind(this));
  /** Tell the member what happened and how to recover. */
  readonly status = computed(this.statusMessage.bind(this));

  /** Ignore a stale response even if the browser finished downloading it before cancellation. */
  async load(conversationId: string, path: string): Promise<void>
  {
    this.close();
    const request = new AbortController();
    this.request = request;
    const address = fileUrl(conversationId, path, true);
    try
    {
      const response = await fetch(address, { signal: request.signal });
      if (request.signal.aborted)
        return;
      if (!response.ok)
      {
        this.failure.set(_failure(response.status));
        return;
      }
      const chunks = await _previewBytes(response, request.signal);
      if (request.signal.aborted)
        return;
      const content = _readContent(response, chunks, address);
      this.preview.set(content);
      this.readAt.set(new Date().toISOString());
    }
    catch (error)
    {
      if (request.signal.aborted)
        return;
      // Keep paths, response bodies and private file names out of browser diagnostics.
      const cause = error instanceof RangeError ? previewErrors.TooLarge : previewErrors.ReadFailed;
      console.warn('File preview unavailable', { cause });
      this.failure.set(_failure(0));
    }
  }

  /** Revoke the local copy once. The server owns the protected SVG address. */
  close(): void
  {
    this.request?.abort();
    this.request = undefined;
    const url = this.url();
    if (url?.startsWith('blob:'))
      URL.revokeObjectURL(url);
    this.preview.set(undefined);
    this.readAt.set(undefined);
    this.failure.set(undefined);
  }

  /** Offer only the recovery action associated with this failure. */
  private recoveryAction()
  {
    return this.failure()?.action;
  }

  /** Leave the viewer empty until the file has been checked. */
  private previewKind()
  {
    return this.preview()?.kind;
  }

  /** Expose a URL only to a viewer that can use it. */
  private previewUrl(): string | undefined
  {
    const content = this.preview();
    if (content && 'url' in content)
      return content.url;
    return undefined;
  }

  /** Only a checked text response may populate the text pane. */
  private previewText(): string
  {
    const content = this.preview();
    if (content?.kind === PreviewKind.Text)
      return content.text;
    return '';
  }

  /** Keep the shared notice in step with the download. */
  private readStatus()
  {
    const failure = this.failure();
    if (failure)
      return failure.status;
    return this.preview() ? PreviewStatus.Ready : PreviewStatus.Checking;
  }

  /** Explain why a successful read may still require a download. */
  private statusMessage(): string
  {
    const failure = this.failure();
    if (failure)
      return failure.message;
    if (!this.preview())
      return 'Loading preview…';
    if (this.kind() === PreviewKind.Download)
      return 'No rendered preview — download the original file.';
    return 'Preview ready';
  }
}

/** Check the actual byte count, including replies with no Content-Length header. */
async function _previewBytes(
  response: Response, signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>[]>
{
  const reader = response.body?.getReader();
  if (!reader)
    throw new Error('No file body');
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;)
  {
    const part = await reader.read();
    if (signal.aborted)
    {
      await reader.cancel();
      return [];
    }
    if (part.done)
      return chunks;
    size += part.value.byteLength;
    if (size > previewLimitBytes)
    {
      await reader.cancel();
      throw new RangeError('Preview too large');
    }
    chunks.push(new Uint8Array(part.value));
  }
}

/** Keep SVG on the sandboxed route. Never create a local HTML document. */
function _readContent(
  response: Response, chunks: Uint8Array<ArrayBuffer>[], address: string,
): FilePreview
{
  const mime = response.headers.get('content-type');
  const type = mime?.split(';')[0];
  if (!type)
    return { kind: PreviewKind.Download };
  if (type === previewMedia.Svg)
    return { kind: PreviewKind.Image, url: address };
  if (type === previewMedia.Pdf || rasterTypes.has(type))
  {
    const blob = new Blob(chunks, { type });
    const url = URL.createObjectURL(blob);
    if (!url.startsWith('blob:'))
      return { kind: PreviewKind.Download };
    const kind = type === previewMedia.Pdf ? PreviewKind.Pdf : PreviewKind.Image;
    return { kind, url };
  }
  if (type.startsWith('text/') && type !== previewMedia.Html)
  {
    const text = _decodeText(chunks);
    if (text)
      return { kind: PreviewKind.Text, text };
  }
  return { kind: PreviewKind.Download };
}

/** Preserve multi-byte characters that cross a chunk boundary. */
function _decodeText(chunks: Uint8Array<ArrayBuffer>[]): string
{
  const decoder = new TextDecoder();
  let text = '';
  for (const chunk of chunks)
    text += decoder.decode(chunk, { stream: true });
  return text + decoder.decode();
}

/** Offer a fresh access check only for an authentication or permission failure. */
function _failure(status: number): PreviewFailure
{
  if (status === 401 || status === 403)
  {
    return {
      status: PreviewStatus.AccessChanged,
      message: 'Preview unavailable. Your access is checked again before the image loads.',
      action: PreviewAction.CheckAccess,
    };
  }
  if (status === 404)
  {
    return {
      status: PreviewStatus.Refused,
      message: 'Preview unavailable. This file is not available to you.',
    };
  }
  return {
    status: PreviewStatus.Failed,
    message: "Preview unavailable. The preview couldn't load.",
    action: PreviewAction.Retry,
  };
}
