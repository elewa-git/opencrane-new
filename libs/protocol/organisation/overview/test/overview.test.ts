import { assert, expect, it } from 'vitest';
import { overviewReplySchema } from '../src/overview.ts';

/** Require both menu fields while allowing an empty set of destinations. */
function _checkPage()
{
  const page = {
    rows: [], next: null, sources: [], viewer: null, capabilities: null, allClear: false,
  };
  expect(overviewReplySchema.safeParse(page).success).toBe(true);
  expect(overviewReplySchema.safeParse({ ...page, next: 'second' }).success).toBe(true);
  expect(overviewReplySchema.safeParse({ ...page, next: 4 }).success).toBe(false);
  expect(overviewReplySchema.safeParse({ ...page, rows: {} }).success).toBe(false);
  expect(overviewReplySchema.safeParse({ ...page, sources: 'unknown' }).success).toBe(false);
  const empty = { rows: [], sources: [], next: null };
  expect(overviewReplySchema.safeParse({ ...empty, viewer: { role: 'owner' } }).success).toBe(false);
  expect(overviewReplySchema.safeParse({ ...empty, capabilities: {} }).success).toBe(false);
  expect(overviewReplySchema.safeParse(null).success).toBe(false);
}

it('checks the lists, cursor and menu fields before reading an overview', _checkPage);

/** Keep valid server data independent of the browser's choice of labels. */
function _checkTaskValues()
{
  const task = {
    id: 'task', source: 'providers', sourceId: 'key', revision: 1, eventAt: null,
    href: '/org/providers/key', action: 'check_status', priority: 'needs_input',
  };
  const source = {
    name: 'providers', status: 'current', checkedAt: '2026-11-08T09:40:00.000Z', checkpoint: 0,
  };
  const page = {
    rows: [task], sources: [source], next: null, allClear: false,
    viewer: { role: 'owner' }, capabilities: { providers: { read: true } },
  };
  expect(overviewReplySchema.safeParse(page).success).toBe(true);
  const sourceNames = [
    'people', 'providers', 'integrations', 'spending', 'memory', 'publication', 'routines',
  ];
  for (const name of sourceNames)
  {
    const rows = [{ ...task, source: name }];
    const sources = [{ ...source, name }];
    expect(overviewReplySchema.safeParse({ ...page, rows, sources }).success).toBe(true);
  }

  for (const priority of ['unknown', 'needs_input', 'failure', 'ready'])
    expect(overviewReplySchema.safeParse({ ...page, rows: [{ ...task, priority }] }).success).toBe(true);

  for (const action of ['check_status', 'review_tools', 'view_invitation_links', 'view_evidence'])
    expect(overviewReplySchema.safeParse({ ...page, rows: [{ ...task, action }] }).success).toBe(true);

  for (const status of ['current', 'applying', 'unavailable'])
    expect(overviewReplySchema.safeParse({ ...page, sources: [{ ...source, status }] }).success).toBe(true);

  const malformed = [
    null, { ...task, priority: 'done' }, { ...task, source: 'constructor' },
    { ...task, action: 'send' }, { ...task, href: 1 }, { ...task, id: null },
    { ...task, eventAt: 1 }, { ...task, affectedPeople: 3 },
  ];
  for (const row of malformed)
    expect(overviewReplySchema.safeParse({ ...page, rows: [row] }).success).toBe(false);

  const invalid = [
    null, { ...source, name: '__proto__' }, { ...source, status: 'done' },
    { ...source, checkedAt: 9 },
  ];
  for (const entry of invalid)
    expect(overviewReplySchema.safeParse({ ...page, sources: [entry] }).success).toBe(false);
}

it('accepts supported tasks and rejects unknown task and source values', _checkTaskValues);

/** A malformed permission must not grant a link or hide other valid permissions. */
function _checkMenuInputs()
{
  const page = {
    rows: [], sources: [], next: null,
    viewer: { role: 'admin' },
    capabilities: {
      people: { read: 'true' },
      providers: { read: true, manage: true },
      integrations: null,
      changeHistory: { read: false },
      routines: { read: true, readOwn: false },
    },
  };
  const result = overviewReplySchema.parse(page);
  expect(result.viewer?.role).toBe('admin');
  expect(result.capabilities?.people?.read).not.toBe(true);
  expect(result.capabilities?.providers?.read).toBe(true);
  expect(result.capabilities?.integrations?.read).not.toBe(true);
  expect(result.capabilities?.changeHistory?.read).toBe(false);
  expect(result.capabilities?.routines?.readOwn).toBe(false);
  const unsupported = { ...page, viewer: { role: 'administrator' } };
  const restricted = overviewReplySchema.parse(unsupported);
  expect(restricted.viewer?.role).toBeUndefined();
}

it('keeps valid links independent of missing or malformed flags', _checkMenuInputs);

function viewerRoles()
{
  const page = { rows: [], next: null, sources: [], capabilities: null };
  const expected = ['owner', 'admin', 'member'] as const;
  for (const role of expected)
  {
    const viewer = { role };
    const reply = { ...page, viewer };
    const parsed = overviewReplySchema.parse(reply);
    assert.strictEqual(parsed.viewer?.role, role);
  }
}

it('retains the three supported roles in the checked menu', viewerRoles);
