/** @file Trace permission handlers to Server before the grant operations moved into libraries. */
import { existsSync, readFileSync } from 'node:fs';

import { readAtBase } from './ci/baseline.mjs';
import { sameToolChanges } from './catalogue-grant-move.mjs';
import { eventWriters } from './event-writers.mjs';
import { hasExactImports, sameDeclarations, sameToolReads } from './whole-stream-moves.mjs';

const modelErrors = 'libs/models/access/src/access-change-errors.ts';
const accessManifest = 'libs/models/access/package.json';
const registryManifest = 'libs/models/providers/registry/package.json';
const errorNames = new Set(['ChangeUnknown', 'TargetReason', 'TargetConflict']);
const importErrors = "import { ChangeUnknown, TargetConflict } from '@opencrane/models-access/errors';";
const modelImports = `import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { assistantCreatedDataSchema } from '@opencrane/events-agents';
import { legacyMemberRole } from '@opencrane/events-people-membership/records';
import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { providerAuthority, ProviderConflict, ProviderRefused } from '@opencrane/models-providers-registry';
import { models } from '@opencrane/models-pricing';
${importErrors}
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { history } from '@opencrane/event-store/event-history';
import { modelAccessCommandSchema, modelAccessReceiptSchema,
  modelAccessChangeSchema } from '@opencrane/protocol-models-access';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people-groups/options';`;

/** Keep all checks in the handler and follow only the three extracted error declarations. */
function sameModelChanges(original, handler)
{
  if (!existsSync(modelErrors) || readAtBase(modelErrors) !== undefined)
    return false;
  if (!existsSync(accessManifest) || !existsSync(registryManifest))
    return false;
  const access = JSON.parse(readFileSync(accessManifest, 'utf8'));
  const registry = JSON.parse(readFileSync(registryManifest, 'utf8'));
  if (access.name !== '@opencrane/models-access' ||
      access.exports?.['./errors'] !== './src/access-change-errors.ts' ||
      registry.name !== '@opencrane/models-providers-registry' ||
      registry.exports?.['.'] !== './src/providers.ts')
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
    writer: 'writeAccess',
    adminReads: 6,
    catalogueReads: 0,
    check: sameModelChanges,
  },
  {
    server: 'apps/server/src/integrations/access-changes.ts',
    admin: 'libs/admin/permissions/src/integrations/access-changes.ts',
    writer: 'writeToolAccess',
    catalogue: 'libs/tools/catalogue/access/src/access-changes.ts',
    adminReads: 2,
    catalogueReads: 2,
    check: sameToolChanges,
  },
  {
    server: 'apps/server/src/integrations/access-reads.ts',
    admin: 'libs/admin/permissions/src/integrations/access-reads.ts',
    catalogue: 'libs/tools/catalogue/access/src/access-reads.ts',
    adminReads: 0,
    catalogueReads: 1,
    check: sameToolReads,
  },
];

/** Only a new handler can replace the original. A remaining Server file is always a copy. */
function sameHandler(move, original)
{
  if (existsSync(move.server) || !existsSync(move.admin) || readAtBase(move.admin) !== undefined)
    return false;
  if (move.catalogue)
  {
    const file = 'libs/tools/catalogue/access/package.json';
    if (!existsSync(file))
      return false;
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    if (manifest.name !== '@opencrane/tools-catalogue-access')
      return false;
  }
  return move.check(original, readFileSync(move.admin, 'utf8'));
}

/** Match the full partition, including the handler that no longer reads a whole stream. */
function sameCounts(move, original, after)
{
  if (original?.count !== move.adminReads + move.catalogueReads)
    return false;
  if (Object.hasOwn(after, move.server) || (after[move.admin] ?? 0) !== move.adminReads)
    return false;
  return !move.catalogue || after[move.catalogue] === move.catalogueReads;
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
    if (!sameCounts(move, original, after) || !sameHandler(move, original.content))
    {
      problems.push(move.admin + ': expected the original permission checks from ' + move.server);
      continue;
    }
    if (move.adminReads)
      accepted.add(move.admin);
    if (move.catalogue)
      accepted.add(move.catalogue);
  }
  return accepted;
}

/** Require one decision for each grant event, even when the base predates the writer ledger. */
function sameGrantWriters(move, original, found)
{
  const required = new Set(['grant.given', 'grant.revoked']);
  const previous = eventWriters(move.server, original);
  for (const writer of previous)
  {
    if (writer.operation !== move.writer || !required.delete(writer.type))
      return false;
    const suffix = '#' + move.writer + ' ' + writer.type;
    const target = move.admin + suffix;
    if (found.get(target)?.length !== 1)
      return false;
    for (const site of found.keys())
    {
      if (site !== target && site.endsWith(suffix))
        return false;
    }
  }
  return required.size === 0;
}

/** A relocated grant writer still needs checking if it appeared outside the agreed package. */
function hasMovedWriter(move, found)
{
  if (existsSync(move.admin))
    return true;
  if (existsSync(move.server))
    return false;
  for (const site of found.keys())
  {
    if (site.includes('#' + move.writer + ' grant.'))
      return true;
  }
  return false;
}

/** Reserve both grant exceptions together before comparing ordinary whole-file moves. */
export function permissionWriters(found, problems)
{
  const accepted = new Map();
  for (const move of moves)
  {
    if (!move.writer || !hasMovedWriter(move, found))
      continue;
    const original = readAtBase(move.server);
    if (original === undefined)
      continue;
    if (!sameHandler(move, original) || !sameGrantWriters(move, original, found))
    {
      problems.push(move.admin + ': expected both grant writers from ' + move.server);
      continue;
    }
    accepted.set(move.admin, move.server);
  }
  return accepted;
}
