/** @file Keep the compiler and size rules active when code changes package or folder. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ESLint } from 'eslint';

const eslint = new ESLint();
const errorSeverity = 2;
const eventSources = [
  'libs/events/fields/src/ids.ts',
  'libs/events/fields/src/fields.ts',
  'libs/events/tools/catalogue/src/discovery.ts',
];
const otherSources = [
  'apps/web/state/people/members.store.ts',
  'apps/admin-api/src/permission-setter/listener.ts',
  'apps/agent-gateway/src/main.ts',
  'apps/agent-gateway/src/relay-listener.ts',
  'apps/approver/src/main.ts',
  'apps/budget/src/main.ts',
  'tests/fixtures/demo-mcp/src/main.ts',
];

async function eventContracts()
{
  for (const path of eventSources)
  {
    const { rules } = await eslint.calculateConfigForFile(path);
    assert.equal(rules['@typescript-eslint/no-unnecessary-condition']?.[0], errorSeverity, path);
  }
}

test('keep strict type checking when Events moves a contract into a nested package', eventContracts);

async function productLimits()
{
  const limits = new Map([
    ['max-params', 5],
    ['max-depth', 4],
    ['complexity', 15],
    ['max-lines', 500],
    ['max-lines-per-function', 80],
  ]);
  for (const path of [...eventSources, ...otherSources])
  {
    const { rules } = await eslint.calculateConfigForFile(path);
    for (const [rule, limit] of limits)
    {
      const [severity, setting] = rules[rule];
      assert.equal(severity, errorSeverity, path + ' ' + rule);
      assert.equal(setting.max ?? setting, limit, path + ' ' + rule);
    }
    for (const rule of ['no-unsafe-argument', 'no-unsafe-return', 'no-explicit-any'])
      assert.equal(rules['@typescript-eslint/' + rule]?.[0], errorSeverity, path + ' ' + rule);
  }
}

test('keep size and unsafe type rules on source, Web stores and shared fixtures', productLimits);
