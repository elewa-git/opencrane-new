import { deferredReply } from '../../../../../test/support/deferred-reply';
import type { GroupChange, Receipt } from '../../../../../state/people/groups/requests/groups.types';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import { fixtureElement as rootElement } from '../../../../../test/support/fixture-element';
import type { MemberDirectory } from '../../../../../state/people/members/search/member-search.types';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, expect, it, vi } from 'vitest';
import { GroupDetailScreenComponent } from './group-detail-screen.component';
import { GroupDetailComponent } from '../elements/membership/group-detail.component';
import { GroupAddPanelComponent } from '../elements/add-member/group-add-panel.component';
import { checkDialogFocus } from '../../../../../test/people/dialog-focus';

const group: GroupRow = {
  groupId: 'sales-team', name: 'Sales team', membershipSource: 'local', position: 0,
  payingGroupId: 'sales-team', members: [
    { memberId: 'alex-kim', displayName: 'Alex Kim', membershipSource: 'local' },
    { memberId: 'marieke-vos', displayName: 'Marieke Vos', membershipSource: 'identity_provider' },
  ], access: { source: 'group_membership', conversationAccess: false,
    personalMemoryAccess: false, grants: [
      { resourceType: 'model', resourceId: 'model-a', relation: 'use' },
      { resourceType: 'assistant', resourceId: 'assistant-a', relation: 'acts_for' },
    ] },
};
const suppliedGroup: GroupRow = { ...group, groupId: 'identity-provider-group',
  membershipSource: 'identity_provider' };
const bob = { memberId: 'bob', displayName: 'Bob', email: 'bob@example.test',
  role: 'member' as const, status: 'joined' as const,
  joinedAt: '2026-10-01T00:00:00.000Z', groups: [] };
const directory: MemberDirectory = { rows: [bob], next: null,
  counts: { members: { status: 'current', value: 1 },
    groups: { status: 'current', value: 1 },
    pendingInvitations: { status: 'current', value: 0 },
    acceptedInvitations: { status: 'current', value: 0 } },
  checkedAt: '2026-10-01T00:00:00.000Z', projection: { content: 'current' },
  permissions: { invite: true } };
const dialogPrototype = globalThis.HTMLDialogElement.prototype;

function closeDialog(this: HTMLDialogElement): void {
  this.removeAttribute('open');
}
function showDialog(this: HTMLDialogElement): void {
  this.setAttribute('open', '');
}

Object.defineProperty(dialogPrototype, 'close', {
  configurable: true, writable: true, value: closeDialog,
});
Object.defineProperty(dialogPrototype, 'showModal', {
  configurable: true, writable: true, value: showDialog,
});
function response(
  body: MemberDirectory | { rows: GroupRow[] } | GroupChange | Receipt |
    { status: 'unavailable' | 'refused' | 'not_found' },
  status = 200,
): Response
{
  return new Response(JSON.stringify(body), { status });
}
async function mount(reply: Response, groupId = 'sales-team'): Promise<HTMLElement> {
  const fixture = await mountWithFetch(replyOnce(reply), groupId);
  return rootElement(fixture);
}
type SeenRequest = {
  url: string; method: string | undefined; body: string | undefined;
  signal: AbortSignal | null | undefined;
};
function replyOnce(reply: Response): typeof fetch {
  return makeFetch([reply], []);
}
function makeFetch(responses: Response[], calls: SeenRequest[]): typeof fetch {
  return function returnResponse(input: RequestInfo | URL, options?: RequestInit): Promise<Response> {
    const url = requestUrl(input);
    const method = options?.method;
    const body = typeof options?.body === 'string' ? options.body : undefined;
    calls.push({ url, method, body, signal: options?.signal });
    const next = responses.shift();
    if (!next) return Promise.resolve(response({ status: 'unavailable' }, 503));
    return Promise.resolve(next);
  };
}
function requestUrl(input: RequestInfo | URL): string {
  if (input instanceof Request) return input.url;
  return String(input);
}
async function mountWithFetch(
  fetcher: typeof fetch, groupId = 'sales-team',
): Promise<ComponentFixture<GroupDetailScreenComponent>> {
  vi.stubGlobal('fetch', fetcher);
  TestBed.configureTestingModule({ imports: [GroupDetailScreenComponent] });
  const fixture = TestBed.createComponent(GroupDetailScreenComponent);
  fixture.componentRef.setInput('groupId', groupId);
  fixture.detectChanges();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(rootElement(fixture).textContent).not.toContain('Loading group…');
  });
  return fixture;
}
afterEach(() => vi.unstubAllGlobals());

