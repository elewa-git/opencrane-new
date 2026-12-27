/** @file Check guide presence and the library workspace layout for files visible to Git. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, matchesGlob } from 'node:path';

const packageGroups = new Set(['apps', 'libs', 'infra', 'tools', 'tests']);
const excludedFolders = new Set([
  'dist', 'coverage', 'node_modules', '.angular', 'out-tsc',
]);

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

/** Require a human guide in each folder and flag blank guides of either kind. */
function checkFolder(folder, files)
{
  const problems = [];
  const human = `${folder}/README.md`;
  const technical = `${folder}/README.robot.md`;
  if (!files.has(human))
    problems.push(`Missing README.md in folder: ${folder}`);
  for (const path of [human, technical])
  {
    if (files.has(path) && !readFileSync(path, 'utf8').trim())
      problems.push(`Empty guide: ${path}`);
  }
  return problems;
}

/** Report all affected folders together so a move can be fixed in one pass. */
function main()
{
  const files = workingFiles();
  const folders = collectFolders(files);
  const problems = checkLibraryWorkspaces(folders, files);
  for (const folder of folders)
    problems.push(...checkFolder(folder, files));
  if (problems.length > 0)
  {
    console.error(problems.join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(`${folders.length} folder guides pass.`);
}

main();
