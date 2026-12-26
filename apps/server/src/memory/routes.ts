import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { AuthorityApplying } from '@opencrane/people/paying-group';
import { readActiveMember } from '@opencrane/people/member-authority';
import { history } from '@opencrane/event-store/event-history';
import { memoryKeys } from '@opencrane/projections/memory-keys';
import { isMemoryDenial, memoryFailureSchema, memoryHttpFailure } from './http-failure.ts';
import { sessionFor } from '@opencrane/auth/request-session';
import { scopeAccess, scopeFor, resolveScope, memoryAccessChecks, MemoryRefused }
  from '@opencrane/memory';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { detailFact, listFacts, memorySnapshot, readInput, readParams,
  scopeInput, limits } from '@opencrane/memory-history';

import { maintenanceDetail, maintenanceStatus } from '@opencrane/memory-maintenance-history';
import { previewParams, turnMemoryPreview } from '@opencrane/memory-recall/preview';

/** Register private scope, fact, turn and maintenance reads with one session check. */
export function registerMemoryReads(app: FastifyInstance, config: AuthConfig,
  options?: MemoryOptions) {
  app.get('/api/memory/scopes', handle);
  app.get('/api/memory/turns/:conversationId/:turnId', handle);
  app.get('/api/memory/:scopeId/facts', handle);
  app.get('/api/memory/:scopeId/maintenance', handle);
  app.get('/api/memory/:scopeId/maintenance/:runId', handle);
  app.get('/api/memory/:scopeId/facts/:memoryId', handle);

  /** Keep private pages out of caches and verify the session before reading a scope. */
  async function handle(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      return reply.code(401).send({ status: 'refused' });
    }
    if (!options) {
      return reply.code(503).send({ status: 'unavailable', reason: 'memory_unavailable' });
    }
    try {
      if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) {
        throw new MemoryRefused();
      }
      const requester = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!requester) {
        throw new MemoryRefused();
      }
      if (request.routeOptions.url?.includes('/maintenance')) {
        return await readMaintenance(request, options, requester, config.cookieSecret);
      }
      const checks = memoryAccessChecks(options, requester);
      await readActiveMember(options.store, options.binding, requester, 'member', checks.applied);
      if (request.routeOptions.url === '/api/memory/scopes') {
        return await discoverScopes(request, options, requester, checks);
      }
      return await readContent(request, options, requester, checks, config.cookieSecret);
    } catch (error) {
      if (error instanceof AuthorityApplying) {
        const applying = { status: 'unavailable', reason: 'permissions_applying' };
        reply.header('retry-after', '1');
        reply.code(503);
        return reply.send(applying);
      }
      const cause = memoryFailureSchema.parse(error);
      const failure = memoryHttpFailure(cause);
      return reply.code(failure.statusCode).send(failure.body);
    }
  }
}

const maintenancePageQuery = z.strictObject({ cursor: z.string().max(2000).optional() });
const maintenanceDetailQuery = z.strictObject({});
const maintenanceRunParams = z.object({ runId: z.string().regex(/^[a-f0-9]{64}$/u) });

/** Only reveal a saved run or a malformed request after confirming current read access. */
async function readMaintenance(
  request: FastifyRequest,
  options: MemoryOptions,
  requester: string,
  secret: string,
)
{
  const params = readParams.strip().parse(request.params);
  const deadline = performance.now() + 2_000;
  const scope = await resolveScope(options, requester, params.scopeId, deadline);

  /** Use the scope deadline for either a saved run or the current page. */
  async function load()
  {
    if (request.routeOptions.url?.endsWith('/maintenance/:runId'))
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
  await readActiveMember(options.store, options.binding, requester, 'member', checks.applied);
  const access = await scopeAccess(options, requester, scope, false, checks);
  if (!access.canRead)
    throw new MemoryRefused();
}

/** Propagate an outage so the list cannot silently omit an available scope. */
async function discoverScopes(request: FastifyRequest, options: MemoryOptions, requester: string,
  checks: ReturnType<typeof memoryAccessChecks>) {
  const input = scopeInput.parse(request.query);
  const candidates = [scopeFor(options.silo, 'person', requester)];
  if (input.groupId) {
    candidates.push(scopeFor(options.silo, 'group', input.groupId));
  }
  if (input.assistantId) {
    candidates.push(scopeFor(options.silo, 'assistant_notes', input.assistantId));
  }
  const scopes: Awaited<ReturnType<typeof scopeAccess>>[] = [];
  for (const scope of candidates) {
    try {
      const access = await scopeAccess(options, requester, scope, true, checks);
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
async function readDetail(request: FastifyRequest, options: MemoryOptions, requester: string,
  scope: Awaited<ReturnType<typeof resolveScope>>) {
  const detail = detailIdentifier.safeParse(request.params);
  if (!detail.success) {
    throw new MemoryRefused();
  }
  return detailFact(options, requester, scope, detail.data.memoryId);
}

/** Resolve read access before loading a fact, its page or the details of a turn. */
async function readContent(request: FastifyRequest, options: MemoryOptions, requester: string,
  checks: ReturnType<typeof memoryAccessChecks>, secret: string) {
  if (request.routeOptions.url === '/api/memory/turns/:conversationId/:turnId') {
    const params = previewParams.parse(request.params);
    return await turnMemoryPreview(options, requester, params);
  }
  const params = readParams.strip().parse(request.params);
  const scope = await resolveScope(options, requester, params.scopeId);
  const describeRights = request.routeOptions.url?.endsWith('/:memoryId') ?? false;
  const access = await scopeAccess(options, requester, scope, describeRights, checks);
  if (!access.canRead) {
    throw new MemoryRefused();
  }
  if (request.routeOptions.url?.endsWith('/:memoryId')) {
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
      canCorrect = references.current(target) === 'current';
    }
    return { ...detail, canForget: access.canForget, canCorrect };
  }
  const query = readInput.parse(request.query);
  const { page } = await listFacts(options, requester, scope, query, { secret });
  return page;
}
