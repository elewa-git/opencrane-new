import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { renderGraph, workspaceGraph } from './workspace-graph.mjs';

function showsDeclaredImports() {
  const packages = new Map([
    ['@opencrane/server', {
      folder: 'apps/server',
      dependencies: { '@opencrane/agents-onboarding': '0.1.0', fastify: '5.0.0' },
    }],
    ['@opencrane/agents-onboarding', {
      folder: 'libs/agents/personal/onboarding',
      dependencies: { '@opencrane/events': '0.1.0' },
    }],
    ['@opencrane/events', { folder: 'libs/events/main', dependencies: {} }],
  ]);
  const text = renderGraph(packages);
  expect(text).toContain('server["apps/server"] -.-> serverLibs["agents-onboarding"]');
  expect(text).toContain('../../libs/agents/personal/onboarding/README.md');
  expect(text).toContain('| `agents-onboarding` | `events` |');
  expect(text).toContain('| `events` | None |');
  expect(text).not.toContain('fastify');
}

function checksSavedGraph() {
  const saved = readFileSync('docs/architecture/workspaces.md', 'utf8');
  expect(saved, 'Run npm run docs:workspaces to update the import graph.').toBe(workspaceGraph());
}

test('shows nested packages and direct internal imports only', showsDeclaredImports);
test('keeps the saved graph in step with npm workspaces', checksSavedGraph);
