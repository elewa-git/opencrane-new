/** @file Check that every package and folder explains its role to a new reader. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, matchesGlob } from 'node:path';
import { pathToFileURL } from 'node:url';
import { baseCommit, readAtBase, mustNotRise } from './ci/baseline.mjs';

const baselinePath = 'scripts/readme-baseline.json';

const packageGroups = new Set(['apps', 'libs', 'infra', 'tools', 'tests']);
const excludedFolders = new Set([
  'dist', 'coverage', 'node_modules', '.angular', 'out-tsc',
]);
const ticketReference = /#\d+\b|\bP\d+-\d+\b|\bphase\s+\d+\b|\bPR\s+\d+\b/i;

/** Check new folders before staging, while respecting Git ignores and local deletions. */
function workingFiles() {
  const options = { encoding: 'utf8' };
  const output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z',
    '--', ...packageGroups, 'scripts'], options);
  const files = output.split('\0');
  files.pop();
  return new Set(files.filter(existsSync));
}

/** Require a guide at every level a reader can enter, including source and test roots. */
function collectFolders(files) {
  const folders = new Set();
  for (const file of files) {
    const parts = file.split('/');
    if (!packageGroups.has(parts[0]) && parts[0] !== 'scripts') {
      continue;
    }
    for (let length = 1; length < parts.length; length++) {
      if (length > (parts[0] === 'scripts' ? 1 : 2) && excludedFolders.has(parts[length - 1])) {
        break;
      }
      const folderParts = parts.slice(0, length);
      const folder = folderParts.join('/');
      folders.add(folder);
    }
  }
  const sortedFolders = [...folders];
  sortedFolders.sort();
  return sortedFolders;
}

/** Keep a full guide at the domain root and at each package below it. */
function needsPackageGuide(folder, files) {
  const parts = folder.split('/');
  if (!packageGroups.has(parts[0]) || parts.length < 2) return false;
  return parts.length === 2 || files.has(`${folder}/package.json`);
}

/** Leave manifests used as data inside a package's source or tests out of the workspace list. */
function insidePackageContent(folder, files) {
  const parts = folder.split('/');
  for (let index = 3; index < parts.length; index++) {
    if (!['src', 'test', 'tests'].includes(parts[index])) continue;
    const parent = parts.slice(0, index).join('/');
    if (files.has(`${parent}/package.json`)) return true;
  }
  return false;
}

/** Only domains and ancestors of library packages have to remain grouping folders. */
function libraryFolders(folders, files) {
  const groups = new Set();
  const packages = [];
  for (const folder of folders) {
    if (!folder.startsWith('libs/')) continue;
    if (dirname(folder) === 'libs') {
      groups.add(folder);
      continue;
    }
    if (!files.has(`${folder}/package.json`) || insidePackageContent(folder, files)) continue;
    packages.push(folder);
    for (let parent = dirname(folder); parent !== 'libs'; parent = dirname(parent)) {
      groups.add(parent);
    }
  }
  return { groups, packages };
}

