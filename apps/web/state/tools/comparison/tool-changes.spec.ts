import { toolPolicySchema } from '@opencrane/protocol/integrations';
import type {
  ToolReviewDefinition, ToolReviewField,
} from '@opencrane/protocol-tools-definitions/types';
import { describe, expect, it } from 'vitest';
import { compareToolCatalogues, initialToolMode } from './tool-changes';
import { TOOL_MODE_OPTIONS } from '../policy/tool-policy-choices';

const checkedAt = '2026-10-15T09:00:00.000Z';
const expiresAt = '2026-10-15T09:05:00.000Z';

type SchemaObject = NonNullable<ToolReviewDefinition['outputSchema']>;
interface SavedTool
{
  name: string;
  revision: string;
  reviewed: boolean;
  definition?: string;
}

function digest(value: string): string {
  let number = 0;
  for (const character of value) number = (number * 31 + character.charCodeAt(0)) >>> 0;
  return number.toString(16).padStart(64, '0');
}

function tool(
  name: string, description: string, inputSchema: SchemaObject, outputSchema?: SchemaObject,
): SavedTool {
  const definition = JSON.stringify({ name, description, inputSchema, outputSchema });
  return { name, revision: digest(definition), reviewed: false, definition };
}

function catalogue(tools: SavedTool[]) {
  return { serverId: 'fixture-server', toolCount: tools.length,
    schemaDigest: digest(JSON.stringify(tools.map(({ name, revision }) => ({ name, revision })))),
    checkedAt, expiresAt, tools };
}

function policy(before: SavedTool[] | null, after: SavedTool[] | null) {
  const previousCatalogue = before === null ? null : catalogue(before);
  const currentCatalogue = after === null ? null : catalogue(after);
  return toolPolicySchema.parse({ connectionId: 'fixture-connection', accountMode: 'none',
    published: false, driftHeld: true, sequence: 2, previousCatalogue,
    catalogue: currentCatalogue, checkedAt, expiresAt,
    tools: after?.map(({ name, revision }) => ({ name, revision, reviewed: false,
      readOnly: false, mode: 'block', suggestion: 'ask' })) ?? [] });
}

/** A broken field cannot be approved as if its saved definition were complete. */
function _refuseBrokenProperties(): void
{
  const original = tool('lookup', 'Before', { type: 'object' });
  const invalid = [
    { type: 'object', properties: [] },
    { type: 'object', properties: { name: 'string' } },
    { type: 'object', properties: { name: null } },
  ];
  for (const input of invalid)
  {
    const next = tool('lookup', 'After', input);
    const result = compareToolCatalogues(policy([original], [next]));
    expect(result?.reviewable).toBe(false);
    expect(result?.rows[0]?.fullAfter).toBeNull();
  }
}

/** JSON Schema allows a field to accept or reject all values with a boolean. */
function _showBooleanFields(): void
{
  const before = tool('lookup', 'Search', { type: 'object', properties: { token: false } });
  const field = { type: 'array', items: { type: 'string' } };
  const after = tool('lookup', 'Search', { type: 'object', properties: { token: true, ids: field } });
  const result = compareToolCatalogues(policy([before], [after]));
  expect(result?.reviewable).toBe(true);
  expect(result?.rows[0]?.before).toContain('token: false');
  expect(result?.rows[0]?.after).toContain('token: true');
  expect(result?.rows[0]?.fullAfter).toContain('"items"');
}

it('withholds review for an invalid properties object or field', _refuseBrokenProperties);
it('keeps boolean and nested field schemas in the comparison', _showBooleanFields);

/** A different property order does not change the contract of a saved tool. */
function _compareReorderedFields(): void
{
  const original = { type: 'string', maxLength: 40, enum: ['new', 'old'] };
  const reordered = { enum: ['new', 'old'], maxLength: 40, type: 'string' };
  const before = { type: 'object', properties: { category: original, active: true } };
  const after = { type: 'object', properties: { active: true, category: reordered } };
  const previous = tool('list', 'Before', before, before);
  const current = tool('list', 'After', after, after);
  const comparison = compareToolCatalogues(policy([previous], [current]));
  const row = comparison?.rows[0];
  expect(row?.kind).toBe('Details changed');
  expect(row?.fields).toEqual(['Description changed']);
  expect(row?.after).not.toContain('Input category');
  expect(row?.after).not.toContain('Output schema');
}

