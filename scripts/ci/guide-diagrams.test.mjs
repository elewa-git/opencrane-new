/** @file Check README diagrams as Markdown readers see them, without running user content. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkDiagrams } from './guide-diagrams.mjs';

const path = 'libs/agents/personal/onboarding/README.md';
const diagram = '```mermaid\nflowchart TD\n A{Done?} -->|Yes| B["Web<br/>Go home"]\n```';
const invalid = '```mermaid\nflowchart TD\n broken[\n```';

async function diagramsAcrossSections()
{
  const guide = [
    diagram,
    '## Business logic',
    '~~~mermaid',
    'stateDiagram-v2',
    '  Draft --> Approved : Approve',
    '~~~~',
    '### Confirmation',
    '> ```mermaid',
    '> sequenceDiagram',
    '>   Web->>Server: Save answer',
    '> ```',
    '```mermaid',
    'pie',
    '  "Members" : 3',
    '```',
  ].join('\r\n');
  const tree = new Map([[path, guide], ['README.md', 'No diagram needed.']]);
  const previous = globalThis.window;
  assert.deepEqual(await checkDiagrams(tree), []);
  assert.equal(globalThis.window, previous);
}

test('allow several kinds of Mermaid diagram anywhere in a guide', diagramsAcrossSections);

async function reportEachDiagram()
{
  const tree = new Map([
    ['README.md', invalid],
    [path, [diagram, invalid, '~~~mermaid', 'not a diagram', '~~~'].join('\n')],
  ]);
  const failures = await checkDiagrams(tree);
  assert.equal(failures.length, 3);
  const expected = [['README.md', 1], [path, 5], [path, 9]];
  for (const [index, issue] of failures.entries())
  {
    assert.deepEqual([issue.path, issue.line], expected[index]);
    assert.equal(issue.rule, 'diagram');
    assert.ok(issue.message.trim());
  }
}

test('identify every broken diagram by file and opening fence line', reportEachDiagram);

async function skipNonDiagrams()
{
  const sample = [
    '````md', invalid, '````',
    '<!--', invalid, '-->',
    '    ```mermaid', '    invalid', '    ```',
    '```mermaid-example', 'a sample', '```',
  ].join('\n');
  const tree = new Map([
    [path, sample], ['folder/README.robot.md', invalid], ['src/example.ts', invalid],
    ['docs/NOT-README.md', invalid],
  ]);
  assert.deepEqual(await checkDiagrams(tree), []);
}

test('ignore hidden content, fenced examples and files outside human READMEs', skipNonDiagrams);

async function missingFence()
{
  const tree = new Map([
    ['README.md', '```mermaid\n```'],
    [path, '~~~mermaid\nflowchart TD\n A --> B\n'],
    ['apps/server/README.md', '````mermaid\nflowchart TD\n A --> B'],
  ]);
  const failures = await checkDiagrams(tree);
  assert.equal(failures.length, 3);
  assert.match(failures[0].message, /empty/i);
  assert.match(failures[1].message, /clos/i);
  assert.match(failures[2].message, /clos/i);
}

test('report empty and unclosed fences even if the diagram itself parses', missingFence);

async function inertText()
{
  const lines = [
    '```mermaid', 'flowchart TD', ' A[Example] --> B[Link]',
    ' click B "https://example.invalid"', '```',
    '```js', 'throw new Error("never run guide snippets");', '```',
  ];
  const tree = new Map([['README.md', lines.join('\n')]]);
  assert.deepEqual(await checkDiagrams(tree), []);
}

test('parse a diagram with a link without rendering or following it', inertText);
