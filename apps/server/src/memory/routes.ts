/** @file Check membership and scope access before returning Memory facts and nightly history. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { history } from '@opencrane/event-store/event-history';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import {
  scopeAccess, scopeFor, resolveScope, memoryAccessChecks, MemoryRefused,
} from '@opencrane/memory';
import { ScopePurpose } from '@opencrane/memory/permissions';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { detailFact, listFacts, memorySnapshot } from '@opencrane/memory-history';
import { readInput, readParams, scopeInput, limits } from '@opencrane/memory-history/page-request';
import { maintenanceDetail, maintenanceStatus } from '@opencrane/memory-maintenance-history';
import { previewParams } from '@opencrane/memory-initial-delivery/preview-schemas';
import { turnMemoryPreview } from '@opencrane/memory-initial-delivery/preview';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { AuthorityApplying } from '@opencrane/people-access/paying-group';
import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import {
  MemoryReadReason, MemoryReadStatus, MemoryScopeKind,
} from '@opencrane/protocol-memory-reads/values';

import {
  isMemoryDenial, memoryFailureSchema, memoryHttpFailure, refusedMemory, unavailableMemory,
} from './http-failure.ts';

const scopeList = '/api/memory/scopes';
const turnPreview = '/api/memory/turns/:conversationId/:turnId';
const maintenancePath = '/maintenance';
const receiptPath = '/maintenance/:runId';
const factPath = '/:memoryId';
const scopeParams = readParams.strip();
const maintenanceReadMs = 2_000;
const maximumCursorLength = 2_000;

/** Register private scope, fact, turn and maintenance reads with one session check. */
export function registerMemoryReads(
  app: FastifyInstance,
  config: AuthConfig,
  options?: MemoryOptions,
)
{
  app.get(scopeList, handle);
  app.get(turnPreview, handle);
  app.get('/api/memory/:scopeId/facts', handle);
  app.get('/api/memory/:scopeId/maintenance', handle);
  app.get('/api/memory/:scopeId/maintenance/:runId', handle);
  app.get('/api/memory/:scopeId/facts/:memoryId', handle);

  /** Keep private pages out of caches and verify the session before reading a scope. */
  async function handle(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      reply.code(401);
      return reply.send(refusedMemory());
    }
    if (!options) {
      reply.code(503);
      return reply.send(unavailableMemory());
    }
    try {
      if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) {
        throw new MemoryRefused();
      }
      const requester = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!requester) {
        throw new MemoryRefused();
      }
      if (request.routeOptions.url?.includes(maintenancePath)) {
        return await readMaintenance(request, options, requester, config.cookieSecret);
      }
      const checks = memoryAccessChecks(options, requester);
      await readActiveMember(options.store, options.binding, requester,
        GranteeKind.Member, checks.applied);
      if (request.routeOptions.url === scopeList) {
        return await discoverScopes(request, options, requester, checks);
      }
      return await readContent(request, options, requester, checks, config.cookieSecret);
    } catch (error) {
      if (error instanceof AuthorityApplying) {
        const applying = {
          status: MemoryReadStatus.Unavailable,
          reason: MemoryReadReason.PermissionsApplying,
        };
        reply.header('retry-after', '1');
        reply.code(503);
        return reply.send(applying);
      }
      const cause = memoryFailureSchema.parse(error);
      const failure = memoryHttpFailure(cause);
      reply.code(failure.statusCode);
      return reply.send(failure.body);
    }
  }
}

const text = z.string();
const cursor = text.max(maximumCursorLength);
const maintenancePageQuery = z.strictObject({ cursor: cursor.optional() });
const maintenanceDetailQuery = z.strictObject({});
const maintenanceRunParams = z.object({ runId: text.regex(/^[a-f0-9]{64}$/u) });

/** Only reveal a saved run or a malformed request after confirming current read access. */
async function readMaintenance(
  request: FastifyRequest,
  options: MemoryOptions,
  requester: string,
  secret: string,
)
{
  const params = scopeParams.parse(request.params);
  const deadline = performance.now() + maintenanceReadMs;
  const scope = await resolveScope(options, requester, params.scopeId, deadline);

  /** Use the scope deadline for either a saved run or the current page. */
  async function load()
  {
    if (request.routeOptions.url?.endsWith(receiptPath))
    {
      maintenanceDetailQuery.parse(request.query);
      const detail = maintenanceRunParams.safeParse(request.params);
      if (!detail.success)
        throw new MemoryRefused();

      return maintenanceDetail(options, scope, detail.data.runId, secret, deadline);
    }

    const query = maintenancePageQuery.parse(request.query);
    const page = { deadline, cursor: query.cursor };
    return maintenanceStatus(options, scope, requester, secret, page);
  }

  try
  {
    return await load();
  }
  finally
  {
    // Check after a failed load too. Revoked access takes priority over a query error.
    await confirmMaintenanceAccess(options, requester, scope);
  }
}

