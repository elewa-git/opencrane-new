/** @file Give both guard tests independent examples of Server and Catalogue sharing checks. */
/** Retain the admin check in the route and move one registration read to Catalogue. */
export const accessExample = {
  route: 'apps/server/src/integrations/access-reads.ts',
  reader: 'libs/tools/catalogue/access/src/access-reads.ts',
  entry: './access-reads',
  previous: `import { recordIdSchema } from '@opencrane/events';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events';
import { readEventAt } from '@opencrane/event-store';
import { readActiveMember } from '@opencrane/models';
import { inventoryIndexState, readModelAccessCandidates, readToolGrantReferences }
  from '@opencrane/projections';
import { modelAccessCandidatesQuerySchema, modelAccessCandidatesResponseSchema,
  modelAccessGrantSchema } from '@opencrane/protocol';
import type { GroupOptions } from '../members/group-routes.ts';`,
  routeImports: `import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { readModelAccessCandidates } from '@opencrane/projections-models-access';
import { modelAccessCandidatesQuerySchema, modelAccessCandidatesResponseSchema }
  from '@opencrane/protocol-models-access';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { parameters, registered, progress, loadToolAccess }
  from '@opencrane/tools-catalogue-access/access-reads';`,
  readerImports: `import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { inventoryIndexState } from '@opencrane/projections-people-members/inventory';
import { readToolGrantReferences } from '@opencrane/projections-models-access';
import { modelAccessGrantSchema } from '@opencrane/protocol-models-access';
import type { GroupOptions } from '@opencrane/people-groups/options';`,
  readerExport: 'export { parameters, registered, progress };',
  operations: `const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id });
const registration = z.object({ serverId: id });
const sources = {};
const toolGrantSchema = modelAccessGrantSchema;
function membershipStatus() { return null; }
function registered(store) { return store.readStream('tools', 1, deadline); }
function progress() { return 2; }
function grantRow() { return membershipStatus(); }
export function loadToolAccess() { return grantRow(); }`,
  handlers: `const emptyQuery = z.strictObject({});
export function readToolCandidates(store) { return registered(store); }
export function readToolAccess() { readActiveMember(); return loadToolAccess(); }`,
};

const grantRoute = 'apps/server/src/integrations/access-changes.ts';
const grantReader = 'libs/tools/catalogue/access/src/access-changes.ts';
const originalGrantImports = `import { serverEvent } from '@opencrane/event-store';
import { recordIdSchema } from '@opencrane/events';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz';
import { legacyMemberRole, type EventEnvelope } from '@opencrane/events';
import { readEventAt, type StoredEvent } from '@opencrane/event-store';
import { history, providerAuthority, readActiveMember, ProviderConflict, ProviderRefused }
  from '@opencrane/models';
import { modelAccessCommandSchema, modelAccessReceiptSchema, modelAccessChangeSchema }
  from '@opencrane/protocol';
import type { GroupOptions as ModelAccessOptions } from '../members/group-routes.ts';
import { ChangeUnknown, TargetConflict } from '../models/access-changes.ts';`;
const grantHandlerImports = `import { serverEvent } from '@opencrane/event-store-commands/server-event';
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
import { TargetConflict } from '@opencrane/models-access/errors';
import { checkOriginal, appendGrant, prepareTargets }
  from '@opencrane/tools-catalogue-access/access-changes';`;
const grantOperationImports = `import { z } from 'zod';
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
const grantExport = 'export { checkOriginal, appendGrant, prepareTargets };';
const grantHandlers = `const id = recordIdSchema;
const parameters = z.strictObject({ serverId: id });
const changeParameters = parameters.extend({ commandId: id });
const modelIdField = { modelId: true } as const;
const serverIdField = { serverId: id };
const receiptWithoutModel = modelAccessReceiptSchema.omit(modelIdField);
const receiptSchema = receiptWithoutModel.extend(serverIdField);
const changeWithoutModel = modelAccessChangeSchema.omit(modelIdField);
const changeSchema = changeWithoutModel.extend(serverIdField);
function receipt(saved) { return receiptSchema.parse(saved); }
export async function writeToolAccess(options) {
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  await history(options.store, subject, options.silo, deadline);
  await prepareTargets(options, deadline);
  await confirm();
  const type = input.action === 'grant' ? 'grant.given' : 'grant.revoked';
  serverEvent({ type, data });
  return appendGrant(options, fresh.deadline);
}
export async function readToolAccessChange(options) {
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  return history(options.store, originalSubject, options.silo, deadline);
}`;
const grantOperations = `type AccessCommand = z.infer<typeof modelAccessCommandSchema>;
function checkOriginal(saved, event) { return saved.id === event.id; }
async function appendGrant(options, deadline) {
  await options.store.append(command);
  return options.store.readStream(event.subject, expectedSequence + 1, deadline);
}
async function prepareTargets(options, deadline) {
  await history(options.store, serverSubject, options.silo, deadline);
  for await (const row of options.store.readStream(targetSubject, 1, deadline)) {
    if (row.event.silo !== options.silo) throw new TargetConflict('target_unavailable');
    if (input.granteeKind === 'team') break;
  }
}
function activeTarget(rows) { return rows.length > 0; }`;


/** Keep the two grant reads with the handler and the two target checks with Catalogue. */
export const grantExample = {
  grantRoute, grantReader, originalGrantImports, grantHandlerImports, grantOperationImports,
  grantExport, grantHandlers, grantOperations,
};
