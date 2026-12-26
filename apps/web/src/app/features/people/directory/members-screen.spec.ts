import { fixtureElement as root } from '../../../../../test/support/fixture-element';
import type { MemberDirectory } from '../../../../../state/people/members/search/member-search.types';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { controlledTimeout } from '../../../../../test/support/controlled-timeout';
import { deferredReply } from '../../../../../test/support/deferred-reply';
import { PeopleScreenComponent } from './people-screen.component';

const alice: MemberDirectory['rows'][number] = { memberId: 'alice', displayName: 'Alice', email: 'alice@example.test',
  role: 'admin', status: 'joined', joinedAt: '2026-10-01T00:00:00Z', groups: [] };
const bob: MemberDirectory['rows'][number] = { ...alice, memberId: 'bob', displayName: 'Bob', email: 'bob@example.test',
  role: 'member' };
function page(
  rows: MemberDirectory['rows'], next: string | null,
  status: MemberDirectory['counts']['members']['status'] = 'current',
): MemberDirectory
{
  return { rows, next, counts: { members: { status, value: status === 'current' ? 2 : null },
    groups: { status, value: null }, pendingInvitations: { status, value: null },
    acceptedInvitations: { status, value: null } }, checkedAt: '2026-10-14T10:00:00Z',
  projection: { content: 'current' }, permissions: { invite: true } };
}
async function settle(fixture: ComponentFixture<PeopleScreenComponent>): Promise<void> {
  for (let index = 0; index < 4; index += 1) {
    fixture.detectChanges();
    await fixture.whenStable();
  }
}
async function waitForText(fixture: ComponentFixture<PeopleScreenComponent>, value: string): Promise<void> {
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain(value);
  });
}
async function mount(handler: (url: string) => Promise<Response> | Response) {
  vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(handler(url))));
  TestBed.configureTestingModule({ imports: [PeopleScreenComponent] });
  const fixture = TestBed.createComponent(PeopleScreenComponent);
  fixture.componentRef.setInput('organisationName', 'Example organisation');
  fixture.detectChanges();
  await settle(fixture);
  return fixture;
}
beforeEach(() => history.replaceState(null, '', '/org/people'));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/org/people');
});

it('starts with a bounded member page and appends distinct rows once', async () => {
  const urls: string[] = [];
  let release: ((value: Response) => void) | undefined;
  const fixture = await mount((url) => {
    urls.push(url);
    if (url.includes('after=alice')) return new Promise((resolve) => { release = resolve; });
    return Response.json(page([alice], 'alice'));
  });
  expect(urls[0]).toBe('/api/members?q=&after=&limit=20');
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain('Alice');
  });
  const loadMore = root(fixture).querySelector<HTMLButtonElement>('button[data-load-more]');
  expect(loadMore).not.toBeNull();
  expect(root(fixture).textContent).toContain('2 members');
  loadMore?.click();
  loadMore?.click();
  expect(urls).toHaveLength(2);
  release?.(Response.json(page([alice, bob], null)));
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root(fixture).querySelectorAll('[data-member-row]')).toHaveLength(2);
  });
  expect(root(fixture).textContent).toContain('Not available yet');
});

async function showsPeopleAfterJoinApplies() {
  const urls: string[] = [];
  function read(url: string) {
    urls.push(url);
    if (urls.length === 1) {
      return Response.json({ status: 'access_applying' }, { status: 425 });
    }
    return Response.json(page([alice], null));
  }
  const fixture = await mount(read);
  await waitForText(fixture, 'Alice');
  const invite = inviteButton(fixture);
  expect(invite?.textContent).toBe('Invite people');
  expect(urls).toEqual(['/api/members?q=&after=&limit=20', '/api/members?q=&after=&limit=20']);
}
it('loads the directory and invite button when the new admin’s access is ready',
  showsPeopleAfterJoinApplies);

interface ApplyingWait {
  replyDelay: number;
  wait: number;
  expectedReads: number;
}