it('opens member search from the local group header and keeps supplied groups locked', async () => {
  const fixture = await mountWithFetch(replyOnce(response({ rows: [group] })));
  const local = rootElement(fixture);
  expect(local.querySelector('header.detail-heading .button.primary')?.textContent)
    .toContain('Add members');
  expect(local.querySelector('header.detail-heading a.button.secondary')?.textContent)
    .toContain('Create shared assistant');
  findButton(local, 'Add members').click();
  fixture.detectChanges();
  expect(local.textContent).toContain('Add people to Sales team');
  expect(local.textContent).toContain('Only active members of your organisation appear.');
  await vi.waitFor(() => expect(globalThis.document.activeElement?.tagName).toBe('INPUT'));
  fixture.destroy();
  TestBed.resetTestingModule();
  const supplied = await mount(response({ rows: [suppliedGroup] }), suppliedGroup.groupId);
  expect(supplied.textContent).toContain('Membership comes from your identity provider');
  expect([...supplied.querySelectorAll('button')].some((button) =>
    button.textContent?.trim() === 'Add members')).toBe(false);
});

it('adds one person and waits for both records before showing Added', async () => {
  const replies = [response({ rows: [group] }), response(directory),
    response({ status: 'appended', groupId: group.groupId, sequence: 1, changeId: 'change' }),
    response({ status: 'appended', groupId: group.groupId, sequence: 1, changeId: 'change',
      projection: { content: 'current', iam: 'current' } }),
    response({ rows: [{ ...group, members: [...group.members,
      { memberId: 'bob', displayName: 'Bob', membershipSource: 'local' }] }] })];
  const calls: SeenRequest[] = [];
  const fixture = await mountWithFetch(makeFetch(replies, calls));
  const root = rootElement(fixture);
  findButton(root, 'Add members').click();
  fixture.detectChanges();
  const field = root.querySelector<HTMLInputElement>('input[placeholder="Search name or email"]');
  if (!field) throw new Error('Expected the member search field');
  field.value = 'Bob';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('No groups');
  });
  findButton(root, 'Add').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('Added Bob to Sales team');
  });
  expect(calls.filter(isPostRequest)).toHaveLength(1);
  expect(calls.find(isPostRequest)?.body).toMatch(
    /^\{"action":"add","commandId":"[^"]+","memberId":"bob"\}$/u);
  expect(root.textContent).toContain('Already a member');
});

it('withholds status and another Add while a POST is pending, then resends one command', async () => {
  const calls: SeenRequest[] = [];
  let releaseFirstPost: ((reply: Response) => void) | undefined;
  let releaseResend: ((reply: Response) => void) | undefined;
  let postCount = 0;
  function fetcher(input: RequestInfo | URL, options?: RequestInit): Promise<Response> {
    const url = requestUrl(input);
    const body = typeof options?.body === 'string' ? options.body : undefined;
    calls.push({ url, method: options?.method, body, signal: options?.signal });
    if (options?.method === 'POST') {
      postCount += 1;
      if (postCount === 1) return new Promise((resolve) => { releaseFirstPost = resolve; });
      return new Promise((resolve) => { releaseResend = resolve; });
    }
    if (url.includes('/changes/')) return Promise.resolve(response({ status: 'not_found' }, 404));
    if (url.includes('/api/members?')) return Promise.resolve(response(directory));
    return Promise.resolve(response({ rows: [group] }));
  }
  const fixture = await mountWithFetch(fetcher);
  const root = rootElement(fixture);
  await searchAndAddBob(root, fixture);
  expect(calls.filter(isPostRequest)).toHaveLength(1);
  expect(hasButton(root, 'Check status')).toBe(false);
  expect(hasButton(root, 'Send the same request again')).toBe(false);
  const addPanel = fixture.debugElement.query(By.directive(GroupAddPanelComponent))
    .injector.get(GroupAddPanelComponent);
  addPanel.addRequested.emit(bob);
  fixture.detectChanges();
  expect(calls.filter(isPostRequest)).toHaveLength(1);
  expect(calls.filter(isStatusRead)).toHaveLength(0);

  releaseFirstPost?.(response({ status: 'unavailable' }, 503));
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain("Couldn't confirm the addition");
  });
  findButton(root, 'Check status').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('No record of this change yet. It may still arrive.');
  });
  expect(calls.filter(isStatusRead)).toHaveLength(1);
  const resendButton = findButton(root, 'Send the same request again');
  resendButton.click();
  fixture.detectChanges();
  resendButton.click();
  expect(hasButton(root, 'Send the same request again')).toBe(false);
  expect(hasButton(root, 'Check status')).toBe(false);
  expect(calls.filter(isPostRequest)).toHaveLength(2);
  expect(calls.filter(isPostRequest)[1]?.body).toBe(calls.filter(isPostRequest)[0]?.body);
  addPanel.addRequested.emit(bob);
  fixture.detectChanges();
  expect(calls.filter(isPostRequest)).toHaveLength(2);
  releaseResend?.(response({ status: 'unavailable' }, 503));
});

