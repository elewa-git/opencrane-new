import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

function registryImports()
{
  const graph = workspaceGraph();
  const imports = '`events`, `events-conversations-children`, `events-conversations-membership`';
  const table = expect(graph);
  table.toContain('| `test-events-children` | ' + imports + ' |');
  const rows = graph.split('\n');
  for (const row of rows)
  {
    if (row.startsWith('| [`apps/') || row.startsWith('| [`libs/'))
      expect(row).not.toContain('`test-events-');
  }
}

test('show registry test dependencies while keeping them out of product packages', registryImports);
test('shows nested packages and direct internal imports only', showsDeclaredImports);
test('keeps the saved graph in step with npm workspaces', checksSavedGraph);

function refuseStaleGraph()
{
  const cwd = mkdtempSync(join(tmpdir(), 'workspace-map-'));
  const script = fileURLToPath(new URL('./workspace-graph.mjs', import.meta.url));
  const graph = join(cwd, 'docs/architecture/workspaces.md');
  const config = { cwd, encoding: 'utf8' };
  try
  {
    mkdirSync(join(cwd, 'docs/architecture'), { recursive: true });
    writeFileSync(join(cwd, 'package.json'), '{"workspaces":["apps/*"]}');
    writeFileSync(graph, 'Old workspace map');
    const result = spawnSync(process.execPath, [script, '--check'], config);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('npm run docs:workspaces');
    expect(readFileSync(graph, 'utf8')).toBe('Old workspace map');
    expect(spawnSync(process.execPath, [script], config).status).toBe(0);
    expect(spawnSync(process.execPath, [script, '--check'], config).status).toBe(0);
  }
  finally
  {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test('refuse a stale graph without rewriting the proposed document in CI', refuseStaleGraph);
