/** @file Read the same paths from a Git revision and from a developer's checkout. */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, readFileSync } from 'node:fs';

const productRoots = ['apps', 'libs'];
const maxBuffer = 128 * 1024 * 1024;

/** Include local additions and ignore deleted worktree paths even before staging. */
export function workingTree(select, roots = productRoots)
{
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...roots];
  const files = execFileSync('git', args, { encoding: 'utf8', maxBuffer });
  const tree = new Map();
  for (const path of files.split('\0'))
  {
    if (!path || !select(path) || !existsSync(path))
      continue;
    if (!lstatSync(path).isFile())
      throw new Error('Expected a regular source file at ' + path);
    tree.set(path, readFileSync(path, 'utf8'));
  }
  return tree;
}

/** Read blobs in one process. Git measures each body in bytes, including non-ASCII text. */
function readBlobs(paths, ids)
{
  const input = ids.join('\n') + '\n';
  const data = execFileSync('git', ['cat-file', '--batch'], { input, maxBuffer });
  let offset = 0;
  const tree = new Map();
  for (const [index, path] of paths.entries())
  {
    const end = data.indexOf(10, offset);
    const header = data.toString('utf8', offset, end);
    const [id, type, size] = header.split(' ');
    if (id !== ids[index] || type !== 'blob' || !/^\d+$/u.test(size))
      throw new Error('Cannot read the prior version of ' + path);
    const next = end + 1 + Number(size);
    tree.set(path, data.toString('utf8', end + 1, next));
    offset = next + 1;
  }
  return tree;
}

/** Build the prior inventory from Git so editing a local exceptions list cannot approve a change. */
export function priorTree(revision, select, roots = productRoots)
{
  const args = ['ls-tree', '-rz', revision, '--', ...roots];
  const entries = execFileSync('git', args, { encoding: 'utf8', maxBuffer });
  const paths = [];
  const ids = [];
  for (const entry of entries.split('\0'))
  {
    const tab = entry.indexOf('\t');
    const path = entry.slice(tab + 1);
    if (!path || !select(path))
      continue;
    paths.push(path);
    ids.push(entry.slice(0, tab).split(' ')[2]);
  }
  if (!paths.length)
    return new Map();
  return readBlobs(paths, ids);
}

/** Use one allowance for one previous finding, never for a different file or export. */
export function regressions(before, after)
{
  const allowances = new Map();
  const added = [];
  for (const issue of before)
  {
    const key = JSON.stringify([issue.rule, issue.path, issue.detail]);
    allowances.set(key, (allowances.get(key) ?? 0) + (issue.count ?? 1));
  }
  for (const issue of after)
  {
    const key = JSON.stringify([issue.rule, issue.path, issue.detail]);
    const remaining = (allowances.get(key) ?? 0) - (issue.count ?? 1);
    if (remaining < 0)
      added.push(issue);
    allowances.set(key, remaining);
  }
  return added;
}

/** Count affected sites. An oversized folder or library counts once regardless of its size. */
function countRules(issues)
{
  const totals = new Map();
  for (const issue of issues)
    totals.set(issue.rule, (totals.get(issue.rule) ?? 0) + 1);
  return totals;
}

/** Show the remaining work alongside the findings that fail this run, without quoting source. */
export function findingsTable(title, current, blocked)
{
  const rows = ['### ' + title, ''];
  if (!current.length)
    rows.push('No outstanding findings.');
  else
  {
    const all = countRules(current);
    const failures = countRules(blocked);
    rows.push('| Rule | Outstanding | Blocking |', '| --- | ---: | ---: |');
    for (const [rule, total] of all)
      rows.push('| ' + rule + ' | ' + total + ' | ' + (failures.get(rule) ?? 0) + ' |');
  }
  return rows.join('\n') + '\n\n';
}

/** Publish the same counts locally and in the Actions job that ran the quality checks. */
export function reportFindings(title, current, blocked)
{
  publishTable(findingsTable(title, current, blocked));
}

/** Keep the terminal and the CI job summary in sync for each non-empty table. */
export function publishTable(table)
{
  if (!table)
    return;
  console.log(table);
  if (process.env.QUALITY_STEP_SUMMARY)
    appendFileSync(process.env.QUALITY_STEP_SUMMARY, table);
}
