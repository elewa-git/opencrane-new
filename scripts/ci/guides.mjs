/** @file Verify named scripts, workspace imports and diagrams without executing README examples. */
import { dirname, extname, join } from 'node:path/posix';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { checkDiagrams, readMarkdown } from './guide-diagrams.mjs';
import { workingTree } from './quality-files.mjs';

const roots = ['.'];
const shellLanguages = new Set(['sh', 'bash', 'shell', 'console']);
const sourceLanguages = new Set(['ts', 'typescript', 'js', 'javascript']);
const guidePath = /\/(?:package\.json|README(?:\.robot)?\.md)$/u;

/** Leave example packages and their sample data to the enclosing test folder. */
function workspaceFile(path)
{
  if (!/^(?:apps|libs|tests\/(?:events|integration|fixtures))\//u.test(path))
    return false;
  if (/^tests\/fixtures\/[^/]+\/(?:package\.json|README(?:\.robot)?\.md)$/u.test(path))
    return true;
  if (/\/src\/.+\.[cm]?[jt]sx?$/u.test(path))
    return true;
  return guidePath.test(path) && !/\/(?:src|tests?|fixtures|node_modules)\//u.test(path);
}

/** Read examples from any human guide, including the root and grouped folders. */
function select(path)
{
  return path === 'package.json' || isHumanGuide(path) || workspaceFile(path);
}

/** Keep the technical companions separate from the human examples. */
function isHumanGuide(path)
{
  return path === 'README.md' || path.endsWith('/README.md');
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

/** Only check explicit npm scripts. Other shells and examples are never executed. */
function validCommands(text, scripts)
{
  for (const row of text.split('\n'))
  {
    const line = row.trim().replace(/^\$ /u, '').replace(/^nice -n 10 /u, '');
    if (/^npm (?:run [\w:.-]+|test|start)(?:\s|$)/u.test(line) && !npmCommand(line, scripts))
      return false;
  }
  return true;
}

/** Resolve the package root and each subpath to the file a consumer can import. */
function publicEntries(tree)
{
  const entries = new Map();
  for (const [path, text] of tree)
  {
    if (!path.endsWith('/package.json') || !workspaceFile(path))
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
function exampleImports(file, checker)
{
  const imports = new Map();
  for (const statement of file.statements)
  {
    if (!ts.isImportDeclaration(statement) || !statement.importClause)
      continue;
    const specifier = statement.moduleSpecifier.text;
    if (!specifier.startsWith('@opencrane/'))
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
      imports.set(symbol, { target, typeOnly, namespace });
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
  return checker.resolveName(node.text, node, meanings, false) ?? checker.getSymbolAtLocation(node);
}

/** Check syntax and workspace references wherever an example occurs. */
function validExample(file, checker)
{
  if (file.parseDiagnostics.length)
    return false;
  const imports = exampleImports(file, checker);
  if (!imports)
    return false;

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
        if (!validReference(node, binding, checker))
          return true;
      }
    }
    return ts.forEachChild(node, invalidReference);
  }
  return !invalidReference(file);
}

/** Check inline script names while leaving prose and quoted Markdown alone. */
function validInlineCommands(token, scripts)
{
  for (const child of token.children ?? [])
  {
    if (child.type === 'code_inline' && !validCommands(child.content, scripts))
      return false;
  }
  return true;
}

/** Collect source snippets and check commands independently of section names. */
function collectExamples(text, path, scripts, examples)
{
  let valid = true;
  for (const token of readMarkdown(text))
  {
    if (token.type === 'inline' && !validInlineCommands(token, scripts))
      valid = false;
    if (token.type !== 'fence')
      continue;
    const language = token.info.trim().split(/\s+/u)[0].toLowerCase();
    if (shellLanguages.has(language) && !validCommands(token.content, scripts))
      valid = false;
    if (sourceLanguages.has(language))
    {
      const file = path + '.' + token.map[0] + '.ts';
      examples.set(file, token.content);
    }
  }
  return valid;
}

/** Require both guides for workspace packages while leaving layout to reviewers. */
function checkPackage(folder, tree, findings)
{
  const path = folder + '/README.md';
  if (!tree.get(path)?.trim())
    findings.push({ path, rule: 'guide' });
  if (!tree.get(folder + '/README.robot.md')?.trim())
    findings.push({ path, rule: 'technical-guide' });
}

/** Validate examples against the workspace in the same checkout as the guide. */
export function inspectGuides(tree)
{
  const findings = [];
  const scripts = commandScripts(tree);
  const examples = new Map();
  for (const [path, text] of tree)
  {
    if (path.endsWith('/package.json') && workspaceFile(path))
      checkPackage(dirname(path), tree, findings);
    if (isHumanGuide(path) && !collectExamples(text, path, scripts, examples))
      findings.push({ path, rule: 'verification' });
  }

  const program = exampleProgram(tree, examples);
  const checker = program.getTypeChecker();
  for (const snippet of examples.keys())
  {
    if (!validExample(program.getSourceFile(snippet), checker))
    {
      const path = snippet.replace(/\.\d+\.ts$/u, '');
      findings.push({ path, rule: 'example' });
    }
  }
  return findings;
}

/** Report a path for every failure and a source line for malformed diagrams. */
async function main()
{
  const tree = workingTree(select, roots);
  const current = inspectGuides(tree);
  current.push(...await checkDiagrams(tree));
  console.log('Outstanding guide findings', current.length);
  for (const issue of current)
  {
    const location = issue.line ? issue.path + ':' + issue.line : issue.path;
    console.error(location, issue.rule, issue.message ?? '');
  }
  if (current.length)
    process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
