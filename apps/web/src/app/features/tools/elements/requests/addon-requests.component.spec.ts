import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import type { z } from 'zod';
import {
  addonRequestInputSchema,
  addonDecisionInputSchema,
  addonRequestsSchema,
} from '@opencrane/protocol/addon-requests';
import type { AddonRequestRow } from '@opencrane/protocol/addon-requests/types';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { AddonRequestsComponent } from './addon-requests.component';

const requestId = '00000000-0000-4000-8000-000000000001';
const row = { requestId, name: 'Calendar', purpose: 'Plan my week', requestedBy: 'alice',
  requesterName: 'Alice', requestedAt: '2026-12-01T10:00:00.000Z', decision: null };
const tools = [{ serverId: 'calendar', name: 'Reviewed calendar' }];
/** Return queue rows or the exact outcome of submitting a request or decision. */
function response(
  body: z.output<typeof addonRequestsSchema> | { status: 'appended' }
    | { status: 'refused'; reason?: 'admin_required' },
  status = 200,
): Promise<Response>
{
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}
function view(admin = false) {
  const fixture = TestBed.createComponent(AddonRequestsComponent);
  fixture.componentRef.setInput('admin', admin);
  fixture.detectChanges();
  const element = fixtureElement(fixture);
  function render() {
    fixture.detectChanges();
  }
  return { fixture, element, render };
}
function button(element: HTMLElement, name: string) {
  for (const control of element.querySelectorAll('button')) {
    if (control.textContent?.trim() === name) return control;
  }
  throw new Error(`Missing button: ${name}`);
}
function field(element: HTMLElement, selector: string, value: string) {
  const control = element.querySelector(selector);
  if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement ||
      control instanceof HTMLSelectElement)) throw new Error(`Missing field: ${selector}`);
  control.value = value;
}
function decisionBody(request: MockInstance<typeof fetch>) {
  const raw = request.mock.calls.at(-1)?.[1]?.body;
  if (typeof raw !== 'string') throw new Error('Missing decision body');
  return addonDecisionInputSchema.parse(JSON.parse(raw));
}
function restore() {
  vi.restoreAllMocks();
  TestBed.resetTestingModule();
}

afterEach(restore);

async function submitRequest() {
  const fetchRequests = vi.spyOn(globalThis, 'fetch');
  fetchRequests.mockReturnValue(response({ rows: [], tools: [] }));
  const { element, render } = view();
  button(element, 'Request an add-on').click();
  render();
  field(element, '[name="name"]', 'Calendar');
  field(element, '[name="purpose"]', 'Plan my week');
  field(element, '[name="link"]', 'https://example.test/calendar');
  fetchRequests.mockReturnValue(response({ status: 'appended' }, 201));
  element.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
  function saved() {
    render();
    expect(element.textContent).toContain('Saved.');
  }
  await vi.waitFor(saved);
  const call = fetchRequests.mock.calls.at(-1);
  expect(call?.[0]).toBe('/api/my/addon-requests');
  const raw = call?.[1]?.body;
  if (typeof raw !== 'string') throw new Error('Missing request body');
  const body = addonRequestInputSchema.parse(JSON.parse(raw));
  expect(body.requestId).toMatch(/^[a-f0-9-]{36}$/u);
  expect(body).toEqual({ requestId: body.requestId, name: 'Calendar',
    purpose: 'Plan my week', link: 'https://example.test/calendar' });
  expect(element.querySelector('form')).toBeNull();
}

it('submits a named request with a generated reference and optional link', submitRequest);

async function adminDecisions() {
  const fetchRequests = vi.spyOn(globalThis, 'fetch');
  fetchRequests.mockReturnValue(response({ rows: [row], tools }));
  const { element, render } = view(true);
  function loaded() {
    render();
    expect(element.textContent).toContain('Alice');
  }
  await vi.waitFor(loaded);
  expect(element.querySelector('time')?.dateTime).toBe(row.requestedAt);
  button(element, 'Mark as added').click();
  render();
  expect(element.textContent).toContain('Choose a reviewed tool');
  expect(fetchRequests).toHaveBeenCalledTimes(1);
  field(element, 'select', 'calendar');
  fetchRequests.mockReturnValue(response({ status: 'appended' }));
  button(element, 'Mark as added').click();
  function saved() {
    render();
    expect(element.querySelector('li')).toBeNull();
  }
  await vi.waitFor(saved);
  expect(decisionBody(fetchRequests)).toEqual({ outcome: 'added', serverId: 'calendar' });
  fetchRequests.mockReturnValue(response({ rows: [row], tools }));
  button(element, 'Refresh requests').click();
  await vi.waitFor(loaded);
  field(element, 'textarea', 'Already available');
  fetchRequests.mockReturnValue(response({ status: 'refused', reason: 'admin_required' }, 403));
  button(element, 'Decline request').click();
  function refused() {
    render();
    expect(element.textContent).toContain('Access refused.');
  }
  await vi.waitFor(refused);
  expect(element.querySelector('li')).toBeNull();
  expect(decisionBody(fetchRequests))
    .toEqual({ outcome: 'declined', reason: 'Already available' });
}

it('selects reviewed tools by name and clears the queue after a refused decision', adminDecisions);

async function memberOutcomes() {
  const added: AddonRequestRow = { ...row, decision: { outcome: 'added', serverId: 'calendar' } };
  const declined: AddonRequestRow = { ...row, requestId: '00000000-0000-4000-8000-000000000002', name: 'Stock',
    decision: { outcome: 'declined', reason: 'Already available' } };
  const fetchRequests = vi.spyOn(globalThis, 'fetch');
  fetchRequests.mockReturnValue(response({ rows: [added, declined], tools: [] }));
  const { element, render } = view();
  function loaded() {
    render();
    expect(element.textContent).toContain('Declined: Already available');
  }
  await vi.waitFor(loaded);
  expect(element.textContent).toContain('Added.');
  expect(element.querySelector('a')?.getAttribute('href')).toBe('/account/tools?serverId=calendar');
  expect(element.querySelector('select')).toBeNull();
}

it('shows both outcomes to the member with a link to the added tool', memberOutcomes);

async function ignoresOlderReadsAfterRefusal() {
  const fetchRequests = vi.spyOn(globalThis, 'fetch');
  fetchRequests.mockReturnValueOnce(response({ rows: [row], tools }));
  const { fixture, element, render } = view(true);
  function loaded() {
    render();
    expect(element.querySelector('li')).not.toBeNull();
  }
  await vi.waitFor(loaded);
  const pending = deferredReply();
  fetchRequests.mockReturnValueOnce(pending.promise);
  button(element, 'Refresh requests').click();
  field(element, 'textarea', 'Already available');
  fetchRequests.mockReturnValueOnce(response({ status: 'refused' }, 403));
  button(element, 'Decline request').click();
  function refused() {
    render();
    expect(element.textContent).toContain('Access refused.');
    expect(element.querySelector('li')).toBeNull();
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
  function olderReadCompleted() {
    expect(readOlder).toHaveBeenCalledOnce();
    expect(olderReply.bodyUsed).toBe(true);
  }
  await vi.waitFor(olderReadCompleted);
  await fixture.whenStable();
  render();
  expect(element.querySelector('li')).toBeNull();
}

it('ignores an older queue read after a decision is refused', ignoresOlderReadsAfterRefusal);
