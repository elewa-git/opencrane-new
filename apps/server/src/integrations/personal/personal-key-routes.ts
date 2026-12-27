/** @file Let a signed-in member inspect a personal MCP profile and submit a key for verification. */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { BearerIdentityRefused } from '@opencrane/tools-credentials-registration/refusal';
import { foldConnectionSelection } from '@opencrane/tools-credentials-history/selection';
import { requirePersonalConnectionAccess } from '@opencrane/models/connection-selection';
import { savedAssistantConsent } from '@opencrane/tools-credentials-consent';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { personalKeyCommandSchema } from '@opencrane/protocol-tools-personal';
import type { GroupOptions, PersonalKeyOptions } from '@opencrane/tools-accounts/options';
import { readSelectionHistory } from '@opencrane/tools-accounts-profiles-admin/list';
import { savePersonalKey } from '@opencrane/tools-credentials-personal/save';
import { connectionSetup, personalConnectionMethod } from '@opencrane/tools-accounts-personal/setup';

import { accountReaders } from '../../runtime/account-settings.ts';
import { sameOrigin } from '../../members/guard.ts';
import {
  ConnectionOperation,
  logPersonalConnectionFailure,
  personalConnectionRefusal,
} from './personal-connection-failure.ts';
import { PersonalConnectionReason } from './personal-connection.types.ts';
import { integrationFailureSchema, invalidBody } from '../integration-failure.ts';

const maximumSubmissionBytes = 8192;
const selectionReadMs = 10_000;
const serverUnavailable = 'Connection server unavailable';
const saveWindowMs = 60_000;
const unavailable = personalConnectionRefusal(PersonalConnectionReason.Unavailable);
const wrongSilo = personalConnectionRefusal(
  PersonalConnectionReason.WrongSilo, PersonalConnectionReason.Unavailable,
);
const parameterFields = { serverId: recordIdSchema, profileId: recordIdSchema.optional() };
const parameterObject = z.object(parameterFields);
const parameters = parameterObject.strict();
const emptyQueryFields = {};
const emptyQueryObject = z.object(emptyQueryFields);
const emptyQuery = emptyQueryObject.strict();

/** Keep personal key uploads small and return safe errors for malformed submissions. */
export function registerPersonalKeyRoutes(app: FastifyInstance, config: AuthConfig,
  options?: PersonalKeyOptions)
{
  app.get('/api/my/tools/:serverId/connection', handler);
  const postOptions = { bodyLimit: maximumSubmissionBytes, errorHandler: invalidKeyBody };
  app.post('/api/my/tools/:serverId/profiles/:profileId/key', postOptions, handler);

  /** Scope settings and key writes to the signed-in member and check the origin of writes. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
    {
      reply.code(401);
      const response = personalConnectionRefusal(PersonalConnectionReason.NoSession);
      return reply.send(response);
    }
    if (!isOrganisationSession(config, session))
    {
      reply.code(403);
      const response = personalConnectionRefusal(PersonalConnectionReason.WrongOrganisation);
      return reply.send(response);
    }
    if (!sameOriginForWrite(request, config))
    {
      reply.code(403);
      const response = personalConnectionRefusal(PersonalConnectionReason.WrongOrigin);
      return reply.send(response);
    }
    if (!options)
    {
      reply.code(503);
      return reply.send(unavailable);
    }
    if (options.silo !== options.binding.silo)
    {
      reply.code(503);
      return reply.send(wrongSilo);
    }
    try
    {
      const reference = parameters.parse(request.params);
      emptyQuery.parse(request.query);
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId)
      {
        throw new MemberAccessRefused('Active membership required');
      }
      if (request.method === 'GET')
      {
        const reader = accountReaders(options);
        const settings = await readSettings(reader, memberId, reference.serverId, config);
        return reply.send(settings);
      }
      const body = personalKeyCommandSchema.parse(request.body);
      const dependencies = options.personalKeys;
      if (!dependencies || !reference.profileId)
      {
        reply.code(503);
        return reply.send(unavailable);
      }
      const { material, ...command } = body;
      const input = {
        ...command,
        serverId: reference.serverId,
        profileId: reference.profileId,
        appendUntil: Date.now() + saveWindowMs,
      };
      const saveInput = { command: input, material };
      const saved = await savePersonalKey(options.store, options.binding, memberId,
        dependencies, saveInput);
      return reply.send(saved);
    }
    catch (error)
    {
      const failure = integrationFailureSchema.parse(error);
      return personalKeyFailure(request, reply, failure);
    }
  }
}

/** Map known failures to public replies and log only safe cause labels. */
function personalKeyFailure(request: FastifyRequest, reply: FastifyReply, error: Error | undefined)
{
  if (error instanceof MemberAccessRefused)
  {
    reply.code(403);
    const response = personalConnectionRefusal(PersonalConnectionReason.AccessRequired);
    return reply.send(response);
  }
  if (error instanceof BearerIdentityRefused)
  {
    logPersonalConnectionFailure(request, error, ConnectionOperation.Save);
    reply.code(422);
    const response = personalConnectionRefusal(PersonalConnectionReason.IdentityUnverified);
    return reply.send(response);
  }
  if (error instanceof z.ZodError)
  {
    reply.code(400);
    const response = personalConnectionRefusal(PersonalConnectionReason.InvalidInput);
    return reply.send(response);
  }
  logPersonalConnectionFailure(request, error, ConnectionOperation.Save);
  reply.code(503);
  return reply.send(unavailable);
}

/** Require the configured origin before accepting key material. */
function sameOriginForWrite(request: FastifyRequest, config: AuthConfig)
{
  return request.method === 'GET' || sameOrigin(request, config);
}

/** Return an authorised profile choice and its revision so a stale edit can be refused. */
async function readSettings(options: GroupOptions, memberId: string, serverId: string,
  config: AuthConfig)
{
  const deadline = performance.now() + selectionReadMs;
  const rows = await readSelectionHistory(options, memberId, serverId, deadline);
  const setup = connectionSetup(options, config);
  const catalogue = await setup.readCatalogue(serverId);
  const { policy } = catalogue;
  await requirePersonalConnectionAccess(options.store, options.binding, memberId, serverId);
  if (policy.accountMode !== ToolAccountMode.Personal || !policy.published || !policy.identityTool ||
      !policy.connectionId)
  {
    throw new Error(serverUnavailable);
  }
  const selected = foldConnectionSelection(rows);
  const target = { serverId, connectionId: policy.connectionId };
  const authentication = await personalConnectionMethod(setup, target, catalogue);
  if (!authentication)
    throw new Error(serverUnavailable);
  return { serverId, connectionId: policy.connectionId, identityTool: policy.identityTool,
    selectionRevision: selected.sequence, authentication,
    ...(selected.selected ? { selectedProfileId: selected.selected.profileId } : {}),
    ...savedAssistantConsent(selected.selected) };
}

/** Keep rejected request bodies out of error replies. */
function invalidKeyBody(error: Error & { statusCode?: number }, _request: FastifyRequest,
  reply: FastifyReply)
{
  return invalidBody(error, _request, reply, PersonalConnectionReason.InvalidInput);
}
