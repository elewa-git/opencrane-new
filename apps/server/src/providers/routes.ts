/** @file Serve provider settings and signed connection checks for organisation administrators. */
import { constants as http } from 'node:http2';

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';

import { providerSwitchOnCommandSchema } from '@opencrane/protocol-models-chat-default';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { providerKeySchema } from '@opencrane/events-models-providers';
import { ProviderEventType } from '@opencrane/events-models-providers/choices';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { ProviderAction, ProviderStatus } from '@opencrane/protocol-models-providers/settings';
import { providerForbiddenReason } from '@opencrane/protocol-models-providers/refusals';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { readProviders } from '@opencrane/projections-models-providers';
import {
  providerAuthority,
  providerCommand,
  ProviderRefused,
  ProviderUnpriced,
  ProviderConflict,
  ProviderChoiceRefused,
  providerHistory,
  providerSecretRef,
  providerPermission,
} from '@opencrane/models-providers-registry';
import { readChange, commandBody, providerRow } from '@opencrane/models-providers-changes/change';
import { providerDrainCommand, providerDrainStatus } from '@opencrane/models-providers-turns/drain';
import { providerSwitchOn } from '@opencrane/models-providers-changes/switch-on';
import { providerBindingCommand } from '@opencrane/models-providers-changes/bindings';
import { providerDependencies } from '@opencrane/models-providers-changes/provider-dependencies';
import { providerRetirementPreview } from '@opencrane/models-providers-changes/retirement';
import {
  requestProviderVerification,
} from '@opencrane/models-providers-verification/provider-check-request';
import { verificationReply } from '@opencrane/protocol-models-provider-checks';
import { CheckAction } from '@opencrane/protocol-models-verification/command.types';
import {
  providerVerificationPath, providerVerificationSchema,
} from '@opencrane/protocol-models-verification/request';
import { RequiredMemberPermission } from '@opencrane/people-access/member-permissions';
import { MemberAccessStatus } from '@opencrane/people/member-refusal';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { AuthorityApplying } from '@opencrane/people-access/paying-group';
import { sessionFor } from '@opencrane/auth-sessions/request';

import type { ProviderHandler, ProviderOptions, ProviderRoute } from './routes.types.ts';

const providersPath = '/api/org/providers';
const providerPath = providersPath + '/:providerId';
const modelAccessRoutes = 'model_access_routes';
const maximumKeyLength = 4096;
const changeDeadlineMs = 10_000;
const settingsBodyBytes = 8192;
const selectionBodyBytes = 4096;
const verificationTimeoutMs = 20_000;
const accessApplyingStatusCode = 425;

const id = recordIdSchema;
const parameters = z.strictObject({ providerId: id.optional() });
const providerParameters = z.strictObject({ providerId: id });
const changeParameters = z.strictObject({ providerId: id, commandId: id });
const revision = z.int();
const keyText = z.string();
const nonEmptyKey = keyText.min(1);
const boundedKey = nonEmptyKey.max(maximumKeyLength);
const keyInput = z.strictObject({
  commandId: id,
  expectedRevision: revision.positive(),
  key: boundedKey.regex(/^[\x21-\x7e]+$/u),
});

const pagePosition = z.coerce.number();
const wholePosition = pagePosition.int();
const nonNegativePosition = wholePosition.nonnegative();
const optionalPosition = nonNegativePosition.optional();
const dependencyQuery = z.strictObject({
  after: optionalPosition,
  expectedProviderSequence: optionalPosition,
  expectedRoutinePosition: optionalPosition,
});

