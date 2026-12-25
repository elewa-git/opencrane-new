/** @file Resolve a workspace's former private dependencies during the Git comparison. */
import { dirname, relative, resolve } from 'node:path';

const lock = 'package-lock.json';
const workspace = /^(?:apps|libs|tests)\/(?:[\w-]+\/)+?node_modules\/((?:@[\w.-]+\/)?[\w.-]+)$/u;

/** Exclude root packages, transitive installs and links to other workspaces. */
function dependencyKey(path, entry)
{
  const name = workspace.exec(path)?.[1];
  if (!name || name === '.' || name === '..' || !entry.integrity || !entry.version)
    return;
  return JSON.stringify([name, entry.version, entry.integrity]);
}

/** Refuse to guess which peer dependencies apply when several installations match. */
function uniqueInstalls(packages)
{
  const paths = new Map();
  for (const [path, entry] of Object.entries(packages))
  {
    const key = dependencyKey(path, entry);
    if (key)
      paths.set(key, paths.has(key) ? undefined : path);
  }
  return paths;
}

/** Preserve TypeScript's normal lookup unless the same locked package has changed workspace. */
export function movedDependencies(files, installed, folders)
{
  const moves = new Map();
  if (files !== installed && files.has(lock) && installed.has(lock))
  {
    const before = JSON.parse(files.get(lock)).packages ?? {};
    const after = JSON.parse(installed.get(lock)).packages ?? {};
    const paths = uniqueInstalls(after);
    for (const [path, entry] of Object.entries(before))
    {
      const destination = paths.get(dependencyKey(path, entry));
      if (!destination || destination === path)
        continue;
      moves.set(path, resolve(destination));
      folders.add(dirname(path));
      folders.add(dirname(dirname(path)));
    }
  }

  /** Match a complete package name, including scoped names and imports of individual files. */
  function locate(file)
  {
    if (!moves.size || !file.includes('/node_modules/'))
      return file;
    const path = relative(process.cwd(), file);
    for (const [former, current] of moves)
    {
      if (path === former || path.startsWith(former + '/'))
        return current + path.slice(former.length);
    }
    return file;
  }
  return locate;
}
