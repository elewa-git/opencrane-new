/** Match each production import to the workspace containing it. */
function sourceRoot(file) {
  const end = file.indexOf('/src/');
  if (end > 0 && file.startsWith('libs/')) {
    return file.slice(0, end) + '/src';
  }
}

/** Keep the resolved type imports and re-exports found by dependency-cruiser. */
function packageImports(modules) {
  const graph = new Map();
  for (const file of modules) {
    const from = sourceRoot(file.source);
    if (!from) {
      continue;
    }
    const imports = graph.get(from) ?? new Set();
    for (const dependency of file.dependencies) {
      const to = sourceRoot(dependency.resolved);
      if (to && from !== to) {
        imports.add(to);
      }
    }
    graph.set(from, imports);
  }
  return graph;
}

/** Match dependency-cruiser's folder cycle records, which combine the import kinds. */
function cycleStep(name) {
  return { name, dependencyTypes: [] };
}

/** Report a return to an earlier workspace on the same import path. */
function checkCycles(graph, violations) {
  const visited = new Set();
  /** A workspace on another branch can be shared without forming a cycle. */
  function visit(from, path) {
    if (visited.has(from)) {
      return;
    }
    visited.add(from);
    const steps = [...path, from];
    for (const to of graph.get(from) ?? []) {
      const start = steps.indexOf(to);
      if (start === -1) {
        visit(to, steps);
        continue;
      }
      /** Avoid duplicating the built-in folder violation for the same edge. */
      function alreadyListed(entry) {
        return entry.rule.name === 'no-library-cycles' && entry.from === from && entry.to === to;
      }
      if (!violations.some(alreadyListed)) {
        const rule = { name: 'no-library-cycles', severity: 'error' };
        const roots = steps.slice(start);
        const cycle = roots.map(cycleStep);
        violations.push({ type: 'cycle', from, to, rule, cycle });
      }
    }
  }
  for (const from of graph.keys()) {
    visit(from, []);
  }
}

/**
 * The built-in folder rule sees the folder of an imported file. A public subpath
 * can point deeper than src, so also check both ends at the workspace root.
 */
export default function report({ modules, summary }) {
  const violations = [...summary.violations];
  checkCycles(packageImports(modules), violations);
  return { output: JSON.stringify(violations), exitCode: 0 };
}
