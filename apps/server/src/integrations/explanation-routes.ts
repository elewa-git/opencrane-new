import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AuthConfig } from '@opencrane/auth';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people';
import { currentMembership } from '@opencrane/people';
import type { GroupOptions as MembershipOptions } from '@opencrane/people';
import { toolAccessExplanationSchema, type MemberAccessRow } from '@opencrane/protocol';
import { z } from 'zod';
import { integrationFailureSchema } from './integration-failure.ts';
import { idSchema, MemberRefusal, requireMember, sameOrigin } from '../members/guard.ts';
import type { GroupOptions } from '@opencrane/tools';
import { memberInventory } from '@opencrane/people/inventory';
import { checkedToolGrants, explanationPolicy, explainTool, toolReviewRevision }
  from '@opencrane/tools';
import type { ExplanationTarget } from './explanation-routes.types.ts';

const parameters = z.object({ serverId: idSchema }).strict();
const query = z.object({ requesterId: idSchema, assistantId: idSchema,
  toolName: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/u) }).strict();

/** Let a member or admin check why an assistant can use a tool. */
export function registerToolExplanation(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  app.get('/api/org/integrations/:serverId/access/explanation', handler);
  /** Send only one response if checking access takes longer than the request allows. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    /** Send a safe failure if the access check has not returned in time. */
    function expire()
    {
      if (!reply.sent)
      {
        void reply.code(503).send({ status: 'unavailable' });
      }
    }
    reply.header('cache-control', 'no-store');
    const watchdog = setTimeout(expire, 10_000);
    try
    {
      const checks = { write: false };
      const caller = await requireMember(request, reply, config, options, checks);
      if (request.headers.origin && !sameOrigin(request, config))
      {
        throw new MemberAccessRefused('Wrong origin');
      }
      const { serverId } = parameters.parse(request.params);
      const target = query.parse(request.query);
      const admin = await explanationViewerIsAdmin(caller.options, caller.memberId, target.requesterId);
      const body = await loadExplanation(caller.options, serverId, target, admin);
      if (reply.sent)
      {
        return reply;
      }
      return reply.send(toolAccessExplanationSchema.parse(body));
    }
    catch (error)
    {
      if (reply.sent)
      {
        return reply;
      }
      const cause = integrationFailureSchema.parse(error);
      return sendFailure(reply, cause);
    }
    finally
    {
      clearTimeout(watchdog);
    }
  }
}

/** Require an active admin to read another member’s permissions. */
async function explanationViewerIsAdmin(options: MembershipOptions, viewerId: string,
  requesterId: string)
{
  const membership = await currentMembership(options.store, options.silo, viewerId);
  const adminRole = membership.role === 'owner' || membership.role === 'admin';
  if (viewerId !== requesterId || adminRole)
  {
    await readActiveMember(options.store, options.binding, viewerId, 'admin');
    return true;
  }
  return false;
}

/** Check the viewer before reading private tool rules, including for guessed ids. */
function requireServerViewer(admin: boolean,
  person: Awaited<ReturnType<typeof checkedToolGrants>>['person'])
{
  if (admin)
  {
    return;
  }
  if (person === 'unavailable')
  {
    throw new Error('Server visibility could not be checked');
  }
  if (person !== 'allowed')
  {
    throw new MemberAccessRefused('Server is not visible');
  }
}

/** Check the requester and assistant before showing saved grants or tool rules. */
async function loadExplanation(options: MembershipOptions, serverId: string,
  selection: ExplanationTarget, admin: boolean)
{
  const deadline = performance.now() + 10_000;
  const { requesterId, assistantId, toolName } = selection;
  const target = await currentMembership(options.store, options.silo,
    requesterId, undefined, deadline);
  if (!target.role)
  {
    throw new MemberAccessRefused('Unknown requester');
  }
  const inventory = await memberInventory(options, requesterId, deadline);
  if (!inventory.assistantIds.includes(assistantId))
  {
    if (!inventory.complete)
    {
      throw new Error('Requester context could not be checked completely');
    }
    throw new MemberAccessRefused('Assistant is outside this requester context');
  }
  const grants = await checkedToolGrants(options, inventory, requesterId, serverId, assistantId);
  requireServerViewer(admin, grants.person);
  const policy = await explanationPolicy(options, serverId, deadline);
  /** Use only a tool from the current policy for this server. */
  function matchesTool(tool: typeof policy.tools[number])
  {
    return tool.name === toolName;
  }
  if (!policy.serverId || !policy.tools.some(matchesTool))
  {
    throw new MemberAccessRefused('Server or tool is not visible');
  }
  if (grants.person === 'denied' || grants.assistant === 'denied')
  {
    return { requesterId, serverId, assistantId, toolName, checkedAt: new Date().toISOString(),
      ...grants, complete: false, availability: 'unavailable' as const };
  }
  const explanation = explainTool(inventory, assistantId, toolName, policy, grants);
  const sources: MemberAccessRow['sources'] = [];
  for (const row of inventory.rows)
  {
    if (row.resourceType !== 'mcp_server' || row.resourceId !== serverId)
    {
      continue;
    }
    for (const source of row.sources)
    {
      if (source.granteeKind !== 'assistant' || source.granteeId === assistantId)
      {
        sources.push(source);
      }
    }
  }
  const unavailableSections = [...inventory.unavailableSections, 'publication'];
  const body = { ...explanation, requesterId, serverId, sources, complete: false,
    unavailableSections, reviewRevision: toolReviewRevision(inventory.reviewRevision, policy) };
  return body;
}

/** Keep inaccessible tools private and hide unexpected errors from the caller. */
function sendFailure(reply: FastifyReply,
  error: z.output<typeof integrationFailureSchema>)
{
  if (error instanceof MemberRefusal)
  {
    return reply.code(error.statusCode).send({ status: error.status });
  }
  if (error instanceof z.ZodError)
  {
    return reply.code(400).send({ status: 'refused' });
  }
  if (error instanceof MemberAccessRefused ||
      error instanceof Error && error.message === 'Wrong silo')
  {
    return reply.code(403).send({ status: 'refused' });
  }
  return reply.code(503).send({ status: 'unavailable' });
}
