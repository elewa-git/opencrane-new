/** @file Give the same TypeScript compiler either the saved source tree or the proposed changes. */
import { createRequire } from 'node:module';
import { dirname, relative, resolve } from 'node:path';

import ts from 'typescript';

import { movedDependencies } from './style-dependencies.mjs';

const webProjects = [
  'apps/web/tsconfig.app.json',
  'apps/web/tsconfig.spec.json',
  'apps/web/test/tsconfig.json',
  'apps/web/test/pages/tsconfig.json',
];

/** Every Web file must belong to a project checked by the stricter browser compiler gate. */
export function requireWebCoverage(files)
{
  const remaining = new Set();
  for (const file of files.keys())
  {
    if (file.startsWith('apps/web/') && /\.(?:[cm]?ts|tsx)$/u.test(file))
      remaining.add(file);
  }
  if (!remaining.size)
    return;
  const load = createRequire(new URL('../apps/web/package.json', import.meta.url));
  const browser = load('typescript');
  for (const config of webProjects)
  {
    if (!files.has(config))
      continue;
    const host = { ...browser.sys, onUnRecoverableConfigFileDiagnostic: configurationError };
    const project = browser.getParsedCommandLineOfConfigFile(resolve(config), {}, host);
    for (const file of project.fileNames)
      remaining.delete(relative(process.cwd(), file));
  }
  if (remaining.size)
    throw new Error('Web compiler gates miss these files: ' + [...remaining].join(', '));
}

/** Configuration errors prevent an accurate inventory. */
function configurationError(error)
{
  throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
}

/** Resolve each workspace through the exports from its own revision, including moved packages. */
function workspacePaths(files)
{
  const paths = {};
  for (const [file, text] of files)
  {
    if (!file.endsWith('/package.json'))
      continue;
    const manifest = JSON.parse(text);
    if (!manifest.name?.startsWith('@opencrane/'))
      continue;
    const entries = typeof manifest.exports === 'string' ? { '.': manifest.exports } : manifest.exports;
    for (const [name, target] of Object.entries(entries ?? {}))
    {
      if (typeof target !== 'string' || !target.startsWith('./'))
        continue;
      paths[manifest.name + name.slice(1)] = [resolve(dirname(file), target)];
    }
  }
  return paths;
}

/** Keep obsolete product files out of the saved revision while using installed external types. */
function inRepository(file)
{
  const name = relative(process.cwd(), file);
  if (name.includes('/node_modules/'))
    return false;
  return name === 'vitest.config.ts' ||
    /^(?:apps|libs|tests|infra|tools|scripts|spikes)\//u.test(name);
}

/** Let the compiler resolve relative imports even when a former directory is gone. */
function directories(files)
{
  const result = new Set();
  for (const file of files.keys())
  {
    let path = dirname(file);
    while (path !== '.' && !result.has(path))
    {
      result.add(path);
      path = dirname(path);
    }
  }
  return result;
}

/** Use the snapshot for local modules and installed packages for external declarations. */
function compilerHost(files, options, installed = files)
{
  const host = ts.createCompilerHost(options, true);
  const folders = directories(files);
  const locate = movedDependencies(files, installed, folders);

  /** Hide new and removed files from the other revision's module resolver. */
  function fileExists(file)
  {
    if (file.includes('/node_modules/@opencrane/'))
      return false;
    if (inRepository(file))
      return files.has(relative(process.cwd(), file));
    return host.fileExists(locate(file));
  }

  /** Keep old folders visible to TypeScript's module resolution. */
  function directoryExists(folder)
  {
    return folders.has(relative(process.cwd(), folder)) || host.directoryExists(locate(folder));
  }

  /** Read local package metadata from the same tree as the importing file. */
  function readFile(file)
  {
    if (file.includes('/node_modules/@opencrane/'))
      return;
    const name = relative(process.cwd(), file);
    if (inRepository(file) || files.has(name))
      return files.get(name);
    return host.readFile(locate(file));
  }

  /** Parse the saved text directly. The default host would reopen the working copy. */
  function getSourceFile(file, language, onError, fresh)
  {
    if (!inRepository(file))
      return host.getSourceFile(locate(file), language, onError, fresh);
    const text = readFile(file);
    if (text !== undefined)
      return ts.createSourceFile(file, text, language, true);
  }

  /** Resolve imports from a moved dependency against its installed siblings. */
  function realpath(file)
  {
    return host.realpath(locate(file));
  }

  return { ...host, fileExists, directoryExists, readFile, getSourceFile, realpath };
}

/** Use the repository lint configuration and include new apps and tests before staging. */
function projectOptions(files)
{
  const config = 'tsconfig.lint.json';
  const text = files.get(config);
  if (!text)
    throw new Error('Missing ' + config);
  const parsed = ts.parseConfigFileTextToJson(config, text);
  if (parsed.error)
    configurationError(parsed.error);
  const host = compilerHost(files, {});
  const settings = ts.parseJsonConfigFileContent(parsed.config, host, process.cwd());
  for (const error of settings.errors)
  {
    // File names come from the Git inventory, including new workspaces outside include patterns.
    if (error.code !== 18003)
      configurationError(error);
  }
  const paths = { ...settings.options.paths, ...workspacePaths(files) };
  // Vitest imports its JavaScript sequencer. Read that module from the same Git revision.
  return { ...settings.options, paths, noEmit: true, allowJs: true };
}

/** Bind syntax for projects with separate compilers and fully check root project types. */
export function styleProgram(files, names, syntaxOnly, installed = files)
{
  const options = syntaxOnly ? { noLib: true, noResolve: true, types: [] } : projectOptions(files);
  const host = compilerHost(files, options, installed);
  const program = ts.createProgram(names, options, host);
  if (!syntaxOnly)
  {
    const errors = ts.getPreEmitDiagnostics(program);
    if (errors.length)
      throw new Error(ts.formatDiagnostics(errors, host));
  }
  return program;
}