async function keepsFirstOwnerAccessPending({ replyDelay, wait, expectedReads }: ApplyingWait) {
  vi.useFakeTimers();
  const timeout = vi.spyOn(AbortSignal, 'timeout');
  timeout.mockImplementation(controlledTimeout);
  let reads = 0;
  let ownershipApplied = false;
  const owner: MemberDirectory['rows'][number] = { ...alice, memberId: 'bootstrap-owner', displayName: 'First owner', role: 'owner' };
  const ownerPage = page([owner], null);
  const ownerReply = Response.json(ownerPage);
  const applyingBody = { status: 'access_applying' };

  function read() {
    reads += 1;
    if (ownershipApplied) {
      return ownerReply;
    }
    const applyingReply = Response.json(applyingBody, { status: 425 });
    if (replyDelay === 0) {
      return applyingReply;
    }
    const delayed = deferredReply();
    function sendReply() {
      delayed.release(applyingReply);
    }
    globalThis.setTimeout(sendReply, replyDelay);
    return delayed.promise;
  }

  const fixture = await mount(read);
  await vi.advanceTimersByTimeAsync(wait - 1);
  fixture.detectChanges();
  expect(root(fixture).textContent).toContain('Loading members…');
  await vi.advanceTimersByTimeAsync(1);
  fixture.detectChanges();
  expect(reads).toBe(expectedReads);
  expectEmptyDirectory(fixture);
  expect(root(fixture).textContent).toContain('Your access is still being set up');
  expect(root(fixture).textContent).not.toContain('Members are unavailable right now');

  const check = root(fixture).querySelector<HTMLButtonElement>('.members-register .state-action');
  if (!check) {
    throw new Error('Expected a button to check access again');
  }
  expect(check.textContent?.trim()).toBe('Check access');
  ownershipApplied = true;
  check.click();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
  expect(reads).toBe(expectedReads + 1);
  expect(root(fixture).textContent).toContain('First owner');
  expect(inviteButton(fixture)?.textContent).toBe('Invite people');
}
const applyingWaits = [
  { limit: 'eleven replies', replyDelay: 0, wait: 5_000, expectedReads: 11 },
  { limit: 'ten seconds', replyDelay: 4_700, wait: 10_000, expectedReads: 2 },
];
it.each(applyingWaits)('keeps People pending for the first owner after $limit',
  keepsFirstOwnerAccessPending);

function inviteButton(fixture: ComponentFixture<PeopleScreenComponent>) {
  return root(fixture).querySelector<HTMLButtonElement>('.page-actions button.primary:not([hidden])');
}

async function clearsDirectoryWhenNewSessionIsApplying(succeeds: boolean) {
  let reads = 0;
  function read() {
    reads += 1;
    if (reads === 1) {
      return Response.json(page([alice], 'alice'));
    }
    if (succeeds && reads === 3) {
      return Response.json(page([bob], null));
    }
    return Response.json({ status: 'access_applying' }, { status: 425 });
  }
  const fixture = await mount(read);
  await waitForText(fixture, 'alice@example.test');
  const originalInvite = inviteButton(fixture);
  expect(originalInvite?.disabled).toBe(false);
  const refresh = root(fixture).querySelector<HTMLButtonElement>('.member-toolbar button');
  if (!refresh) {
    throw new Error('Expected Refresh in the loaded directory');
  }
  vi.useFakeTimers();
  refresh.click();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
  expect(reads).toBe(2);
  expectEmptyDirectory(fixture);
  expect(root(fixture).textContent).toContain('Loading members…');

  await vi.advanceTimersByTimeAsync(5_000);
  fixture.detectChanges();
  if (succeeds) {
    expect(reads).toBe(3);
    expect(root(fixture).textContent).toContain('bob@example.test');
    expect(root(fixture).textContent).not.toContain('alice@example.test');
    expect(inviteButton(fixture)?.disabled).toBe(false);
  } else {
    expect(reads).toBe(12);
    expectEmptyDirectory(fixture);
    expect(root(fixture).textContent).toContain('Your access is still being set up');
  }
}

function expectEmptyDirectory(fixture: ComponentFixture<PeopleScreenComponent>) {
  const screen = root(fixture);
  expect(screen.querySelector('[data-member-row]')).toBeNull();
  expect(screen.querySelector('.member-count')).toBeNull();
  expect(screen.querySelector('[data-load-more]')).toBeNull();
  expect(screen.textContent).not.toContain('alice@example.test');
  expect(inviteButton(fixture)).toBeNull();
}

it.each([true, false])('clears a previous session as soon as access is applying (success: %s)',
  clearsDirectoryWhenNewSessionIsApplying);

it('keeps loaded rows and focus after a failed Refresh', async () => {
  let reads = 0;
  const fixture = await mount(() => {
    reads += 1;
    if (reads === 1) return Response.json(page([alice], null, 'applying'));
    return Response.json({ status: 'unavailable' }, { status: 503 });
  });
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root(fixture).querySelector('.member-toolbar button')).not.toBeNull();
  });
  const refresh = root(fixture).querySelector<HTMLButtonElement>('.member-toolbar button');
  expect(refresh).not.toBeNull();
  refresh?.focus();
  refresh?.click();
  expect(reads).toBe(2);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain('Showing what we loaded at');
  });
  expect(root(fixture).textContent).toContain('Alice');
  expect(root(fixture).querySelector('.member-count')).toBeNull();
  expect(document.activeElement).toBe(refresh);
  expect(reads).toBe(2);
});

