/** @file Follow the same grant checks when the HTTP handler and Catalogue have separate owners. */
import { existsSync, readFileSync } from 'node:fs';
import { readAtBase } from './ci/baseline.mjs';
import { hasExactImports, sameDeclarations } from './whole-stream-moves.mjs';

const route = 'apps/server/src/integrations/access-changes.ts';
const operations = 'libs/tools/catalogue/src/policy/access-changes.ts';
const catalogue = 'libs/tools/catalogue/package.json';
const handlerNames = new Set([
  'id', 'parameters', 'changeParameters', 'modelIdField', 'serverIdField',
  'receiptWithoutModel', 'receiptSchema', 'changeWithoutModel', 'changeSchema',
  'receipt', 'writeToolAccess', 'readToolAccessChange',
]);
const operationNames = new Set([
  'AccessCommand', 'checkOriginal', 'appendGrant', 'prepareTargets', 'activeTarget',
]);
const routeImports = `import { serverEvent } from '@opencrane/event-store/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { providerAuthority, ProviderConflict }
  from '@opencrane/models/providers';
import { readActiveMember } from '@opencrane/people/member-authority';
import { history } from '@opencrane/event-store/event-history';
import { modelAccessCommandSchema, modelAccessReceiptSchema, modelAccessChangeSchema }
  from '@opencrane/protocol-models-access';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people/group-options';
import { TargetConflict } from '@opencrane/models/access-change-errors';`;
const operationImports = `import { z } from 'zod';
import { legacyMemberRole } from '@opencrane/events-people-membership/records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ProviderConflict, ProviderRefused }
  from '@opencrane/models/providers';
import { history } from '@opencrane/event-store/event-history';
import { modelAccessCommandSchema }
  from '@opencrane/protocol-models-access';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people/group-options';
import { ChangeUnknown, TargetConflict } from '@opencrane/models/access-change-errors';`;
const link = `import { checkOriginal, appendGrant, prepareTargets }
  from '@opencrane/tools-catalogue/access-changes';`;
const publish = 'export { checkOriginal, appendGrant, prepareTargets };';
const reviewImport = "import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';";
const originalAvailability =
  "    return ['mcp.server_registered', 'mcp.server_discovered', 'mcp.server_published',";
const namedAvailability =
  "    return ['mcp.server_registered', 'mcp.server_discovered', ToolReviewEventType.Published,";

/** Compare the original availability list after verifying the one permitted event import. */
function originalGrantOperations(tools)
{
  if (hasExactImports(tools, operationImports))
    return tools;
  if (!hasExactImports(tools, operationImports + '\n' + reviewImport))
    return;
  if (!tools.includes(namedAvailability))
    return;
  const original = tools.replace(reviewImport + '\n', '').replace(namedAvailability, originalAvailability);
  if (original.includes('ToolReviewEventType') || !hasExactImports(original, operationImports))
    return;
  return original;
}

/** Require the original two grant reads in Server and the two target reads in Catalogue. */
export function movedToolAccess(file, count, before, after)
{
  if (file !== operations || count !== 2 || before[route] !== 4 || after[route] !== 2)
    return false;
  if (!existsSync(route))
    return false;
  const original = readAtBase(route);
  if (original === undefined)
    return false;
  return sameToolChanges(original, readFileSync(route, 'utf8'));
}

/** Require the exact target checks in Catalogue regardless of which app owns the handler. */
export function sameToolChanges(original, handler)
{
  if (!existsSync(operations) || !existsSync(catalogue) || readAtBase(operations) !== undefined)
    return false;
  const manifest = JSON.parse(readFileSync(catalogue, 'utf8'));
  if (manifest.exports?.['./access-changes'] !== './src/policy/access-changes.ts')
    return false;

  const tools = originalGrantOperations(readFileSync(operations, 'utf8'));
  if (!hasExactImports(handler, routeImports + '\n' + link))
    return false;
  if (!tools)
    return false;

  // Compare both halves to the original. Each named declaration must occur once and in order.
  const handlers = { content: handler, names: handlerNames, wiring: [link] };
  const readers = { content: tools, names: operationNames, wiring: [publish] };
  return sameDeclarations(original, [handlers, readers]);
}
