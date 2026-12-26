/** @file Check that every automated package test reaches its intended CI runner. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { test } from 'node:test';

import ts from 'typescript';

const packageFolder = 'infra/package/';
const liveJourney = packageFolder + 'provider-journey.test.mjs';

/** Read literal Vitest globs without loading its sequencer or starting a worker. */
function rootTests()
{
  const text = readFileSync('vitest.config.ts', 'utf8');
  const file = ts.createSourceFile('vitest.config.ts', text, ts.ScriptTarget.Latest, true);
  const include = [];
  const exclude = [];

  function visit(node)
  {
    if (ts.isPropertyAssignment(node) && ts.isArrayLiteralExpression(node.initializer))
    {
      for (const item of node.initializer.elements)
      {
        if (!ts.isStringLiteral(item))
          continue;
        if (node.name.getText() === 'include')
          include.push(item.text);
        if (node.name.getText() === 'exclude')
          exclude.push(item.text);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return { include, exclude };
}

function matches(path, patterns)
{
  for (const pattern of patterns)
  {
    if (matchesGlob(path, pattern))
      return true;
  }
  return false;
}

/** Only count commands in the checks job that actually execute a test. */
function workflowTests()
{
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  const checks = workflow.split('\n  checks:\n')[1].split('\n  test:\n')[0];
  const patterns = [];
  for (const block of checks.matchAll(/^ {8}run: (.*)\n((?: {10}.*\n)*)/gmu))
  {
    const command = block[1] + ' ' + block[2];
    if (!/\bnode\s+.*?--test\b/su.test(command) && !/\bpython3\s+/u.test(command))
      continue;
    for (const match of command.matchAll(/\binfra\/package\/[\w./*-]+\.test\.(?:[cm]?[jt]s|py)\b/gu))
      patterns.push(match[0]);
  }
  return patterns;
}

function checkSelection()
{
  const { include, exclude } = rootTests();
  const workflow = workflowTests();
  const missing = [];
  for (const name of readdirSync(packageFolder, { recursive: true }))
  {
    if (!/\.test\.(?:[cm]?[jt]s|py)$/u.test(name))
      continue;
    const path = packageFolder + name;
    // The live journey uses an operator's stack and supplier account. CI tests its helpers.
    if (path === liveJourney)
      continue;
    if (!matches(path, workflow) && (!matches(path, include) || matches(path, exclude)))
      missing.push(path);
  }
  assert.deepEqual(missing, [], 'Add the missing package tests to the workflow or root suite.');
}

test('select every automated package test in CI', checkSelection);
