/** @file Verify screenshot delivery for an authorised live view. */

import { TestBed } from '@angular/core/testing';
import { afterEach, assert, it, vi } from 'vitest';

import { isRecordId } from '@opencrane/protocol-record-ids';

import { deferredReply } from '../../../test/support/deferred-reply';
import { ScreenshotCaptureStore, captureView } from './screenshot-capture.store';
import { CaptureNotice, CapturePhase, type CaptureState } from './screenshot-capture.types';
import { savedFileReceipt } from '../../../test/support/conversations/workspace-message';
import type { ChatAttachment } from '../records/attachment.types.ts';

interface RecordedFetch {
  url: string;
  options: RequestInit | undefined;
}

function requestUrl(input: RequestInfo | URL): string
{
  if (input instanceof Request)
    return input.url;
  if (input instanceof URL)
    return input.href;
  return input;
}

function resetCaptureTests()
{
  vi.useRealTimers();
  vi.restoreAllMocks();
  TestBed.resetTestingModule();
}

afterEach(resetCaptureTests);

function createCapture(): ScreenshotCaptureStore
{
  TestBed.configureTestingModule({ providers: [ScreenshotCaptureStore] });
  return TestBed.inject(ScreenshotCaptureStore);
}

const emptyReply = '{}';

function reply(status: number, body = emptyReply): Response
{
  return new Response(body, { status, headers: { 'content-type': 'application/json' } });
}

function stubFetch(responses: Array<Response | Error>): RecordedFetch[]
{
  const requests: RecordedFetch[] = [];
  const remainingResponses = [...responses];
  function recordRequest(input: RequestInfo | URL, options?: RequestInit)
  {
    requests.push({ url: requestUrl(input), options });
    const response = remainingResponses.shift() ?? reply(500);
    if (response instanceof Error)
      return Promise.reject(response);
    return Promise.resolve(response);
  }
  const fetcher = vi.spyOn(globalThis, 'fetch');
  fetcher.mockImplementation(recordRequest);
  return requests;
}

function fetchKey(requests: RecordedFetch[], index = 0): string | undefined
{
  const request = requests[index];
  if (!request)
    return undefined;
  const headers = new Headers(request.options?.headers);
  return headers.get('idempotency-key') ?? undefined;
}

const savedCapture = JSON.stringify(savedFileReceipt('file', 1));
const newCapture = JSON.stringify(savedFileReceipt('new', 1));

const captureReplies = [
  { status: 201, body: savedCapture, phase: CapturePhase.Saved, kept: false },
  { status: 201, body: 'bad json', phase: CapturePhase.Unknown, kept: false },
  { status: 422, body: '{"fileId":"rejected"}', phase: CapturePhase.Rejected, kept: false },
  { status: 422, body: 'bad json', phase: CapturePhase.Rejected, kept: false },
  { status: 401, body: emptyReply, phase: CapturePhase.AccessChanged, kept: false },
  { status: 403, body: emptyReply, phase: CapturePhase.AccessChanged, kept: false },
  { status: 409, body: emptyReply, phase: CapturePhase.Failed, kept: false },
  { status: 400, body: emptyReply, phase: CapturePhase.Failed, kept: false },
  { status: 503, body: emptyReply, phase: CapturePhase.Failed, kept: true },
  { status: 202, body: emptyReply, phase: CapturePhase.Failed, kept: false },
  { status: 500, body: emptyReply, phase: CapturePhase.Failed, kept: false },
];
async function checksCaptureResponse({ status, body, phase, kept }: typeof captureReplies[number])
{
  const requests = stubFetch([reply(status, body)]);
  const capture = createCapture();
  await capture.start('chat', []);
  assert.strictEqual(capture.state().phase, phase);
  await capture.repeat('chat', []);
  const count = kept ? 2 : 1;
  assert.lengthOf(requests, count);
}

it.each(captureReplies)('maps HTTP $status to $phase and keeps key=$kept', checksCaptureResponse);

async function repeatsAfterFailure()
{
  const requests = stubFetch([
    reply(503), reply(201, newCapture), reply(503),
  ]);
  const capture = createCapture();
  await capture.start('chat', []);
  const firstKey = fetchKey(requests);
  await capture.repeat('chat', []);
  assert.strictEqual(fetchKey(requests, 1), firstKey);
  await capture.start('chat', []);
  assert.notStrictEqual(fetchKey(requests, 2), firstKey);
}

it('sends the same key after 503 and replaces it for a new capture',
  repeatsAfterFailure);

