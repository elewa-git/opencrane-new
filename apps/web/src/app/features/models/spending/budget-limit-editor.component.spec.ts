import { TestBed } from '@angular/core/testing';
import { BudgetLimitEditor } from './budget-limit-editor.component';

const budget = {
  sequence: 7, defaultPayingGroupId: 'billing-main', periodStart: null,
  todayCents: 0, monthCents: 0, reservedCents: 0, ceilingCents: 20000,
  dailyCeilingCents: 599, ceilings: [],
};

function createEditor() {
  const fixture = TestBed.createComponent(BudgetLimitEditor);
  fixture.componentRef.setInput('budget', budget);
  fixture.componentRef.setInput('loadState', 'ready');
  fixture.componentRef.setInput('saveState', 'idle');
  const commands = vi.fn();
  fixture.componentInstance.saveRequested.subscribe(commands);
  fixture.detectChanges();
  const element: unknown = fixture.nativeElement;
  if (!(element instanceof HTMLElement)) throw new Error('Missing editor');
  const root = element;
  function field(id: string) {
    const input = root.querySelector<HTMLInputElement | HTMLSelectElement>('#' + id);
    if (!input) throw new Error('Missing field ' + id);
    return input;
  }
  function enter(id: string, value: string) {
    const control = field(id);
    control.value = value;
    const type = control instanceof HTMLSelectElement ? 'change' : 'input';
    control.dispatchEvent(new Event(type, { bubbles: true }));
    fixture.detectChanges();
  }
  function toggle() {
    field('edit-limits').click();
    fixture.detectChanges();
  }
  function submit() {
    const form = field('monthly-ceiling').form;
    form?.requestSubmit();
    fixture.detectChanges();
  }
  return { fixture, root, field, enter, toggle, submit, commands };
}

afterEach(() => vi.restoreAllMocks());

it('starts closed and saves exact euro amounts without loading the group directory', () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  const editor = createEditor();
  expect(editor.root.querySelector('#monthly-ceiling')).toBeNull();
  editor.toggle();
  expect(editor.root.ownerDocument.activeElement).toBe(editor.field('budget-scope'));
  expect(editor.field('monthly-ceiling').value).toBe('200.00');
  expect(editor.field('daily-ceiling').value).toBe('5.99');
  editor.enter('monthly-ceiling', '19.99');
  editor.enter('daily-ceiling', '0,29');
  editor.toggle();
  editor.toggle();
  editor.submit();
  expect(editor.commands).toHaveBeenCalledWith(expect.objectContaining({
    scope: 'global', ceilingCents: 1999, dailyCeilingCents: 29,
    defaultPayingGroupId: 'billing-main', expectedSequence: 7,
  }));
  expect(fetch).not.toHaveBeenCalled();
});

it.each(['-1', '0.001', '2e3', '1,000.00', '90071992547409.92'])(
  'refuses invalid euro amount %s without a save', value => {
    const editor = createEditor();
    editor.toggle();
    editor.enter('monthly-ceiling', value);
    editor.submit();
    expect(editor.commands).not.toHaveBeenCalled();
    expect(editor.field('monthly-ceiling').getAttribute('aria-invalid')).toBe('true');
    expect(editor.root.textContent).toContain('Use an amount like 25.00');
  });

it('round trips the largest whole cent amount and a zero limit', () => {
  const editor = createEditor();
  editor.fixture.componentRef.setInput('budget', { ...budget, ceilingCents: Number.MAX_SAFE_INTEGER });
  editor.toggle();
  expect(editor.field('monthly-ceiling').value).toBe('90071992547409.91');
  editor.enter('daily-ceiling', '0');
  editor.submit();
  expect(editor.commands).toHaveBeenCalledWith(expect.objectContaining({
    ceilingCents: Number.MAX_SAFE_INTEGER, dailyCeilingCents: 0,
  }));
});

