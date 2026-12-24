/** @file Pin the evidence a newcomer needs when opening a workspace for the first time. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inspectGuides } from './guides.mjs';

const root = 'libs/agents/shared';
const path = root + '/README.md';
const guide = [
  '# Sharing', '## What this is', 'Create shared assistants.',
  '## Where it fits', '[Agents](../README.md) runs in [Server](../../../apps/server/README.md).',
  '```mermaid', 'flowchart LR', '  web["Web"] -->|asks| server["Server"]', '```',
  '## What it is responsible for', 'Check the group.',
  '## Processes it handles', 'A member chooses a group. Server stores the assistant.',
  '## How to run or test it', '```sh', 'nice -n 10 npx vitest run libs/agents/shared/test', '```',
  '```ts', "import { create } from '@opencrane/agents-shared';", 'create(group);', '```',
  '## Where to read more', '[Rules](README.robot.md)',
].join('\n');

function workspace(content)
{
  return new Map([
    [root + '/package.json', '{"name":"@opencrane/agents-shared"}'],
    [root + '/README.robot.md', '# Operations\n\n## Inputs\nUse a member id.'],
    ['libs/agents/README.md', '[Shared](shared/README.md)'],
    [path, content],
  ]);
}

function validGuide()
{
  assert.deepEqual(inspectGuides(workspace(guide)), []);
}

test('allow linked package guides with a diagram, test command and working example', validGuide);

function missingEvidence()
{
  const changed = guide.replace('nice -n 10 npx vitest run libs/agents/shared/test', 'TODO');
  const tree = workspace(changed.replace('## Where it fits', '## Missing'));
  tree.delete(root + '/README.robot.md');
  tree.set('libs/agents/README.md', 'Documentation');
  const rules = new Set();
  for (const finding of inspectGuides(tree))
    rules.add(finding.rule);
  assert.ok(rules.has('technical-guide'));
  assert.ok(rules.has('domain-map'));
  assert.ok(rules.has('verification'));
  assert.ok(rules.has('neighbours'));
}

test('empty commands and missing guides cannot be hidden by the right headings', missingEvidence);

function checkDiagram()
{
  const extra = guide + '\n```mermaid\nflowchart LR\n```';
  assert.equal(inspectGuides(workspace(extra))[0].rule, 'diagram');
  const sequence = guide.replace('flowchart LR', 'sequenceDiagram');
  assert.equal(inspectGuides(workspace(sequence))[0].rule, 'diagram');
  const plain = guide.replace('-->|asks|', '-->');
  assert.equal(inspectGuides(workspace(plain))[0].rule, 'diagram');
}

test('require one small flowchart and labelled runtime arrows', checkDiagram);

function refuseEmptyEvidence()
{
  let content = guide.replace('nice -n 10 npx vitest run libs/agents/shared/test', 'npm run nonexistent');
  content = content.replace("import { create } from '@opencrane/agents-shared';\ncreate(group);", '// TODO');
  content = content.replace(' runs in [Server](../../../apps/server/README.md)', '');
  const tree = workspace(content);
  tree.set(root + '/README.robot.md', '## TODO');
  const rules = new Set();
  for (const issue of inspectGuides(tree))
    rules.add(issue.rule);
  assert.deepEqual(rules, new Set(['verification', 'technical-guide', 'neighbours', 'example']));
}

test('reject a missing command, a placeholder example, empty technical text and a lone parent link',
  refuseEmptyEvidence);

function checkExampleSyntax()
{
  const example = "import { create } from '@opencrane/agents-shared';\ncreate(group);";
  const invalid = [
    "import { create } from '@opencrane/agents-shared';",
    "import { create } from '@opencrane/agents-shared';\ncreate(group",
    "import { other } from '@opencrane/people';\nother(group);",
  ];
  for (const snippet of invalid)
  {
    const content = guide.replace(example, snippet);
    assert.ok(inspectGuides(workspace(content)).some(issue => issue.rule === 'example'));
  }
  const formatted = guide.replace(example, '  ' + example);
  assert.deepEqual(inspectGuides(workspace(formatted)), []);
}

test('accept indented examples and require a usable reference to the library', checkExampleSyntax);

function checkEveryBox()
{
  const extra = 'server["Server"] -->|reads| a -->|writes| b -->|uses| c -->|uses| d' +
    ' -->|uses| e -->|uses| f -->|uses| g';
  const content = guide.replace('server["Server"]', extra);
  assert.ok(inspectGuides(workspace(content)).some(issue => issue.rule === 'diagram'));
}

test('unlabelled nodes cannot hide an oversized diagram', checkEveryBox);

function acceptFolderMap()
{
  const folder = 'parent["libs/<br/>shared libraries"] --> child["libs/agents<br/>shared assistants"]';
  const content = guide.replace('web["Web"] -->|asks| server["Server"]', folder);
  assert.deepEqual(inspectGuides(workspace(content)), []);
}

test('allow an unlabelled arrow from a folder to its own package', acceptFolderMap);

function verifyInlineCommands()
{
  const current = 'nice -n 10 npx vitest run libs/agents/shared/test';
  const content = guide.replace(current, 'Run `nice -n 10 npm run check` from the repository root.');
  const inline = workspace(content);
  inline.set('package.json', '{"scripts":{"check":"node check.mjs"}}');
  assert.deepEqual(inspectGuides(inline), []);
  const local = workspace(guide.replace(current, 'npm run check -w @opencrane/agents-shared'));
  local.set('package.json', '{"scripts":{"check":"node check.mjs"}}');
  assert.ok(inspectGuides(local).some(issue => issue.rule === 'verification'));
  local.set(root + '/package.json',
    '{"name":"@opencrane/agents-shared","scripts":{"check":"node check.mjs"}}');
  assert.deepEqual(inspectGuides(local), []);
}

test('resolve inline commands and workspace scripts against their own manifests', verifyInlineCommands);

function fixtureWorkspaces()
{
  const manifest = '{"name":"@opencrane/tool-fixture"}';
  const tree = new Map([
    ['tests/fixtures/tool/package.json', manifest],
    ['tests/fixtures/tool/test/example/package.json', '{}'],
    ['libs/tools/main/test/fixtures/tool/package.json', '{}'],
  ]);
  const findings = inspectGuides(tree);
  assert.ok(findings.some(issue => issue.rule === 'diagram'));
  assert.ok(findings.every(issue => issue.path === 'tests/fixtures/tool/README.md'));
}

test('check shared fixture packages while ignoring nested test data', fixtureWorkspaces);
