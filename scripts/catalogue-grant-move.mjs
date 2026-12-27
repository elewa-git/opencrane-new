/** @file Follow the same grant checks when the HTTP handler and Catalogue have separate owners. */
import { existsSync, readFileSync } from 'node:fs';
import { readAtBase } from './ci/baseline.mjs';
import { hasExactImports, sameDeclarations } from './whole-stream-moves.mjs';

const route = 'apps/server/src/integrations/access-changes.ts';
const operations = 'libs/tools/catalogue/access/src/access-changes.ts';
const catalogue = 'libs/tools/catalogue/access/package.json';
const handlerNames = new Set([
  'id', 'parameters', 'changeParameters', 'modelIdField', 'serverIdField',
  'receiptWithoutModel', 'receiptSchema', 'changeWithoutModel', 'changeSchema',
  'receipt', 'writeToolAccess', 'readToolAccessChange',
]);
const operationNames = new Set([
  'AccessCommand', 'checkOriginal', 'appendGrant', 'prepareTargets', 'activeTarget',
]);
const routeImports = `import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { providerAuthority, ProviderConflict }
  from '@opencrane/models-providers-registry';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { history } from '@opencrane/event-store/event-history';
import { modelAccessCommandSchema, modelAccessReceiptSchema, modelAccessChangeSchema }
  from '@opencrane/protocol-models-access';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people-groups/options';
import { TargetConflict } from '@opencrane/models-access/errors';`;
const operationImports = `import { z } from 'zod';
import { legacyMemberRole } from '@opencrane/events-people-membership/records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ProviderConflict, ProviderRefused }
  from '@opencrane/models-providers-registry';
import { history } from '@opencrane/event-store/event-history';
import { modelAccessCommandSchema }
  from '@opencrane/protocol-models-access';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people-groups/options';
import { ChangeUnknown, TargetConflict } from '@opencrane/models-access/errors';`;
const link = `import { checkOriginal, appendGrant, prepareTargets }
  from '@opencrane/tools-catalogue-access/access-changes';`;
const publish = 'export { checkOriginal, appendGrant, prepareTargets };';
const reviewImport = "import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';";
const originalAvailability =
  "    return ['mcp.server_registered', 'mcp.server_discovered', 'mcp.server_published',";
const namedAvailability =
  "    return ['mcp.server_registered', 'mcp.server_discovered', ToolReviewEventType.Published,";

const discoveryImport = "import { ToolDiscoveryEventType } from '@opencrane/events-tools-catalogue';";
const optionsImport = 'import type { GroupOptions as ModelAccessOptions }';
const reviewImports = operationImports + '\n' + reviewImport;
const discoveryImports = reviewImports.replace(optionsImport, discoveryImport + '\n' + optionsImport);
const discoveredAvailability = `    return ['mcp.server_registered', ToolDiscoveryEventType.Discovered,
      ToolReviewEventType.Published,`;

const registrationImport =
  "import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';";
const availabilityImports = discoveryImports + '\n' + registrationImport;
const availabilityNames = `const availabilityEvents = new Set<string>([
  ToolRegistrationEventType.Registered, ToolDiscoveryEventType.Discovered,
  ToolReviewEventType.Published, ToolRegistrationEventType.Rejected,
  ToolReviewEventType.Unpublished,
]);`;
const namedRefusal = `  const latestType = last.event.type;
  if (latestType === ToolRegistrationEventType.Rejected ||
      latestType === ToolReviewEventType.Unpublished) {`;
const previousRefusal =
  "  if (['mcp.server_rejected', 'mcp.server_unpublished'].includes(last.event.type)) {";
const previousSelection = discoveredAvailability +
  "\n      'mcp.server_rejected', 'mcp.server_unpublished'].includes(row.event.type);";

/** Compare all five events and the two refusal cases before checking the original reads. */
function availabilityCheck(tools)
{
  if (!hasExactImports(tools, availabilityImports))
    return tools;
  const selection = '    return availabilityEvents.has(row.event.type);';
  const registration = 'registered?.type !== ToolRegistrationEventType.Registered';
  if (!tools.includes(availabilityNames) || !tools.includes(selection) ||
      !tools.includes(namedRefusal) || !tools.includes(registration))
    return;
  const imports = tools.replace(registrationImport + '\n', '');
  const operations = imports.replace(availabilityNames, '');
  const registered = operations.replace(registration, "registered?.type !== 'mcp.server_registered'");
  const previous = registered.replace(selection, previousSelection);
  const restored = previous.replace(namedRefusal, previousRefusal);
  if (restored.includes('ToolRegistrationEventType') || restored.includes('availabilityEvents'))
    return;
  return restored;
}

/** Restore only the exact discovery comparison and reject any other use of the imported name. */
function publicationCheck(tools)
{
  if (hasExactImports(tools, reviewImports))
    return tools;
  if (!hasExactImports(tools, discoveryImports) || !tools.includes(discoveredAvailability))
    return;
  const withoutImport = tools.replace(discoveryImport + '\n', '');
  const reviewed = withoutImport.replace(discoveredAvailability, namedAvailability);
  if (reviewed.includes('ToolDiscoveryEventType') || !hasExactImports(reviewed, reviewImports))
    return;
  return reviewed;
}

/** Restore the original availability list only after checking both event bindings. */
function originalGrantOperations(tools)
{
  if (hasExactImports(tools, operationImports))
    return tools;
  const availability = availabilityCheck(tools);
  if (!availability)
    return;
  const reviewed = publicationCheck(availability);
  if (!reviewed?.includes(namedAvailability))
    return;
  const withoutImport = reviewed.replace(reviewImport + '\n', '');
  const original = withoutImport.replace(namedAvailability, originalAvailability);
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
  if (manifest.exports?.['./access-changes'] !== './src/access-changes.ts')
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
