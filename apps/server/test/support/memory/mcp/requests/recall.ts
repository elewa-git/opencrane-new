/** @file Sign recall requests for precise scopes and prepare independent backend access checks. */

import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { expect, vi } from 'vitest';
import { z } from 'zod';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { grantStream } from '@opencrane/authz/members';
import { envelope } from '@opencrane/event-store/model-event';
import type { MemoryIdentity } from '@opencrane/events/memory';
import { parseMemoryRequest } from '@opencrane/models/mcp';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { memoryProjection } from '@opencrane/projections/memory';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { buildServer } from '../../../../../src/server.ts';
import {
  AccessCase,
  ActorId,
  AssistantKind,
  SharedEvent,
} from '../../../../conversations/examples.ts';
import { DeliveryExample } from '../../../../memory/delivery/examples.ts';
import { ordinaryMemberExample } from '../../../../memory/examples.ts';
import {
  MemoryExample,
  MemoryScope,
  MemoryServer,
  MemoryTime,
  MemoryTool,
} from '../../../../memory/mcp/examples.ts';
import { memoryCatalogue } from '../../catalogue.ts';
import { memoryFixtureDirectory, memoryFixtureKeys } from '../../facts/memory-directory.ts';
import {
  app,
  call,
  headers,
  memberId,
  restartMemoryGateway,
  route,
  scopeId,
  setup,
} from '../fixture.ts';
import type { EncryptedFact } from '../fixture.types.ts';
import type { ChangedClaims, PreparedRequest, RecallClaims } from './change.types.ts';

/** Choose the member or team entitled to read the selected collection. */
export function scopedRequester(team: boolean, kind: MemoryIdentity['scopeKind'])
{
  if (team && kind !== MemoryScope.Person) {
    return { granteeKind: AssistantKind.Team, granteeId: AccessCase.Sales };
  }
  return { granteeKind: ordinaryMemberExample, granteeId: ActorId.Alice };
}

/** Prepare a distinct fact and real read grants for every available scope. */
export async function seedScopedFacts(target: typeof setup, team: boolean)
{
  const custody = memoryFixtureKeys(target);
  /** Read a fact with the selected collection’s own test keys. */
  function decryptScoped(identity: MemoryIdentity,
    encrypted: EncryptedFact)
  {
    return custody.decrypt(identity, encrypted);
  }
  const scopedProjection = memoryProjection({ decrypt: decryptScoped });
  await target.runner.initialise(scopedProjection);
  const scopes: Pick<MemoryIdentity, 'scopeKind' | 'ownerId'>[] = [
    { scopeKind: MemoryScope.Person, ownerId: ActorId.Alice },
    { scopeKind: MemoryScope.Notes, ownerId: MemoryExample.Assistant },
  ];
  if (team) {
    const groupScope = { scopeKind: MemoryScope.Group, ownerId: AccessCase.Sales };
    scopes.push(groupScope);
  }
  for (const scope of scopes) {
    const selectedId = memoryScopeId(MemoryExample.Silo, scope.scopeKind, scope.ownerId);
    const identity = { silo: MemoryExample.Silo, ...scope, scopeId: selectedId,
      memoryId: scope.scopeKind, revision: 1 };
    custody.provision(identity);
    const encrypted = custody.encrypt(identity, `Only ${scope.scopeKind} facts`);
    const fact = { schemaVersion: 1, ...scope, scopeId: selectedId,
      memoryId: scope.scopeKind, revision: 1, kind: DeliveryExample.Fact, pinned: false,
      expiresAt: null, sources: [], dependsOn: [], ...encrypted };
    await target.append(`scope-${selectedId}`, MemoryExample.Written, fact);
    const requester = scopedRequester(team, scope.scopeKind);
    await allowScopedRead(target, selectedId, requester);
  }
  await target.runner.run(scopedProjection);
  return scopes;
}