/** Apply the same session and permission checks to provider setup, tests and retirement. */
export function registerProviderRoutes(app: FastifyInstance, config: AuthConfig,
  options?: ProviderOptions)
{
  const settings = { bodyLimit: settingsBodyBytes };
  const selection = { bodyLimit: selectionBodyBytes };
  const drainPath = providerPath + '/drain';
  const bindingsPath = providerPath + '/bindings';
  const dependenciesPath = providerPath + '/dependencies';

  app.get<ProviderRoute>(providersPath, handlerFor(read));
  app.post<ProviderRoute>(providersPath, settings, handlerFor(write));
  app.get<ProviderRoute>(providerPath, handlerFor(read));
  app.get<ProviderRoute>(drainPath, handlerFor(drain));
  app.post<ProviderRoute>(drainPath, selection, handlerFor(drain));
  app.post<ProviderRoute>(providerPath + '/switch-on', selection, handlerFor(switchOn));
  app.get<ProviderRoute>(bindingsPath, handlerFor(bindings));
  app.get<ProviderRoute>(dependenciesPath, handlerFor(dependencies));
  app.post<ProviderRoute>(dependenciesPath + '/preview', settings, handlerFor(dependencies));
  app.post<ProviderRoute>(bindingsPath, selection, handlerFor(bindings));
  app.get<ProviderRoute>(providerPath + '/changes/:commandId', handlerFor(readStatus));
  app.post<ProviderRoute>(providerPath + '/key', settings, handlerFor(writeKey));
  app.post<ProviderRoute>(providerPath + '/verify', settings, handlerFor(verify));

  /** Give each provider action the same session and error handling. */
  function handlerFor(action: ProviderHandler)
  {
    return handler;

    /** Resolve the current member before interpreting any provider command. */
    async function handler(request: FastifyRequest<ProviderRoute>, reply: FastifyReply)
    {
      reply.header('cache-control', 'no-store');
      const session = sessionFor(request, config, new Date());
      if (!session) {
        reply.code(http.HTTP_STATUS_UNAUTHORIZED);
        const response = { status: MemberAccessStatus.Refused };
        return reply.send(response);
      }
      if (!options) {
        reply.code(http.HTTP_STATUS_SERVICE_UNAVAILABLE);
        const response = { status: MemberAccessStatus.Unavailable };
        return reply.send(response);
      }
      if (!trustedRequest(request, config, options, session)) {
        reply.code(http.HTTP_STATUS_FORBIDDEN);
        const response = { status: MemberAccessStatus.Refused };
        return reply.send(response);
      }
      try {
        const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
        if (!memberId) {
          throw new ProviderRefused();
        }
        return await action(request, reply, options, memberId);
      } catch (error) {
        if (error instanceof AuthorityApplying) {
          reply.code(accessApplyingStatusCode);
          const response = { status: MemberAccessStatus.Applying };
          return reply.send(response);
        }
        if (error instanceof ProviderChoiceRefused) {
          reply.code(http.HTTP_STATUS_FORBIDDEN);
          const response = { status: MemberAccessStatus.Refused, reason: error.reason };
          return reply.send(response);
        }
        let code: number = http.HTTP_STATUS_SERVICE_UNAVAILABLE;
        if (error instanceof z.ZodError)
          code = http.HTTP_STATUS_BAD_REQUEST;
        else if (error instanceof ProviderRefused || error instanceof MemberAccessRefused)
          code = http.HTTP_STATUS_FORBIDDEN;
        else if (error instanceof ProviderConflict)
          code = http.HTTP_STATUS_CONFLICT;
        const status = code === http.HTTP_STATUS_SERVICE_UNAVAILABLE
          ? MemberAccessStatus.Unavailable
          : MemberAccessStatus.Refused;
        const result = error instanceof ProviderUnpriced
          ? { status, reason: providerForbiddenReason.UnknownPrice }
          : { status };
        reply.code(code);
        return reply.send(result);
      }
    }
  }
}

/** Require a matching organisation and silo, and check browser origin on every write. */
function trustedRequest(request: FastifyRequest<ProviderRoute>, config: AuthConfig,
  options: ProviderOptions, session: Parameters<typeof isOrganisationSession>[1])
{
  if (!isOrganisationSession(config, session)) {
    return false;
  }
  if (options.silo !== options.binding.silo) {
    return false;
  }
  if (request.method !== 'POST') {
    return true;
  }
  const redirect = new URL(config.redirectUri);
  return request.headers.origin === redirect.origin;
}

/** Accept only a new provider or a change to its list of models on the collection route. */
async function write(request: FastifyRequest<ProviderRoute>, reply: FastifyReply,
  options: ProviderOptions, memberId: string)
{
  const body = commandBody.parse(request.body);
  if (body['action'] !== ProviderAction.Create && body['action'] !== ProviderAction.Models) {
    throw new z.ZodError([]);
  }
  const receipt = await providerCommand(options.store, options.binding, memberId, body);
  return reply.send(receipt);
}