async function repeatsAfterCheck()
{
  const requests = stubFetch([
    new TypeError('Network lost'), reply(503),
    reply(201, newCapture),
  ]);
  const capture = createCapture();
  await capture.start('chat', []);
  const firstKey = fetchKey(requests);
  const uncertain = capture.state();
  if (uncertain.phase !== CapturePhase.Unknown)
    throw new Error('Expected an unknown capture');
  await capture.start('chat', []);
  assert.lengthOf(requests, 1);
  capture.markChecked(uncertain.startedAt);
  await capture.repeat('chat', []);
  assert.strictEqual(fetchKey(requests, 1), firstKey);
  await capture.start('chat', []);
  assert.notStrictEqual(fetchKey(requests, 2), firstKey);
}

it('sends the same key after an unknown outcome and replaces it for Screenshot',
  repeatsAfterCheck);

async function sendsRequiredHeaders()
{
  const responses = [reply(201, savedCapture)];
  const requests = stubFetch(responses);
  const capture = createCapture();
  await capture.start('chat / one', []);
  const request = requests[0];
  const requestHeaders = new Headers(request?.options?.headers);
  const viewHeader = requestHeaders.get('x-opencrane-view');
  const idempotencyKey = requestHeaders.get('idempotency-key');
  assert.strictEqual(request?.options?.method, 'POST');
  assert.strictEqual(viewHeader, '1');
  assert.isTrue(isRecordId(idempotencyKey));
  assert.isUndefined(request?.options?.body);
  assert.strictEqual(request?.url, '/api/conversations/chat%20%2F%20one/screenshots');
}
it('sends the required headers without a request body', sendsRequiredHeaders);

function holdRequest()
{
  const requests: RecordedFetch[] = [];
  const held = deferredReply();
  function hold(input: RequestInfo | URL, options?: RequestInit)
  {
    requests.push({ url: requestUrl(input), options });
    return held.promise;
  }
  const fetcher = vi.spyOn(globalThis, 'fetch');
  fetcher.mockImplementation(hold);
  return { requests, finish: held.release };
}

async function waitsForReply()
{
  const { requests, finish } = holdRequest();
  const capture = createCapture();
  const pending = capture.start('chat', []);
  await capture.start('chat', []);
  await capture.repeat('chat', []);
  assert.lengthOf(requests, 1);
  finish(reply(503));
  await pending;
}

it('does not send another request while the capture is saving', waitsForReply);

async function waitsForFileList()
{
  const requests = stubFetch([new TypeError('Network lost')]);
  const capture = createCapture();
  await capture.start('chat', []);
  const pending = capture.state();
  if (pending.phase !== CapturePhase.Unknown)
    throw new Error('Expected an uncertain capture');

  await capture.start('chat', []);
  assert.lengthOf(requests, 1);
  const view = captureView(pending, []);
  const detail = view?.detail;
  assert.include(detail, pending.commandId);
  assert.include(detail, 'Check its status before sending again');
}

it('keeps the command reference on a lost reply and blocks a new capture until checked',
  waitsForFileList);

async function ignoresPreviousStatusCheck()
{
  const toFake: ['Date'] = ['Date'];
  const clock = { toFake };
  vi.useFakeTimers(clock);
  vi.setSystemTime(new Date('2026-10-15T09:00:00Z'));
  const lost = [new TypeError('First reply lost'), new TypeError('Next reply lost')];
  stubFetch(lost);
  const capture = createCapture();
  await capture.start('chat', []);
  const original = capture.state();
  if (original.phase !== CapturePhase.Unknown)
    throw new Error('Expected an uncertain capture');

  capture.reset();
  vi.setSystemTime(new Date('2026-10-15T09:00:01Z'));
  await capture.start('other-chat', []);
  const current = capture.state();
  if (current.phase !== CapturePhase.Unknown)
    throw new Error('Expected a second uncertain capture');
  assert.notEqual(current.commandId, original.commandId);

  capture.markChecked(original.startedAt);
  const retained = capture.state();
  assert.deepEqual(retained, current);
  assert.isUndefined(current.checkedAt);
}

it('checks only the capture that the status read began for', ignoresPreviousStatusCheck);

async function discardsLateCapture()
{
  const { requests, finish } = holdRequest();
  const capture = createCapture();
  const pending = capture.start('chat', []);
  const requestSignal = requests[0]?.options?.signal;
  capture.reset();
  finish(reply(201, savedCapture));
  await pending;
  assert.isTrue(requestSignal?.aborted);
  assert.deepEqual(capture.state(), { phase: CapturePhase.Idle });
}

it('aborts on reset and ignores the late reply', discardsLateCapture);

