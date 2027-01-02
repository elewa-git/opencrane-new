/** @file Check that a saved Computer profile can rebuild its settings without a running machine. */
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';

import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';

type InvalidTools = { shell: boolean } | Array<string | {
  tool?: string;
  enabled?: boolean | string;
}>;

const changed = 'toolset.changed';
const profileStream = 'toolset';
const unexpectedKeys = 'unrecognized_keys';
const found = getEventDefinition(changed);
assert.ok(found, 'toolset.changed is not in the registry');
const { dataSchema, stream, example } = found;
const hex = '0123456789abcdef'.repeat(4);
const required = [
  'builtInTools', 'codexVersion', 'imageDigest', 'inventoryDigest', 'profileId', 'publishedBy',
];

/** Start each case with the same valid profile so a refusal tests only the changed fields. */
function rejectedFields(patch: EventPayload): string[]
{
  const initial = dataSchema.safeParse(example);
  assert.equal(initial.success, true);
  const record = { ...example, ...patch };
  const result = dataSchema.safeParse(record);
  if (result.success)
    return [];

  const names = new Set<string>();
  for (const issue of result.error.issues)
  {
    if (issue.code === unexpectedKeys)
    {
      for (const key of issue.keys)
        names.add(key);
    }
    else
      names.add(String(issue.path[0]));
  }
  const sorted = [...names];
  return sorted.sort();
}

function acceptsProfile(patch: EventPayload)
{
  assert.deepEqual(rejectedFields(patch), []);
}

function refusesField(patch: EventPayload, field: string)
{
  assert.deepEqual(rejectedFields(patch), [field]);
}

function usesProfileStream()
{
  assert.equal(stream, profileStream);
}

function parsesWholeEvent()
{
  const record = {
    id: 'evt_1',
    type: changed,
    source: 'opencrane-server',
    time: '2026-10-01T10:00:00.000Z',
    subject: 'toolset-profile_default',
    silo: 'acme',
    data: example,
  };
  const result = parseEventByType(record);
  assert.equal(result.success, true);
}

function requiresCompleteProfile()
{
  const fields = Object.keys(example);
  assert.deepEqual(fields.sort(), required);
}

function refusesMissingField(field: string)
{
  const missing = { [field]: undefined };
  refusesField(missing, field);
}

function refusesEmptyField(field: string)
{
  const empty = { [field]: '' };
  refusesField(empty, field);
}

function acceptsDigest(imageDigest: string)
{
  const patch = { imageDigest };
  acceptsProfile(patch);
}

function refusesDigest(imageDigest: string)
{
  const patch = { imageDigest };
  refusesField(patch, 'imageDigest');
}

function checksImage()
{
  const valid = it.each([`sha256:${hex}`, `sha256:${'ab'.repeat(32)}`]);
  valid('accepts %j', acceptsDigest);
  const invalid = it.each([
    'ghcr.io/elewa-git/computer:latest',
    hex,
    `sha256:${hex.slice(1)}`,
    `sha256:${hex.toUpperCase()}`,
    `sha512:${hex}`,
    `ghcr.io/elewa-git/computer@sha256:${hex}`,
    `sha256:${hex}\n`,
    ` sha256:${hex}`,
    'sha256:',
  ]);
  invalid('rejects %j', refusesDigest);
}

function acceptsInventory()
{
  const patch = { inventoryDigest: 'ab'.repeat(32) };
  acceptsProfile(patch);
}

function refusesInventory(inventoryDigest: string)
{
  const patch = { inventoryDigest };
  refusesField(patch, 'inventoryDigest');
}

function checksInventory()
{
  it('accepts a sha-256 hex digest', acceptsInventory);
  const invalid = it.each(['not-a-digest', hex.toUpperCase(), hex.slice(1), `sha256:${hex}`, '']);
  invalid('rejects %j', refusesInventory);
}

function acceptsVersion(codexVersion: string)
{
  const patch = { codexVersion };
  acceptsProfile(patch);
}

function refusesVersion(codexVersion: string)
{
  const patch = { codexVersion };
  refusesField(patch, 'codexVersion');
}

function checksVersion()
{
  const valid = it.each(['0.46.0', '1.0.0', '10.20.30', '0.47.0-alpha.3']);
  valid('accepts %j', acceptsVersion);
  const invalid = it.each([
    'latest', '0.46', 'v0.46.0', 'rust-v0.46.0', '0.46.0 ', '0.46.0\n', '0.46.0-',
    '0.46.0-a b', '', `1.0.0-${'a'.repeat(64)}`,
  ]);
  invalid('rejects %j', refusesVersion);
}

const shellOn = { tool: 'shell', enabled: true };
const shellOff = { tool: 'shell', enabled: false };
const searchOn = { tool: 'web_search', enabled: true };

function acceptsEveryTool()
{
  const builtInTools = [
    { tool: 'view_image', enabled: true },
    { tool: 'spawn_agent', enabled: false },
    shellOn,
    { tool: 'web_search', enabled: false },
    { tool: 'apply_patch', enabled: true },
  ];
  const patch = { builtInTools };
  acceptsProfile(patch);
}

function acceptsSingleTool()
{
  const patch = { builtInTools: [shellOff] };
  acceptsProfile(patch);
}

function refusesSettings(_why: string, builtInTools: InvalidTools)
{
  const patch = { builtInTools };
  refusesField(patch, 'builtInTools');
}

function checksSettings()
{
  it('accepts each Codex built-in tool, on or off, in any order', acceptsEveryTool);
  it('accepts a profile that states only some of the tools', acceptsSingleTool);
  const invalid = it.each<[why: string, builtInTools: InvalidTools]>([
    ['an empty list', []],
    ['not a list', { shell: true }],
    ['a tool Codex does not have in this list', [{ tool: 'curl', enabled: true }]],
    ['a tool name in the wrong case', [{ tool: 'Shell', enabled: true }]],
    ['the same tool twice, on and off', [shellOn, shellOff]],
    ['the same tool twice, both on', [searchOn, searchOn]],
    ['an enabled flag that is not a boolean', [{ tool: 'shell', enabled: 'yes' }]],
    ['an entry with no enabled flag', [{ tool: 'shell' }]],
    ['an entry with no tool', [{ enabled: true }]],
    ['a bare tool name instead of a setting', ['shell']],
  ]);
  invalid('rejects %s', refusesSettings);
}

function refusesArguments()
{
  const patch = { builtInTools: [{ ...shellOn, args: '--dangerous' }] };
  refusesField(patch, 'args');
}

function refusesOtherFields()
{
  const rawInventory = { inventory: ['git', 'node', 'playwright'] };
  const installation = 'apt-get install curl';
  const command = { command: installation };
  refusesField(rawInventory, 'inventory');
  refusesField(command, 'command');
}

function checksProfile()
{
  it('goes on the profile stream for all Computers using the profile', usesProfileStream);
  it('parses through parseEventByType as a whole event', parsesWholeEvent);
  it('carries the complete profile', requiresCompleteProfile);
  const missing = it.each(required);
  missing('refuses a profile with no %s', refusesMissingField);
  const empty = it.each(['profileId', 'publishedBy']);
  empty('refuses an empty %s', refusesEmptyField);
  describe('imageDigest', checksImage);
  describe('inventoryDigest', checksInventory);
  describe('codexVersion', checksVersion);
  describe('builtInTools', checksSettings);
  it('refuses extra arguments on a built-in tool setting', refusesArguments);
  it('refuses a raw list of programs or a command line', refusesOtherFields);
}

describe(changed, checksProfile);
