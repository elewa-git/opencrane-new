/** @file Count whole-stream reads and reject changes that cannot be traced to the base revision. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { sameImplementation } from './ci/module-moves.mjs';
import {
  sameMovedModule, sameAfterListMove,
  budgetMigrationFile, ceilingMigration, movedCompanyChoice, movedCatalogueRead, movedImageCheck,
} from './whole-stream-moves.mjs';
import { movedDeparture } from './whole-stream-departure.mjs';
import {
  committedModelBuilder, consumesCommittedMove, sameRebuildMove,
} from './whole-stream-history.mjs';
import { movedToolAccess } from './catalogue-grant-move.mjs';
import { permissionReads } from './permission-moves.mjs';
import { movedCommandSchema, sameAssistantReads } from './whole-stream-contracts.mjs';
import { baseCommit, readAtBase, mustNotRise } from './ci/baseline.mjs';

const baselinePath = 'scripts/whole-stream-reads.json';
const rebuildFiles = [
  ['libs/projections/src/runner.ts', 'libs/projections/main/src/runner.ts'],
  ['apps/ops/src/replay.ts'],
  ['libs/authz/src/rebuild.ts', 'libs/authz/main/src/rebuild.ts'],
];

/** Find the workspace above src, even while a library is gaining nested packages. */
function libraryRoot(file) {
  if (!file.startsWith('libs/')) return;
  const parts = file.split('/');
  const source = parts.indexOf('src', 2);
  if (source < 2) return;
  const parents = parts.slice(2, source);
  if (parents.includes('test') || parents.includes('tests') || parents.includes('node_modules')) {
    return;
  }
  return parts.slice(0, source).join('/');
}

/** Include future apps automatically and leave test fixtures outside the count. */
function isProductFile(file) {
  if (!file.endsWith('.ts') || /\.(test|spec)\.ts$/.test(file)) {
    return false;
  }
  const parts = file.split('/');
  if (file.startsWith('apps/web/state/')) return true;
  return (parts[0] === 'apps' && parts[2] === 'src') || libraryRoot(file) !== undefined;
}

/** Identify a literal starting position of one. */
function isOne(node) {
  return node !== undefined && ts.isNumericLiteral(node) && node.text === '1';
}

/** Count stream reads from the start, including the default position. */
function isWholeStreamRead(node) {
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'readStream') {
    return false;
  }
  const second = node.arguments[1];
  if (node.arguments.length === 1 || isOne(second)) {
    return true;
  }
  return second !== undefined && ts.isIdentifier(second) && second.text === 'undefined';
}

/** Recognise the shared reader at its definition as well as its call sites. */
function isReaderDeclaration(declaration) {
  if (!ts.isFunctionDeclaration(declaration)) return false;
  if (declaration.name?.text === 'history') return true;
  // Follow the reader even if its defining export changes name.
  const source = declaration.getSourceFile();
  return source.fileName.endsWith('/event-history.ts') && containsStreamRead(declaration);
}

/** Find the underlying read even inside a collection loop. */
function containsStreamRead(node) {
  if (ts.isCallExpression(node) && isWholeStreamRead(node)) return true;
  return ts.forEachChild(node, containsStreamRead);
}

/** Keep direct aliases visible even when the package is unavailable. */
function importsHistory(declaration) {
  if (!ts.isImportSpecifier(declaration)) return false;
  return (declaration.propertyName ?? declaration.name).text === 'history';
}

/** Resolve local aliases, namespace imports and re-exports without looping. */
function refersToHistory(expression, checker, visited = new Set()) {
  if (ts.isIdentifier(expression) && expression.text === 'history') return true;
  if (!ts.isIdentifier(expression) && !ts.isPropertyAccessExpression(expression)) return false;
  const reference = checker.getSymbolAtLocation(expression);
  if (!reference || visited.has(reference)) return false;
  visited.add(reference);
  if (reference.declarations?.some(importsHistory)) return true;
  const target = reference.flags & ts.SymbolFlags.Alias
    ? checker.getAliasedSymbol(reference)
    : reference;
  for (const declaration of target.declarations ?? []) {
    if (isReaderDeclaration(declaration)) return true;
    if (ts.isVariableDeclaration(declaration) && declaration.initializer &&
      refersToHistory(declaration.initializer, checker, visited)) return true;
  }
  return false;
}

