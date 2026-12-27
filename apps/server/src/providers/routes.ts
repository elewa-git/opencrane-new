/** @file Serve provider settings and signed connection checks for organisation administrators. */
import { providerSwitchOnCommandSchema } from '@opencrane/protocol-models-chat-default';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { providerKeySchema } from '@opencrane/events-models-providers';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { readProviders } from '@opencrane/projections/providers';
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
} from '@opencrane/models/providers';
import { readChange, commandBody, providerRow } from '@opencrane/models/provider-change';
import { providerDrainCommand, providerDrainStatus } from '@opencrane/models/provider-drain';
import { providerSwitchOn } from '@opencrane/models/provider-switch-on';
import { providerBindingCommand, providerDependencies } from '@opencrane/models/provider-bindings';
import { providerRetirementPreview } from '@opencrane/models/provider-retirement-preview';
import { requestProviderVerification } from '@opencrane/models/provider-verification';
import { verificationReply } from '@opencrane/protocol-models-provider-checks';
import { CheckAction } from '@opencrane/protocol-models-verification/command.types';
import {
  providerVerificationPath, providerVerificationSchema,
} from '@opencrane/protocol-models-verification/request';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people/member-authority';
import { AuthorityApplying } from '@opencrane/people/paying-group';
import type { ProviderSecrets } from '@opencrane/secrets-files/provider-secrets.types';
import type { ProviderVerificationOptions } from '@opencrane/models/chatgpt-verification.types';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { sessionFor } from '@opencrane/auth/request-session';

export interface ProviderOptions extends GroupOptions, ProviderVerificationOptions {
  secrets?: ProviderSecrets;
}
const id = recordIdSchema;
const parameters = z.object({ providerId: id.optional() }).strict();
const providerParameters = z.object({ providerId: id }).strict();
const changeParameters = z.object({ providerId: id, commandId: id }).strict();
const keyInput = z.object({ commandId: id, expectedRevision: z.int().positive(),
  key: z.string().min(1).max(4096).regex(/^[\x21-\x7e]+$/u) }).strict();

/** Apply the same session and permission checks to provider setup, tests and retirement. */
export function registerProviderRoutes(app: FastifyInstance, config: AuthConfig,
  options?: ProviderOptions) {
  app.get('/api/org/providers', handlerFor(read));
  app.post('/api/org/providers', { bodyLimit: 8192 }, handlerFor(write));
  app.get('/api/org/providers/:providerId', handlerFor(read));
  app.get('/api/org/providers/:providerId/drain', handlerFor(drain));
  app.post('/api/org/providers/:providerId/drain', { bodyLimit: 4096 }, handlerFor(drain));
  app.post('/api/org/providers/:providerId/switch-on', { bodyLimit: 4096 }, handlerFor(switchOn));
  app.get('/api/org/providers/:providerId/bindings', handlerFor(bindings));
  app.get('/api/org/providers/:providerId/dependencies', handlerFor(dependencies));
  app.post('/api/org/providers/:providerId/dependencies/preview',
    { bodyLimit: 8192 }, handlerFor(dependencies));
  app.post('/api/org/providers/:providerId/bindings', { bodyLimit: 4096 }, handlerFor(bindings));
  app.get('/api/org/providers/:providerId/changes/:commandId', handlerFor(readStatus));
  app.post('/api/org/providers/:providerId/key', { bodyLimit: 8192 }, handlerFor(writeKey));
  app.post('/api/org/providers/:providerId/verify', { bodyLimit: 8192 }, handlerFor(verify));
  function handlerFor(action: ProviderHandler) {
    return handler;
    async function handler(request: FastifyRequest, reply: FastifyReply) {
      reply.header('cache-control', 'no-store');
      const session = sessionFor(request, config, new Date());
      if (!session) {
        reply.code(401);
        const response = { status: 'refused' };
        return reply.send(response);
      }
      if (!options) {
        reply.code(503);
        const response = { status: 'unavailable' };
        return reply.send(response);
      }
      if (!trustedRequest(request, config, options, session)) {
        reply.code(403);
        const response = { status: 'refused' };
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
          reply.code(425);
          const response = { status: 'access_applying' };
          return reply.send(response);
        }
        if (error instanceof ProviderChoiceRefused) {
          reply.code(403);
          const response = { status: 'refused', reason: error.reason };
          return reply.send(response);
        }
        const code = errorCode(error);
        const result = { status: code === 503 ? 'unavailable' : 'refused',
          ...(error instanceof ProviderUnpriced ? { reason: 'unknown_price' } : {}) };
        reply.code(code);
        return reply.send(result);
      }
    }
  }
}
type ProviderHandler = (request: FastifyRequest, reply: FastifyReply,
  options: ProviderOptions, memberId: string) => Promise<unknown>;
