import type { chatColleaguesSchema } from '@opencrane/protocol';
import type { z } from 'zod';
import { fixtureElement } from '../../../../../test/support/fixture-element';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { RecipientPicker } from './recipient-picker.component';

const people = [
  { memberId: 'alex', displayName: 'Alex Kim' },
  { memberId: 'grace', displayName: 'Grace Achieng' },
  { memberId: 'peter', displayName: 'Peter Otieno' },
  { memberId: 'long', displayName: 'A very long colleague name that must wrap on a phone' },
];

function groupSnapshot() {
  return { groupId: 'sales', name: 'Sales team', position: 41, members: people };
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

async function createPicker(
  groupPages: Record<string, { rows: { groupId: string; name: string }[]; next: string | null }>
    = { first: { rows: [{ groupId: 'sales', name: 'Sales team' }], next: null } },
): Promise<ComponentFixture<RecipientPicker>> {
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const url = new URL(requestUrl(input), location.origin);
    const response = url.pathname.endsWith('/sales')
      ? groupSnapshot()
      : groupPages[url.searchParams.get('after') ?? 'first'];
    return Promise.resolve(new Response(JSON.stringify(response)));
  }));
  await TestBed.configureTestingModule({ imports: [RecipientPicker] }).compileComponents();
  const fixture = TestBed.createComponent(RecipientPicker);
  fixture.componentRef.setInput('colleagues', people);
  fixture.componentRef.setInput('query', '');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

afterEach(() => {
  vi.unstubAllGlobals();
  TestBed.resetTestingModule();
});

it('shows an empty search state without creating a conversation', async () => {
  const fixture = await createPicker();
  fixture.componentRef.setInput('colleagues', []);
  fixture.componentRef.setInput('query', 'no match');
  fixture.detectChanges();
  const root = fixtureElement(fixture);
  expect(root.textContent).toContain('No colleagues match this search.');
  expect(root.querySelector('button.finish-selection')).toBeNull();
});

it.each(['loading', 'failed'] as const)('shows the %s colleague search state', async (state) => {
  const fixture = await createPicker();
  fixture.componentRef.setInput('searchState', state);
  fixture.detectChanges();
  const message = state === 'loading' ? 'Loading colleagues…' : 'Could not search colleagues.';
  expect(fixtureElement(fixture).textContent).toContain(message);
});

it('keeps long names in removable chips and reports a group selection', async () => {
  const fixture = await createPicker();
  const component = fixture.componentInstance;
  const selected = vi.fn();
  component.selectionChanged.subscribe(selected);
  const root = fixtureElement(fixture);
  const options = root.querySelectorAll<HTMLButtonElement>('.colleague-option');
  options[0]?.click();
  options[1]?.click();
  options[3]?.click();
  fixture.detectChanges();
  expect(root.querySelectorAll('.person-chip').length).toBe(3);
  expect(root.textContent).toContain('Group conversation');
  expect(selected).toHaveBeenLastCalledWith({ people: [people[0], people[1], people[3]] });
});

it('refuses to combine people with the separate assistant session flow', async () => {
  const fixture = await createPicker();
  const root = fixtureElement(fixture);
  root.querySelector<HTMLButtonElement>('.colleague-option')?.click();
  root.querySelector<HTMLButtonElement>('.assistant-choice')?.click();
  fixture.detectChanges();
  expect(root.textContent)
    .toContain('People and an assistant cannot share a new conversation.');
});

it('shows the saved member count and review position for a group snapshot', async () => {
  const fixture = await createPicker();
  const selected = vi.fn();
  fixture.componentInstance.selectionChanged.subscribe(selected);
  const root = await groupsLoaded(fixture);
  selectSales(root);
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.textContent).toContain('Sales team (4 people, as of now)');
  expect(selected).toHaveBeenCalledWith({ people, snapshot: groupSnapshot() });
  expect(root.querySelectorAll('.person-chip button').length).toBe(0);
});

it('shows every selected person in a keyboard accessible audience review', async () => {
  const fixture = await createPicker();
  const root = fixtureElement(fixture);
  for (const option of root.querySelectorAll<HTMLButtonElement>('.colleague-option'))
    option.click();
  fixture.detectChanges();
  const opener = root.querySelector<HTMLButtonElement>('.review-audience');
  const dialog = root.querySelector<HTMLDialogElement>('.audience-review');
  if (!opener || !dialog) throw new Error('Audience review controls are missing');
  Object.defineProperty(dialog, 'showModal', {
    configurable: true,
    value: function showModal(this: HTMLDialogElement): void { this.setAttribute('open', ''); },
  });
  Object.defineProperty(dialog, 'close', {
    configurable: true,
    value: function close(this: HTMLDialogElement): void { this.removeAttribute('open'); },
  });
  opener.focus();
  opener.click();
  fixture.detectChanges();
  expect(dialog.open).toBe(true);
  expect(document.activeElement).toBe(dialog.querySelector('h2'));
  expect(dialog.textContent).toContain('A very long colleague name that must wrap on a phone');
  const back = dialog.querySelector<HTMLButtonElement>('.audience-back');
  back?.click();
  expect(dialog.open).toBe(false);
  expect(document.activeElement).toBe(opener);
});

