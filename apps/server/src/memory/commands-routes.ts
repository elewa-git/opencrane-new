/** @file Authenticate Memory commands and return their saved receipts to the permitted member. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { scopeAccess, resolveScope, memoryAccessChecks, MemoryRefused } from '@opencrane/memory';
import { ScopePurpose } from '@opencrane/memory/permissions';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { remember } from '@opencrane/memory-changes/commands';
import { readCommand, changeParams } from '@opencrane/memory-changes/command-status';
import { reconcileCommands } from '@opencrane/memory-changes/recovery';
import { correct } from '@opencrane/memory-changes/correct';
import { forget } from '@opencrane/memory-changes/forget';
import { readAgentChange } from '@opencrane/memory-changes/agent-change-receipt';
import { limits, readParams } from '@opencrane/memory-history/page-request';
import { bindMaintenance } from '@opencrane/memory-maintenance/binding';
import { MemoryBusy } from '@opencrane/memory-write-admission/admission';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import {
  MemoryBusyReply, MemoryChangeOutcome,
} from '@opencrane/protocol-memory-receipts/values';

import {
  memoryFailureSchema, memoryHttpFailure, refusedMemory, unavailableMemory,
} from './http-failure.ts';

const scopeParams = readParams.strip();
const correctionPath = '/correct';
const forgetPath = '/forget';
const bindingPath = '/maintenance/binding';
const agentReceiptPath = '/agent-changes/';
const writeMethod = 'POST';
const commandConflict = 409;
const busyReply = {
  status: MemoryBusyReply.Unavailable,
  reason: MemoryBusyReply.RetryLater,
} as const;

type SaveResult = Awaited<ReturnType<typeof remember>>;
type BindingResult = Awaited<ReturnType<typeof bindMaintenance>>;

/** Register private writes and receipt lookups together with startup recovery. */
export function registerMemoryCommands(
  app: FastifyInstance,
  config: AuthConfig,
  options?: MemoryOptions,
)
{
  /** Scan for interrupted commands without blocking new requests. */
  async function reconcile()
  {
    try {
      if (options)
        await reconcileCommands(options);
    } catch {
      // The underlying error can include private fact text or credentials.
      app.log.warn('Memory command recovery will need another check');
    }
  }
  /** Let startup finish before scanning files or contacting the event store. */
  function startRecovery(done: () => void)
  {
    /** Leave error reporting to the recovery scan. */
    function runRecovery()
    {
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

  /** Check the session and origin before asking a command to read the body. */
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
    if (wrongOrigin(request, config)) {
      reply.code(403);
      return reply.send(refusedMemory());
    }
    try {
      if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) {
        throw new MemoryRefused();
      }
      const requester = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!requester) {
        throw new MemoryRefused();
      }
      const checks = memoryAccessChecks(options, requester);
      await readActiveMember(options.store, options.binding, requester,
        GranteeKind.Member, checks.applied);
      const result = await handleCommand(request, options, requester, checks);
      if (result.status === commandConflict)
        reply.code(commandConflict);
      return result.body;
    } catch (error) {
      if (error instanceof MemoryBusy) {
        reply.header('retry-after', '1');
        reply.code(503);
        return reply.send(busyReply);
      }
      const cause = memoryFailureSchema.parse(error);
      const failure = memoryHttpFailure(cause);
      reply.code(failure.statusCode);
      return reply.send(failure.body);
    }
  }
}

/** Send each checked session to the command that owns its access checks. */
async function handleCommand(
  request: FastifyRequest,
  options: MemoryOptions,
  requester: string,
  checks: ReturnType<typeof memoryAccessChecks>,
)
{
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

  if (request.routeOptions.url?.endsWith(correctionPath)) {
    return { status: 200, body: await correct(options, requester, readTarget, readBody) };
  }
  if (request.routeOptions.url?.endsWith(forgetPath)) {
    return { status: 200, body: await forget(options, requester, readTarget, readBody) };
  }
  const path = scopeParams.parse(request.params);
  const scope = await resolveScope(options, requester, path.scopeId);
  if (request.method === writeMethod) {
    let result: SaveResult | BindingResult;
    if (request.routeOptions.url?.endsWith(bindingPath)) {
      result = await bindMaintenance(options, requester, scope, readBody);
    } else {
      result = await remember(options, requester, scope, readBody);
    }
    if (result.outcome === MemoryChangeOutcome.Conflict ||
        result.outcome === MemoryChangeOutcome.Failed) {
      return { status: commandConflict, body: result };
    }
    return { status: 200, body: result };
  }
  const params = changeParams.parse(request.params);
  const access = await scopeAccess(options, requester, scope, ScopePurpose.DescribeRights, checks);
  if (!access.canRead && !access.canWrite) {
    throw new MemoryRefused();
  }
  if (request.routeOptions.url?.includes(agentReceiptPath)) {
    if (!access.canCorrect) {
      throw new MemoryRefused();
    }
    return { status: 200, body: await readAgentChange(options, requester, scope, params.commandId) };
  }
  return { status: 200, body: await readCommand(options, requester, scope,
    params.commandId, access) };
}

/** Require a write request to come from this installation's own web origin. */
function wrongOrigin(request: FastifyRequest, config: AuthConfig)
{
  if (request.method !== writeMethod)
    return false;
  const redirect = new URL(config.redirectUri);
  return request.headers.origin !== redirect.origin;
}

/** Keep Fastify's parse errors out of private Memory replies. */
function invalidCommandBody(_error: Error, _request: FastifyRequest, reply: FastifyReply)
{
  reply.header('cache-control', 'no-store');
  reply.code(422);
  return reply.send(refusedMemory());
}
