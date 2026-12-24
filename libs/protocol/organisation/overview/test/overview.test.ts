import { assert, it } from 'vitest';
import { overviewReplySchema } from '../src/overview.ts';

// Check the wire values without depending on the implementation's constants.
const example = {
  owner: 'owner',
  admin: 'admin',
  administrator: 'administrator',
  check: 'check_status',
  send: 'send',
  done: 'done',
  current: 'current',
} as const;

/** Require both menu fields while allowing an empty set of destinations. */
function _checkPage()
{
  const page = {
    rows: [], next: null, sources: [], viewer: null, capabilities: null, allClear: false,
  };
  assert.isTrue(overviewReplySchema.safeParse(page).success);
  assert.isTrue(overviewReplySchema.safeParse({ ...page, next: 'second' }).success);
  assert.isFalse(overviewReplySchema.safeParse({ ...page, next: 4 }).success);
  assert.isFalse(overviewReplySchema.safeParse({ ...page, rows: {} }).success);
  assert.isFalse(overviewReplySchema.safeParse({ ...page, sources: 'unknown' }).success);
  const empty = { rows: [], sources: [], next: null };
  assert.isFalse(overviewReplySchema.safeParse({ ...empty, viewer: { role: example.owner } }).success);
  assert.isFalse(overviewReplySchema.safeParse({ ...empty, capabilities: {} }).success);
  assert.isFalse(overviewReplySchema.safeParse(null).success);
}

it('checks the lists, cursor and menu fields before reading an overview', _checkPage);

/** Keep valid server data independent of the browser's choice of labels. */
function _checkTaskValues()
{
  const task = {
    id: 'task', source: 'providers', sourceId: 'key', revision: 1, eventAt: null,
    href: '/org/providers/key', action: example.check, priority: 'needs_input',
  };
  const source = {
    name: 'providers', status: example.current, checkedAt: '2026-11-08T09:40:00.000Z', checkpoint: 0,
  };
  const page = {
    rows: [task], sources: [source], next: null, allClear: false,
    viewer: { role: example.owner }, capabilities: { providers: { read: true } },
  };
  assert.isTrue(overviewReplySchema.safeParse(page).success);
  const sourceNames = [
    'people', 'providers', 'integrations', 'spending', 'memory', 'publication', 'routines',
  ];
  for (const name of sourceNames)
  {
    const rows = [{ ...task, source: name }];
    const sources = [{ ...source, name }];
    assert.isTrue(overviewReplySchema.safeParse({ ...page, rows, sources }).success);
  }

  for (const priority of ['unknown', 'needs_input', 'failure', 'ready'])
    assert.isTrue(overviewReplySchema.safeParse({ ...page, rows: [{ ...task, priority }] }).success);

  for (const action of ['check_status', 'review_tools', 'view_invitation_links', 'view_evidence'])
    assert.isTrue(overviewReplySchema.safeParse({ ...page, rows: [{ ...task, action }] }).success);

  for (const status of ['current', 'applying', 'unavailable'])
    assert.isTrue(overviewReplySchema.safeParse({ ...page, sources: [{ ...source, status }] }).success);

  const malformed = [
    null, { ...task, priority: 'done' }, { ...task, source: 'constructor' },
    { ...task, action: example.send }, { ...task, href: 1 }, { ...task, id: null },
    { ...task, eventAt: 1 }, { ...task, affectedPeople: 3 },
  ];
  for (const row of malformed)
    assert.isFalse(overviewReplySchema.safeParse({ ...page, rows: [row] }).success);

  const invalid = [
    null, { ...source, name: '__proto__' }, { ...source, status: example.done },
    { ...source, checkedAt: 9 },
  ];
  for (const entry of invalid)
    assert.isFalse(overviewReplySchema.safeParse({ ...page, sources: [entry] }).success);
}

it('accepts supported tasks and rejects unknown task and source values', _checkTaskValues);

/** A malformed permission must not grant a link or hide other valid permissions. */
function _checkMenuInputs()
{
  const page = {
    rows: [], sources: [], next: null,
    viewer: { role: example.admin },
    capabilities: {
      people: { read: 'true' },
      providers: { read: true, manage: true },
      integrations: null,
      changeHistory: { read: false },
      routines: { read: true, readOwn: false },
    },
  };
  const result = overviewReplySchema.parse(page);
  assert.strictEqual(result.viewer?.role, 'admin');
  assert.notStrictEqual(result.capabilities?.people?.read, true);
  assert.isTrue(result.capabilities?.providers?.read);
  assert.notStrictEqual(result.capabilities?.integrations?.read, true);
  assert.isFalse(result.capabilities?.changeHistory?.read);
  assert.isFalse(result.capabilities?.routines?.readOwn);
  const unsupported = { ...page, viewer: { role: example.administrator } };
  const restricted = overviewReplySchema.parse(unsupported);
  assert.isUndefined(restricted.viewer?.role);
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