/** Array order, a false schema and an absent field remain distinguishable. */
function _compareChangedFields(): void
{
  const oldFields = { category: { enum: ['new', 'old'] }, hidden: false };
  const newFields = { category: { enum: ['old', 'new'] }, enabled: false };
  const previous = tool('list', 'Items', { properties: oldFields });
  const current = tool('list', 'Items', { properties: newFields });
  const comparison = compareToolCatalogues(policy([previous], [current]));
  expect(comparison?.rows[0]?.fields).toEqual([
    'Input fields added: enabled',
    'Input fields removed: hidden',
    'Input fields changed: category',
  ]);
}

it('ignores property order when comparing saved inputs and outputs', _compareReorderedFields);
it('compares arrays in order and distinguishes missing and false fields', _compareChangedFields);

describe('changed tool comparison', () => {
  const input = { type: 'object', properties: { account: { type: 'string' } } };

  it('classifies unchanged, schema, details, added and removed tools', () => {
    const before = [tool('same', 'Same', input), tool('schema', 'Before', input),
      tool('details', 'Before', input), tool('removed', 'Gone', input)];
    const changedInput = { type: 'object', properties: { amount: { type: 'number' } } };
    const after = [before[0]!, tool('schema', 'Before', changedInput),
      tool('details', 'After', input), tool('added', 'New', input)];
    const result = compareToolCatalogues(policy(before, after));
    expect(result?.rows.map((row) => row.kind)).toEqual([
      'Unchanged', 'Schema changed', 'Details changed', 'Removed', 'Added',
    ]);
    expect(result?.counts).toEqual({ added: 1, removed: 1, changed: 2 });
    expect(result?.rows[1]?.fields).toContain('Input fields removed: account');
    expect(result?.rows[1]?.fields).toContain('Input fields added: amount');
    expect(result?.rows[2]?.before).toContain('Before');
    expect(result?.rows[2]?.after).toContain('After');
  });

  it('reports output changes and limits a long field list', () => {
    const oldTool = tool('many', 'Same', input, { type: 'object' });
    const properties: Record<string, ToolReviewField> = {};
    for (let index = 0; index < 12; index++)
      properties[`field${index}`] = { type: 'string' };
    const newTool = tool('many', 'Same', { type: 'object', properties },
      { type: 'object', properties: { result: { type: 'string' } } });
    const result = compareToolCatalogues(policy([oldTool], [newTool]));
    expect(result?.rows[0]?.kind).toBe('Schema changed');
    expect(result?.rows[0]?.fields.join(' ')).toContain('and 3 more');
    expect(result?.rows[0]?.fields.join(' ')).toContain('Output schema changed');
  });

  it('shows old and new field limits and marks an added field', () => {
    const oldInput = { type: 'object', properties: {
      note: { type: 'string', maxLength: 500 },
    } };
    const newInput = { type: 'object', properties: {
      note: { type: 'string', maxLength: 2000 },
      internal: { type: 'boolean' },
    } };
    const result = compareToolCatalogues(policy(
      [tool('update_note', 'Updates a draft order note', oldInput)],
      [tool('update_note', 'Updates a draft order note', newInput)],
    ));
    const changed = result?.rows[0];
    expect(changed?.kind).toBe('Schema changed');
    expect(changed?.before).toContain('maxLength: 500');
    expect(changed?.after).toContain('maxLength: 2000');
    expect(changed?.after).toContain('internal: boolean');
    expect(changed?.fields).toContain('Input fields added: internal');
  });

  it('shows both titles when only a title changes', () => {
    const oldTool = tool('lookup', 'Looks up an order', input);
    const newTool = tool('lookup', 'Looks up an order', input);
    oldTool.definition = JSON.stringify({ name: 'lookup', title: 'Find order',
      description: 'Looks up an order', inputSchema: input });
    newTool.definition = JSON.stringify({ name: 'lookup', title: 'Search orders',
      description: 'Looks up an order', inputSchema: input });
    newTool.revision = digest(newTool.definition);
    const result = compareToolCatalogues(policy([oldTool], [newTool]));
    expect(result?.rows[0]?.kind).toBe('Details changed');
    expect(result?.rows[0]?.before).toContain('Find order');
    expect(result?.rows[0]?.after).toContain('Search orders');
    expect(result?.rows[0]?.fields).toContain('Title changed');
  });

  it('withholds counts when either snapshot is absent or digests match', () => {
    const saved = tool('same', 'Same', input);
    expect(compareToolCatalogues(policy(null, [saved]))).toBeNull();
    expect(compareToolCatalogues(policy([saved], null))).toBeNull();
    expect(compareToolCatalogues(policy([saved], [saved]))).toBeNull();
  });

  it('shows a safe placeholder for a missing or invalid definition', () => {
    const before = tool('missing', 'Before', input);
    const after = tool('missing', 'After', input);
    delete before.definition;
    after.definition = '{invalid';
    const result = compareToolCatalogues(policy([before], [after]));
    expect(result?.rows[0]?.before).toBe('Details not saved');
    expect(result?.rows[0]?.after).toBe('Details not saved');
  });

  it('limits untrusted descriptions without changing the tool name', () => {
    const name = 'x'.repeat(2000);
    const before = tool(name, 'Before', input);
    const after = tool(name, '<img src=x onerror=alert(1)>'.repeat(100), input);
    const result = compareToolCatalogues(policy([before], [after]));
    expect(result?.rows[0]?.name).toHaveLength(2000);
    expect(result?.rows[0]?.kind).toBe('Details changed');
    expect(result?.rows[0]?.after).toHaveLength(300);
  });
});

