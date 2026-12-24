import { afterEach, expect, it, vi } from 'vitest';

import { deferredReply } from '../../../test/support/deferred-reply';
import { FilePreviewStore } from './file-preview.store';
import { PreviewAction, PreviewKind } from './file-preview.types';

function _restoreBrowser(): void
{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}

afterEach(_restoreBrowser);

function _preview()
{
  const fetchFile = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchFile);
  const create = vi.spyOn(URL, 'createObjectURL');
  create.mockReturnValue('blob:preview');
  const release = vi.spyOn(URL, 'revokeObjectURL');
  release.mockReturnValue(undefined);
  return { store: new FilePreviewStore(), fetchFile, create, release };
}

function _file(type: string): Response
{
  const headers = { 'content-type': type };
  return new Response('Quarterly report', { headers });
}

/** Only the most recent request can publish a local URL or file contents. */
async function _ignoreOlderLoad(): Promise<void>
{
  const { store, fetchFile, create } = _preview();
  const first = deferredReply();
  fetchFile.mockReturnValueOnce(first.promise);
  fetchFile.mockResolvedValueOnce(_file('text/plain; charset=utf-8'));
  const waiting = store.load('chat', 'old.pdf');
  await store.load('chat', 'new.txt');
  expect(fetchFile.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  first.release(_file('application/pdf'));
  await waiting;

  expect(store.kind()).toBe(PreviewKind.Text);
  expect(store.text()).toBe('Quarterly report');
  expect(create).not.toHaveBeenCalled();
  store.close();
  expect(store.text()).toBe('');
  expect(store.evidenceAt()).toBeUndefined();
}

/** Closing the dialog while a request is pending must not leave a downloadable copy. */
async function _ignoreClosedDialog(): Promise<void>
{
  const { store, fetchFile, create } = _preview();
  const reply = deferredReply();
  fetchFile.mockReturnValueOnce(reply.promise);
  const loading = store.load('chat', 'notes.pdf');
  store.close();
  reply.release(_file('application/pdf'));
  await loading;
  expect(fetchFile.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(create).not.toHaveBeenCalled();
  expect(store.kind()).toBeUndefined();
  expect(store.url()).toBeUndefined();
}

/** Do not retain a PDF URL or its timestamp after losing access. */
async function _clearDeniedFile(): Promise<void>
{
  const { store, fetchFile, release } = _preview();
  fetchFile.mockResolvedValueOnce(_file('application/pdf'));
  fetchFile.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await store.load('chat', 'file.pdf');
  expect(store.kind()).toBe(PreviewKind.Pdf);
  expect(store.url()).toBe('blob:preview');
  expect(store.evidenceAt()).toBeDefined();

  await store.load('chat', 'file.pdf');
  expect(store.action()).toBe(PreviewAction.CheckAccess);
  expect(store.kind()).toBeUndefined();
  expect(store.url()).toBeUndefined();
  expect(store.evidenceAt()).toBeUndefined();
  store.close();
  expect(release).toHaveBeenCalledExactlyOnceWith('blob:preview');
}

/** Keep the SVG sandbox on Server. Do not make local HTML or SVG documents. */
async function _keepActiveContentOutOfViewer(): Promise<void>
{
  const { store, fetchFile, create, release } = _preview();
  fetchFile.mockResolvedValueOnce(_file('image/svg+xml'));
  fetchFile.mockResolvedValueOnce(_file('text/html'));
  await store.load('chat', 'art/a.svg');
  const path = '/api/conversations/chat/files/view?path=art%2Fa.svg&preview=true';
  expect(fetchFile.mock.calls[0]?.[0]).toBe(path);
  expect(store.kind()).toBe(PreviewKind.Image);
  expect(store.url()).toBe(path);

  await store.load('chat', 'page.html');
  expect(store.kind()).toBe(PreviewKind.Download);
  expect(store.text()).toBe('');
  expect(store.url()).toBeUndefined();
  expect(create).not.toHaveBeenCalled();
  store.close();
  expect(release).not.toHaveBeenCalled();
}

/** Enforce the size while reading even if there is no declared length. */
async function _boundPreview(): Promise<void>
{
  const { store, fetchFile, create } = _preview();
  const bytes = new Uint8Array(20 * 1024 * 1024 + 1);
  const headers = { 'content-type': 'image/png' };
  fetchFile.mockResolvedValueOnce(new Response(bytes, { headers }));
  await store.load('chat', 'large.png');
  expect(store.action()).toBe(PreviewAction.Retry);
  expect(store.kind()).toBeUndefined();
  expect(create).not.toHaveBeenCalled();
}

it('ignores a replaced read even if it finishes last', _ignoreOlderLoad);
it('ignores a file that arrives after close', _ignoreClosedDialog);
it('drops local PDF data when access is lost', _clearDeniedFile);
it('keeps SVG on the checked route and HTML download-only', _keepActiveContentOutOfViewer);
it('refuses a preview larger than 20 MiB without a length header', _boundPreview);

/** A cancelled stream may finish a read that began before the member closed the sheet. */
async function _closeWhileReading(): Promise<void>
{
  const { store, fetchFile, create } = _preview();
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const headers = { 'content-type': 'application/pdf' };
  fetchFile.mockResolvedValueOnce(new Response(stream.readable, { headers }));
  const loading = store.load('chat', 'report.pdf');
  await writer.write(new Uint8Array([37, 80, 68, 70]));
  store.close();
  await writer.close();
  await loading;
  expect(store.kind()).toBeUndefined();
  expect(store.evidenceAt()).toBeUndefined();
  expect(create).not.toHaveBeenCalled();
}

/** File chunks can divide one UTF-8 character between two reads. */
async function _showSplitCharacter(): Promise<void>
{
  const { store, fetchFile } = _preview();
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const headers = { 'content-type': 'text/plain' };
  fetchFile.mockResolvedValueOnce(new Response(stream.readable, { headers }));
  const loading = store.load('chat', 'notes.txt');
  const bytes = new TextEncoder().encode('Résumé');
  await writer.write(bytes.subarray(0, 2));
  await writer.write(bytes.subarray(2));
  await writer.close();
  await loading;
  expect(store.text()).toBe('Résumé');
}

it('does not reopen a PDF closed while reading its bytes', _closeWhileReading);
it('keeps UTF-8 text intact across chunks', _showSplitCharacter);
