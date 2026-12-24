/** @file Check Protocol contracts in every workspace, including tests added before staging. */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { dirname } from 'node:path/posix';

import ts from 'typescript';

import { workingTree } from './quality-files.mjs';

const protocol = 'libs/protocol';
const source = /\.(?:[cm]?ts|tsx)$/u;

/** Keep fixture manifests inside a package with the surrounding tests. */
function selected(path)
{
  if (source.test(path))
    return true;
  return /\/(?:package|tsconfig)\.json$/u.test(path) && !/\/(?:src|tests?|fixtures)\//u.test(path);
}

/** Keep checking independent projects when one package contains an unsafe type. */
function check(script, ...args)
{
  const tool = resolve(import.meta.dirname, '..', script);
  const result = spawnSync(process.execPath, [tool, ...args], { stdio: 'inherit' });
  if (result.error)
    throw result.error;
  if (result.status !== 0)
    process.exitCode = 1;
}

/** Explain a failure to read a project before trying to inspect its inputs. */
function invalidConfig(diagnostic)
{
  throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
}

/** Use TypeScript to resolve inherited settings, includes and exclusions. */
function inputs(config)
{
  const host = { ...ts.sys, onUnRecoverableConfigFileDiagnostic: invalidConfig };
  const project = ts.getParsedCommandLineOfConfigFile(resolve(config), {}, host);
  if (project.errors.length)
    invalidConfig(project.errors[0]);
  if (!project.options.strict || project.options.noImplicitAny === false)
    throw new Error(config + ' must enable strict TypeScript checks including noImplicitAny.');
  return new Set(project.fileNames);
}

/** A parent project's broad include cannot compensate for a missing child project or file. */
function projects(tree)
{
  const packages = new Map();
  for (const path of tree.keys())
  {
    if (!path.endsWith('/package.json'))
      continue;
    const folder = dirname(path);
    const config = folder + '/tsconfig.json';
    if (!tree.has(config))
      throw new Error('Missing Protocol project ' + config);
    packages.set(folder, inputs(config));
  }
  for (const path of tree.keys())
  {
    if (!source.test(path))
      continue;
    let folder = dirname(path);
    while (!packages.has(folder) && folder !== protocol)
      folder = dirname(folder);
    if (!packages.has(folder))
      throw new Error('No Protocol package owns ' + path);
    if (!packages.get(folder).has(resolve(path)))
      throw new Error(folder + '/tsconfig.json omits ' + path);
  }
  return packages.keys();
}

const tree = workingTree(selected, [protocol]);
const folders = projects(tree);
check('check-typescript-style.mjs', '--contracts', protocol);
for (const folder of folders)
  check('audit-inferred-types.mjs', '--check', folder + '/tsconfig.json');