/** Check saved membership and the latest grants after the database has answered. */
async function confirmMaintenanceAccess(options: MemoryOptions, requester: string, scope: Scope)
{
  const checks = memoryAccessChecks(options, requester);
  await readActiveMember(options.store, options.binding, requester,
    GranteeKind.Member, checks.applied);
  const access = await scopeAccess(options, requester, scope, ScopePurpose.Read, checks);
  if (!access.canRead)
    throw new MemoryRefused();
}

/** Propagate an outage so the list cannot silently omit an available scope. */
async function discoverScopes(
  request: FastifyRequest,
  options: MemoryOptions,
  requester: string,
  checks: ReturnType<typeof memoryAccessChecks>,
)
{
  const input = scopeInput.parse(request.query);
  const candidates = [scopeFor(options.silo, MemoryScopeKind.Person, requester)];
  if (input.groupId) {
    candidates.push(scopeFor(options.silo, MemoryScopeKind.Group, input.groupId));
  }
  if (input.assistantId) {
    candidates.push(scopeFor(options.silo, MemoryScopeKind.AssistantNotes, input.assistantId));
  }
  const scopes: Awaited<ReturnType<typeof scopeAccess>>[] = [];
  for (const scope of candidates) {
    try {
      const access = await scopeAccess(
        options, requester, scope, ScopePurpose.DescribeRights, checks,
      );
      await memorySnapshot(options, scope);
      scopes.push(access);
    } catch (error) {
      if (!(error instanceof Error && isMemoryDenial(error))) {
        throw error;
      }
    }
  }
  return { scopes, limits };
}

const detailIdentifier = z.object({ memoryId: recordIdSchema });

/** Validate the requested fact identifier without revealing whether another scope exists. */
async function readDetail(
  request: FastifyRequest,
  options: MemoryOptions,
  requester: string,
  scope: Scope,
)
{
  const detail = detailIdentifier.safeParse(request.params);
  if (!detail.success) {
    throw new MemoryRefused();
  }
  return detailFact(options, requester, scope, detail.data.memoryId);
}

/** Resolve read access before loading a fact, its page or the details of a turn. */
async function readContent(
  request: FastifyRequest,
  options: MemoryOptions,
  requester: string,
  checks: ReturnType<typeof memoryAccessChecks>,
  secret: string,
)
{
  if (request.routeOptions.url === turnPreview) {
    const params = previewParams.parse(request.params);
    return await turnMemoryPreview(options, requester, params);
  }
  const params = scopeParams.parse(request.params);
  const scope = await resolveScope(options, requester, params.scopeId);
  const describeRights = request.routeOptions.url?.endsWith(factPath) ?? false;
  const purpose = describeRights ? ScopePurpose.DescribeRights : ScopePurpose.Read;
  const access = await scopeAccess(options, requester, scope, purpose, checks);
  if (!access.canRead) {
    throw new MemoryRefused();
  }
  if (describeRights) {
    const detail = await readDetail(request, options, requester, scope);
    let canCorrect = false;
    if (access.canCorrect && !('status' in detail) && options.keyDirectory) {
      // Load content with its own deadline. Reads do not hold a write authority check.
      const rows = await history(options.store, `scope-${scope.scopeId}`, options.silo,
        performance.now() + 10_000);
      const keys = memoryKeys(options.keyDirectory);
      const references = memoryReferences(rows, options.silo, scope.scopeId, keys);
      const target = { scopeId: scope.scopeId, memoryId: detail.fact.memoryId,
        revision: detail.fact.revision };
      canCorrect = references.current(target) === RevisionStatus.Current;
    }
    return { ...detail, canForget: access.canForget, canCorrect };
  }
  const query = readInput.parse(request.query);
  const paging = { secret };
  const { page } = await listFacts(options, requester, scope, query, paging);
  return page;
}