it.each([401, 403])('clears the group after an older search returns %i', async (status) => {
  let releaseOldSearch: ((reply: Response) => void) | undefined;
  let searchCount = 0;
  function fetcher(input: RequestInfo | URL): Promise<Response> {
    const url = requestUrl(input);
    if (url.includes('/api/members?')) {
      searchCount += 1;
      if (searchCount === 1) {
        return new Promise((resolve) => { releaseOldSearch = resolve; });
      }
      return Promise.resolve(response(directory));
    }
    return Promise.resolve(response({ rows: [group] }));
  }
  const fixture = await mountWithFetch(fetcher);
  const root = rootElement(fixture);
  findButton(root, 'Add members').click();
  fixture.detectChanges();
  typeSearch(root, 'Alice');
  await vi.waitFor(() => expect(searchCount).toBe(1));
  typeSearch(root, 'Bob');
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('bob@example.test');
  });
  releaseOldSearch?.(response({ status: 'refused' }, status));
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('Your access changed');
  });
  expect(root.textContent).not.toContain('Sales team');
  expect(root.textContent).not.toContain('Bob');
});

it('lets admins create a shared assistant for an identity-provider group', async () => {
  const root = await mount(response({ rows: [suppliedGroup] }), suppliedGroup.groupId);
  const link = root.querySelector<HTMLAnchorElement>('a.button.secondary');
  expect(link?.textContent?.trim()).toBe('Create shared assistant');
  expect(link?.getAttribute('href')).toBe(
    '/org/people/groups/identity-provider-group/assistants/new');
});

it('shows one detail heading and one skeleton while the group is loading', async () => {
  const groupRead = deferredReply();
  const fetcher = vi.fn<typeof fetch>().mockReturnValue(groupRead.promise);
  vi.stubGlobal('fetch', fetcher);
  TestBed.configureTestingModule({ imports: [GroupDetailScreenComponent] });
  const fixture = TestBed.createComponent(GroupDetailScreenComponent);
  fixture.componentRef.setInput('groupId', 'sales-team');
  fixture.detectChanges();
  const root = rootElement(fixture);

  expect(root.querySelectorAll('header.detail-heading')).toHaveLength(1);
  expect(root.querySelectorAll('.detail-skeleton')).toHaveLength(1);

  expect(fetcher).toHaveBeenCalledOnce();
  groupRead.release(response({ rows: [group] }));
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).not.toContain('Loading group…');
  });
});

it('shows separate shared-assistant and use-grant cards with a local Remove button', async () => {
  const root = await mount(response({ rows: [group] }));
  expect(root.textContent).toContain('assistant-a');
  expect(root.textContent).toContain('Works for this group');
  expect(root.textContent).toContain('Can use model model-a');
  expect(root.querySelectorAll('button[aria-label="Remove Alex Kim from Sales team"]'))
    .toHaveLength(1);
  expect(root.textContent?.indexOf('Alex Kim')).toBeLessThan(root.textContent?.indexOf('Marieke Vos'));
});

it('clears a protected group after access is refused', async () => {
  const root = await mount(response({ status: 'refused' }, 403));
  expect(root.querySelector('h1')?.textContent).toBe('Group details');
  expect(root.textContent).toContain('Your access changed');
  expect(root.textContent).not.toContain('Sales team');
  expect(root.textContent).not.toContain('Alex Kim');
});

