/** @file Check member requests and prevent stale queue replies from undoing an admin refusal. */

import { TestBed } from '@angular/core/testing';
import { afterEach, assert, it, vi, type MockInstance } from 'vitest';
import type { z } from 'zod';
import {
  addonSubmission,
  addonReview,
  addonRequestsSchema,
} from '@opencrane/protocol/addon-requests';
import type { AddonRequestRow } from '@opencrane/protocol/addon-requests/types';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { AddonRequestsComponent } from './addon-requests.component';

/** Pin the example replies independently of the validators under test. */
const RequestReply = {
  Saved: 'appended',
  Denied: 'refused',
  AdminOnly: 'admin_required',
} as const;

/** Distinguish the approved tool link from a refusal with a reason for the requester. */
const Review = {
  Added: 'added',
  Declined: 'declined',
} as const;

const reviewedTool = { outcome: Review.Added, serverId: 'calendar' };
const explanation = 'Already available';
const declinedRequest = { outcome: Review.Declined, reason: explanation };
const requestId = '00000000-0000-4000-8000-000000000001';
const row = { requestId, name: 'Calendar', purpose: 'Plan my week', requestedBy: 'alice',
  requesterName: 'Alice', requestedAt: '2026-12-01T10:00:00.000Z', decision: null };
const tools = [{ serverId: 'calendar', name: 'Reviewed calendar' }];

/** Return queue rows or the exact outcome of submitting a request or decision. */
function response(
  body: z.output<typeof addonRequestsSchema> | { status: typeof RequestReply.Saved }
    | { status: typeof RequestReply.Denied; reason?: typeof RequestReply.AdminOnly },
  status = 200,
): Promise<Response>
{
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

function view(admin = false)
{
  const fixture = TestBed.createComponent(AddonRequestsComponent);
  fixture.componentRef.setInput('admin', admin);
  fixture.detectChanges();
  const element = fixtureElement(fixture);
  function render()
  {
    fixture.detectChanges();
  }
  return { fixture, element, render };
}

function assertShows(element: HTMLElement, expected: string)
{
  const content = element.textContent;
  if (content === null)
    throw new Error('The request panel has no text');
  assert.include(content, expected);
}

function clickButton(element: HTMLElement, name: string)
{
  for (const control of element.querySelectorAll('button')) {
    if (control.textContent?.trim() === name) {
      control.click();
      return;
    }
  }
  throw new Error(`Missing button: ${name}`);
}

function field(element: HTMLElement, selector: string, value: string)
{
  const control = element.querySelector(selector);
  if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement ||
      control instanceof HTMLSelectElement))
    throw new Error(`Missing field: ${selector}`);
  control.value = value;
}

function decisionBody(request: MockInstance<typeof fetch>)
{
  const call = request.mock.calls.at(-1);
  assert.strictEqual(call?.[0], `/api/org/addon-requests/${requestId}/decision`);
  assert.strictEqual(call?.[1]?.method, 'POST');
  const raw = call?.[1]?.body;
  if (typeof raw !== 'string')
    throw new Error('Missing decision body');
  return addonReview.input.parse(JSON.parse(raw));
}

function restore()
{
  vi.restoreAllMocks();
  TestBed.resetTestingModule();
}

afterEach(restore);

async function submitRequest()
{
  const fetchRequests = vi.spyOn(globalThis, 'fetch');
  fetchRequests.mockReturnValue(response({ rows: [], tools: [] }));
  const { element, render } = view();
  clickButton(element, 'Request an add-on');
  render();
  field(element, '[name="name"]', 'Calendar');
  field(element, '[name="purpose"]', 'Plan my week');
  field(element, '[name="link"]', 'https://example.test/calendar');
  fetchRequests.mockReturnValue(response({ status: RequestReply.Saved }, 201));
  const form = element.querySelector('form');
  if (!form)
    throw new Error('Missing add-on request form');
  const submission = new Event('submit', { cancelable: true });
  form.dispatchEvent(submission);
  function saved()
  {
    render();
    assertShows(element, 'Saved.');
  }
  await vi.waitFor(saved);
  const call = fetchRequests.mock.calls.at(-1);
  assert.strictEqual(call?.[0], '/api/my/addon-requests');
  assert.strictEqual(call?.[1]?.method, 'POST');
  const raw = call?.[1]?.body;
  if (typeof raw !== 'string')
    throw new Error('Missing request body');
  const body = addonSubmission.input.parse(JSON.parse(raw));
  assert.match(body.requestId, /^[a-f0-9-]{36}$/u);
  const expected = {
    requestId: body.requestId,
    name: 'Calendar',
    purpose: 'Plan my week',
    link: 'https://example.test/calendar',
  };
  assert.deepEqual(body, expected);
  assert.isNull(element.querySelector('form'));
}

