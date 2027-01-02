import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

const checker = fileURLToPath(new URL('./check-folder-readmes.mjs', import.meta.url));
let repository;
const validReadme = '# Example\n\nExample package.\n';
const groupGuide = '# Handlers\n\nRun saved tasks.\n';

function createRepository() {
  repository = mkdtempSync(join(tmpdir(), 'folder-readmes-'));
  const options = { cwd: repository, encoding: 'utf8' };
  execFileSync('git', ['init', '--quiet'], options);
  writeFile('package.json', JSON.stringify({ workspaces: ['libs/*/*', 'libs/*/*/*'] }));
  for (const area of [...packageGroups, 'scripts']) writeFile(`${area}/README.md`, groupGuide);
}

function removeRepository() {
  const options = { recursive: true, force: true };
  rmSync(repository, options);
}

function writeFile(path, content) {
  const target = join(repository, path);
  const options = { recursive: true };
  mkdirSync(dirname(target), options);
  writeFileSync(target, content);
}

function trackFiles(files) {
  for (const [path, content] of Object.entries(files)) {
    writeFile(path, content);
  }
  const options = { cwd: repository, encoding: 'utf8' };
  execFileSync('git', ['add', '--all'], options);
}

function runCheck()
{
  const options = { cwd: repository, encoding: 'utf8' };
  return spawnSync(process.execPath, [checker], options);
}

beforeEach(createRepository);
afterEach(removeRepository);

function reportsEveryMissingFolder() {
  const files = {
    'apps/example/README.md': validReadme,
    'apps/example/src/chat/history/messages.ts': '',
    'apps/example/assets/icons/logo.svg': '',
  };
  trackFiles(files);

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Missing README.md in folder: apps/example/src/chat\n');
  expect(result.stderr).toContain('Missing README.md in folder: apps/example/src/chat/history\n');
  expect(result.stderr).toContain('Missing README.md in folder: apps/example/assets\n');
  expect(result.stderr).toContain('Missing README.md in folder: apps/example/assets/icons\n');
}

test('names every folder missing its README, including parent folders', reportsEveryMissingFolder);

const packageGroups = ['apps', 'libs', 'infra', 'tools', 'tests'];

function requiresPackageReadme(group) {
  const files = { [`${group}/example/code.ts`]: '' };
  trackFiles(files);

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`Missing README.md in folder: ${group}/example\n`);
}

test.each(packageGroups)('requires the package or tool README under %s', requiresPackageReadme);

const nestedPackage = 'libs/example/personal/onboarding';
const manifest = JSON.stringify({ description: 'Example package.' });

/** Keep domain and package guides distinct from the folders grouping them. */
function nestedFiles() {
  return {
    'libs/example/README.md': validReadme,
    'libs/example/main/package.json': manifest,
    'libs/example/main/README.md': validReadme,
    'libs/example/main/src/README.md': groupGuide,
    'libs/example/personal/README.md': groupGuide,
    [`${nestedPackage}/package.json`]: manifest,
    [`${nestedPackage}/README.md`]: validReadme,
    [`${nestedPackage}/src/README.md`]: groupGuide,
  };
}

function acceptsGroupedPackages() {
  const files = nestedFiles();
  files['.gitignore'] = 'libs/example/personal/package.json';
  trackFiles(files);
  writeFile('libs/example/personal/package.json', manifest);

  const result = runCheck();

  expect(result.status, result.stderr).toBe(0);
}

test('allows short guides between packages and ignores untracked build manifests',
  acceptsGroupedPackages);

function refusesLibraryGroupWorkspace(folder) {
  trackFiles(nestedFiles());
  writeFile(`${folder}/package.json`, manifest);
  writeFile(`${folder}/src/README.md`, groupGuide);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${folder}/package.json belongs in a package`);
  expect(result.stderr).toContain(`${folder}/src belongs in a package`);
}

test.each(['libs/example', 'libs/example/personal'])(
  'keeps source and manifests out of the grouping folder %s', refusesLibraryGroupWorkspace);

function refusesStandaloneDomainSource() {
  trackFiles({
    'libs/example/README.md': validReadme,
    'libs/example/src/README.md': groupGuide,
  });
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('libs/example/src belongs in a package');
}

test('refuses a domain source root even before peers exist', refusesStandaloneDomainSource);

function refusesDistantGroupSource() {
  const files = nestedFiles();
  const group = 'libs/example/teams';
  const leaf = `${group}/personal/preferences`;
  files['package.json'] = JSON.stringify({ workspaces: ['libs/**'] });
  files[`${group}/README.md`] = groupGuide;
  files[`${group}/src/README.md`] = groupGuide;
  files[`${group}/personal/README.md`] = groupGuide;
  files[`${leaf}/README.md`] = validReadme;
  files[`${leaf}/package.json`] = manifest;
  files[`${leaf}/src/README.md`] = groupGuide;
  trackFiles(files);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${group}/src belongs in a package`);
  expect(result.stderr).not.toContain(leaf);
}

test('checks ancestors beyond a package’s immediate parent', refusesDistantGroupSource);

function requiresLibrarySource() {
  trackFiles(nestedFiles());
  rmSync(join(repository, nestedPackage, 'src/README.md'));
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`Missing source folder: ${nestedPackage}/src`);
}

test('checks the working files for a source root at each library package', requiresLibrarySource);