it('drops an old search reply and clears all protected values after a denied read', async () => {
  let release: ((value: Response) => void) | undefined;
  const fixture = await mount((url) => {
    if (url.includes('q=old')) return new Promise((resolve) => { release = resolve; });
    if (url.includes('q=new')) return Response.json({ status: 'refused' }, { status: 403 });
    return Response.json(page([alice], null));
  });
  const search = root(fixture).querySelector<HTMLInputElement>('#member-search');
  expect(search).not.toBeNull();
  if (!search) return;
  search.value = 'old';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(fixture);
  search.value = 'new';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(fixture);
  release?.(Response.json(page([bob], null)));
  await settle(fixture);
  expect(root(fixture).textContent).not.toContain('Alice');
  expect(root(fixture).textContent).not.toContain('Bob');
  expect(root(fixture).textContent).not.toContain('example.test');
});

it('clears a newer search result when an older live search returns 403', async () => {
  let releaseOldSearch: ((value: Response) => void) | undefined;
  const fixture = await mount((url) => {
    if (url.includes('q=old')) {
      return new Promise((resolve) => { releaseOldSearch = resolve; });
    }
    if (url.includes('q=new')) return Response.json(page([bob], null));
    return Response.json(page([alice], null));
  });
  const search = root(fixture).querySelector<HTMLInputElement>('#member-search');
  if (!search) throw new Error('Expected the member search field');
  await waitForText(fixture, 'alice@example.test');
  search.value = 'old';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(fixture);
  search.value = 'new';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(fixture);
  await waitForText(fixture, 'Bob');
  expect(root(fixture).textContent).toContain('bob@example.test');

  releaseOldSearch?.(Response.json({ status: 'refused' }, { status: 403 }));
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Your access changed');
  expect(root(fixture).textContent).not.toContain('Bob');
  expect(root(fixture).textContent).not.toContain('bob@example.test');
});

it('clears a loaded directory after a 401', async () => {
  const fixture = await mount((url) => {
    if (url.includes('q=again')) return Response.json({ status: 'signed_out' }, { status: 401 });
    return Response.json(page([alice], null));
  });
  const search = root(fixture).querySelector<HTMLInputElement>('#member-search');
  if (!search) throw new Error('Expected the member search field');
  await waitForText(fixture, 'alice@example.test');
  search.value = 'again';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Your access changed');
  expect(root(fixture).textContent).not.toContain('alice@example.test');
});

it('checks a denied status before reading its body', async () => {
  let bodyReads = 0;
  const denied = Response.json({ status: 'refused' }, { status: 403 });
  denied.json = (): Promise<never> => {
    bodyReads += 1;
    return Promise.reject(new Error('Denied body must not be read'));
  };
  const fixture = await mount(() => denied);
  expect(root(fixture).textContent).toContain('Your access changed');
  expect(bodyReads).toBe(0);
});

it('starts a new first page and drops the old cursor after a search', async () => {
  const urls: string[] = [];
  const fixture = await mount((url) => {
    urls.push(url);
    if (url.includes('q=Bob')) return Response.json(page([bob], null));
    return Response.json(page([alice], 'alice'));
  });
  const search = root(fixture).querySelector<HTMLInputElement>('#member-search');
  if (!search) throw new Error('Expected the member search field');
  await waitForText(fixture, 'Alice');
  expect(root(fixture).querySelector('[data-load-more]')).not.toBeNull();
  search.value = 'Bob';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await waitForText(fixture, 'bob@example.test');
  expect(urls.at(-1)).toBe('/api/members?q=Bob&after=&limit=20');
  expect(root(fixture).textContent).toContain('Bob');
  expect(root(fixture).textContent).not.toContain('Alice');
  expect(root(fixture).querySelector('[data-load-more]')).toBeNull();
});

it('purges Groups and Members after a Members 403', async () => {
  const fixture = await mount((url) => {
    if (url === '/api/groups') {
      return Response.json({ rows: [{ groupId: 'sales', name: 'Sales team',
        membershipSource: 'local', position: 0, payingGroupId: 'sales',
        members: [{ memberId: 'alice', displayName: 'Alice', membershipSource: 'local' }],
        access: { source: 'group_membership', conversationAccess: false,
          personalMemoryAccess: false, grants: [] } }] });
    }
    if (url.includes('q=deny')) return Response.json({ status: 'refused' }, { status: 403 });
    return Response.json(page([bob], null));
  });
  const screen = root(fixture);
  screen.querySelector<HTMLButtonElement>('#people-tab-groups')?.click();
  await waitForText(fixture, 'Sales team');
  screen.querySelector<HTMLButtonElement>('#people-tab-members')?.click();
  await waitForText(fixture, 'bob@example.test');
  const search = screen.querySelector<HTMLInputElement>('#member-search');
  if (!search) throw new Error('Expected the member search field');
  search.value = 'deny';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(fixture);
  expect(screen.textContent).toContain('Your access changed');
  screen.querySelector<HTMLButtonElement>('#people-tab-groups')?.click();
  await settle(fixture);
  expect(screen.textContent).not.toContain('Sales team');
  expect(screen.textContent).not.toContain('Alice');
  expect(screen.textContent).not.toContain('Bob');
  expect(screen.textContent).not.toContain('bob@example.test');
  expect(screen.querySelector('[role="tablist"]')).toBeNull();
});