/** Use the root workspace patterns so deeper packages cannot miss the repository checks. */
function matchesWorkspace(folder, patterns) {
  let included = false;
  for (const pattern of patterns) {
    const excluded = pattern.startsWith('!');
    const glob = excluded ? pattern.slice(1) : pattern;
    const relative = glob.replace(/^\.\//, '');
    if (matchesGlob(folder, relative.replace(/\/$/, ''))) included = !excluded;
  }
  return included;
}

/** Check only files visible to Git, including new packages and local removals. */
function checkLibraryWorkspaces(folders, files) {
  const { groups, packages } = libraryFolders(folders, files);
  const paths = new Set(folders);
  const problems = [];
  for (const folder of groups) {
    if (files.has(`${folder}/package.json`)) {
      problems.push(`${folder}/package.json belongs in a package below this grouping folder.`);
    }
    if (paths.has(`${folder}/src`)) {
      problems.push(`${folder}/src belongs in a package below this grouping folder.`);
    }
  }
  if (packages.length === 0) return problems;
  const root = JSON.parse(readFileSync('package.json', 'utf8'));
  const patterns = root.workspaces?.packages ?? root.workspaces ?? [];
  for (const folder of packages) {
    if (groups.has(folder)) continue;
    if (!paths.has(`${folder}/src`)) problems.push(`Missing source folder: ${folder}/src`);
    if (!matchesWorkspace(folder, patterns)) {
      problems.push(`${folder} does not match the root workspaces in package.json.`);
    }
  }
  return problems;
}

/** Keep durable guides readable without access to the issue tracker. */
function checkTicketReferences(readme) {
  const content = readFileSync(readme, 'utf8');
  const lines = content.split('\n');
  const problems = [];
  for (const [index, line] of lines.entries()) {
    if (ticketReference.test(line)) {
      problems.push(`Remove ticket or phase references from ${readme}:${index + 1}.`);
    }
  }
  return problems;
}

/** Accept a concise guide or an existing package guide for a group of related files. */
function checkFolder(folder, files, packageGuide) {
  const readme = `${folder}/README.md`;
  if (!files.has(readme)) return [`Missing README.md in folder: ${folder}`];
  const problems = checkTicketReferences(readme);
  const content = readFileSync(readme, 'utf8');
  if (!/^#\s+\S/.test(content)) problems.push(`${readme}: start with a title`);
  const sections = readSections(content);
  for (const section of sections) {
    if (!section.lines.join('').trim()) problems.push(`${readme}: empty section ${section.heading}`);
  }
  if (!packageGuide && !checkHeadings(sections)) {
    const opening = content.slice(content.indexOf('\n') + 1).split(/^ {0,3}##\s+/m)[0];
    if (!opening.trim() || !checkHeadings(sections, groupHeadings)) {
      problems.push(`${readme}: explain the purpose, then use ${groupHeadings.join(', ')}`);
    }
  }
  return problems;
}

const groupHeadings = [
  'What it is responsible for', 'Main files', 'How it connects', 'How to run or test it',
];

const requiredHeadings = [
  'What this is', 'Where it fits', 'What it is responsible for',
  'Processes it handles', 'How to run or test it', 'Where to read more',
];

/** Ignore example headings inside fenced code when deciding where a section ends. */
export function readSections(content) {
  const sections = [];
  let fence;
  let diagram;
  for (const line of content.split('\n')) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] &&
          marker[1].length >= fence.length && marker[2].trim() === '') {
        if (diagram?.trim()) sections.at(-1).diagram = true;
        fence = undefined;
        diagram = undefined;
      } else if (diagram !== undefined) {
        diagram += line;
      }
    } else if (marker) {
      fence = marker[1];
      if (marker[2].trim() === 'mermaid' && sections.length) diagram = '';
    } else {
      const heading = /^ {0,3}##[ \t]+(.+?)\s*#*\s*$/.exec(line);
      if (heading) {
        const section = { heading: heading[1], lines: [] };
        sections.push(section);
        continue;
      }
    }
    if (sections.length > 0) {
      const section = sections.at(-1);
      section.lines.push(line);
    }
  }
  return sections;
}

/** Keep navigation predictable and allow the optional package folder index. */
function checkHeadings(sections, expected = requiredHeadings) {
  const actual = [];
  for (const section of sections) {
    actual.push(section.heading);
  }
  if (actual.length === 7 && actual[5] === 'Folders') {
    actual.splice(5, 1);
  }
  if (actual.length !== expected.length) {
    return false;
  }
  for (const [index, heading] of expected.entries()) {
    if (actual[index] !== heading) {
      return false;
    }
  }
  return true;
}

