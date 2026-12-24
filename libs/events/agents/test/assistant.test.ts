import { assert, it } from 'vitest';

import {
  assistantCreatedDataSchema,
  assistantSettingsChangedDataSchema,
} from '@opencrane/events-agents';
import { assistantGrantSchema } from '@opencrane/events-agents/grants';

// Use saved values independent of the current production choices.
const assistantExample = {
  Personal: 'personal',
  Shared: 'team',
  Model: 'model',
  Tool: 'mcp_server',
} as const;

/** Assert the original wire keys independently of the names used by callers. */
function checksAssistantKinds()
{
  const expected = { personal: 'personal', team: 'team' };
  assert.deepStrictEqual(assistantCreatedDataSchema.shape.kind.enum, expected);
  const personal = { assistantId: 'one', ownerId: 'member', kind: assistantExample.Personal };
  const created = assistantCreatedDataSchema.parse(personal);
  assert.deepStrictEqual(created, personal);
}

it('keeps both lower-case assistant keys for existing session readers', checksAssistantKinds);

/** Preserve model names that include dots while retaining the stricter tool server ID. */
function distinguishesResources()
{
  const model = { resourceType: assistantExample.Model, resourceId: 'model.2' };
  const server = { resourceType: assistantExample.Tool, resourceId: 'server-2' };
  const invalid = { ...server, resourceId: model.resourceId };
  const checkedModel = assistantGrantSchema.parse(model);
  const checkedServer = assistantGrantSchema.parse(server);
  const rejected = assistantGrantSchema.safeParse(invalid);
  assert.deepStrictEqual(checkedModel, model);
  assert.deepStrictEqual(checkedServer, server);
  assert.isFalse(rejected.success);
}

it('keeps separate rules for model and MCP grants', distinguishesResources);

/** Keep the original field limits and reject extra or malformed creation data. */
function checksCreationLimits()
{
  const name = 'x'.repeat(200);
  const grant = { resourceType: assistantExample.Model, resourceId: 'model.2' };
  const grants = new Array<typeof grant>(32);
  grants.fill(grant);
  const shared = {
    assistantId: 'two', ownerId: 'group', payingGroupId: 'group',
    kind: assistantExample.Shared, name, grants,
  };
  const spaces = { ...shared, name: ' ' + name + ' ' };
  const created = assistantCreatedDataSchema.parse(spaces);
  assert.deepStrictEqual(created, shared);

  const invalid = [
    { ...shared, name: name + 'x' },
    { ...shared, name: 'invalid\0name' },
    { ...shared, grants: [] },
    { ...shared, grants: [...grants, grant] },
    { ...shared, privateData: true },
  ];
  for (const input of invalid)
  {
    const result = assistantCreatedDataSchema.safeParse(input);
    assert.isFalse(result.success);
  }
}

it('preserves the saved name and grant limits for shared assistants', checksCreationLimits);

/** Keep the recorded active flag separate from the list of settings that changed. */
function checksSettings()
{
  type Settings = ReturnType<typeof assistantSettingsChangedDataSchema.parse>;
  const changedFields: Settings['changedFields'] = ['model', 'persona', 'tools', 'active'];
  const change = { assistantId: 'two', changedBy: 'admin', active: false, changedFields };
  const saved = assistantSettingsChangedDataSchema.parse(change);
  assert.deepStrictEqual(saved, change);
  const invalid = [
    { ...change, changedFields: [] },
    { ...change, changedFields: ['owner'] },
    { ...change, payer: 'other' },
  ];
  for (const input of invalid)
  {
    const result = assistantSettingsChangedDataSchema.safeParse(input);
    assert.isFalse(result.success);
  }
}

it('checks which assistant settings a saved change may name', checksSettings);