/** Grant the requester and assistant access to the same selected facts. */
export async function allowScopedRead(target: typeof setup, selectedId: string,
  requester: ReturnType<typeof scopedRequester> = { granteeKind: ordinaryMemberExample,
    granteeId: ActorId.Alice })
{
  const grantees = [requester, { granteeKind: MemoryExample.Assistant, granteeId: MemoryExample.Assistant }];
  for (const grantee of grantees) {
    const fields = { resourceType: DeliveryExample.Read, resourceId: selectedId,
      ...grantee, grantedBy: ActorId.Alice };
    const grant = await target.append(grantStream(DeliveryExample.Read, selectedId),
      SharedEvent.GrantGiven, fields);
    await target.auth.handler.handle(grant, target.db);
  }
}

/** Choose between a recorded and a projection-only grant when testing revocation. */
export async function grantMemory(target: typeof setup, kind: string, granteeId: string,
  recorded = true)
{
  const subject = grantStream(DeliveryExample.Read, scopeId);
  const fields = { resourceType: DeliveryExample.Read, resourceId: scopeId,
    granteeKind: kind, granteeId, grantedBy: ActorId.Alice };
  let grant = envelope(MemoryExample.Silo, subject, SharedEvent.GrantGiven, fields);
  if (recorded)
    grant = await target.append(subject, SharedEvent.GrantGiven, fields);
  await target.auth.handler.handle(grant, target.db);
}

/** Start a second private backend for checks that use independent permission records. */
export async function isolatedBackend(target: typeof setup)
{
  const custody = memoryFixtureKeys(target);
  const projectionOptions = { decrypt: custody.decrypt };
  const emptyProjection = memoryProjection(projectionOptions);
  await target.runner.initialise(emptyProjection);
  const memory = { silo: MemoryExample.Silo, store: target.nats.store, db: target.db,
    binding: target.binding, feed: { memberId }, identity: target.identity,
    dispatchGeneration: MemoryServer.Generation, keyDirectory: memoryFixtureDirectory(target) };
  const backend = buildServer(testAuthConfig(), { memory });
  const address = await backend.listen({ host: '127.0.0.1', port: 0 });
  const upstream = new URL(address).host;
  target.options.mcpRoutes.push({ serverId: DeliveryExample.Server,
    connectionId: MemoryServer.Connection, upstream,
    generation: MemoryServer.Generation, revisionHeader: 'x-opencrane-mcp-revision' });
  await restartMemoryGateway(target);
  return backend;
}

/** Bind a fresh permit to the selected backend generation and reviewed policy. */
export async function memoryBinding(target: typeof setup)
{
  const policy = await readToolPolicy(target.nats.store, MemoryExample.Silo, DeliveryExample.Server);
  const hash = crypto.createHash('sha256');
  hash.update(crypto.randomUUID());
  return { permitDigest: hash.digest('hex'), backendGeneration: MemoryServer.Generation,
    schemaDigest: memoryCatalogue.schemaDigest, policyRevision: policy.policyRevision };
}

type MemoryRoute = (typeof setup.options.mcpRoutes)[number];

/** Select the private Memory backend from the active test routes. */
function isMemoryRoute(candidate: MemoryRoute)
{
  return candidate.serverId === DeliveryExample.Server;
}

/** Match a signed Recall to the body, turn, scope and reviewed catalogue. */
export async function recallClaims(target: typeof setup, body = call)
{
  const parsed = parseMemoryRequest(JSON.stringify(body), headers);
  const dispatch = await memoryBinding(target);
  return { silo: MemoryExample.Silo, requester: ActorId.Alice, assistant: MemoryExample.Assistant,
    computer: MemoryExample.Computer, generation: 1, conversation: MemoryExample.Conversation,
      turn: MemoryExample.Turn,
    thread: DeliveryExample.Thread, operation: MemoryTool.Recall, scopes: [parsed.input!.scopeId],
      contentAccess: MemoryExample.Private,
    bodyDigest: parsed.bodyDigest, callId: body.params._meta.callId, dispatch,
    requestId: MemoryServer.RequestId, contextPosition: 0 };
}

/** Ask the backend to prepare a Recall before signing the final claims. */
export async function signedRecall(target: typeof setup, overrides: ChangedClaims = {}, body = call)
{
  const claims = await recallClaims(target, body);
  const fields = await prepareSignedMemory(target, claims, body, headers);
  const finalClaims = { ...claims, ...fields, ...overrides };
  return target.tokens.memoryContext(finalClaims, Date.now() + MemoryTime.PassMs);
}

