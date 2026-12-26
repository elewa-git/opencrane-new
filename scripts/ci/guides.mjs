/** @file Check package navigation, runnable examples and diagrams in every workspace. */
import { dirname, extname, join } from 'node:path/posix';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { readSections } from '../check-folder-readmes.mjs';
import { workingTree } from './quality-files.mjs';

const roots = ['apps', 'libs', 'tests/events', 'tests/fixtures', 'package.json'];
const diagramLimit = 8;
const guidePath = /\/(?:package\.json|README(?:\.robot)?\.md)$/u;

/** Leave example packages and their sample data to the enclosing test folder. */
function select(path)
{
  if (/^tests\/fixtures\/[^/]+\/(?:package\.json|README(?:\.robot)?\.md)$/u.test(path))
    return true;
  if (/^libs\/.+\/src\/.+\.[cm]?[jt]sx?$/u.test(path))
    return true;
  if (path === 'package.json')
    return true;
  return guidePath.test(path) && !/\/(?:src|tests?|fixtures|node_modules)\//u.test(path);
}

/** Follow a relative Markdown link even if it includes an anchor or a leading dot. */
function links(folder, text)
{
  const destinations = new Set();
  for (const match of text.matchAll(/\]\(([^\s)#]+)(?:#[^)]*)?\)/gu))
  {
    if (!match[1].includes('://'))
      destinations.add(join(folder, match[1]));
  }
  return destinations;
}

/** Count labelled nodes in the prescribed flowchart format. Reviewers verify the arrows. */
function diagramFits(content, section)
{
  const blocks = [...content.matchAll(/^ {0,3}(`{3,}|~{3,})mermaid[ \t]*\r?\n([\s\S]*?)^ {0,3}\1\s*$/gmu)];
  if (blocks.length !== 1 || !section.includes(blocks[0][2]))
    return false;
  const chart = blocks[0][2].trim();
  if (!/^flowchart\s+(?:LR|RL|TD|TB|BT)\b/u.test(chart))
    return false;
  return labelledNodes(chart);
}

/** Folder diagrams can point to a child package without implying a runtime operation. */
function containsPackage(parent, child)
{
  const folder = parent.split('<br/>')[0].replace(/\/$/u, '');
  return /^(?:libs|apps)(?:\/|$)/u.test(folder) && child.startsWith(folder + '/');
}

/** Every endpoint needs a named box, even if its label appears on a different line. */
function labelledNodes(chart)
{
  const boxes = new Map();
  const labels = /\b([\w-]+)\s*\[\s*"([^"]+)"\s*\]/gu;
  for (const box of chart.matchAll(labels))
    boxes.set(box[1], box[2]);
  if (boxes.size < 2 || boxes.size > diagramLimit)
    return false;
  const named = chart.replace(labels, '$1');
  const endpoints = /([\w-]+)\s*(-->|-\.->)\s*(?:\|([^|\n]+)\|\s*)?(?=([\w-]+))/gu;
  const arrows = named.match(/-->|-\.->/gu);
  if (!arrows)
    return false;
  let remaining = arrows.length;
  for (const edge of named.matchAll(endpoints))
  {
    const from = boxes.get(edge[1]);
    const to = boxes.get(edge[4]);
    if (!from || !to)
      return false;
    if (edge[2] === '-->' && !edge[3]?.trim() && !containsPackage(from, to))
      return false;
    remaining--;
  }
  return remaining === 0;
}

/** Check command names against the root or selected workspace in the same revision. */
function commandScripts(tree)
{
  const scripts = new Map();
  for (const [path, text] of tree)
  {
    if (path !== 'package.json' && !path.endsWith('/package.json'))
      continue;
    const manifest = JSON.parse(text);
    const names = new Set(Object.keys(manifest.scripts ?? {}));
    scripts.set(dirname(path), names);
    if (manifest.name)
      scripts.set(manifest.name, names);
  }
  return scripts;
}

/** Check a named npm script without executing commands from a guide. */
function npmCommand(line, scripts)
{
  const script = /^npm (?:run ([\w:.-]+)|(test|start))\b/u.exec(line);
  if (!script)
    return false;
  const workspace = /(?:^|\s)(?:-w|--workspace)(?:=|\s+)(\S+)/u.exec(line);
  const available = scripts.get(workspace?.[1] ?? '.');
  return available?.has(script[1] ?? script[2]) ?? false;
}

/** Accept the documented local tools and refuse invented npm script names. */
function canVerify(section, scripts)
{
  let found = false;
  const rows = section.split('\n');
  for (const inline of section.matchAll(/`([^`\n]+)`/gu))
    rows.push(inline[1]);
  for (const row of rows)
  {
    const line = row.trim().replace(/^nice -n 10 /u, '');
    if (/^npm (?:run|test|start)\b/u.test(line))
    {
      if (!npmCommand(line, scripts))
        return false;
      found = true;
    }
    if (/^(?:npx (?:vitest|ng)|node|python3|bash|sh|docker)\s+\S/u.test(line))
      found = true;
  }
  return found;
}

/** Resolve the package root and each subpath to the file a consumer can import. */
function publicEntries(tree)
{
  const entries = new Map();
  for (const [path, text] of tree)
  {
    if (!path.startsWith('libs/') || !path.endsWith('/package.json') || !select(path))
      continue;
    const manifest = JSON.parse(text);
    const targets = manifest.exports ?? manifest.main ?? './index.js';
    const paths = typeof targets === 'string' ? { '.': targets } : targets;
    for (const [key, target] of Object.entries(paths))
    {
      if (typeof target !== 'string' || !target.startsWith('./'))
        continue;
      const name = manifest.name + key.slice(1);
      entries.set(name, join(dirname(path), target));
    }
  }
  return entries;
}

/** Bind all snippets once. Read only workspace sources and never load or execute a package. */
function exampleProgram(tree, examples)
{
  const entries = publicEntries(tree);
  const options = {
    target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext, types: [], noLib: true,
    allowJs: true, noEmit: true, allowImportingTsExtensions: true, verbatimModuleSyntax: true,
  };
  const host = ts.createCompilerHost(options, true);
  host.fileExists = tree.has.bind(tree);
  host.readFile = tree.get.bind(tree);

  /** Keep relative imports in the same repository paths returned by Git. */
  function projectRoot()
  {
    return '.';
  }

  /** Give each example a separate module scope so names cannot leak between guides. */
  function readSource(path)
  {
    const text = examples.get(path) ?? tree.get(path);
    if (text !== undefined)
      return ts.createSourceFile(path, text, options.target, true);
  }

  /** A local export can forward a name imported further up in the same file. */
  function localExport(statement)
  {
    return ts.isExportAssignment(statement) ||
      (ts.isExportDeclaration(statement) && !statement.moduleSpecifier);
  }

  /** Follow re-exports and skip ordinary imports used only inside a library's implementation. */
  function resolveModules(literals, from)
  {
    const resolved = [];
    const source = literals[0]?.getSourceFile();
    const followImports = examples.has(from) || source?.statements.some(localExport);
    for (const literal of literals)
    {
      const name = literal.text;
      const target = name.startsWith('.') ? join(dirname(from), name) : entries.get(name);
      let resolvedModule;
      if ((followImports || ts.isExportDeclaration(literal.parent)) && target && tree.has(target))
        resolvedModule = { resolvedFileName: target, extension: extname(target) };
      resolved.push({ resolvedModule });
    }
    return resolved;
  }

  host.getCurrentDirectory = projectRoot;
  host.getSourceFile = readSource;
  host.resolveModuleNameLiterals = resolveModules;
  return ts.createProgram([...examples.keys()], options, host);
}

/** Match each local import to its original declaration, including renamed re-exports. */
function importedNames(clause)
{
  const names = [];
  if (clause.name)
    names.push(clause.name);
  const bindings = clause.namedBindings;
  if (bindings && ts.isNamespaceImport(bindings))
    names.push(bindings.name);
  else if (bindings)
    for (const item of bindings.elements)
      names.push(item.name);
  return names;
}

/** Preserve type-only restrictions even when the public name forwards a class or function. */
function exampleImports(file, name, checker)
{
  const imports = new Map();
  for (const statement of file.statements)
  {
    if (!ts.isImportDeclaration(statement) || !statement.importClause)
      continue;
    const specifier = statement.moduleSpecifier.text;
    const own = specifier === name || specifier.startsWith(name + '/');
    if (!own && !specifier.startsWith('@opencrane/'))
      continue;
    for (const local of importedNames(statement.importClause))
    {
      const symbol = checker.getSymbolAtLocation(local);
      if (!symbol || !(symbol.flags & ts.SymbolFlags.Alias))
        return;
      const target = checker.getAliasedSymbol(symbol);
      if (!target.declarations?.length)
        return;
      const typeOnly = ts.isTypeOnlyImportOrExportDeclaration(local.parent);
      if (!typeOnly && (!(target.flags & ts.SymbolFlags.Value) ||
        checker.getTypeOnlyAliasDeclaration(symbol)))
        return;
      const namespace = ts.isNamespaceImport(local.parent);
      imports.set(symbol, { target, typeOnly, namespace, own });
    }
  }
  return imports;
}

/** Check a namespace member against public exports, including a re-exported type. */
function namespaceMember(node, binding, checker)
{
  const access = node.parent;
  let key;
  if (ts.isQualifiedName(access))
    key = access.right;
  if (ts.isPropertyAccessExpression(access))
    key = access.name;
  if (ts.isElementAccessExpression(access))
    key = access.argumentExpression;
  if (!key)
    return binding;
  for (const member of checker.getExportsOfModule(binding.target))
  {
    if (member.name !== key.text)
      continue;
    const target = member.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(member) : member;
    const typeOnly = binding.typeOnly || Boolean(checker.getTypeOnlyAliasDeclaration(member));
    return { target, typeOnly };
  }
}

/** A type-only import can describe the type of a value without calling it. */
function validReference(node, imported, checker)
{
  const binding = imported.namespace ? namespaceMember(node, imported, checker) : imported;
  if (!binding?.target.declarations?.length)
    return false;
  if (ts.isInTypeQuery(node))
    return Boolean(binding.target.flags & ts.SymbolFlags.Value);
  if (ts.isPartOfTypeNode(node) || ts.isQualifiedName(node.parent))
    return Boolean(binding.target.flags & ts.SymbolFlags.Type);
  return !binding.typeOnly && Boolean(binding.target.flags & ts.SymbolFlags.Value);
}

/** A type used as a value has no value symbol. Resolve that name in its lexical scope too. */
function referenceSymbol(node, checker)
{
  const parent = node.parent;
  if (ts.isShorthandPropertyAssignment(parent))
    return checker.getShorthandAssignmentValueSymbol(parent);
  if (ts.isPropertyAccessExpression(parent) && parent.name === node)
    return;
  if (ts.isQualifiedName(parent) && parent.right === node)
    return;
  const meanings = ts.SymbolFlags.Type | ts.SymbolFlags.Value | ts.SymbolFlags.Alias;
  return checker.getSymbolAtLocation(node) ?? checker.resolveName(node.text, node, meanings, false);
}

/** Reject a broken import and leave unrelated snippets out of the package's usage evidence. */
function usesLibrary(file, name, checker)
{
  if (file.parseDiagnostics.length)
    return false;
  const imports = exampleImports(file, name, checker);
  if (!imports)
    return false;
  let used = false;

  /** Check all references, including those after the first valid use. */
  function invalidReference(node)
  {
    if (ts.isImportDeclaration(node))
      return;
    if (ts.isIdentifier(node))
    {
      const binding = imports.get(referenceSymbol(node, checker));
      if (binding)
      {
        if (binding.own)
          used = true;
        if (!validReference(node, binding, checker))
          return true;
      }
    }
    return ts.forEachChild(node, invalidReference);
  }
  if (invalidReference(file))
    return false;
  if (used)
    return true;
}

/** Inspect fenced JavaScript and TypeScript snippets without running any of them. */
function collectExamples(section, folder, examples)
{
  const fence = /^ {0,3}(\x60{3,}|~{3,})(?:ts|js|typescript|javascript)[ \t]*\r?\n([\s\S]*?)^ {0,3}\1\s*$/gmu;
  const paths = [];
  for (const block of section.matchAll(fence))
  {
    const path = folder + '/example-' + paths.length + '.ts';
    paths.push(path);
    examples.set(path, block[2]);
  }
  return paths;
}

/** A topic heading alone gives the maintainer no contract or verification instructions. */
function hasTechnicalDetail(text)
{
  for (const section of readSections(text))
  {
    const body = section.lines.join('\n').trim();
    if (body && !/^(?:todo|tbd|fixme)\b/iu.test(body))
      return true;
  }
  return false;
}

/** Distinguish caller and dependency links from navigation back to the package index. */
function hasNeighbour(folder, context)
{
  const prose = context.replace(/^ {0,3}(\x60{3,}|~{3,}).*?$\n[\s\S]*?^ {0,3}\1\s*$/gmu, '');
  const domain = folder.split('/').slice(0, 2).join('/');
  const parent = dirname(folder);
  for (const destination of links(folder, prose))
  {
    if (destination.startsWith(folder + '/') || destination === parent + '/README.md' ||
      destination === domain + '/README.md')
      continue;
    return true;
  }
  return false;
}

/** Give the domain guide a direct link to each package and the package a way back. */
function checkLinks(folder, sections, tree, report)
{
  const context = sections.get('Where it fits') ?? '';
  if (!hasNeighbour(folder, context))
    report('neighbours');
  if (!folder.startsWith('libs/'))
    return;
  const domain = folder.split('/').slice(0, 2).join('/');
  const map = tree.get(domain + '/README.md') ?? '';
  const children = links(domain, map);
  if (!children.has(folder + '/README.md') && !children.has(folder + '/'))
    report('domain-map');
  const guide = tree.get(folder + '/README.md') ?? '';
  const destinations = links(folder, guide);
  const parent = dirname(folder);
  if (!destinations.has(domain + '/README.md') && !destinations.has(parent + '/README.md'))
    report('parent-guide');
}

/** Keep distinct failures visible even when another part of the same guide improves. */
function checkGuide(folder, tree, scripts, findings, examples)
{
  const path = folder + '/README.md';
  const content = tree.get(path) ?? '';
  const sections = new Map();
  for (const section of readSections(content))
    sections.set(section.heading, section.lines.join('\n'));

  /** Include the path and rule so a reader can find the omitted evidence. */
  function report(rule)
  {
    findings.push({ path, rule });
  }

  const robot = folder + '/README.robot.md';
  const details = tree.get(robot) ?? '';
  if (!hasTechnicalDetail(details) || !links(folder, content).has(robot))
    report('technical-guide');
  if (!diagramFits(content, sections.get('Where it fits') ?? ''))
    report('diagram');
  const run = sections.get('How to run or test it') ?? '';
  if (!canVerify(run, scripts))
    report('verification');
  checkLinks(folder, sections, tree, report);
  if (folder.startsWith('libs/'))
    return collectExamples(run, folder, examples);
}

/** Inspect workspace manifests rather than assuming a fixed nesting depth. */
export function inspectGuides(tree)
{
  const findings = [];
  const scripts = commandScripts(tree);
  const examples = new Map();
  const libraries = new Map();
  for (const path of tree.keys())
  {
    if (!path.endsWith('/package.json') || !select(path))
      continue;
    const snippets = checkGuide(dirname(path), tree, scripts, findings, examples);
    if (snippets)
      libraries.set(path, snippets);
  }
  const program = exampleProgram(tree, examples);
  const checker = program.getTypeChecker();
  for (const [path, snippets] of libraries)
  {
    const manifest = JSON.parse(tree.get(path));
    let used = false;
    for (const snippet of snippets)
    {
      const valid = usesLibrary(program.getSourceFile(snippet), manifest.name, checker);
      if (valid === false)
      {
        used = false;
        break;
      }
      if (valid)
        used = true;
    }
    if (!used)
      findings.push({ path: dirname(path) + '/README.md', rule: 'example' });
  }
  return findings;
}

/** Fail on every missing guide requirement, including those in unchanged workspaces. */
function main()
{
  const current = inspectGuides(workingTree(select, roots));
  console.log('Outstanding package guide findings', current.length);
  for (const issue of current)
    console.error(issue.path, issue.rule);
  if (current.length)
    process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
