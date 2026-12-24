import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commitBase } from './test/support/git-repository.mjs';
import { afterEach, beforeEach, expect, test } from 'vitest';

const checker = fileURLToPath(new URL('./check-folder-readmes.mjs', import.meta.url));
let repository;
const headings = [
  'What this is', 'Where it fits', 'What it is responsible for',
  'Processes it handles', 'How to run or test it', 'Where to read more',
];

function packageReadme() {
  const lines = ['# Example', ''];
  for (const heading of headings) {
    lines.push(`## ${heading}`, '', 'Example package.', '');
    if (heading === 'Where it fits') lines.push('```mermaid', 'flowchart LR', '  a --> b', '```', '');
  }
  return lines.join('\n');
}
const validReadme = packageReadme();
const groupGuide = [
  '# Handlers', 'Run saved tasks.', '## What it is responsible for', 'Retry failed tasks.',
  '## Main files', 'Start with worker.ts.', '## How it connects', 'Reads queued work.',
  '## How to run or test it', 'Run npm test.',
].join('\n');

function createRepository() {
  repository = mkdtempSync(join(tmpdir(), 'folder-readmes-'));
  const options = { cwd: repository, encoding: 'utf8' };
  execFileSync('git', ['init', '--quiet'], options);
  writeFile('package.json', JSON.stringify({ workspaces: ['libs/*/*', 'libs/*/*/*'] }));
  writeFile('scripts/readme-baseline.json', '[]');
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

function runCheck(base = '') {
  const env = { ...process.env, BASE_SHA: base };
  const options = { cwd: repository, encoding: 'utf8', env };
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

function refusesShortPackageGuides() {
  const files = nestedFiles();
  files['libs/example/README.md'] = groupGuide;
  files['libs/example/main/README.md'] = groupGuide;
  files[`${nestedPackage}/README.md`] = groupGuide;
  trackFiles(files);

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('libs/example/README.md: headings');
  expect(result.stderr).toContain('libs/example/main/README.md: headings');
  expect(result.stderr).toContain(`${nestedPackage}/README.md: headings`);
}

test('requires full guides for a domain without a manifest, main and its nested packages',
  refusesShortPackageGuides);

function checksEachPackageGuide() {
  const files = nestedFiles();
  files['libs/example/main/README.md'] = validReadme.replace('```mermaid', '```text');
  files[`${nestedPackage}/README.md`] = summaryWithLines(11);
  trackFiles(files);
  const description = JSON.stringify({ description: 'Set up personal assistants.' });
  writeFile(`${nestedPackage}/package.json`, description);

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('libs/example/main/README.md: diagram');
  expect(result.stderr).toContain(`${nestedPackage}/README.md: opening`);
  expect(result.stderr).toContain(`${nestedPackage}/README.md: summary: 11`);
  expect(result.stderr).not.toContain('libs/example/README.md: opening');
}

test('checks each package diagram, description and summary at its own depth',
  checksEachPackageGuide);

function checksNewManifest(group) {
  const files = {
    [`${group}/example/README.md`]: validReadme,
    [`${group}/example/worker/README.md`]: groupGuide,
  };
  trackFiles(files);
  writeFile(`${group}/example/worker/package.json`, manifest);

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${group}/example/worker/README.md: headings`);
}

test.each(packageGroups)('recognises new nested packages under %s before staging', checksNewManifest);

function checksNestedGuideBaselines() {
  const files = nestedFiles();
  files[`${nestedPackage}/README.md`] = readmeWithLines(151);
  files[`${nestedPackage}/README.robot.md`] = 'Detail.\n'.repeat(1501);
  trackFiles(files);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${nestedPackage}/README.md: length: 151`);
  expect(result.stderr).toContain(`${nestedPackage}/README.robot.md: robot-length: 1501`);

  writeBaseline([
    { file: `${nestedPackage}/README.md`, rule: 'length', count: 151 },
    { file: `${nestedPackage}/README.robot.md`, rule: 'robot-length', count: 1501 },
  ]);
  const base = commitBase(repository);
  expect(runCheck(base).status).toBe(0);

  writeFile(`${nestedPackage}/README.md`, readmeWithLines(152));
  writeFile(`${nestedPackage}/README.robot.md`, 'Detail.\n'.repeat(1500));
  const changed = runCheck(base);
  expect(changed.status).toBe(1);
  expect(changed.stderr).toContain(`${nestedPackage}/README.md: length rose from 151 to 152`);
  expect(changed.stderr).toContain(`${nestedPackage}/README.robot.md: robot-length: remove`);
}

test('keeps both nested guide limits and their baseline exceptions tied to the exact file',
  checksNestedGuideBaselines);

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

function refusesEmptyGuide() {
  trackFiles({
    'scripts/README.md': '# Title only',
    'scripts/helpers/README.md': groupGuide.replace('Start with worker.ts.', ''),
    'libs/example/README.md': validReadme.replace('```mermaid', '```text'),
    'libs/empty/README.md': validReadme.replace('flowchart LR\n  a --> b', ''),
  });
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('scripts/README.md: explain the purpose');
  expect(result.stderr).toContain('scripts/helpers/README.md: empty section Main files');
  expect(result.stderr).toContain('libs/example/README.md: diagram');
  expect(result.stderr).toContain('libs/empty/README.md: diagram');
}

test('requires purpose, filled sections and a package diagram', refusesEmptyGuide);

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

const ticketReferences = ['#123', 'P3-5', 'phase 3', 'PR 12', 'Phase 3', 'pr 12'];

function rejectsTicketReference(reference) {
  const files = {
    'infra/example/README.md': validReadme,
    'infra/example/settings/README.md': `# Settings\n\nAdded in ${reference}.\n`,
  };
  trackFiles(files);

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('infra/example/settings/README.md:3');
  expect(result.stderr).toContain('Remove ticket or phase references');
}

test.each(ticketReferences)('refuses %s in a folder README', rejectsTicketReference);

function checksExistingPackageAndSourceReadmes() {
  const files = {
    'tools/example/README.md': '# Example\n\nSee #123.\n',
    'tools/example/src/README.md': '# Source\n\nAdded in PR 12.\n',
  };
  trackFiles(files);

  const result = runCheck();

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('tools/example/README.md:3');
  expect(result.stderr).toContain('tools/example/src/README.md:3');
}

test('also checks existing package and top-level src READMEs', checksExistingPackageAndSourceReadmes);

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

function rejectsWrongHeadingOrder() {
  const content = validReadme.replace('## Where it fits', '## Folders');
  trackFiles({ 'libs/example/README.md': content });
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('libs/example/README.md: headings');
}

test('refuses a wrong package heading order', rejectsWrongHeadingOrder);

function rejectsDifferentOpening() {
  const files = nestedFiles();
  files['libs/example/main/package.json'] = JSON.stringify({ description: 'Another package.' });
  trackFiles(files);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('libs/example/main/README.md: opening');
}

test('refuses an opening different from the package description', rejectsDifferentOpening);

function readmeWithLines(count) {
  const lines = validReadme.trimEnd().split('\n');
  while (lines.length < count) lines.push('More detail.');
  return `${lines.join('\n')}\n`;
}

function rejectsLongReadme() {
  trackFiles({ 'libs/example/README.md': readmeWithLines(151) });
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('libs/example/README.md: length: 151');
}

test('refuses a package README with 151 lines', rejectsLongReadme);

function summaryWithLines(count) {
  const extra = 'Change note.\n'.repeat(count - 1);
  return validReadme.replace('Example package.\n', `Example package.\n${extra}`);
}

function rejectsChangeNotes() {
  trackFiles({ 'libs/example/README.md': summaryWithLines(11) });
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('libs/example/README.md: summary: 11');
}

test('refuses 11 non-blank lines under What this is', rejectsChangeNotes);

function rejectsLongRobotReadme() {
  const files = {
    'libs/example/README.md': validReadme,
    'libs/example/README.robot.md': 'Detail.\n'.repeat(1501),
  };
  trackFiles(files);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('libs/example/README.robot.md: robot-length: 1501');
}

test('refuses a robot README with 1501 lines', rejectsLongRobotReadme);

function writeBaseline(entries) {
  writeFile('scripts/readme-baseline.json', JSON.stringify(entries));
}

function allowsListedOffenders() {
  const files = {
    'libs/example/README.md': readmeWithLines(151),
    'libs/example/README.robot.md': 'Detail.\n'.repeat(1700),
  };
  trackFiles(files);
  writeBaseline([
    { file: 'libs/example/README.md', rule: 'length', count: 151 },
    { file: 'libs/example/README.robot.md', rule: 'robot-length', count: 1501 },
  ]);
  const result = runCheck();
  expect(result.status, result.stderr).toBe(0);
}

test('allows listed offenders and lets listed robot files grow', allowsListedOffenders);

function refusesListedGrowth() {
  trackFiles({ 'libs/example/README.md': readmeWithLines(152) });
  writeBaseline([{ file: 'libs/example/README.md', rule: 'length', count: 151 }]);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('length rose from 151 to 152');
}

test('refuses a listed package README growing by one line', refusesListedGrowth);

function refusesPassingEntry() {
  trackFiles({ 'libs/example/README.md': validReadme });
  writeBaseline([{ file: 'libs/example/README.md', rule: 'headings' }]);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('remove the passing baseline entry');
}

test('requires removal of an entry whose file now passes', refusesPassingEntry);

function refusesNewBaselineEntry() {
  trackFiles({ 'libs/example/README.md': validReadme });
  const base = commitBase(repository);
  writeFile('libs/example/README.md', readmeWithLines(151));
  writeBaseline([{ file: 'libs/example/README.md', rule: 'length', count: 151 }]);
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry');
}

test('refuses a new entry against the base commit', refusesNewBaselineEntry);

function refusesRaisedCount() {
  trackFiles({ 'libs/example/README.md': readmeWithLines(151) });
  writeBaseline([{ file: 'libs/example/README.md', rule: 'length', count: 151 }]);
  const base = commitBase(repository);
  writeBaseline([{ file: 'libs/example/README.md', rule: 'length', count: 152 }]);
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('length rose from 151 to 152');
}

test('refuses a recorded number rising against the base', refusesRaisedCount);

function skipsMissingBase() {
  trackFiles({ 'libs/example/README.md': readmeWithLines(151) });
  writeBaseline([{ file: 'libs/example/README.md', rule: 'length', count: 151 }]);
  const result = runCheck();
  expect(result.status, result.stderr).toBe(0);
}

test('skips comparison when no base commit exists', skipsMissingBase);

function allowsOptionalFoldersAndFencedHeadings(marker) {
  const folders = validReadme.replace('## Where to read more', '## Folders\n\nSource files.\n\n## Where to read more');
  const content = folders.replace('## Where it fits', `${marker}md\n## Ignored\n${marker}\n\n## Where it fits`);
  trackFiles({ 'libs/example/README.md': content });
  const result = runCheck();
  expect(result.status, result.stderr).toBe(0);
}

test.each(['```', '~~~~'])(
  'allows Folders before the final heading and ignores headings inside %s fences',
  allowsOptionalFoldersAndFencedHeadings,
);

function allowsWrappedOpening() {
  const content = validReadme.replace('Example package.', '[Example](./README.md)\n`package`');
  const files = nestedFiles();
  files['libs/example/main/README.md'] = content;
  trackFiles(files);
  const result = runCheck();
  expect(result.status, result.stderr).toBe(0);
}

test('joins wrapped opening lines and removes link, code and final full-stop markup',
  allowsWrappedOpening);

function allowsExactLimits() {
  const content = readmeWithLines(120);
  const extra = '\nChange note.\n'.repeat(9);
  const summary = content.replace('Example package.', `Example package.${extra}`);
  const files = {
    'libs/example/README.md': readmeWithLines(150),
    'libs/example/README.robot.md': 'Detail.\n'.repeat(1500),
    'libs/summary/README.md': summary,
  };
  trackFiles(files);
  const result = runCheck();
  expect(result.status, result.stderr).toBe(0);
}

test('allows 150 package lines, 10 non-blank summary lines and 1500 robot lines', allowsExactLimits);

function refusesInvalidBaseline() {
  trackFiles({ 'libs/example/README.md': readmeWithLines(151) });
  writeBaseline([{ file: 'libs/example/README.md', rule: 'length', count: 'unlimited' }]);
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Invalid baseline entry');
}

test('refuses an invalid recorded number instead of bypassing the cap', refusesInvalidBaseline);
