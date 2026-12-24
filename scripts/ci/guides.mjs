/** @file Check package navigation, runnable examples and diagrams against the previous guides. */
import { dirname, join } from 'node:path/posix';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { readSections } from '../check-folder-readmes.mjs';
import { qualityBase } from './baseline.mjs';
import { priorTree, regressions, workingTree } from './quality-files.mjs';

const roots = ['apps', 'libs', 'package.json'];
const diagramLimit = 8;
const guidePath = /\/(?:package\.json|README(?:\.robot)?\.md)$/u;

/** Leave example packages and their sample data to the enclosing test folder. */
function select(path)
{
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

/** Match the library's public package name and declared subpaths. */
function publicImport(path, manifest)
{
  if (!manifest.name || (path !== manifest.name && !path.startsWith(manifest.name + '/')))
    return false;
  const key = '.' + path.slice(manifest.name.length);
  const targets = manifest.exports;
  if (!targets || typeof targets === 'string')
    return key === '.';
  return Object.hasOwn(targets, key);
}

/** Look for an example that uses an imported name after showing where it comes from. */
function usesLibrary(code, manifest)
{
  const file = ts.createSourceFile('example.ts', code, ts.ScriptTarget.Latest, true);
  if (file.parseDiagnostics.length)
    return false;
  const names = new Set();

  /** Accept calls, property reads and type references while ignoring comments and strings. */
  function usesName(node)
  {
    if (ts.isIdentifier(node) && names.has(node.text))
      return true;
    return ts.forEachChild(node, usesName);
  }

  for (const statement of file.statements)
  {
    if (!ts.isImportDeclaration(statement))
    {
      if (usesName(statement))
        return true;
      continue;
    }
    if (!statement.importClause || !publicImport(statement.moduleSpecifier.text, manifest))
      continue;
    const { name, namedBindings } = statement.importClause;
    if (name)
      names.add(name.text);
    if (!namedBindings)
      continue;
    if (ts.isNamespaceImport(namedBindings))
      names.add(namedBindings.name.text);
    else
      for (const item of namedBindings.elements)
        names.add(item.name.text);
  }
  return false;
}

/** Inspect fenced JavaScript and TypeScript snippets without running any of them. */
function hasExample(section, manifest)
{
  const fence = /^ {0,3}(\x60{3,}|~{3,})(?:ts|js|typescript|javascript)[ \t]*\r?\n([\s\S]*?)^ {0,3}\1\s*$/gmu;
  for (const block of section.matchAll(fence))
  {
    if (usesLibrary(block[2], manifest))
      return true;
  }
  return false;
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
function checkGuide(folder, tree, scripts, findings)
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
  const manifest = JSON.parse(tree.get(folder + '/package.json'));
  if (folder.startsWith('libs/') && !hasExample(run, manifest))
    report('example');
  checkLinks(folder, sections, tree, report);
}

/** Inspect workspace manifests rather than assuming a fixed nesting depth. */
export function inspectGuides(tree)
{
  const findings = [];
  const scripts = commandScripts(tree);
  for (const path of tree.keys())
  {
    if (path.endsWith('/package.json') && select(path))
      checkGuide(dirname(path), tree, scripts, findings);
  }
  return findings;
}

/** Report inherited findings separately from new omissions that block a change. */
function main()
{
  const current = inspectGuides(workingTree(select, roots));
  const strict = process.argv.includes('--strict');
  const before = strict ? [] : inspectGuides(priorTree(qualityBase(), select, roots));
  const added = regressions(before, current);
  console.log('Outstanding package guide findings', current.length);
  for (const issue of added)
    console.error(issue.path, issue.rule);
  if (added.length)
    process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