it('shows an explicit empty state when a group has no members', async () => {
  const emptyGroup = { ...group, members: [], access: { ...group.access, grants: [] } };
  const root = await mount(response({ rows: [emptyGroup] }));
  expect(root.textContent).toContain('No members yet');
  expect(root.querySelector('ul.members')).toBeNull();
});

it('shows a safe retry action when the group read is unavailable', async () => {
  const root = await mount(response({ status: 'unavailable' }, 503));
  expect(root.textContent).toContain('Groups are unavailable right now');
  expect(root.textContent).toContain('Nothing changed. Reading again is safe.');
  expect(root.querySelector('[aria-label^="Remove "]')).toBeNull();
});

it('offers removal only for a local person in a local group', async () => {
  const root = await mount(response({ rows: [group] }));
  expect(root.querySelectorAll('button[aria-label^="Remove Alex Kim"]')).toHaveLength(1);
  expect(root.querySelectorAll('button[aria-label^="Remove Marieke Vos"]')).toHaveLength(0);
});

it('shows the review with the grants and private-data notes before sending', async () => {
  const fixture = await mountWithFetch(replyOnce(response({ rows: [group] })));
  const root = rootElement(fixture);
  const removeButton = root.querySelector<HTMLButtonElement>(
    'button[aria-label="Remove Alex Kim from Sales team"]');
  if (!removeButton) throw new Error('Expected the local member Remove button');
  const detailElement = fixture.debugElement.query(By.directive(GroupDetailComponent));
  const detail = detailElement.injector.get(GroupDetailComponent);
  const removeRequested = vi.spyOn(detail.removeRequested, 'emit');
  expect(removeButton.disabled).toBe(false);
  removeButton.click();
  fixture.detectChanges();
  expect(removeRequested).toHaveBeenCalled();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.querySelector('dialog')?.open).toBe(true);
  expect(root.textContent).toContain('Remove Alex Kim from Sales team?');
  expect(root.textContent).toContain('Alex Kim loses use of model model-a, granted through Sales team.');
  expect(root.textContent).toContain('Alex Kim can no longer select assistant assistant-a.');
  expect(root.textContent).toContain('Access from other groups stays.');
  expect(root.textContent).toContain("Alex Kim's private conversations and memory aren't affected or revealed.");
});

it('sends the strict removal body and waits for both records before removing the row', async () => {
  const suppliedMember = group.members[1];
  if (!suppliedMember) throw new Error('Expected the supplied member fixture');
  const changedGroup = { ...group, members: [suppliedMember] };
  const replies = [
    response({ rows: [group] }),
    response({ status: 'appended', groupId: group.groupId, sequence: 1, changeId: 'change' }),
    response({ status: 'appended', groupId: group.groupId, sequence: 1, changeId: 'change',
      projection: { content: 'applying', iam: 'current' } }),
    response({ status: 'appended', groupId: group.groupId, sequence: 1, changeId: 'change',
      projection: { content: 'current', iam: 'current' } }),
    response({ rows: [changedGroup] }),
  ];
  const calls: SeenRequest[] = [];
  const fixture = await mountWithFetch(makeFetch(replies, calls));
  const root = rootElement(fixture);
  const removeButton = root.querySelector<HTMLButtonElement>(
    'button[aria-label="Remove Alex Kim from Sales team"]');
  if (!removeButton) throw new Error('Expected the local member Remove button');
  removeButton.click();
  fixture.detectChanges();
  await fixture.whenStable();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect([...root.querySelectorAll('button')].some(isConfirmButton), root.textContent).toBe(true);
  });
  const confirm = [...root.querySelectorAll('button')].find(isConfirmButton);
  if (!confirm) throw new Error('Expected the removal confirmation button');
  confirm.click();
  fixture.detectChanges();
  await vi.waitFor(() => expect(calls.filter(isStatusRead)).toHaveLength(1));
  expect(root.textContent).toContain('Alex Kim');
  expect(root.textContent).not.toContain('Removed Alex Kim from Sales team');
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('Removed Alex Kim from Sales team');
  });
  expect(root.textContent).not.toContain('Alex Kimalex-kim');
  await vi.waitFor(() => expect(root.querySelector('h1') === globalThis.document.activeElement).toBe(true));
  const post = calls.find(isPostRequest);
  expect(post?.body).toMatch(/^\{"action":"remove","commandId":"[^"]+","memberId":"alex-kim"\}$/u);
  expect(post?.body).not.toContain('groupId');
});

