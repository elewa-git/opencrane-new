/** @file Trace permission handlers to Server before the grant operations moved into libraries. */
import { existsSync, readFileSync } from 'node:fs';

import { readAtBase } from './ci/baseline.mjs';
import { hasExactImports, hasStatement, sameDeclarations } from './whole-stream-moves.mjs';

const modelErrors = 'libs/models/main/src/admission/access-change-errors.ts';
const modelsManifest = 'libs/models/main/package.json';
const modelsIndex = 'libs/models/main/src/index.ts';
const publishErrors = "export { ChangeUnknown, TargetConflict } from './admission/access-change-errors.ts';";
const errorNames = new Set(['ChangeUnknown', 'TargetReason', 'TargetConflict']);
const importErrors = "import { ChangeUnknown, TargetConflict } from '@opencrane/models';";
const modelImports = `import { serverEvent } from '@opencrane/event-store';
import { recordIdSchema } from '@opencrane/events';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz';
import { assistantCreatedDataSchema, legacyMemberRole, providerModelIdSchema,
  type EventEnvelope } from '@opencrane/events';
import { models, providerAuthority, ProviderConflict, ProviderRefused }
  from '@opencrane/models';
${importErrors}
import { readActiveMember } from '@opencrane/people';
import { history } from '@opencrane/event-store';
import { modelAccessCommandSchema, modelAccessReceiptSchema,
  modelAccessChangeSchema } from '@opencrane/protocol';
import { readEventAt, type StoredEvent } from '@opencrane/event-store';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people';`;

/** Keep all checks in the handler and follow only the three extracted error declarations. */
function sameModelChanges(original, handler)
{
  if (!existsSync(modelErrors) || readAtBase(modelErrors) !== undefined)
    return false;
  if (!existsSync(modelsManifest) || !hasStatement(modelsIndex, publishErrors))
    return false;
  const manifest = JSON.parse(readFileSync(modelsManifest, 'utf8'));
  if (manifest.name !== '@opencrane/models' || manifest.exports?.['.'] !== './src/index.ts')
    return false;

  const errors = readFileSync(modelErrors, 'utf8');
  if (!hasExactImports(errors, '') || !hasExactImports(handler, modelImports))
    return false;
  const extracted = { content: errors, names: errorNames, wiring: [] };
  const operations = { content: handler, wiring: [importErrors] };
  return sameDeclarations(original, [extracted, operations]);
}

const moves = [
  {
    server: 'apps/server/src/models/access-changes.ts',
    admin: 'libs/admin/permissions/src/models/access-changes.ts',
    reads: 6,
    check: sameModelChanges,
  },
];

/** Only a new handler can replace the original. A remaining Server file is always a copy. */
function sameHandler(move, original)
{
  if (existsSync(move.server) || readAtBase(move.admin) !== undefined)
    return false;
  return move.check(original, readFileSync(move.admin, 'utf8'));
}

/** Reserve each source before the ordinary file matcher can spend its reads on a second copy. */
export function permissionReads(before, after, removed, problems)
{
  const accepted = new Set();
  for (const move of moves)
  {
    if (!Object.hasOwn(before, move.server) || !existsSync(move.admin))
      continue;
    const original = removed.get(move.server);
    removed.delete(move.server);
    if (original?.count !== move.reads || Object.hasOwn(after, move.server) ||
        after[move.admin] !== move.reads || !sameHandler(move, original.content))
    {
      problems.push(move.admin + ': expected the original permission checks from ' + move.server);
      continue;
    }
    accepted.add(move.admin);
  }
  return accepted;
}