it('pages named choices after an empty page and preserves a configured zero', async () => {
  const choice = { id: 'team-1', displayName: 'Customer support', sequence: 2,
    cap: { status: 'set', ceilingCents: 0 } };
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ status: 'current', rows: [], next: 'last' }))
    .mockResolvedValueOnce(Response.json({ status: 'current', rows: [choice], next: null }));
  const editor = createEditor();
  editor.toggle();
  editor.enter('budget-scope', 'paying_group');
  await editor.fixture.whenStable();
  await vi.waitFor(() => {
    editor.fixture.detectChanges();
    expect(editor.root.textContent).toContain('Show more');
  });
  editor.root.querySelector<HTMLButtonElement>('.more')!.click();
  await vi.waitFor(() => {
    editor.fixture.detectChanges();
    expect(editor.root.textContent).toContain('Customer support');
  });
  expect(fetch.mock.calls[1]?.[0]).toContain('after=last');
  editor.enter('budget-id', 'team-1');
  expect(editor.field('monthly-ceiling').value).toBe('0.00');
  editor.enter('monthly-ceiling', '37.5');
  editor.submit();
  expect(editor.commands).toHaveBeenCalledWith(expect.objectContaining({
    scope: 'paying_group', scopeId: 'team-1', ceilingCents: 3750,
  }));
});

it('reports revoked access and ignores stale choice pages after a scope switch', async () => {
  let finish!: (value: Response) => void;
  const first = new Promise<Response>(resolve => { finish = resolve; });
  vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(first)
    .mockResolvedValueOnce(new Response('', { status: 403 }));
  const editor = createEditor();
  const refused = vi.fn();
  editor.fixture.componentInstance.accessRefused.subscribe(refused);
  editor.toggle();
  editor.enter('budget-scope', 'paying_group');
  editor.enter('budget-scope', 'assistant');
  await vi.waitFor(() => expect(refused).toHaveBeenCalledOnce());
  finish(Response.json({ status: 'current', rows: [{ id: 'private', displayName: 'Old group',
    sequence: 3, cap: { status: 'not_configured' } }], next: null }));
  await first;
  editor.fixture.detectChanges();
  expect(editor.root.textContent).not.toContain('Old group');
});

it('keeps the selected paying group visible when the editor reopens', async () => {
  const row = { id: 'team-1', displayName: 'Product design', sequence: 2,
    cap: { status: 'not_configured' } };
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Response.json({ status: 'current', rows: [row], next: null }));
  const editor = createEditor();
  editor.toggle();
  const settings = editor.root.querySelector('details')!;
  settings.open = true;
  await vi.waitFor(() => {
    editor.fixture.detectChanges();
    expect(editor.root.textContent).toContain('Product design');
  });
  expect(editor.field('default-group').value).toBe('billing-main');
  editor.enter('default-group', 'team-1');
  editor.fixture.componentRef.setInput('budget', { ...budget, sequence: 8, monthCents: 1 });
  editor.fixture.detectChanges();
  editor.toggle();
  editor.toggle();
  expect(editor.field('default-group').value).toBe('team-1');
  editor.submit();
  expect(editor.commands).toHaveBeenCalledWith(expect.objectContaining({
    scope: 'global', defaultPayingGroupId: 'team-1',
  }));
  expect(fetch).toHaveBeenCalledOnce();
});

it('requires a fresh choice if the selected group disappears while the list updates', async () => {
  const row = { id: 'old-group', displayName: 'Previous department', sequence: 2,
    cap: { status: 'not_configured' } };
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ status: 'applying', rows: [row], next: null }))
    .mockResolvedValueOnce(Response.json({ status: 'current', rows: [], next: null }));
  const editor = createEditor();
  editor.toggle();
  editor.root.querySelector('details')!.open = true;
  await vi.waitFor(() => {
    editor.fixture.detectChanges();
    expect(editor.root.textContent).toContain('Previous department');
  });
  editor.enter('default-group', 'old-group');
  editor.root.querySelector<HTMLButtonElement>('.directory button')!.click();
  await vi.waitFor(() => {
    editor.fixture.detectChanges();
    expect(editor.root.textContent).not.toContain('Previous department');
  });
  expect(editor.field('default-group').value).toBe('');
  editor.submit();
  expect(editor.commands).not.toHaveBeenCalled();
  editor.enter('default-group', 'billing-main');
  editor.submit();
  expect(editor.commands).toHaveBeenCalledWith(expect.objectContaining({
    scope: 'global', defaultPayingGroupId: 'billing-main',
  }));
});