/** Sign only the preparation phase of the selected Memory request. */
export async function preparationToken(target: typeof setup, claims: RecallClaims)
{
  const preparationClaims = { ...claims, preparing: true };
  return target.tokens.memoryContext(preparationClaims, Date.now() + MemoryTime.PassMs);
}

/** Require a checked preparation response before signing the tool invocation. */
export async function prepareSignedMemory(target: typeof setup, claims: RecallClaims,
  body: PreparedRequest, requestHeaders: typeof headers)
{
  const preparing = await preparationToken(target, claims);
  const upstream = target.options.mcpRoutes.find(isMemoryRoute)!.upstream;
  const request = { method: 'POST', headers: { ...requestHeaders,
    'content-type': 'application/json', 'x-memory-context': preparing },
    body: JSON.stringify(body) };
  const preparation = await fetch(`http://${upstream}${route}/prepare`, request);
  if (preparation.status !== 200) {
    throw new Error(`Memory preparation refused (${preparation.status})`);
  }
  const generation = z.string();
  const schema = z.strictObject({ preparationId: z.uuid(), inputGeneration: generation.min(1) });
  return schema.parse(await preparation.json());
}

/** Reject direct and gateway preparation before looking up any private facts. */
export async function assertRecallPreparationRefused(target: typeof setup, backend: typeof app)
{
  const claims = await recallClaims(target);
  const token = await preparationToken(target, claims);
  const database = vi.spyOn(target.db, 'query');
  try {
    const requestHeaders = { ...headers, 'x-memory-context': token };
    const request = { method: 'POST' as const, url: `${route}/prepare`,
      headers: requestHeaders, payload: call };
    const response = await backend.inject(request);
    assert.equal(response.statusCode, 403, response.body);
    const responseCheck = expect(messageObjectSchema.parse(response.json()));
    responseCheck.toEqual({ status: MemoryExample.Refused });
    const databaseCheck = expect(database);
    databaseCheck.not.toHaveBeenCalled();
    const gateway = await target.call(headers, call, route);
    assert.equal(gateway.status, 403, gateway.text);
    const gatewayDatabaseCheck = expect(database);
    gatewayDatabaseCheck.not.toHaveBeenCalled();
  } finally {
    database.mockRestore();
  }
}

/** Refuse the signed call at the backend without running a fact lookup. */
export async function assertRecallFinalRefused(token: string)
{
  const database = vi.spyOn(setup.db, 'query');
  try {
    const request = { method: 'POST' as const, url: route, payload: call,
      headers: { ...headers, 'x-memory-context': token } };
    const response = await app.inject(request);
    assert.equal(response.statusCode, 403, response.body);
    const responseCheck = expect(messageObjectSchema.parse(response.json()));
    responseCheck.toEqual({ status: MemoryExample.Refused });
    const databaseCheck = expect(database);
    databaseCheck.not.toHaveBeenCalled();
    const gateway = await setup.call(headers, call, route);
    assert.equal(gateway.status, 403, gateway.text);
    const gatewayDatabaseCheck = expect(database);
    gatewayDatabaseCheck.not.toHaveBeenCalled();
  } finally {
    database.mockRestore();
  }
}

/** Advance both clocks together while a test holds one initial lookup. */
export function coldLookupClock()
{
  const originalDate = Date.now.bind(Date);
  const originalPerformance = performance.now.bind(performance);
  let elapsed = 0;
  /** Read the adjusted wall clock for signed expiry checks. */
  function dateNow()
  {
    return originalDate() + elapsed;
  }
  /** Read the adjusted monotonic clock for authority deadlines. */
  function performanceNow()
  {
    return originalPerformance() + elapsed;
  }
  const dates = vi.spyOn(Date, 'now');
  dates.mockImplementation(dateNow);
  const times = vi.spyOn(performance, 'now');
  times.mockImplementation(performanceNow);
  /** Simulate one slow lookup before the signed interval starts. */
  function advance()
  {
    // Exceed the signed pass without waiting on a timer.
    elapsed += MemoryTime.SlowReadMs;
  }
  /** Restore the original clocks before leaving the test. */
  function restore()
  {
    times.mockRestore();
    dates.mockRestore();
  }
  return { advance, restore };
}