async function recognisesPreviousSave()
{
  stubFetch([reply(201, savedCapture)]);
  const capture = createCapture();
  await capture.start('chat', ['file']);
  assert.deepEqual(capture.state(), { phase: CapturePhase.Saved, fileId: 'file', repeated: true });
}

it('marks a file as repeated when it was already known when the request began',
  recognisesPreviousSave);

async function checksCaptureBeforeRepeat()
{
  stubFetch([new TypeError('Network lost')]);
  const capture = createCapture();
  await capture.start('chat', []);
  const before = capture.state();
  if (before.phase !== CapturePhase.Unknown)
    throw new Error('Expected an unknown capture');
  capture.markChecked(before.startedAt);
  const checked = capture.state();
  assert.strictEqual(checked.phase, 'unknown');
  if (checked.phase !== CapturePhase.Unknown) {
    throw new Error('Expected an unknown capture state');
  }
  assert.isDefined(checked.checkedAt);
  capture.reset();
  capture.markChecked(before.startedAt);
  assert.deepEqual(capture.state(), { phase: CapturePhase.Idle });
}

it('marks the unknown outcome checked only after a status read',
  checksCaptureBeforeRepeat);

const captureViews: {
  state: CaptureState;
  kind: string | undefined;
  retry: boolean | undefined;
  repeat: boolean | undefined;
}[] = [
  { state: { phase: CapturePhase.Idle }, kind: undefined, retry: undefined, repeat: undefined },
  { state: { phase: CapturePhase.Saving, commandId: 'command' }, kind: CaptureNotice.Applying, retry: false, repeat: false },
  { state: { phase: CapturePhase.Failed, commandId: 'command', answeredAt: 'now', sameKeyRetry: true },
    kind: CapturePhase.Failed, retry: true, repeat: false },
  { state: { phase: CapturePhase.Failed, commandId: 'command', answeredAt: 'now', sameKeyRetry: false },
    kind: CapturePhase.Failed, retry: false, repeat: false },
  { state: { phase: CapturePhase.Unknown, commandId: 'command', startedAt: 'now' },
    kind: CapturePhase.Unknown, retry: false, repeat: false },
];

function checksCaptureView({ state, kind, retry, repeat }: typeof captureViews[number])
{
  const model = captureView(state, []);
  assert.strictEqual(model?.kind, kind);
  assert.strictEqual(model?.safeToRetry, retry);
  assert.strictEqual(model?.repeatAvailable, repeat);
}

it.each(captureViews)('builds a capture view for $state.phase', checksCaptureView);

function usesSavedTime()
{
  const attachment: ChatAttachment = {
    conversationId: 'chat', fileId: 'file', name: 'screen.png', size: 421888,
    mime: 'image/png', uploadedBy: 'me', path: 'uploads/chat/file/screen.png',
    textPath: 'uploads/chat/file/screen.png', screenshot: {
      computerId: 'computer', generation: 4, capturedAt: '2026-10-02T10:42:00Z',
      width: 1440, height: 900,
    },
  };
  const model = captureView({ phase: CapturePhase.Saved, fileId: 'file', repeated: false }, [attachment]);
  assert.strictEqual(model?.evidenceAt, '2026-10-02T10:42:00Z');
  assert.strictEqual(model?.message, 'Screenshot saved');
}

it('uses the screenshot event time as saved evidence',
  usesSavedTime);

const incompleteScreenshots = [
  '{"status":"appended","fileId":"file"}',
  '{"status":"appended","fileId":"file","sequence":-1}',
  '{"status":"appended","fileId":"not an id","sequence":1}',
  '{"status":"appended","fileId":"file","sequence":1,"scanWarning":true}',
  '{"status":"infected","fileId":"file","sequence":1}',
];

async function waitsForStatusCheck(body: string)
{
  const requests = stubFetch([reply(201, body)]);
  const capture = createCapture();
  await capture.start('chat', []);
  const pending = capture.state();
  assert.strictEqual(pending.phase, 'unknown');
  if (pending.phase !== CapturePhase.Unknown)
    throw new Error('Missing pending capture');
  assert.strictEqual(pending.commandId, fetchKey(requests));
  await capture.repeat('chat', []);
  assert.lengthOf(requests, 1);
}

it.each(incompleteScreenshots)('waits for a file check after a damaged save %s', waitsForStatusCheck);

async function keepsRejectedIdentity()
{
  stubFetch([reply(422, '{"status":false,"fileId":"rejected-file"}')]);
  const capture = createCapture();
  await capture.start('chat', []);
  assert.deepInclude(capture.state(), { phase: CapturePhase.Rejected, fileId: 'rejected-file' });
}

it('keeps a valid rejection id even when the rejection status is damaged', keepsRejectedIdentity);