it('checks an unknown removal with reads, then resends the same body after not found', async () => {
  const suppliedMember = group.members[1];
  if (!suppliedMember) throw new Error('Expected the supplied member fixture');
  const changedGroup = { ...group, members: [suppliedMember] };
  const replies = [
    response({ rows: [group] }), response({ status: 'unavailable' }, 503),
    response({ status: 'not_found' }, 404),
    response({ status: 'appended', groupId: group.groupId, sequence: 1, changeId: 'change' }),
    response({ status: 'appended', groupId: group.groupId, sequence: 1, changeId: 'change',
      projection: { content: 'current', iam: 'current' } }),
    response({ rows: [changedGroup] }),
  ];
  const calls: SeenRequest[] = [];
  const fixture = await mountWithFetch(makeFetch(replies, calls));
  const root = rootElement(fixture);
  await openAndConfirmRemoval(root, fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain("Couldn't confirm the removal");
  });
  const statusRegions = root.querySelectorAll('[role="status"]');
  expect(statusRegions).toHaveLength(1);
  expect(statusRegions[0]?.textContent).toContain("Couldn't confirm the removal");
  const checkButton = findButton(root, 'Check status');
  checkButton.click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('No record of this change yet. It may still arrive.');
  });
  expect(calls.filter(isPostRequest)).toHaveLength(1);
  findButton(root, 'Send the same request again').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('Removed Alex Kim from Sales team');
  });
  const posts = calls.filter(isPostRequest);
  expect(posts).toHaveLength(2);
  expect(posts[0]?.body).toBe(posts[1]?.body);
  expect(calls.filter(isGetRequest).length).toBeGreaterThan(0);
});

it('keeps a lost removal reply unknown when its status read is unavailable', async () => {
  const replies = [response({ rows: [group] }), response({ status: 'unavailable' }, 503),
    response({ status: 'unavailable' }, 503)];
  const fixture = await mountWithFetch(makeFetch(replies, []));
  const root = rootElement(fixture);
  await openAndConfirmRemoval(root, fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain("Couldn't confirm the removal");
  });
  findButton(root, 'Check status').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain("Couldn't confirm the removal");
  });
  expect(root.textContent).not.toContain('Still applying the removal');
});

it('stops a removal status read when the detail screen is destroyed', async () => {
  let releaseStatus: ((reply: Response) => void) | undefined;
  let statusSignal: AbortSignal | null | undefined;
  let statusReads = 0;
  const fixture = await mountWithFetch((input, options) => {
    const url = requestUrl(input);
    const method = options?.method;
    if (url.includes('/changes/')) {
      statusReads += 1;
      statusSignal = options?.signal;
      return new Promise((resolve) => { releaseStatus = resolve; });
    }
    if (method === 'POST') {
      return Promise.resolve(response({ status: 'appended', groupId: group.groupId,
        sequence: 1, changeId: 'remove-command' }));
    }
    return Promise.resolve(response({ rows: [group] }));
  });
  const root = rootElement(fixture);

  await openAndConfirmRemoval(root, fixture);
  await vi.waitFor(() => expect(statusReads).toBe(1));
  expect(root.querySelectorAll('button').length).toBeGreaterThan(0);
  expect([...root.querySelectorAll<HTMLButtonElement>('button')]
    .some((button) => button.textContent?.trim() === 'Check status')).toBe(false);

  fixture.destroy();
  expect(statusSignal?.aborted).toBe(true);
  releaseStatus?.(response({ status: 'appended', groupId: group.groupId,
    sequence: 1, changeId: 'remove-command',
    projection: { content: 'applying', iam: 'applying' } }));
  await Promise.resolve();
  await Promise.resolve();

  expect(statusReads).toBe(1);
});

it('keeps a pending removal and rejects another review when its request was accepted', async () => {
  await keepPendingRemovalSeparateFromReviewDraft(200);
});