/** Sign the reviewed provider command and keep paid tests on the private gateway. */
async function verify(request: FastifyRequest<ProviderRoute>, reply: FastifyReply,
  options: ProviderOptions, memberId: string)
{
  const { providerId } = providerParameters.parse(request.params);
  const body = commandBody.parse(request.body);
  if ('providerId' in body) {
    throw new z.ZodError([]);
  }
  const commandInput = { ...body, providerId };
  const raw = providerVerificationSchema.parse(commandInput);
  if (raw.action === CheckAction.Skip) {
    const result = await requestProviderVerification(options.store, options.binding, memberId, raw);
    return reply.send(result.receipt);
  }
  await providerAuthority(options.store, options.binding, memberId);
  if (!options.verification) {
    throw new Error('Verification unavailable');
  }
  const commandDigest = sha256HexOfJson(raw);
  const capability = { silo: options.silo, memberId, commandDigest };
  const token = await options.verification.tokens.providerVerification(capability);
  const headers = { authorization: `Bearer ${token.value}`, 'content-type': 'application/json' };
  // Refuse redirects to keep the check token and command on the private gateway.
  const command: RequestInit = {
    method: 'POST', headers, body: JSON.stringify(raw),
    redirect: 'manual', signal: AbortSignal.timeout(verificationTimeoutMs),
  };
  const target = options.verification.gatewayCommandUrl + providerVerificationPath;
  const response = await fetch(target, command);
  const result = await verificationReply(response, providerId, raw.expectedRevision);
  reply.code(response.status);
  return reply.send(result);
}

/** Check current administrator access before reading the provider projection. */
async function read(request: FastifyRequest<ProviderRoute>, reply: FastifyReply,
  options: ProviderOptions, memberId: string)
{
  await readActiveMember(options.store, options.binding, memberId, RequiredMemberPermission.Admin);
  const input = parameters.parse(request.params);
  const rows = await readProviders(options.db, options.silo, input.providerId);
  const publicRows = rows.map(providerRow);
  const now = new Date();
  const result = {
    rows: publicRows, loadedAt: now.toISOString(),
    access: { grantsAvailable: true, reason: modelAccessRoutes },
  };
  return reply.send(result);
}

/** Return a receipt without exposing key material or the private storage reference. */
async function writeKey(request: FastifyRequest<ProviderRoute>, reply: FastifyReply,
  options: ProviderOptions, memberId: string)
{
  const receipt = await saveKey(options, memberId, request.params, request.body);
  return reply.send(receipt);
}

/** Recheck the caller after recovery before disclosing even a missing command. */
async function readStatus(request: FastifyRequest<ProviderRoute>, reply: FastifyReply,
  options: ProviderOptions, memberId: string)
{
  const input = changeParameters.parse(request.params);
  const deadline = performance.now() + changeDeadlineMs;
  const result = await readChange(options, input.providerId, input.commandId, deadline, memberId);
  await readActiveMember(options.store, options.binding, memberId, RequiredMemberPermission.Admin);
  const code = result.status === ProviderStatus.NotFound
    ? http.HTTP_STATUS_NOT_FOUND
    : http.HTTP_STATUS_OK;
  const checked = reply.code(code);
  return checked.send(result);
}

/** Check permission on replay and store a new key only for the reviewed revision. */
async function saveKey(options: ProviderOptions, memberId: string,
  params: ProviderRoute['Params'], raw: ProviderRoute['Body'])
{
  const { providerId } = providerParameters.parse(params);
  const input = keyInput.parse(raw);
  const fresh = await providerAuthority(options.store, options.binding, memberId);
  fresh.include(`provider-${providerId}`);
  const { rows, state } = await providerHistory(options.store, options.silo,
    providerId, fresh.deadline);
  /** Match retries to the original command before checking the current revision. */
  function matchesCommand(row: (typeof rows)[number])
  {
    return row.event.commandId === input.commandId;
  }
  const previous = rows.find(matchesCommand);
  const secretRef = providerSecretRef(options.silo, providerId, input.commandId);
  const command = { action: ProviderAction.Key, providerId, commandId: input.commandId,
    expectedRevision: input.expectedRevision, secretRef };
  await providerPermission(options.binding, memberId, rows);
  if (state?.retired && !previous) {
    throw new ProviderRefused();
  }
  if (!previous) {
    if (!state || state.revision !== input.expectedRevision) {
      await cleanProviderSecrets(options, providerId, secretRef, input.expectedRevision);
      throw new ProviderConflict();
    }
    if (!options.secrets) {
      throw new Error('Secret store unavailable');
    }
    await fresh();
    await options.secrets.save(secretRef, input.key);
  }
  try {
    const result = await providerCommand(options.store, options.binding, memberId, command, fresh);
    await cleanProviderSecrets(options, providerId, secretRef, input.expectedRevision);
    return { ...result, clearKey: true };
  } catch (error) {
    // If the append reply was lost, read the event history before deciding
    // whether this secret was saved. Keep it when history is unavailable so a
    // later retry can check again.
    await cleanProviderSecrets(options, providerId, secretRef, input.expectedRevision);
    throw error;
  }
}

