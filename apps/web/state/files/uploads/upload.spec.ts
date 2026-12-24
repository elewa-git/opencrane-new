import { savedFileReceipt } from '../../../test/support/conversations/workspace-message';
import { sendUpload } from './upload';

const requests: XMLHttpRequest[] = [];

afterEach(function restoreUploadFixture() {
  vi.restoreAllMocks();
  requests.length = 0;
});

function captureUpload() {
  function ignoreRequest() {}
  function captureRequest(this: XMLHttpRequest) {
    requests.push(this);
  }
  vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(ignoreRequest);
  vi.spyOn(XMLHttpRequest.prototype, 'setRequestHeader').mockImplementation(ignoreRequest);
  vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(captureRequest);
}

function answerUpload(status: number, body: string)
{
  const request = requests.at(-1);
  if (!request) throw new Error('No upload request');
  Object.defineProperty(request, 'status', { value: status });
  Object.defineProperty(request, 'responseText', { value: body });
  request.dispatchEvent(new Event('load'));
}

function acknowledgeUpload()
{
  const receipt = savedFileReceipt('file', 1);
  answerUpload(201, JSON.stringify(receipt));
}

async function waitsForFileList() {
  captureUpload();
  let makeAvailable: (response: Response) => void = function unavailableResolver() {
    throw new Error('File-list fixture is not ready');
  };
  function captureResolver(resolve: (response: Response) => void) {
    makeAvailable = resolve;
  }
  const available = new Promise<Response>(captureResolver);
  let reads = 0;
  function readFiles() {
    reads += 1;
    if (reads === 1) {
      return Promise.resolve(new Response(JSON.stringify({ status: 'applying' }), { status: 425 }));
    }
    return available;
  }
  const fetcher = vi.spyOn(globalThis, 'fetch');
  fetcher.mockImplementation(readFiles);
  const file = new File(['Meeting at ten.'], 'notes.txt');
  const upload = sendUpload('conversation', file, 'upload', ignoreProgress);
  let ready = false;
  function markReady() {
    ready = true;
  }
  void upload.completed.then(markReady);
  acknowledgeUpload();
  function expectRetry() {
    expect(reads).toBe(2);
  }
  await vi.waitFor(expectRetry);
  expect(ready).toBe(false);
  makeAvailable(new Response(JSON.stringify({ rows: [{ fileId: 'file' }] })));
  await expect(upload.completed).resolves.toEqual({ fileId: 'file' });
  const lastRead = fetcher.mock.calls.at(-1);
  expect(lastRead?.[0]).toBe('/api/conversations/conversation/files');
  expect(lastRead?.[1]?.signal).toBeInstanceOf(AbortSignal);
}
it('keeps an acknowledged upload pending until the file list finishes applying', waitsForFileList);

async function cancelsFileListRetry() {
  captureUpload();
  function applyingFiles() {
    return Promise.resolve(new Response('{}', { status: 425 }));
  }
  const fetcher = vi.spyOn(globalThis, 'fetch');
  fetcher.mockImplementation(applyingFiles);
  const file = new File(['Meeting at ten.'], 'notes.txt');
  const upload = sendUpload('conversation', file, 'upload', ignoreProgress);
  const rejected = expect(upload.completed).rejects.toThrow('Upload acknowledgement unavailable');
  acknowledgeUpload();
  function expectFirstRead() {
    expect(fetcher).toHaveBeenCalledOnce();
  }
  await vi.waitFor(expectFirstRead);
  upload.abort();
  await rejected;
  expect(fetcher).toHaveBeenCalledOnce();
}
it('cancels file-list retries when an acknowledged upload is aborted', cancelsFileListRetry);

async function refusesFileList() {
  captureUpload();
  function refusedFiles() {
    return Promise.resolve(new Response('{}', { status: 403 }));
  }
  const fetcher = vi.spyOn(globalThis, 'fetch');
  fetcher.mockImplementation(refusedFiles);
  const file = new File(['Meeting at ten.'], 'notes.txt');
  const upload = sendUpload('conversation', file, 'upload', ignoreProgress);
  acknowledgeUpload();
  await expect(upload.completed).rejects.toThrow('Upload acknowledgement unavailable');
  expect(fetcher).toHaveBeenCalledOnce();
}
it('does not retry a refused file-list read or mark its upload ready', refusesFileList);

async function keepsStatusWording(status: number, responseText: string, expected: string) {
  captureUpload();
  const file = new File(['Sample'], 'sample.txt');
  const upload = sendUpload('chat', file, 'refused', ignoreProgress);
  const refusal = expect(upload.completed).rejects.toThrow(expected);
  answerUpload(status, responseText);
  await refusal;
}
it.each<[number, string, string]>([
  [415, '{"reason":"unknown"}', 'File type is unsupported or does not match its contents.'],
  [415, '{"reason":42}', 'File type is unsupported or does not match its contents.'],
  [415, 'invalid JSON', 'File type is unsupported or does not match its contents.'],
  [413, '{"reason":"macros"}', 'File too large. Maximum size is 20 MiB.'],
  [429, '{"reason":"macros"}', 'Upload unavailable. Retry when the connection returns.'],
])('keeps safe fallback wording for status %s and reply %s', keepsStatusWording);

const malformedReceipts = [
  'broken',
  'null',
  '{"fileId":"file"}',
  '{"status":"appended","fileId":"file"}',
  '{"status":"appended","fileId":"file","sequence":0}',
  '{"status":"conflict","fileId":"file","sequence":1}',
  '{"status":"appended","fileId":"not an id","sequence":1}',
  '{"status":"appended","fileId":"file","sequence":1,"scanWarning":"clean"}',
];

function postFile()
{
  captureUpload();
  const file = new File(['Meeting at ten.'], 'notes.txt');
  return sendUpload('conversation', file, 'upload', ignoreProgress);
}

function ignoreProgress()
{
  // These cases only need the final reply.
}

async function ignoresInvalidReceipt(body: string)
{
  const read = vi.spyOn(globalThis, 'fetch');
  read.mockResolvedValue(Response.json({ rows: [] }));
  const upload = postFile();
  answerUpload(201, body);
  await expect(upload.completed).rejects.toThrow('Upload acknowledgement unavailable');
  expect(read).not.toHaveBeenCalled();
}

it.each(malformedReceipts)('does not look up files for an invalid receipt %s', ignoresInvalidReceipt);

async function preservesScanWarning()
{
  const read = vi.spyOn(globalThis, 'fetch');
  read.mockResolvedValue(Response.json({ rows: [] }));
  const upload = postFile();
  const receipt = savedFileReceipt('file', 7, true);
  answerUpload(201, JSON.stringify(receipt));
  await expect(upload.completed).resolves.toStrictEqual({ fileId: 'file', scanWarning: 'outdated' });
  expect(read).toHaveBeenCalledOnce();
}

it('passes only the saved id and scan warning to the composer', preservesScanWarning);