/** Compare visible words even when the opening sentence wraps or contains links. */
function normaliseText(text) {
  const withoutLinks = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  const withoutCode = withoutLinks.replace(/`+/g, '');
  const joined = withoutCode.replace(/\s+/g, ' ');
  const trimmed = joined.trim();
  return trimmed.replace(/\.$/, '');
}

/** Keep the package description in sync with what readers see first. */
function checkOpening(readme, sections) {
  const manifest = `${dirname(readme)}/package.json`;
  if (!existsSync(manifest)) {
    return true;
  }
  const { description } = JSON.parse(readFileSync(manifest, 'utf8'));
  if (!description) {
    return true;
  }
  const summary = sections.find(isSummary);
  if (!summary) {
    return false;
  }
  const opening = normaliseText(summary.lines.join(' '));
  const expected = normaliseText(description);
  if (!opening.startsWith(expected)) {
    return false;
  }
  return /^(?:[.\s]|$)/.test(opening.slice(expected.length));
}

/** Find the purpose section independently of any extra or misplaced headings. */
function isSummary(section) {
  return section.heading === 'What this is';
}

/** Avoid charging a guide an extra line for its final newline. */
function countLines(content) {
  const lines = content.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  return lines.length;
}

/** Report the actual size so maintainers can track progress towards the limit. */
function checkLength(content, limit) {
  const count = countLines(content);
  if (count > limit) {
    return count;
  }
  return undefined;
}

/** Keep the explanation short even when paragraphs contain blank lines. */
function checkSummary(sections) {
  const summary = sections.find(isSummary);
  if (!summary) {
    return undefined;
  }
  let count = 0;
  for (const line of summary.lines) {
    if (line.trim() !== '') {
      count++;
    }
  }
  if (count > 10) {
    return count;
  }
  return undefined;
}

/** Check for a complete diagram in the section describing the package's neighbours. */
function hasDiagram(section) {
  return section.heading === 'Where it fits' && section.diagram;
}

/** Collect package guide failures for comparison with the previous exceptions. */
function checkPackage(readme) {
  const content = readFileSync(readme, 'utf8');
  const sections = readSections(content);
  const problems = [];
  if (!checkHeadings(sections)) {
    const problem = { file: readme, rule: 'headings' };
    problems.push(problem);
  }
  if (!sections.some(hasDiagram)) {
    problems.push({ file: readme, rule: 'diagram' });
  }
  if (!checkOpening(readme, sections)) {
    const problem = { file: readme, rule: 'opening' };
    problems.push(problem);
  }
  const summary = checkSummary(sections);
  if (summary) {
    const problem = { file: readme, rule: 'summary', count: summary };
    problems.push(problem);
  }
  const length = checkLength(content, 150);
  if (length) {
    const problem = { file: readme, rule: 'length', count: length };
    problems.push(problem);
  }
  return problems;
}

/** Match each exception to one rule in one file. */
function findEntry(entries, expected) {
  /** Keep different rules on the same guide independent. */
  function matches(entry) {
    return entry.file === expected.file && entry.rule === expected.rule;
  }
  return entries.find(matches);
}

/** Reject new failures and stale exceptions after a guide improves. */
function checkBaseline(listed, actual) {
  const problems = [];
  for (const entry of actual) {
    const allowed = findEntry(listed, entry);
    const label = `${entry.file}: ${entry.rule}`;
    if (!allowed) {
      problems.push(`${label}: ${entry.count ?? 'failed'} (unlisted offender)`);
    } else if (entry.rule === 'length' || entry.rule === 'summary') {
      const problem = mustNotRise(label, allowed.count, entry.count);
      if (problem) {
        problems.push(problem);
      }
    }
  }
  for (const entry of listed) {
    if (!findEntry(actual, entry)) {
      problems.push(`${entry.file}: ${entry.rule}: remove the passing baseline entry`);
    }
  }
  return problems;
}

/** Prevent a larger allowance from concealing new documentation debt. */
function compareWithBase(listed) {
  if (!baseCommit()) {
    return [];
  }
  const previous = readAtBase(baselinePath);
  // Allow the first ledger; later commits may only remove entries or lower counts.
  if (previous === undefined) {
    return [];
  }
  const before = JSON.parse(previous);
  validateBaseline(before);
  const problems = [];
  for (const entry of listed) {
    const old = findEntry(before, entry);
    const label = `${entry.file}: ${entry.rule}`;
    if (!old) {
      problems.push(`${label}: new baseline entry`);
    } else if (entry.count !== undefined) {
      const problem = mustNotRise(label, old.count, entry.count);
      if (problem) {
        problems.push(problem);
      }
    }
  }
  return problems;
}

/** Reject duplicate rules and invalid counts before trusting the recorded limits. */
function validateBaseline(entries) {
  if (!Array.isArray(entries)) {
    throw new Error('Invalid README baseline: expected a list');
  }
  const seen = new Set();
  const limits = { length: 150, summary: 10, 'robot-length': 1500 };
  for (const entry of entries) {
    const key = `${entry.file}:${entry.rule}`;
    const limit = limits[entry.rule];
    const knownRule = entry.rule === 'headings' || entry.rule === 'opening' || limit !== undefined;
    if (typeof entry.file !== 'string' || !knownRule || seen.has(key)) {
      throw new Error(`Invalid baseline entry: ${key}`);
    }
    if (limit !== undefined && (!Number.isSafeInteger(entry.count) || entry.count <= limit)) {
      throw new Error(`Invalid baseline entry count: ${key}`);
    }
    if (limit === undefined && entry.count !== undefined) {
      throw new Error(`Invalid baseline entry count: ${key}`);
    }
    seen.add(key);
  }
}

/** Report all affected folders together so a move can be fixed in one pass. */
function main() {
  const files = workingFiles();
  const folders = collectFolders(files);
  const problems = checkLibraryWorkspaces(folders, files);
  const violations = [];
  for (const folder of folders) {
    const packageGuide = needsPackageGuide(folder, files);
    problems.push(...checkFolder(folder, files, packageGuide));
    const readme = `${folder}/README.md`;
    if (packageGuide && files.has(readme)) {
      violations.push(...checkPackage(readme));
    }
  }
  for (const file of files) {
    const group = file.split('/')[0];
    if (packageGroups.has(group) && file.endsWith('/README.robot.md') && existsSync(file)) {
      const length = checkLength(readFileSync(file, 'utf8'), 1500);
      if (length) {
        const violation = { file, rule: 'robot-length', count: length };
        violations.push(violation);
      }
    }
  }
  const listed = JSON.parse(readFileSync(baselinePath, 'utf8'));
  validateBaseline(listed);
  problems.push(...checkBaseline(listed, violations));
  problems.push(...compareWithBase(listed));
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(`${folders.length} folder guides pass. README exceptions match the baseline.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