it('loads another group page using the returned cursor', async () => {
  const firstPage = Array.from({ length: 50 }, makeGroup);
  const fixture = await createPicker({
    first: { rows: firstPage, next: 'group-049' },
    'group-049': { rows: [{ groupId: 'group-050', name: 'Group 51' }], next: null },
  });
  const root = fixtureElement(fixture);
  await vi.waitFor(() => expect(root.querySelector('.load-groups')).not.toBeNull());
  const loadMore = root.querySelector<HTMLButtonElement>('.load-groups');
  if (!loadMore) throw new Error('Load more groups button is missing');
  loadMore.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.querySelector('#own-group option[value="group-050"]')?.textContent)
    .toBe('Group 51');
  expect(root.querySelector('.load-groups')).toBeNull();
  const requests = vi.mocked(fetch).mock.calls;
  expect(requests.some(([input]) => requestUrl(input).includes('after=group-049'))).toBe(true);
});

function makeGroup(_value: undefined, index: number): { groupId: string; name: string } {
  return { groupId: `group-${String(index).padStart(3, '0')}`, name: `Group ${index + 1}` };
}

function colleagues(count: number)
{
  const rows: z.output<typeof chatColleaguesSchema>['rows'] = [];
  for (let index = 0; index < count; index++)
    rows.push({ memberId: 'member-' + index, displayName: null });
  return rows;
}

async function includesSenderInLimit()
{
  const fixture = await createPicker();
  const root = fixtureElement(fixture);
  fixture.componentRef.setInput('colleagues', colleagues(97));
  fixture.detectChanges();
  const options = root.querySelectorAll<HTMLButtonElement>('.colleague-option');
  for (let index = 0; index < 96; index++)
    options.item(index).click();
  fixture.detectChanges();
  const error = 'A conversation can have no more than 97 people, including you.';
  expect(root.textContent).not.toContain(error);
  options.item(96).click();
  fixture.detectChanges();
  expect(root.textContent).toContain(error);
}

it('counts the sender when the audience was selected by hand', includesSenderInLimit);

async function groupsLoaded(fixture: ComponentFixture<RecipientPicker>)
{
  const root = fixtureElement(fixture);
  function selectorReady()
  {
    fixture.detectChanges();
    expect(root.querySelector('#own-group')).not.toBeNull();
  }
  await vi.waitFor(selectorReady);
  return root;
}

function selectSales(root: HTMLElement)
{
  const selector = root.querySelector<HTMLSelectElement>('#own-group');
  if (!selector)
    throw new Error('Group selector is missing');
  selector.value = 'sales';
  selector.dispatchEvent(new Event('change'));
  return selector;
}

async function checksGroupLimit()
{
  const fixture = await createPicker();
  const root = await groupsLoaded(fixture);
  const fetches = vi.mocked(fetch);
  fetches.mockResolvedValueOnce(new Response(null, { status: 409 }));
  selectSales(root);
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.textContent).toContain('This group has more than 97 people. Select colleagues instead.');
  const large = { ...groupSnapshot(), members: colleagues(98) };
  fetches.mockResolvedValueOnce(Response.json(large));
  selectSales(root);
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.textContent).toContain('This group has more than 97 people. Select a smaller group.');
  const allowed = { ...groupSnapshot(), members: colleagues(97) };
  fetches.mockResolvedValueOnce(Response.json(allowed));
  selectSales(root);
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.textContent).toContain('Sales team (97 people, as of now)');
  expect(root.textContent).not.toContain('no more than 97 people');
}

it('accepts 97 reviewed members and shows both group size refusals', checksGroupLimit);

async function skipsClearedGroup()
{
  const fixture = await createPicker();
  const root = await groupsLoaded(fixture);
  const response = Response.json(groupSnapshot());
  vi.mocked(fetch).mockResolvedValueOnce(response);
  const selector = selectSales(root);
  selector.value = '';
  selector.dispatchEvent(new Event('change'));
  await fixture.whenStable();
  fixture.detectChanges();
  expect(response.bodyUsed).toBe(false);
  expect(root.querySelector('.snapshot-title')).toBeNull();
  expect(root.querySelector('.person-chip')).toBeNull();
}

it('skips the body when a group is cleared before the server replies', skipsClearedGroup);

async function preservesPeopleOnRefusal()
{
  const fixture = await createPicker();
  const root = await groupsLoaded(fixture);
  root.querySelector<HTMLButtonElement>('.colleague-option')?.click();
  const response = new Response('Private group', { status: 403 });
  vi.mocked(fetch).mockResolvedValueOnce(response);
  selectSales(root);
  await fixture.whenStable();
  fixture.detectChanges();
  expect(root.textContent).toContain('The group changed or could not be reviewed. Choose it again.');
  expect(response.bodyUsed).toBe(false);
  expect(root.querySelector('.person-chip')?.textContent).toContain('Alex Kim');
  expect(root.querySelector('.snapshot-title')).toBeNull();
}

it('keeps individual choices after a refused group review', preservesPeopleOnRefusal);
