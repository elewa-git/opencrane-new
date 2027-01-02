/** @file Check that the packaged services can start with just the modules in the image. */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, posix } from 'node:path';
import ts from 'typescript';

/** Ignore types that disappear before Node loads the module. */
function runtimeImports(source)
{
  const options = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext,
    verbatimModuleSyntax: true };
  const compiled = ts.transpileModule(source, { compilerOptions: options });
  const imports = ts.preProcessFile(compiled.outputText, true, true);
  return imports.importedFiles;
}

/** Reject test modules even when they are outside the normal startup paths. */
function checkRuntimeSources(sources)
{
  for (const [file, source] of Object.entries(sources)) {
    // Check every shipped TypeScript module, even outside the entry-point import trees.
    if (!file.endsWith('.ts')) {
      continue;
    }
    assert.doesNotMatch(file, /(^|\/)tests?\//u);
    for (const imported of runtimeImports(source)) {
      if (!imported.fileName.startsWith('.')) {
        continue;
      }
      const target = posix.join(dirname(file), imported.fileName);
      assert.doesNotMatch(target, /(^|\/)tests?\//u);
    }
  }
}

/** Follow emitted imports so the bootstrap image needs only the files it loads at runtime. */
function checkImports(sources)
{
  checkRuntimeSources(sources);
  const pending = [
    'apps/admin-api/src/main.ts', 'apps/approver/src/personal-main.ts',
    'infra/package/bootstrap.ts', 'infra/dev-stack/owner-bootstrap.ts',
    'infra/dev-stack/secondary-models.ts', 'infra/package/scheduled-backup-run.ts',
    'infra/package/pilot-restore-run.ts'];
  const visited = new Set();
  while (pending.length > 0) {
    const file = pending.pop();
    if (visited.has(file)) {
      continue;
    }
    assert.doesNotMatch(file, /(^|\/)tests?\//u);
    visited.add(file);
    const source = sources[file];
    assert.equal(typeof source, 'string');
    assert.equal(source, readFileSync(file, 'utf8'));
    for (const imported of runtimeImports(source)) {
      if (imported.fileName.startsWith('.')) {
        pending.push(posix.join(dirname(file), imported.fileName));
      }
    }
  }
  console.log(`PASS ${visited.size} packaged runtime modules match source and resolve relative imports`);
}

try {
  checkImports(JSON.parse(readFileSync(0, 'utf8')));
} catch {
  // Withhold source contents, fixture values and host paths from failure output.
  console.error('FAIL packaged runtime imports');
  process.exitCode = 1;
}
