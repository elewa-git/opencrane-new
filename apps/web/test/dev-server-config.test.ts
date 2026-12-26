import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { z } from 'zod';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const workspaceScope = '@opencrane/';
const rootManifest = z.object({ workspaces: z.array(z.string().min(1)).min(1) });
const packageManifest = z.object({ name: z.string().min(1) });
const prebundle = z.object({ exclude: z.array(z.string()) });
const serve = z.object({ options: z.object({ prebundle }) });
const web = z.object({ architect: z.object({ serve }) });
const angularConfig = z.object({ projects: z.object({ web }) });

/** Fail on an invalid manifest or dev server configuration before comparing the package names. */
function readJson<Value>(path: string, schema: z.ZodType<Value>): Value
{
  const text = readFileSync(join(repositoryRoot, path), 'utf8');
  return schema.parse(JSON.parse(text));
}

/** Match the package manifests below the folders declared to npm. */
function manifestPath(pattern: string): string
{
  return pattern + '/package.json';
}

/** Include nested library packages even when their parent folder has no manifest. */
function workspacePackageNames(): string[]
{
  const root = readJson('package.json', rootManifest);
  const patterns = root.workspaces.map(manifestPath);
  const paths = globSync(patterns, { cwd: repositoryRoot });
  const names: string[] = [];
  for (const path of paths)
  {
    const { name } = readJson(path, packageManifest);
    if (name.startsWith(workspaceScope))
      names.push(name);
  }
  return names.sort();
}

/** Keep Vite from serving a cached build after a developer changes workspace source. */
function excludesEveryWorkspacePackage(): void
{
  const config = readJson('apps/web/angular.json', angularConfig);
  const excluded = config.projects.web.architect.serve.options.prebundle.exclude;
  expect(excluded).toEqual(workspacePackageNames());
}

it('keeps every workspace package out of the web dev server pre-bundle',
  excludesEveryWorkspacePackage);