function checksWorkspaceMembership(workspaces) {
  const files = nestedFiles();
  files['package.json'] = JSON.stringify({ workspaces });
  trackFiles(files);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${nestedPackage} does not match the root workspaces`);
  expect(result.stderr).not.toContain('libs/example/main');
}

test.each([
  [['apps/*', 'libs/*/*']],
  [['libs/**', '!libs/*/personal/*']],
])('refuses a package outside the root workspace patterns %j', checksWorkspaceMembership);

function acceptsDeclaredLibraryPackages() {
  const files = nestedFiles();
  files['package.json'] = JSON.stringify({ workspaces: ['./libs/*/main/', nestedPackage] });
  files['libs/example/notes/README.md'] = groupGuide;
  files['libs/example/main/test/README.md'] = groupGuide;
  files['libs/example/main/test/fixture/README.md'] = validReadme;
  files['libs/example/main/test/fixture/package.json'] = manifest;
  files['apps/example/README.md'] = validReadme;
  files['apps/example/package.json'] = manifest;
  trackFiles(files);
  const result = runCheck();
  expect(result.status, result.stderr).toBe(0);
}

test('accepts explicit workspaces and leaves test fixtures, other folders and apps alone',
  acceptsDeclaredLibraryPackages);

function acceptsDifferentGuideFormats()
{
  const files = nestedFiles();
  files['libs/example/README.md'] = 'A member can return to the survey at any time.';
  files['libs/example/main/README.md'] = groupGuide;
  files[`${nestedPackage}/README.md`] = [
    '# Personal onboarding',
    '## Which page opens after sign-in?',
    '```mermaid', 'flowchart TD', '  signIn --> review', '```',
    '## How does confirmation work?',
    '```mermaid', 'sequenceDiagram', '  Server->>Store: Save answer', '```',
    'Details about #123 and phase 3.',
    'More detail.\n'.repeat(151),
  ].join('\n');
  files[`${nestedPackage}/README.robot.md`] = 'Contract details.\n'.repeat(1501);
  trackFiles(files);

  const result = runCheck();

  expect(result.status, result.stderr).toBe(0);
}

test('leaves headings, wording, diagrams and length to reviewers', acceptsDifferentGuideFormats);

function checksNewManifest(group)
{
  trackFiles({ [`${group}/example/README.md`]: validReadme });
  writeFile(`${group}/example/worker/package.json`, manifest);

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`Missing README.md in folder: ${group}/example/worker\n`);
}

test.each(packageGroups)('recognises new nested packages under %s before staging', checksNewManifest);

const excludedFolders = [
  'dist', 'coverage', 'node_modules', '.angular', 'out-tsc',
];

function skipsExcludedFolder(folder) {
  const files = {
    'libs/example/README.md': validReadme,
    [`libs/example/${folder}/nested/file.ts`]: '',
    'libs/example/main/README.md': validReadme,
    'libs/example/main/package.json': manifest,
    'libs/example/main/src/README.md': groupGuide,
    [`libs/example/main/src/${folder}/nested/file.ts`]: '',
  };
  trackFiles(files);

  const result = runCheck();

  expect(result.status, result.stderr).toBe(0);
}

test.each(excludedFolders)('allows %s folders and everything inside them', skipsExcludedFolder);

function requiresReadmeForExcludedPackageName(folder) {
  const files = { [`libs/${folder}/index.ts`]: '' };
  trackFiles(files);

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`Missing README.md in folder: libs/${folder}\n`);
}

test.each(excludedFolders)(
  'requires a package README even when the package is called %s',
  requiresReadmeForExcludedPackageName,
);

function requiresTrackedReadmeOnDisk() {
  const files = {
    'libs/example/README.md': validReadme,
    'libs/example/index.ts': '',
  };
  trackFiles(files);
  rmSync(join(repository, 'libs/example/README.md'));

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Missing README.md in folder: libs/example\n');
}

test('reports a tracked README removed from disk as missing', requiresTrackedReadmeOnDisk);

function requiresGroup(folder) {
  trackFiles({ 'libs/example/README.md': validReadme, [`libs/example/${folder}/file.ts`]: '' });
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`Missing README.md in folder: libs/example/${folder}\n`);
}

test.each(['src', 'test', 'tests', '__tests__', 'fixtures', '__snapshots__'])(
  'requires a guide for %s', requiresGroup);

function refusesEmptyGuides()
{
  const files = nestedFiles();
  files['scripts/README.md'] = '   \n\t';
  files['libs/example/README.md'] = '';
  files[`${nestedPackage}/README.robot.md`] = '\r\n';
  trackFiles(files);

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Empty guide: scripts/README.md');
  expect(result.stderr).toContain('Empty guide: libs/example/README.md');
  expect(result.stderr).toContain(`Empty guide: ${nestedPackage}/README.robot.md`);
}

test('reports blank human and technical guides together', refusesEmptyGuides);

function requiresNestedSourceReadme() {
  const files = {
    'libs/example/README.md': validReadme,
    'libs/example/model/README.md': '# Model\n',
    'libs/example/model/src/index.ts': '',
  };
  trackFiles(files);

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Missing README.md in folder: libs/example/model/src\n');
}

test('requires a README for src folders below another folder', requiresNestedSourceReadme);

function includesLocalFiles() {
  const files = {
    'apps/example/README.md': validReadme,
    'apps/example/folder with spaces/README.md': groupGuide,
    'apps/example/folder with spaces/config.ts': '',
    'docs/notes/history.txt': '',
    'scripts/helpers/helper.mjs': '',
    'scripts/helpers/README.md': groupGuide,
    '.gitignore': 'apps/example/generated/',
  };
  trackFiles(files);
  writeFile('apps/example/generated/file.ts', '');
  writeFile('apps/example/local-only/file.ts', '');
  expect(runCheck().stderr).toContain('Missing README.md in folder: apps/example/local-only');
  writeFile('apps/example/local-only/README.md', groupGuide);

  const result = runCheck();

  expect(result.status, result.stderr).toBe(0);
}

test('includes new folders, respects ignores and supports spaces in paths', includesLocalFiles);