it('submits a named request with a generated reference and optional link', submitRequest);

async function adminDecisions()
{
  const fetchRequests = vi.spyOn(globalThis, 'fetch');
  fetchRequests.mockReturnValue(response({ rows: [row], tools }));
  const { element, render } = view(true);
  function loaded()
  {
    render();
    assertShows(element, 'Alice');
  }
  await vi.waitFor(loaded);
  const time = element.querySelector('time');
  assert.strictEqual(time?.dateTime, row.requestedAt);
  clickButton(element, 'Mark as added');
  render();
  assertShows(element, 'Choose a reviewed tool');
  assert.lengthOf(fetchRequests.mock.calls, 1, 'A missing tool must block submission');
  field(element, 'select', 'calendar');
  fetchRequests.mockReturnValue(response({ status: RequestReply.Saved }));
  clickButton(element, 'Mark as added');
  function saved()
  {
    render();
    assert.isNull(element.querySelector('li'));
  }
  await vi.waitFor(saved);
  const addition = decisionBody(fetchRequests);
  assert.deepEqual(addition, reviewedTool);
  fetchRequests.mockReturnValue(response({ rows: [row], tools }));
  clickButton(element, 'Refresh requests');
  await vi.waitFor(loaded);
  field(element, 'textarea', explanation);
  const accessRefused = { status: RequestReply.Denied, reason: RequestReply.AdminOnly };
  fetchRequests.mockReturnValue(response(accessRefused, 403));
  clickButton(element, 'Decline request');
  function refused()
  {
    render();
    assertShows(element, 'Access refused.');
  }
  await vi.waitFor(refused);
  assert.isNull(element.querySelector('li'));
  const decline = decisionBody(fetchRequests);
  assert.deepEqual(decline, declinedRequest);
}

it('selects reviewed tools by name and clears the queue after a refused decision', adminDecisions);

async function memberOutcomes()
{
  const added: AddonRequestRow = { ...row, decision: reviewedTool };
  const declined: AddonRequestRow = {
    ...row,
    requestId: '00000000-0000-4000-8000-000000000002',
    name: 'Stock',
    decision: declinedRequest,
  };
  const fetchRequests = vi.spyOn(globalThis, 'fetch');
  fetchRequests.mockReturnValue(response({ rows: [added, declined], tools: [] }));
  const { element, render } = view();
  function loaded()
  {
    render();
    assertShows(element, 'Declined: Already available');
  }
  await vi.waitFor(loaded);
  assertShows(element, 'Added.');
  const link = element.querySelector('a');
  assert.strictEqual(link?.getAttribute('href'), '/account/tools?serverId=calendar');
  assert.isNull(element.querySelector('select'));
}

it('shows both outcomes to the member with a link to the added tool', memberOutcomes);

async function ignoresOlderReadsAfterRefusal()
{
  const fetchRequests = vi.spyOn(globalThis, 'fetch');
  fetchRequests.mockReturnValueOnce(response({ rows: [row], tools }));
  const { fixture, element, render } = view(true);
  function loaded()
  {
    render();
    assert.isNotNull(element.querySelector('li'));
  }
  await vi.waitFor(loaded);
  const pending = deferredReply();
  fetchRequests.mockReturnValueOnce(pending.promise);
  clickButton(element, 'Refresh requests');
  field(element, 'textarea', explanation);
  fetchRequests.mockReturnValueOnce(response({ status: RequestReply.Denied }, 403));
  clickButton(element, 'Decline request');
  function refused()
  {
    render();
    assertShows(element, 'Access refused.');
    assert.isNull(element.querySelector('li'));
  }
  await vi.waitFor(refused);
  const olderReply = await response({ rows: [row], tools });
  /** Count the real queue read even though the refused decision must hide its result. */
  async function readQueue()
  {
    return addonRequestsSchema.parse(await Response.prototype.json.call(olderReply));
  }
  const readOlder = vi.fn(readQueue);
  olderReply.json = readOlder;
  pending.release(olderReply);
  function olderReadCompleted()
  {
    assert.lengthOf(readOlder.mock.calls, 1, 'The delayed queue response must be read');
    assert.isTrue(olderReply.bodyUsed);
  }
  await vi.waitFor(olderReadCompleted);
  await fixture.whenStable();
  render();
  assert.isNull(element.querySelector('li'));
  assertShows(element, 'Access refused.');
}

it('ignores an older queue read after a decision is refused', ignoresOlderReadsAfterRefusal);