it('keeps a removal after opening and cancelling another review when its reply was lost', async () => {
  await keepPendingRemovalSeparateFromReviewDraft(503);
});

async function keepPendingRemovalSeparateFromReviewDraft(postStatus: number): Promise<void> {
  const secondLocalMember = { memberId: 'bob-kim', displayName: 'Bob Kim',
    membershipSource: 'local' as const };
  const reviewGroup = { ...group, members: [...group.members, secondLocalMember] };
  const suppliedMember = group.members[1];
  if (!suppliedMember)
    throw new Error('Expected the supplied member fixture');
  const changedGroup = { ...reviewGroup, members: [suppliedMember, secondLocalMember] };
  function acceptedReceipt(): Response {
    return response({ status: 'appended', groupId: group.groupId,
      sequence: 1, changeId: 'change-a' });
  }
  const replies = [response({ rows: [reviewGroup] })];
  if (postStatus === 200) {
    replies.push(acceptedReceipt(), response({ status: 'unavailable' }, 503));
  } else {
    replies.push(response({ status: 'unavailable' }, 503));
  }
  replies.push(response({ status: 'not_found' }, 404), acceptedReceipt(),
    response({ status: 'appended', groupId: group.groupId, sequence: 1,
      changeId: 'change-a', projection: { content: 'current', iam: 'current' } }),
    response({ rows: [changedGroup] }));
  const calls: SeenRequest[] = [];
  const fixture = await mountWithFetch(makeFetch(replies, calls));
  const root = rootElement(fixture);
  await openAndConfirmRemoval(root, fixture);
  const pendingStatus = postStatus === 200 ? 'Still applying the removal for Alex Kim'
    : "Couldn't confirm the removal";
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain(pendingStatus);
  });
  for (const button of root.querySelectorAll<HTMLButtonElement>(
    'button[aria-label^="Remove "]')) {
    expect(button.disabled).toBe(true);
  }
  expect(root.textContent).toContain(
    'A removal is in progress. Check its status before starting another one.',
  );

  const detailElement = fixture.debugElement.query(By.directive(GroupDetailComponent));
  const detail = detailElement.injector.get(GroupDetailComponent);
  const opener = root.querySelector<HTMLButtonElement>(
    'button[aria-label="Remove Alex Kim from Sales team"]');
  if (!opener) throw new Error('Expected a removal button in the review fixture');
  detail.removeRequested.emit({ member: secondLocalMember, opener });
  fixture.detectChanges();
  expect(root.textContent).toContain(pendingStatus);
  expect(root.querySelector('[role="dialog"]')).toBeNull();
  findButton(root, 'Check status').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('No record of this change yet. It may still arrive.');
  });
  const statusRead = calls.find(isStatusRead);
  const firstPost = calls.find(isPostRequest);
  const commandId = /"commandId":"([^"]+)"/u.exec(firstPost?.body ?? '')?.[1];
  expect(commandId).toBeDefined();
  expect(statusRead?.url).toContain(`/changes/${commandId}`);
  findButton(root, 'Send the same request again').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('Removed Alex Kim from Sales team');
  });
  const posts = calls.filter(isPostRequest);
  expect(posts).toHaveLength(2);
  expect(posts.every((post) => post.body?.includes('"memberId":"alex-kim"'))).toBe(true);
  expect(posts[1]?.body).toBe(posts[0]?.body);
  expect(calls.some((call) => call.url.includes('change-b'))).toBe(false);
}

function isStatusRead(request: SeenRequest): boolean {
  return request.method !== 'POST' && request.url.includes('/changes/');
}

it('refreshes the group after a removal conflict and moves focus to the heading', async () => {
  const replies = [response({ rows: [group] }), response({ status: 'refused' }, 409),
    response({ rows: [group] })];
  const fixture = await mountWithFetch(makeFetch(replies, []));
  const root = rootElement(fixture);
  await openAndConfirmRemoval(root, fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('Membership changed while you were looking');
  });
  findButton(root, 'Refresh').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('Group loaded');
  });
  await vi.waitFor(() => expect(root.querySelector('h1') === globalThis.document.activeElement).toBe(true));
});

