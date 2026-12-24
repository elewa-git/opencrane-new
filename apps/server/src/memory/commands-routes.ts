import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people';
import { PayingGroupRefused } from '@opencrane/people';
import { sessionFor } from '../members/routes.ts';
import { scopeAccess, resolveScope, memoryAccessChecks, MemoryRefused,
  type MemoryOptions } from '@opencrane/memory';
import { remember, readCommand, changeParams, reconcileCommands } from '@opencrane/memory-changes/commands';
import { correct } from '@opencrane/memory-changes/correct';
import { forget, readAgentChange } from '@opencrane/memory-changes/forget';
import { bindMaintenance } from '@opencrane/memory-changes/maintenance';
import { MemoryBusy } from '@opencrane/memory-changes';
import { limits, MemoryConflict, readParams } from '@opencrane/memory-history';

type SaveResult = Awaited<ReturnType<typeof remember>>;
type BindingResult = Awaited<ReturnType<typeof bindMaintenance>>;

/** Register private writes and receipt lookups together with startup recovery. */
export function registerMemoryCommands(app: FastifyInstance, config: AuthConfig,
  options?: MemoryOptions) {
  async function reconcile() {
    try {
      if (options) await reconcileCommands(options);
    } catch {
      app.log.warn('Memory command recovery will need another check');
    }
  }
  function startRecovery(done: () => void) {
    // Let startup finish before scanning files or contacting the event store.
    function runRecovery() {
      void reconcile();
    }
    setImmediate(runRecovery);
    done();
  }
  app.addHook('onReady', startRecovery);
  app.get('/api/memory/:scopeId/changes/:commandId', handle);
  app.get('/api/memory/:scopeId/agent-changes/:commandId', handle);
  const postOptions = { bodyLimit: limits.commandBytes, errorHandler: invalidCommandBody };
  app.post('/api/memory/:scopeId/facts', postOptions, handle);
  app.post('/api/memory/:scopeId/facts/:memoryId/forget', postOptions, handle);
  app.post('/api/memory/:scopeId/facts/:memoryId/correct', postOptions, handle);
  app.post('/api/memory/:scopeId/maintenance/binding', postOptions, handle);

  /** Verify the member before reading a command and keep refusals free of private details. */
  async function handle(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) {
      return reply.code(401).send({ status: 'refused' });
    }
    if (!options) {
      return reply.code(503).send({ status: 'unavailable', reason: 'memory_unavailable' });
    }
    if (wrongOrigin(request, config)) return reply.code(403).send({ status: 'refused' });
    try {
      if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) {
        throw new MemoryRefused();
      }
      const requester = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!requester) {
        throw new MemoryRefused();
      }
      const checks = memoryAccessChecks(options, requester);
      await readActiveMember(options.store, options.binding, requester, 'member', checks.applied);
      const result = await handleCommand(request, options, requester, checks);
      if (result.status === 409) reply.code(409);
      return result.body;
    } catch (error) {
      if (error instanceof MemoryBusy) {
        reply.header('retry-after', '1');
        return reply.code(503).send({ status: 'unavailable', reason: 'memory_busy' });
      }
      let status = 503;
      if (error instanceof z.ZodError) {
        status = 422;
      }
      if (error instanceof MemoryConflict) {
        status = 409;
      }
      if (error instanceof Error && isRefused(error)) {
        status = 404;
      }
      if (status === 503) {
        return reply.code(status).send({ status: 'unavailable', reason: 'memory_unavailable' });
      }
      return reply.code(status).send({ status: 'refused' });
    }
  }
}

/** Send each checked session to the command that owns its access checks. */
async function handleCommand(request: FastifyRequest, options: MemoryOptions, requester: string,
  checks: ReturnType<typeof memoryAccessChecks>) {
  /** Read a fact path before resolving its scope. */
  function readTarget<Output, Input>(validator: z.ZodType<Output, Input>)
  {
    return validator.safeParse(request.params);
  }

  /** Let Memory check permission before asking for any private content. */
  function readBody<Output, Input>(validator: z.ZodType<Output, Input>)
  {
    return validator.safeParse(request.body);
  }

  if (request.routeOptions.url?.endsWith('/correct')) {
    return { status: 200, body: await correct(options, requester, readTarget, readBody) };
  }
  if (request.routeOptions.url?.endsWith('/forget')) {
    return { status: 200, body: await forget(options, requester, readTarget, readBody) };
  }
  const path = readParams.strip().parse(request.params);
  const scope = await resolveScope(options, requester, path.scopeId);
  if (request.method === 'POST') {
    let result: SaveResult | BindingResult;
    if (request.routeOptions.url?.endsWith('/maintenance/binding')) {
      result = await bindMaintenance(options, requester, scope, request.body);
    } else {
      result = await remember(options, requester, scope, readBody);
    }
    if (result.outcome === 'conflict' || result.outcome === 'failed') {
      return { status: 409, body: result };
    }
    return { status: 200, body: result };
  }
  const params = changeParams.parse(request.params);
  const access = await scopeAccess(options, requester, scope, true, checks);
  if (!access.canRead && !access.canWrite) {
    throw new MemoryRefused();
  }
  if (request.routeOptions.url?.includes('/agent-changes/')) {
    if (!access.canCorrect) {
      throw new MemoryRefused();
    }
    return { status: 200, body: await readAgentChange(options, requester, scope, params.commandId) };
  }
  return { status: 200, body: await readCommand(options, requester, scope,
    params.commandId, access) };
}

function wrongOrigin(request: FastifyRequest, config: AuthConfig) {
  return request.method === 'POST' && request.headers.origin !== new URL(config.redirectUri).origin;
}

function invalidCommandBody(_error: Error, _request: FastifyRequest, reply: FastifyReply) {
  reply.header('cache-control', 'no-store');
  return reply.code(422).send({ status: 'refused' });
}

/** Keep an unavailable dependency separate from a confirmed denial. */
function isRefused(error: Error) {
  return error instanceof MemoryRefused || error instanceof MemberAccessRefused ||
    error instanceof PayingGroupRefused;
}