/** Check each supported way of reading a complete stream. */
function isWholeStreamCall(node, checker) {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  if (isWholeStreamRead(node)) return true;
  if (ts.isIdentifier(callee) && callee.text === 'readEvents') return isOne(node.arguments[1]);
  return refersToHistory(callee, checker);
}

/** Collect source locations for the count and the failure report. */
function readLocations(source, checker) {
  const locations = [];
  /** Report each call once, even when an import has several names. */
  function visit(node) {
    if (isWholeStreamCall(node, checker)) {
      const position = source.getLineAndCharacterOfPosition(node.getStart(source));
      locations.push(`${source.fileName}:${position.line + 1}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return locations;
}

/** Include tracked and new source files, excluding local deletions. */
function productFiles() {
  const options = { encoding: 'utf8' };
  const argumentsList = ['ls-files', '--cached', '--others', '--exclude-standard', '-z'];
  const output = execFileSync('git', argumentsList, options);
  const paths = new Set(output.split('\0'));
  const files = [];
  for (const path of paths) {
    if (isProductFile(path) && existsSync(path)) files.push(path);
  }
  return files;
}

/** Keep resolving new sources before the workspace manifest is in place. */
function inferredName(root) {
  const parts = root.split('/').slice(1);
  if (parts.length > 1 && parts.at(-1) === 'main') parts.pop();
  return `@opencrane/${parts.join('-')}`;
}

/** Bind public exports to the scanned sources and leave test helpers out. */
function addWorkspacePaths(paths, root) {
  const file = `${root}/package.json`;
  const manifest = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const name = manifest.name ?? inferredName(root);
  const exports = typeof manifest.exports === 'string'
    ? { '.': manifest.exports }
    : { '.': './src/index.ts', ...manifest.exports };
  for (const [key, target] of Object.entries(exports)) {
    if (typeof target !== 'string' || !target.startsWith('./src/')) continue;
    const specifier = name + key.slice(1);
    paths[specifier] ??= [];
    paths[specifier].push(`./${root}/${target.slice(2)}`);
  }
}

/** Read each workspace manifest once, including those of nested packages. */
function workspacePaths(files) {
  const roots = new Set();
  for (const file of files) {
    const root = libraryRoot(file);
    if (root) roots.add(root);
  }
  const paths = {};
  for (const root of roots) addWorkspacePaths(paths, root);
  return paths;
}

/** Bind workspace imports without following dependencies outside the product files. */
function scanReads() {
  const files = productFiles();
  const program = ts.createProgram(files, {
    noLib: true, types: [], noResolve: true,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    paths: workspacePaths(files),
  });
  const checker = program.getTypeChecker();
  const reads = new Map();
  for (const file of files) {
    const locations = readLocations(program.getSourceFile(file), checker);
    if (locations.length > 0) reads.set(file, locations);
  }
  return { program, reads };
}

/** Reject malformed records before comparing allowances. */
function invalidBaseline(detail) {
  throw new Error(`Invalid whole-stream baseline: ${detail}`);
}

/** Require a map of paths rather than an indexed list. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Keep each replay exception tied to a readable explanation. */
function isOneLineReason(reason) {
  return typeof reason === 'string' && reason.trim() !== '' &&
    !reason.includes('\n') && !reason.includes('\r');
}

/** Select the single path recorded for this operation in the specified revision. */
function rebuildPath(entries, paths) {
  for (const path of paths) {
    if (Object.hasOwn(entries, path)) return path;
  }
  invalidBaseline(`missing rebuild file: ${paths[0]}`);
}

/** Reserve replay allowances for the three named recovery operations. */
function validateRebuild(entries, known) {
  const files = Object.keys(entries);
  if (files.length !== rebuildFiles.length) {
    invalidBaseline('expected exactly three rebuild files');
  }
  for (const paths of rebuildFiles) {
    for (const path of paths) {
      if (Object.hasOwn(known, path)) invalidBaseline(`file in both lists: ${path}`);
    }
    const file = rebuildPath(entries, paths);
    const entry = entries[file];
    if (!isRecord(entry)) {
      invalidBaseline(`missing rebuild file: ${file}`);
    }
    if (!Number.isSafeInteger(entry.count) || entry.count < 0) {
      invalidBaseline(file);
    }
    if (!isOneLineReason(entry.reason)) {
      invalidBaseline(file);
    }
  }
}

/** Validate every recorded count, including the base used for comparison. */
function validateBaseline(baseline) {
  if (!isRecord(baseline) || !isRecord(baseline.known) || !isRecord(baseline.rebuild)) {
    invalidBaseline('expected known and rebuild maps');
  }
  for (const [file, count] of Object.entries(baseline.known)) {
    if (!isProductFile(file) || !Number.isSafeInteger(count) || count <= 0) {
      invalidBaseline(file);
    }
  }
  validateRebuild(baseline.rebuild, baseline.known);
}

/** Give both lists the same count representation after validation. */
function recordedCounts(baseline) {
  const counts = new Map(Object.entries(baseline.known));
  for (const [file, entry] of Object.entries(baseline.rebuild)) {
    counts.set(file, entry.count);
  }
  return counts;
}

/** Require exact counts so a removed read cannot leave a spare allowance. */
function checkCounts(baseline, reads) {
  const counts = recordedCounts(baseline);
  const files = new Set([...counts.keys(), ...reads.keys()]);
  const problems = [];
  for (const file of files) {
    const locations = reads.get(file) ?? [];
    const recorded = counts.get(file) ?? 0;
    if (locations.length === recorded) {
      continue;
    }
    problems.push(`${file}: recorded ${recorded}, found ${locations.length}; update removed reads`);
    problems.push(...locations);
  }
  return problems;
}

/** Only deleted files with recorded reads can supply a move. */
function removedFiles(previous) {
  const removed = new Map();
  for (const [file, count] of Object.entries(previous.known)) {
    if (existsSync(file)) continue;
    const content = readAtBase(file);
    if (content !== undefined) removed.set(file, { count, content });
  }
  return removed;
}

// Remove the Models comparison and its fixtures once the base records both readers in main.
const eventStore = 'libs/event-store/main/src/';

/** Keep the original actor except for the three re-exports affected by the earlier moves. */
function actorAfterExports(content, keepMigration = budgetMigrationFile() !== ceilingMigration) {
  const previous = [
    "export { BudgetRefused } from './budget-refusal.ts';",
    "export { envelope, migrateBudgetDefault } from './budget-migration.ts';",
    "export { history } from './event-history.ts';",
  ].join('\n');
  const retained = ["export { BudgetRefused } from './budgets/budget-refusal.ts';"];
  if (keepMigration)
    retained.push("export { migrateBudgetDefault } from './budget-migration.ts';");
  if (content.includes(previous))
    return content.replace(previous, retained.join('\n'));
}

/** Select only the original event builder from the budget migration. */
function isEnvelope(statement) {
  return ts.isFunctionDeclaration(statement) && statement.name?.text === 'envelope';
}

/** Replace the builder only if its imports, documentation and body moved verbatim. */
function migrationAfterExtraction(content, program) {
  const imports = [
    "import { randomUUID } from 'node:crypto';",
    "import { parseEventByType, type EventEnvelope } from '@opencrane/events';",
  ].join('\n');
  if (!content.startsWith(imports)) return;
  const previous = ts.createSourceFile('migration.ts', content, ts.ScriptTarget.Latest, true);
  const builder = previous.statements.find(isEnvelope);
  const target = program.getSourceFile(eventStore + 'model-event.ts');
  const movedImports = [
    "import { randomUUID } from 'node:crypto';",
    "import { parseEventByType } from '@opencrane/events/parse';",
    "import type { EventEnvelope } from '@opencrane/events-envelope/types';",
  ].join('\n');
  if (!builder || !target)
    return;
  const body = builder.getFullText(previous) + '\n';
  const remainingImports = content.slice(imports.length, builder.getFullStart());
  const remainder = "import { envelope } from '@opencrane/event-store';" +
    remainingImports + content.slice(builder.end);
  if (target.text === movedImports + body || committedModelBuilder(content, remainder, imports + body))
    return remainder;
}

/** Follow each public import to its exact function declaration, rejecting substitutes. */
function importsFunctions(source, checker, owner, required)
{
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    if (statement.moduleSpecifier.text !== owner) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const binding of bindings.elements) {
      const name = binding.name.text;
      if (!required.has(name)) continue;
      const alias = checker.getSymbolAtLocation(binding.name);
      if (!alias || !(alias.flags & ts.SymbolFlags.Alias)) return false;
      const target = checker.getAliasedSymbol(alias).valueDeclaration;
      if (!target || !ts.isFunctionDeclaration(target) || target.name?.text !== name) return false;
      if (target.getSourceFile().fileName !== required.get(name)) return false;
      required.delete(name);
    }
  }
  return required.size === 0;
}

/** Require a direct payer import when the budget actor no longer forwards the migration. */
function importsBudgetReaders(source, checker)
{
  const history = new Map([['history', eventStore + 'event-history.ts']]);
  const builder = new Map([['envelope', eventStore + 'model-event.ts']]);
  if (!importsFunctions(source, checker, '@opencrane/event-store/event-history', history))
    return false;
  if (!importsFunctions(source, checker, '@opencrane/event-store/model-event', builder))
    return false;
  if (source.fileName === ceilingMigration || budgetMigrationFile() !== ceilingMigration)
    return true;
  const payer = new Map([['migrateBudgetDefault', ceilingMigration]]);
  return importsFunctions(source, checker, '@opencrane/budgets-ceilings/migration', payer);
}

/** Compare only the two recorded transfers across the earlier Event Store extraction. */
function sameAfterModelsMove(previous, old, program, file) {
  let expected;
  const mainFile = previous.replace('libs/models/src/', 'libs/models/main/src/');
  if (previous === 'libs/models/src/actor.ts' && old.count === 9 &&
      (file === mainFile || file === 'libs/models/main/src/budgets/actor.ts')) {
    expected = actorAfterExports(old.content);
  } else if (previous === 'libs/models/src/budget-migration.ts' && old.count === 1 &&
      file === budgetMigrationFile()) {
    expected = migrationAfterExtraction(old.content, program);
  }
  if (!expected) return false;
  const current = program.getSourceFile(file);
  return current && sameMovedModule(mainFile, expected, file, current.text) &&
    importsBudgetReaders(current, program.getTypeChecker());
}

/** Validate the first moved file against its base before checking later changes to its reads. */
function matchesPreparedReader(request, first, old)
{
  const { previous, file, content } = first;
  // The list must still be identical. History checks every read after the move separately.
  if (sameAfterListMove(old.content, request.program, request.file, content))
    return true;
  // The installation handlers were named in earlier commits. The move itself must
  // preserve their implementation. Check both registration calls in every revision.
  if (previous === 'apps/server/src/integrations/install-worker.ts' &&
      file === 'apps/agent-gateway/src/discovery/install-worker.ts')
    return old.count === 2;
  if (previous === 'libs/models/src/actor.ts' && old.count === 9 &&
      file === 'libs/models/main/src/actor.ts') {
    const prepared = actorAfterExports(old.content, true);
    const current = request.program.getSourceFile(request.file);
    return Boolean(prepared && sameImplementation(prepared, content) && current &&
      importsBudgetReaders(current, request.program.getTypeChecker()));
  }
  return movedImageCheck(previous, old, file, content, first.move);
}

/** Match the unchanged implementation at a fresh path and consume each allowance at most once. */
function consumesMove(file, count, removed, program) {
  if (!removed.size || !existsSync(file) || readAtBase(file) !== undefined) return false;
  const content = readFileSync(file, 'utf8');
  for (const [oldFile, old] of removed) {
    if (old.count !== count) continue;
    if (sameMovedModule(oldFile, old.content, file, content) ||
        movedCommandSchema(oldFile, old, file, program) ||
        movedImageCheck(oldFile, old, file, content) ||
        movedCompanyChoice(oldFile, old, file, content) ||
        sameAfterListMove(old.content, program, file) ||
        sameAfterModelsMove(oldFile, old, program, file)) {
      removed.delete(oldFile);
      return true;
    }
  }
  const request = {
    file, count, removed, program, ledger: baselinePath,
    isRead: isWholeStreamCall, matchesPreparedReader,
  };
  return consumesCommittedMove(request);
}

/** Permit only a one-way move of the same rebuild to its own main package. */
function compareRebuild(paths, before, after, program) {
  const previous = rebuildPath(before, paths);
  const file = rebuildPath(after, paths);
  const count = before[previous].count;
  if (previous === file) return mustNotRise(file, count, after[file].count);

  const problem = `${file}: expected the unchanged rebuild and count from ${previous}`;
  if (file !== paths[1] || count !== after[file].count) return problem;
  if (existsSync(previous) || !existsSync(file) || readAtBase(file) !== undefined) return problem;
  const original = readAtBase(previous);
  if (original === undefined)
    return problem;
  const request = {
    previous, file, count, program, ledger: baselinePath, rebuild: true, isRead: isWholeStreamCall,
  };
  const current = readFileSync(file, 'utf8');
  if (!sameRebuildMove(request, original, current))
    return problem;
}

/** The route keeps its HTTP handlers and loses both reads to one new file. */
function assistantReadTransfer(file, count, before, after) {
  const route = 'apps/server/src/assistants/routes.ts';
  if (file !== 'libs/agents/shared/src/assistant-reads.ts' || count !== 2) return false;
  if (before.known[route] !== count || Object.hasOwn(after.known, route)) return false;
  if (!existsSync(route) || !existsSync(file) || readAtBase(file) !== undefined) return false;
  const original = readAtBase(route);
  return original !== undefined &&
    sameAssistantReads(original, readFileSync(route, 'utf8'), readFileSync(file, 'utf8'));
}

/** Require the original file or the complete set of assistant reads to leave its old location. */
function compareWithBase(baseline, program) {
  if (!baseCommit()) return [];
  const previous = readAtBase(baselinePath);
  if (previous === undefined) return [];
  const before = JSON.parse(previous);
  validateBaseline(before);
  const removed = removedFiles(before);
  const problems = [];
  const permissions = permissionReads(before.known, baseline.known, removed, problems);
  for (const paths of rebuildFiles) {
    const problem = compareRebuild(paths, before.rebuild, baseline.rebuild, program);
    if (problem) problems.push(problem);
  }
  for (const [file, count] of Object.entries(baseline.known)) {
    if (!Object.hasOwn(before.known, file)) {
      if (permissions.has(file))
        continue;
      if (assistantReadTransfer(file, count, before, baseline)) continue;
      if (movedToolAccess(file, count, before.known, baseline.known))
        continue;
      if (movedCatalogueRead(file, count, before.known, baseline.known))
        continue;
      if (movedDeparture(file, before.known, baseline.known)) continue;
      if (!consumesMove(file, count, removed, program)) {
        problems.push(`${file}: new baseline entry in known`);
      }
      continue;
    }
    const problem = mustNotRise(file, before.known[file], count);
    if (problem) problems.push(problem);
  }
  return problems;
}

/** Report product and rebuild reads separately. */
function printTotals(baseline) {
  let knownTotal = 0;
  let rebuildTotal = 0;
  for (const count of Object.values(baseline.known)) {
    knownTotal += count;
  }
  for (const entry of Object.values(baseline.rebuild)) {
    rebuildTotal += entry.count;
  }
  console.log(`Whole-stream reads — known: ${knownTotal}; rebuild: ${rebuildTotal}.`);
}

/** Check both the source and the change from the base revision. */
function main() {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  validateBaseline(baseline);
  const { program, reads } = scanReads();
  const problems = checkCounts(baseline, reads);
  problems.push(...compareWithBase(baseline, program));
  printTotals(baseline);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  }
}

main();
