/** @file Check package navigation, runnable examples and diagrams against the previous guides. */
import { dirname, join } from 'node:path/posix';
import { pathToFileURL } from 'node:url';

import { readSections } from '../check-folder-readmes.mjs';
import { qualityBase } from './baseline.mjs';
import { priorTree, regressions, workingTree } from './quality-files.mjs';

const diagramLimit = 8;
const guidePath = /\/(?:package\.json|README(?:\.robot)?\.md)$/u;

/** Leave example packages and their sample data to the enclosing test folder. */
function select(path)
{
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
  const boxes = new Set();
  for (const box of chart.matchAll(/\b([\w-]+)\s*\[\s*"[^"]+"\s*\]/gu))
    boxes.add(box[1]);
  return boxes.size >= 2 && boxes.size <= diagramLimit &&
    /(?:-->|-\.->)/u.test(chart) && !/-->(?!\s*\|[^|]+\|)/u.test(chart);
}

/** Require a real local command in the run section, independent of prose and heading names. */
function canVerify(section)
{
  const commands = /^(?:nice -n 10 )?(?:npm (?:test|run [\w:-]+)|npx (?:vitest|ng)|node |python3 |bash |sh |docker )/mu;
  return commands.test(section);
}

/** Give the domain guide a direct link to each package and the package a way back. */
function checkLinks(folder, sections, tree, report)
{
  const context = sections.get('Where it fits') ?? '';
  const neighbours = links(folder, context);
  if (!neighbours.size || !context.replace(/`{3}[\s\S]*?`{3}/gu, '').trim())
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
function checkGuide(folder, tree, findings)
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
  if (!/^##\s+\S/mu.test(details) || !links(folder, content).has(robot))
    report('technical-guide');
  if (!diagramFits(content, sections.get('Where it fits') ?? ''))
    report('diagram');
  const run = sections.get('How to run or test it') ?? '';
  if (!canVerify(run))
    report('verification');
  if (folder.startsWith('libs/') && !/^(?:`{3,}|~{3,})(?:ts|js|typescript|javascript)\s*\n\S/mu.test(run))
    report('example');
  checkLinks(folder, sections, tree, report);
}

/** Inspect workspace manifests rather than assuming a fixed nesting depth. */
export function inspectGuides(tree)
{
  const findings = [];
  for (const path of tree.keys())
  {
    if (path.endsWith('/package.json') && select(path))
      checkGuide(dirname(path), tree, findings);
  }
  return findings;
}

/** Report inherited findings separately from new omissions that block a change. */
function main()
{
  const current = inspectGuides(workingTree(select));
  const strict = process.argv.includes('--strict');
  const before = strict ? [] : inspectGuides(priorTree(qualityBase(), select));
  const added = regressions(before, current);
  console.log('Outstanding package guide findings', current.length);
  for (const issue of added)
    console.error(issue.path, issue.rule);
  if (added.length)
    process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
