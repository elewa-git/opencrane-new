/** @file Check the Memory reader and its access types together at the time they left Server. */
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
import { contentAtMove } from './ci/baseline.mjs';
import { sameImplementation } from './ci/module-moves.mjs';

const formerMemoryContract = 'apps/server/src/memory/access.types.ts';
const memoryContract = 'libs/memory/main/src/access.types.ts';
const previousAccessImports = `import { assistantCreatedDataSchema, assistantSettingsChangedDataSchema,
  type MemoryIdentity } from '@opencrane/events';
import { memoryScopeId, type Db } from '@opencrane/projections';
import type { ModelAccessOptions } from '../models/access-routes.ts';`;
const accessImports = `import { assistantCreatedDataSchema, assistantSettingsChangedDataSchema } from '@opencrane/events';
import { memoryScopeId } from '@opencrane/projections';
import type { MemoryOptions, Scope } from './access.types.ts';

export type { MemoryOptions, Scope } from './access.types.ts';`;

/** Follow the two type aliases into their own file without ignoring any function or read. */
export function sameMemoryAccess(before, after, revision)
{
  const source = ts.createSourceFile('access.ts', before, ts.ScriptTarget.Latest);
  const statements = source.statements;
  for (let index = 3; index < statements.length - 1; index++) {
    const options = statements[index];
    const scope = statements[index + 1];
    if (!ts.isTypeAliasDeclaration(options) || options.name.text !== 'MemoryOptions')
      continue;
    if (!ts.isTypeAliasDeclaration(scope) || scope.name.text !== 'Scope')
      return false;
    if (!sameMemoryOptions(options.getText(source), scope.getText(source), revision))
      return false;
    const start = statements[index - 3].getStart(source);
    const imports = before.slice(start, options.getStart(source)).trimEnd();
    const alias = 'GroupOptions as ModelAccessOptions';
    const grouped = previousAccessImports.replace('ModelAccessOptions', alias);
    if (imports !== previousAccessImports && !sameImplementation(grouped, imports))
      return false;
    const expected = before.slice(0, start) + accessImports + '\n' + before.slice(scope.end);
    return sameImplementation(expected, after);
  }
  return false;
}

/** Require the separately extracted type file to move once, alongside the reader. */
function movedMemoryContract(text, revision)
{
  const parent = revision + '^';
  if (contentAtMove(formerMemoryContract, parent) !== text)
    return false;
  if (contentAtMove(memoryContract, parent) !== undefined)
    return false;
  return contentAtMove(formerMemoryContract, revision) === undefined;
}

/** Only the reviewed participation fields replace the Server chat settings. */
function sameMemoryOptions(options, scope, revision)
{
  const text = contentAtMove(memoryContract, revision);
  if (!text)
    return false;
  if (revision && !movedMemoryContract(text, revision))
    return false;
  const source = ts.createSourceFile(memoryContract, text, ts.ScriptTarget.Latest);
  if (source.parseDiagnostics.length)
    return false;
  const group = options.replaceAll('ModelAccessOptions', 'GroupOptions');
  const chat = group.replace("import('../chat/access.ts').ChatOptions", 'ParticipationOptions');
  const moved = chat.replace("import('../chat/options.ts').ChatOptions", 'ParticipationOptions');
  const expected = moved.replace("import('jose').JSONWebKeySet", 'JSONWebKeySet');
  const contract = [
    "import type { MemoryIdentity } from '@opencrane/events-memory-records';",
    "import type { GroupOptions, ParticipationOptions } from '@opencrane/people-groups/options';",
    "import type { Db } from '@opencrane/projections/db';",
    "import type { JSONWebKeySet } from 'jose';",
    expected,
    scope,
  ];
  const actual = [];
  for (const statement of source.statements)
    actual.push(statement.getText(source));
  if (isDeepStrictEqual(actual, contract))
    return true;
  if (!revision)
    return false;
  // The original transfer predates direct package exports. New transfers require them.
  const initialContract = [
    "import type { ParticipationOptions } from '@opencrane/conversations';",
    "import type { MemoryIdentity } from '@opencrane/events';",
    "import type { GroupOptions } from '@opencrane/people';",
    "import type { Db } from '@opencrane/projections';",
    "import type { JSONWebKeySet } from 'jose';",
    expected,
    scope,
  ];
  return isDeepStrictEqual(actual, initialContract);
}
