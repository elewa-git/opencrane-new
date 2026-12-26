/** @file Show the application and library dependencies declared in each npm workspace. */
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const graphPath = 'docs/architecture/workspaces.md';
const introduction = `# Current workspace dependencies

Start with an application to see which packages it loads. Follow the links to
each package for its callers, tests and the work it owns. Each row lists direct
OpenCrane dependencies from the workspace manifest. Rows for registry tests include
their development dependencies. An import runs in the caller’s
process. The [runtime diagram](../../ARCHITECTURE.md) shows network connections.

## Application imports`;

const packagesHeading = `## Packages

Names below use the \`@opencrane/\` scope. See the [allowed import order](dependencies.md#allowed-library-imports)
for the rules that apply when adding a dependency.

| Workspace | Import name | Direct dependencies |
| --- | --- | --- |`;

/** Use the same folder patterns as npm, including packages below a subdomain. */
function manifestPath(pattern) {
  return pattern + '/package.json';
}

/** Include the development dependencies that a test suite uses to exercise the registry. */
export function workspaceGraph() {
  const root = JSON.parse(readFileSync('package.json', 'utf8'));
  const patterns = root.workspaces.map(manifestPath);
  const paths = globSync(patterns);
  paths.sort();
  const packages = new Map();
  for (const path of paths) {
    const { name, dependencies = {}, devDependencies } = JSON.parse(readFileSync(path, 'utf8'));
    const folder = dirname(path).replaceAll(sep, '/');
    if (folder.startsWith('tests/events/'))
      Object.assign(dependencies, devDependencies);
    packages.set(name, { folder, dependencies });
  }
  return renderGraph(packages);
}

/** Fit three dependency names on each line of a diagram node. */
function applicationEdge(folder, names) {
  const app = folder.slice('apps/'.length);
  const lines = [];
  for (let index = 0; index < names.length; index += 3) {
    const group = names.slice(index, index + 3);
    lines.push(group.join(', '));
  }
  return `  ${app}["${folder}"] -.-> ${app}Libs["${lines.join('<br/>')}"]`;
}

/** Use the same direct dependencies for the diagram and the linked table. */
export function renderGraph(packages) {
  const diagram = [introduction, '', '```mermaid', 'flowchart LR'];
  const rows = [packagesHeading];
  for (const [name, { folder, dependencies }] of packages) {
    const internal = [];
    const labels = [];
    const names = Object.keys(dependencies);
    names.sort();
    for (const dependency of names) {
      if (!packages.has(dependency)) continue;
      const label = dependency.replace('@opencrane/', '');
      internal.push(label);
      labels.push('`' + label + '`');
    }
    if (folder.startsWith('apps/') && internal.length) {
      diagram.push(applicationEdge(folder, internal));
    }
    const link = `[\`${folder}\`](../../${folder}/README.md)`;
    const label = name.replace('@opencrane/', '');
    const imports = labels.join(', ') || 'None';
    rows.push(`| ${link} | \`${label}\` | ${imports} |`);
  }
  return [...diagram, '```', '', ...rows, ''].join('\n');
}

/** Fail CI without rewriting a stale graph. Only the update command writes the document. */
function main()
{
  const expected = workspaceGraph();
  if (process.argv.includes('--check'))
  {
    if (readFileSync(graphPath, 'utf8') !== expected)
    {
      console.error('The workspace graph changed. Run npm run docs:workspaces and review the diff.');
      process.exitCode = 1;
    }
    return;
  }
  writeFileSync(graphPath, expected);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main();