/** Use the same labels in the policy editor and the before and after comparison. */
function _savedAccessLabels(): void
{
  const original = tool('lookup', 'Before', { type: 'object' });
  const updated = tool('lookup', 'After', { type: 'object' });
  const saved = policy([original], [updated]);
  const lookup = saved.tools[0];
  if (!lookup)
    throw new Error('No saved lookup tool');

  const expected = [
    { value: 'allow', label: 'Allow automatically' },
    { value: 'ask', label: 'Ask' },
    { value: 'block', label: 'Block' },
  ];
  expect(TOOL_MODE_OPTIONS).toEqual(expected);

  lookup.reviewed = true;
  for (const option of TOOL_MODE_OPTIONS)
  {
    lookup.mode = option.value;
    const comparison = compareToolCatalogues(saved);
    expect(comparison?.rows[0]?.access).toBe(option.label);
    expect(initialToolMode(saved, lookup.name)).toBe(option.label);
  }

  expect(initialToolMode(saved, 'absent')).toBe('Block');
  expect(initialToolMode(undefined, lookup.name)).toBe('Block');
}

/** A saved permission must still be shown as paused until review completes. */
function _pausedAccessLabels(): void
{
  const original = tool('lookup', 'Before', { type: 'object' });
  const updated = tool('lookup', 'After', { type: 'object' });
  const saved = policy([original], [updated]);
  const lookup = saved.tools[0];
  if (!lookup)
    throw new Error('No saved lookup tool');

  lookup.mode = 'allow';
  const allow = compareToolCatalogues(saved);
  expect(allow?.rows[0]?.access).toBe('Allow (saved choice; paused)');
  lookup.mode = 'ask';
  const ask = compareToolCatalogues(saved);
  expect(ask?.rows[0]?.access).toBe('Ask (saved choice; paused)');
  lookup.mode = 'block';
  const block = compareToolCatalogues(saved);
  expect(block?.rows[0]?.access).toBe('Block until reviewed');
}

it('keeps the saved rule consistent in the editor and review', _savedAccessLabels);
it('explains the paused rule until the changed tool is reviewed', _pausedAccessLabels);