it('keeps euro drafts and validation during a usage refresh, then submits at the new sequence', () => {
  const editor = createEditor();
  editor.toggle();
  editor.enter('monthly-ceiling', '41,2');
  editor.enter('daily-ceiling', '4.123');
  editor.submit();
  editor.fixture.componentRef.setInput('budget', { ...budget, sequence: 9, todayCents: 3, monthCents: 3 });
  editor.fixture.detectChanges();
  expect(editor.field('monthly-ceiling').value).toBe('41,2');
  expect(editor.field('daily-ceiling').value).toBe('4.123');
  expect(editor.field('daily-ceiling').getAttribute('aria-invalid')).toBe('true');
  editor.enter('daily-ceiling', '4.12');
  editor.submit();
  expect(editor.commands).toHaveBeenCalledWith(expect.objectContaining({
    expectedSequence: 9, ceilingCents: 4120, dailyCeilingCents: 412,
  }));
});

it('uses a newly saved setting without overwriting other edits', () => {
  const editor = createEditor();
  editor.toggle();
  editor.enter('monthly-ceiling', '71.25');
  editor.enter('daily-ceiling', '5.25');
  editor.fixture.componentRef.setInput('budget', { ...budget, sequence: 10,
    defaultPayingGroupId: 'new-default', dailyCeilingCents: 800 });
  editor.fixture.detectChanges();
  expect(editor.field('monthly-ceiling').value).toBe('71.25');
  expect(editor.field('daily-ceiling').value).toBe('8.00');
  expect(editor.field('default-group').value).toBe('new-default');
  editor.submit();
  expect(editor.commands).toHaveBeenCalledWith(expect.objectContaining({
    expectedSequence: 10, ceilingCents: 7125, dailyCeilingCents: 800,
    defaultPayingGroupId: 'new-default',
  }));
});

it('refreshes only the selected scoped limit and never revives a removed cap', async () => {
  const choice = { id: 'support', displayName: 'Support', sequence: 2,
    cap: { status: 'set', ceilingCents: 600 } };
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Response.json({ status: 'current', rows: [choice], next: null }));
  const editor = createEditor();
  const limit = { scope: 'assistant', scopeId: choice.id, todayCents: 0, monthCents: 0,
    reservedCents: 0, ceilingCents: 700 };
  editor.fixture.componentRef.setInput('budget', { ...budget, ceilings: [limit] });
  editor.toggle();
  editor.enter('budget-scope', 'assistant');
  await vi.waitFor(() => {
    editor.fixture.detectChanges();
    expect(editor.root.textContent).toContain('Support');
  });
  editor.enter('budget-id', choice.id);
  expect(editor.field('monthly-ceiling').value).toBe('7.00');
  editor.enter('monthly-ceiling', '8.15');
  editor.fixture.componentRef.setInput('budget', { ...budget, sequence: 8, ceilingCents: 10000,
    ceilings: [{ ...limit, scope: 'paying_group', ceilingCents: 400 }, { ...limit, monthCents: 1 }] });
  editor.fixture.detectChanges();
  expect(editor.field('monthly-ceiling').value).toBe('8.15');
  editor.fixture.componentRef.setInput('budget', { ...budget, sequence: 9,
    ceilings: [{ ...limit, ceilingCents: 0 }] });
  editor.fixture.detectChanges();
  expect(editor.field('monthly-ceiling').value).toBe('0.00');
  editor.fixture.componentRef.setInput('budget', { ...budget, sequence: 10 });
  editor.fixture.detectChanges();
  expect(editor.field('monthly-ceiling').value).toBe('');
});