function trustedRequest(request: FastifyRequest, config: AuthConfig,
  options: ProviderOptions, session: { sub: string; orgId: string }) {
  if (!isOrganisationSession(config, session)) {
    return false;
  }
  if (options.silo !== options.binding.silo) {
    return false;
  }
  if (request.method !== 'POST') {
    return true;
  }
  return request.headers.origin === new URL(config.redirectUri).origin;
}
function errorCode(error: unknown) {
  if (error instanceof z.ZodError) {
    return 400;
  }
  if (error instanceof ProviderRefused || error instanceof MemberAccessRefused) {
    return 403;
  }
  if (error instanceof ProviderConflict) {
    return 409;
  }
  return 503;
}
async function write(request: FastifyRequest, reply: FastifyReply,
  options: ProviderOptions, memberId: string) {
  const body = commandBody.parse(request.body);
  if (body['action'] !== 'create' && body['action'] !== 'models') {
    throw new z.ZodError([]);
  }
  const receipt = await providerCommand(options.store, options.binding, memberId, body);
  return reply.send(receipt);
}
const verificationTimeoutMs = 20_000;

/** Sign the reviewed provider command and keep paid tests on the private gateway. */
async function verify(request: FastifyRequest, reply: FastifyReply,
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
  // Never follow a redirect: it would send the check token and the command to another server.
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
async function read(request: FastifyRequest, reply: FastifyReply,
  options: ProviderOptions, memberId: string) {
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  const input = parameters.parse(request.params);
  const rows = await readProviders(options.db, options.silo, input.providerId);
  const publicRows = rows.map(providerRow);
  return reply.send({ rows: publicRows, loadedAt: new Date().toISOString(),
    access: { grantsAvailable: true, reason: 'model_access_routes' } });
}
async function writeKey(request: FastifyRequest, reply: FastifyReply,
  options: ProviderOptions, memberId: string) {
  const receipt = await saveKey(options, memberId, request.params, request.body);
  return reply.send(receipt);
}
async function readStatus(request: FastifyRequest, reply: FastifyReply,
  options: ProviderOptions, memberId: string) {
  const input = changeParameters.parse(request.params);
  const deadline = performance.now() + 10_000;
  const result = await readChange(options, input.providerId, input.commandId, deadline, memberId);
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  return reply.code(result.status === 'not_found' ? 404 : 200).send(result);
}
async function saveKey(options: ProviderOptions, memberId: string, params: unknown, raw: unknown) {
  const { providerId } = providerParameters.parse(params);
  const input = keyInput.parse(raw);
  const fresh = await providerAuthority(options.store, options.binding, memberId);
  fresh.include(`provider-${providerId}`);
  const { rows, state } = await providerHistory(options.store, options.silo,
    providerId, fresh.deadline);
  function matchesCommand(row: (typeof rows)[number]) {
    return row.event.commandId === input.commandId;
  }
  const previous = rows.find(matchesCommand);
  const secretRef = providerSecretRef(options.silo, providerId, input.commandId);
  const command = { action: 'key', providerId, commandId: input.commandId,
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
async function cleanProviderSecrets(options: ProviderOptions, providerId: string,
  candidate: string, expectedRevision: number) {
  if (!options.secrets) {
    return;
  }
  const current = await providerHistory(options.store, options.silo, providerId);
  const references = new Set([candidate]);
  for (const row of current.rows) {
    if (row.event.type === 'provider.key_saved') {
      references.add(providerKeySchema.parse(row.event.data).secretRef);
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
async function bindings(request: FastifyRequest, reply: FastifyReply,
  options: ProviderOptions, memberId: string) {
  const { providerId } = providerParameters.parse(request.params);
  if (request.method === 'POST') {
    try {
      const receipt = await providerBindingCommand(options.store, options.binding,
        memberId, providerId, request.body);
      return reply.send(receipt);
    } catch (error) {
      if (error instanceof ProviderRefused && !(error instanceof ProviderChoiceRefused)) {
        return reply.code(403).send({ status: 'refused', reason: 'permission_denied' });
      }
      throw error;
    }
  }
  const result = await providerDependencies(options.store, options.binding,
    memberId, providerId, options.db);
  return reply.send(result);
}

async function dependencies(request: FastifyRequest, reply: FastifyReply,
  options: ProviderOptions, memberId: string) {
  const { providerId } = providerParameters.parse(request.params);
  const query = z.object({ after: z.coerce.number().int().nonnegative().optional(),
    expectedProviderSequence: z.coerce.number().int().nonnegative().optional(),
    expectedRoutinePosition: z.coerce.number().int().nonnegative().optional() }).strict()
    .parse(request.query);
  const proposal = request.method === 'POST' ? request.body : undefined;
  const expectedPositions = query.expectedProviderSequence !== undefined &&
    query.expectedRoutinePosition !== undefined
    ? { provider: query.expectedProviderSequence, routine: query.expectedRoutinePosition }
    : undefined;
  const result = await providerRetirementPreview(options.store, options.binding,
    memberId, providerId, options.db, query.after, proposal, expectedPositions);
  return reply.send(result);
}

async function drain(request: FastifyRequest, reply: FastifyReply,
  options: ProviderOptions, memberId: string) {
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
async function switchOn(request: FastifyRequest, reply: FastifyReply,
  options: ProviderOptions, memberId: string)
{
  const { providerId } = providerParameters.parse(request.params);
  const command = providerSwitchOnCommandSchema.parse(request.body);
  const receipt = await providerSwitchOn(options.store, options.binding,
    memberId, providerId, command);
  return reply.send(receipt);
}
