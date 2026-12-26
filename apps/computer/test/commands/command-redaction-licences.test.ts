import { readFileSync } from 'node:fs';
import { assert, it } from 'vitest';
import { z } from 'zod';

import { messageJsonSchema } from '@opencrane/protocol-json';

const namedFields = z.record(z.string(), messageJsonSchema);
const lockSchema = z.object({ packages: namedFields });
const packageSchema = z.object({ license: z.string(), dependencies: z.optional(namedFields) });
const licenceList = z.array(z.string());

function readJson<Value>(path: string, schema: z.ZodType<Value>): Value
{
  const source = new URL(path, import.meta.url);
  const text = readFileSync(source, 'utf8');
  return schema.parse(JSON.parse(text));
}

const lock = readJson('../../../../package-lock.json', lockSchema);
const approvedList = readJson('../../../../infra/package/osi-licences.json', licenceList);
const approved = new Set(approvedList);

function checkDependency(name: string, visited: Set<string>): void
{
  if (visited.has(name))
    return;
  visited.add(name);

  const entry = lock.packages[`node_modules/${name}`];
  assert.isDefined(entry, `${name} must be in the lockfile`);
  const checked = packageSchema.parse(entry);
  assert.isTrue(approved.has(checked.license), `${name} must have an OSI licence`);
  const dependencies = Object.keys(checked.dependencies ?? {});
  for (const dependency of dependencies) {
    checkDependency(dependency, visited);
  }
}

function checksRedactorDependencies()
{
  const visited = new Set<string>();
  checkDependency('@secretlint/core', visited);
  checkDependency('@secretlint/secretlint-rule-preset-recommend', visited);
  assert.isAbove(visited.size, 2);
}
it('checks the redactor and its installed rule set against the OSI list', checksRedactorDependencies);
