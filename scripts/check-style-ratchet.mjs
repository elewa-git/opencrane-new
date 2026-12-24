/** @file Compare unchecked types, schemas and domain values with the code in Git. */
import ts from 'typescript';

import { inspectInferred } from './audit-inferred-types.mjs';
import { inspectStyle } from './check-typescript-style.mjs';
import { qualityBase } from './ci/baseline.mjs';
import { declarationName, recordDeclarations, transferredDeclarations } from './ci/declaration-moves.mjs';
import { priorTree, regressions, workingTree } from './ci/quality-files.mjs';
import { requireWebCoverage, styleProgram } from './style-sources.mjs';
import { inspectTemplate } from './template-decisions.mjs';
import { sameImplementation } from './whole-stream-moves.mjs';

const roots = [
  'apps', 'libs', 'tests', 'infra', 'tools', 'scripts',
  'tsconfig.base.json', 'tsconfig.lint.json', 'package.json', 'spikes', 'vitest.config.ts',
];
const typescript = /\.(?:[cm]?ts|tsx)$/u;
// Web has its own compiler projects. Separate experiments and upstream code have separate installs.
const syntaxOnly = /^(?:apps\/web|spikes|infra\/clamav\/upstream)\//u;

/** Include templates, package exports and project settings used to resolve local types. */
function selected(file)
{
  if (file.startsWith('spikes/'))
    return typescript.test(file);
  return /\.(?:[cm]?ts|tsx|html|json|[cm]?js)$/u.test(file);
}

/** Keep findings with their enclosing declarations when blank lines or comments move. */
function owner(node)
{
  const names = [];
  for (let current = node; current; current = current.parent)
  {
    if (current.name && ts.isIdentifier(current.name))
      names.push(current.name.text);
  }
  return names.join('.');
}

/** Retain source details only in memory. CI logs show paths and line numbers, never values. */
function inspect(path, source, checker, web, findings)
{
  /** Identify each occurrence independently, including duplicate literals in one operation. */
  function finding(node, rule, label, subject)
  {
    const location = source.getLineAndCharacterOfPosition(node.getStart(source));
    const detail = [owner(node), subject];
    const line = location.line + 1;
    const declaration = declarationName(node);
    findings.push({ rule: rule + ' ' + label, path, line, detail, declaration });
  }

  /** A word used as a domain value is distinct from a TypeScript keyword. */
  function syntax(node, rule, label)
  {
    if (rule === 'template')
    {
      if (web)
      {
        const position = source.getLineAndCharacterOfPosition(node.getStart(source));
        inspectTemplate(path, node.text, position.line + 1, findings);
      }
      return;
    }
    const value = rule === 'literal' ? node.text : '';
    finding(node, rule, label, value);
  }

  /** Keep the reason for an inferred finding with the affected name. */
  function inference(node, category, name, problem)
  {
    finding(node, 'inferred', problem, [category, name]);
  }

  inspectStyle(source, checker, true, syntax);
  if (!syntaxOnly.test(path) && !source.isDeclarationFile)
    inspectInferred(source, checker, inference);
}

/** Include the installation, operator scripts and test fixtures in the same review as the apps. */
function scan(files)
{
  const findings = [];
  const declarations = new Map();
  const backend = [];
  const syntax = [];
  for (const path of files.keys())
  {
    if (path.startsWith('apps/web/src/') && path.endsWith('.html'))
      inspectTemplate(path, files.get(path), 1, findings);
    if (!typescript.test(path))
      continue;
    if (syntaxOnly.test(path))
      syntax.push(path);
    else
      backend.push(path);
  }
  for (const names of [backend, syntax])
  {
    if (!names.length)
      continue;
    const program = styleProgram(files, names, names === syntax);
    const checker = program.getTypeChecker();
    for (const name of names)
    {
      const source = program.getSourceFile(name);
      if (!source)
        throw new Error('Missing TypeScript source ' + name);
      recordDeclarations(source, name, declarations);
      inspect(name, source, checker, name.startsWith('apps/web/'), findings);
    }
  }
  return { findings, declarations, files: backend.length + syntax.length };
}

/** An unchanged file can move once. An existing path cannot give its findings to a copy. */
function movedSources(saved, proposed)
{
  const removed = new Map();
  for (const [path, content] of saved)
  {
    if (typescript.test(path) && !proposed.has(path))
      removed.set(path, content);
  }
  const moved = new Map();
  for (const [path, content] of proposed)
  {
    if (!typescript.test(path) || saved.has(path))
      continue;
    for (const [original, before] of removed)
    {
      if (!sameImplementation(before, content))
        continue;
      moved.set(original, path);
      removed.delete(original);
      break;
    }
  }
  return moved;
}

/** Skip the second compiler pass if the source tree and configuration are identical. */
function unchanged(before, after)
{
  if (before.size !== after.size)
    return false;
  for (const [path, content] of before)
  {
    if (after.get(path) !== content)
      return false;
  }
  return true;
}

/** Compare against the committed source itself. A local exceptions file cannot approve a change. */
function compare(current, proposed)
{
  const saved = priorTree(qualityBase(), selected, roots);
  if (unchanged(saved, proposed))
    return [];
  const prior = scan(saved);
  const moves = movedSources(saved, proposed);
  const declarations = transferredDeclarations(prior.declarations, current.declarations);
  for (const finding of prior.findings)
  {
    const target = declarations.get(finding.path)?.get(finding.declaration);
    finding.path = moves.get(finding.path) ?? target ?? finding.path;
  }
  return regressions(prior.findings, current.findings);
}

/** Report all outstanding counts and fail on new findings or the entire inventory in strict mode. */
function main()
{
  const proposed = workingTree(selected, roots);
  requireWebCoverage(proposed);
  const current = scan(proposed);
  const strict = process.argv.includes('--strict');
  const blocked = strict ? current.findings : compare(current, proposed);
  const totals = new Map();
  for (const finding of current.findings)
    totals.set(finding.rule, (totals.get(finding.rule) ?? 0) + 1);
  console.log('Checked ' + current.files + ' TypeScript files. Outstanding style findings',
    Object.fromEntries(totals));
  for (const finding of blocked)
    console.error(finding.path + ':' + finding.line + ' ' + finding.rule);
  if (blocked.length)
    process.exitCode = 1;
}

main();