it('clears the group when a refused POST is followed by a refused read', async () => {
  const replies = [response({ rows: [group] }), response({ status: 'refused' }, 403),
    response({ status: 'refused' }, 403)];
  const fixture = await mountWithFetch(makeFetch(replies, []));
  const root = rootElement(fixture);
  await openAndConfirmRemoval(root, fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('Your access changed');
  });
  expect(root.querySelector('h1')?.textContent).toBe('Group details');
  expect(root.textContent).not.toContain('Alex Kim');
  expect(root.textContent).not.toContain('Sales team');
});

it('uses a successful reread after a refused removal', async () => {
  const suppliedMember = group.members[1];
  if (!suppliedMember)
    throw new Error('Expected the supplied member fixture');
  const changedGroup = { ...group, members: [suppliedMember] };
  const replies = [response({ rows: [group] }), response({ status: 'refused' }, 403),
    response({ rows: [changedGroup] })];
  const fixture = await mountWithFetch(makeFetch(replies, []));
  const root = rootElement(fixture);
  await openAndConfirmRemoval(root, fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('This removal was refused. Nothing changed.');
  });
  expect(root.textContent).not.toContain('Alex Kim');
  expect(root.textContent).toContain('Marieke Vos');
  expect(root.querySelectorAll('button[aria-label^="Remove "]')).toHaveLength(0);
});

it('shows the not-found state after refreshing a removal notice', async () => {
  const replies = [response({ rows: [group] }), response({ status: 'refused' }, 409),
    response({ rows: [] })];
  const fixture = await mountWithFetch(makeFetch(replies, []));
  const root = rootElement(fixture);
  await openAndConfirmRemoval(root, fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('Membership changed while you were looking');
  });
  findButton(root, 'Refresh').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.querySelector('h1')?.textContent).toBe('Group not found');
  });
  expect(root.textContent).not.toContain('Group loaded');
});

function isConfirmButton(button: HTMLButtonElement): boolean {
  return button.textContent?.includes('Remove Alex Kim from Sales team') ?? false;
}
function typeSearch(root: HTMLElement, value: string): void {
  const field = root.querySelector<HTMLInputElement>('input[placeholder="Search name or email"]');
  if (!field) throw new Error('Expected the member search field');
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
async function searchAndAddBob(
  root: HTMLElement, fixture: ComponentFixture<GroupDetailScreenComponent>,
): Promise<void> {
  findButton(root, 'Add members').click();
  fixture.detectChanges();
  typeSearch(root, 'Bob');
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root.textContent).toContain('bob@example.test');
  });
  findButton(root, 'Add').click();
  fixture.detectChanges();
}
function isPostRequest(request: SeenRequest): boolean { return request.method === 'POST'; }
function isGetRequest(request: SeenRequest): boolean { return request.method !== 'POST'; }
async function openAndConfirmRemoval(root: HTMLElement, fixture: ComponentFixture<GroupDetailScreenComponent>): Promise<void> {
  const removeButton = root.querySelector<HTMLButtonElement>(
    'button[aria-label="Remove Alex Kim from Sales team"]');
  if (!removeButton) throw new Error('Expected the local member Remove button');
  removeButton.click();
  fixture.detectChanges();
  await fixture.whenStable();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect([...root.querySelectorAll('button')].some(isConfirmButton)).toBe(true);
  });
  const confirm = [...root.querySelectorAll('button')].find(isConfirmButton);
  if (!confirm) throw new Error('Expected the removal confirmation button');
  confirm.click();
  fixture.detectChanges();
}
function findButton(root: HTMLElement, label: string): HTMLButtonElement {
  const buttons = [...root.querySelectorAll('button')];
  for (const button of buttons) {
    if (button.textContent?.trim() === label) return button;
  }
  throw new Error(`Expected the ${label} button`);
}
function hasButton(root: HTMLElement, label: string): boolean {
  const buttons = [...root.querySelectorAll('button')];
  return buttons.some((button) => button.textContent?.trim() === label);
}

async function returnToGroupMember()
{
  const list = { rows: [group] };
  const read = replyOnce(response(list));
  const fixture = await mountWithFetch(read);
  const root = rootElement(fixture);
  const opener = root.querySelector('button[aria-label="Remove Alex Kim from Sales team"]');
  if (!(opener instanceof HTMLButtonElement))
    throw new Error('Expected the removal button for Alex');
  checkDialogFocus(fixture, opener);
}

it('returns to the selected group member after Escape', returnToGroupMember);