/** Keep the active key and any candidate that an in-flight retry could still save. */
async function cleanProviderSecrets(options: ProviderOptions, providerId: string,
  candidate: string, expectedRevision: number)
{
  if (!options.secrets) {
    return;
  }
  const current = await providerHistory(options.store, options.silo, providerId);
  const references = new Set([candidate]);
  for (const row of current.rows) {
    if (row.event.type === ProviderEventType.KeySaved) {
      const saved = providerKeySchema.parse(row.event.data);
      references.add(saved.secretRef);
    }
  }
  const revision = current.state?.revision;
  const candidateIsPending = revision !== undefined && revision <= expectedRevision;
  for (const reference of references) {
    if (reference === current.state?.secretRef) {
      continue;
    }
    // Another retry can still append at this revision, even after this caller is refused.
    if (reference === candidate && candidateIsPending) {
      continue;
    }
    await options.secrets.remove(reference);
  }
}

/** Read provider dependencies or save a choice without disclosing denied bindings. */
async function bindings(request: FastifyRequest<ProviderRoute>, reply: FastifyReply,
  options: ProviderOptions, memberId: string)
{
  const { providerId } = providerParameters.parse(request.params);
  if (request.method === 'POST') {
    try {
      const receipt = await providerBindingCommand(options.store, options.binding,
        memberId, providerId, request.body);
      return reply.send(receipt);
    } catch (error) {
      if (error instanceof ProviderRefused && !(error instanceof ProviderChoiceRefused)) {
        const response = reply.code(http.HTTP_STATUS_FORBIDDEN);
        const refusal = {
          status: MemberAccessStatus.Refused, reason: providerForbiddenReason.permission_denied,
        };
        return response.send(refusal);
      }
      throw error;
    }
  }
  const result = await providerDependencies(options.store, options.binding,
    memberId, providerId, options.db);
  return reply.send(result);
}


/** Preview retirement at the supplied provider and routine positions when both are present. */
async function dependencies(request: FastifyRequest<ProviderRoute>, reply: FastifyReply,
  options: ProviderOptions, memberId: string)
{
  const { providerId } = providerParameters.parse(request.params);
  const query = dependencyQuery.parse(request.query);
  const proposal = request.method === 'POST' ? request.body : undefined;
  const expectedPositions = query.expectedProviderSequence !== undefined &&
    query.expectedRoutinePosition !== undefined
    ? { provider: query.expectedProviderSequence, routine: query.expectedRoutinePosition }
    : undefined;
  const result = await providerRetirementPreview(options.store, options.binding,
    memberId, providerId, options.db, query.after, proposal, expectedPositions);
  return reply.send(result);
}


/** Read or change the pause on new calls after checking the provider id. */
async function drain(request: FastifyRequest<ProviderRoute>, reply: FastifyReply,
  options: ProviderOptions, memberId: string)
{
  const { providerId } = providerParameters.parse(request.params);
  if (request.method === 'POST') {
    const receipt = await providerDrainCommand(options.store, options.binding,
      memberId, providerId, request.body);
    return reply.send(receipt);
  }
  const status = await providerDrainStatus(options.store, options.binding, memberId, providerId);
  return reply.send(status);
}

/** Check the saved positions after verifying the session, origin and route. */
async function switchOn(request: FastifyRequest<ProviderRoute>, reply: FastifyReply,
  options: ProviderOptions, memberId: string)
{
  const { providerId } = providerParameters.parse(request.params);
  const command = providerSwitchOnCommandSchema.parse(request.body);
  const receipt = await providerSwitchOn(options.store, options.binding,
    memberId, providerId, command);
  return reply.send(receipt);
}
