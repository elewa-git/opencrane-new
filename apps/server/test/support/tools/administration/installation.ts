/** @file Give each administration case its own services, permissions and spending limit. */

import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';

import { conversationHistoryFixture } from '@opencrane/models-runtime-fixture';
import { budgets } from '@opencrane/budgets-accounting';
import { BudgetActor } from '@opencrane/budgets-actor';
import { startTestDecision } from '@opencrane/models-requests-fixture/decision';
import { tokenIssuer } from '@opencrane/auth-tokens';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz-fixture';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { createLogger } from '@opencrane/observability';
import { auditTrail } from '@opencrane/projections-audit-history';
import { computers } from '@opencrane/projections-computers';
import {
  connectComputers, connectMcpCatalogue, connectMemberFeed, pgDb,
} from '@opencrane/projections-database/postgres';
import { mcpCatalogue } from '@opencrane/projections-tools-register';
import { members } from '@opencrane/projections-people-members';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { testAuthConfig } from '@opencrane/auth-fixture';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { savedEventFields } from '@opencrane/events-envelope/testing';

import { catalogueExamples } from '../catalogue-examples.ts';
import { integrationSessionHeaders } from '../integration-session.ts';
import { buildServer } from '../../../../src/server.ts';
import {
  ActorId, AccessRole, AssistantKind, SharedEvent, WorkStatus, MessageField,
  SigningFormat,
} from '../../../conversations/examples.ts';
import { IntegrationExample } from '../../../tools/integrations/support/examples.ts';
import { AdministrationExample } from './examples.ts';

/** Keep the development identity and expected organisation together. */
export const config = { ...testAuthConfig(), expectedOrgId: IntegrationExample.Organisation };

/** Control the OpenFGA process that answers real permission checks. */
export let fga: Awaited<ReturnType<typeof openfga>>;

/** Inspect the private PostgreSQL tables for the current case. */
export let dbs: Awaited<ReturnType<typeof databases>>;

/** Read and append the events of this case only. */
export let nats: Awaited<ReturnType<typeof natsFixture>>;

/** Make membership changes visible to the administration endpoints. */
export let feed: Awaited<ReturnType<typeof connectMemberFeed>>;

/** Read the current tool register and each server’s saved review. */
export let catalogue: ReturnType<typeof connectMcpCatalogue>;
let computerRows: ReturnType<typeof connectComputers>;

/** Send requests through the same Server handlers as the browser. */
export let app: ReturnType<typeof buildServer>;

/** Update or rebuild the tables from this case’s saved events. */
export let runner: ProjectionRunner;

/** Apply current membership and verify permission independently of the browser. */
export let authorisation: ReturnType<typeof memberAuthorisation>;

/** Check what the budget writer accepts and the money it still holds. */
export let actor: BudgetActor;

/** Check requests against this case’s isolated decision service. */
export let decision: Awaited<ReturnType<typeof startTestDecision>>;
let keyDirectory: string;

/** Issue credentials trusted only by the temporary service. */
export let tokens: Awaited<ReturnType<typeof tokenIssuer>>;
let id = 0;
const streamSequences = new Map<string, number>();

/** Allow a fresh permission store to finish starting before the first request. */
async function startPermissions()
{
  fga = await openfga();
}

/** Stop this suite’s permission service after the last installation closes. */
async function stopPermissions()
{
  await fga.close();
}

/** Hold the administration page at the point when the examples were recorded. */
function observedAt()
{
  return new Date('2026-10-01T09:40:00Z');
}

/** Combine the example for a saved event with the fields under test and validate it. */
export function fixture(type: string, subject: string, data: EventPayload,
  silo: string = AdministrationExample.Silo): EventEnvelope
{
  const definition = getEventDefinition(type);
  if (!definition || typeof definition.example !== 'object' || definition.example === null)
    throw new Error('Bad fixture type');
  const fields = savedEventFields.parse(definition.example);
  const eventData = { ...fields, ...data };
  if (type === IntegrationExample.Registered && !Object.hasOwn(data, 'catalogueRef'))
    delete eventData['catalogueRef'];
  if (type === AdministrationExample.Discovered && !Object.hasOwn(data, 'serverInfo'))
    delete eventData['serverInfo'];
  id++;
  const minute = String(id);
  const parsed = parseEventByType({ id: `integration-${id}`, commandId: `integration-${id}`, type,
    source: AdministrationExample.Silo, time: `2026-10-01T00:${minute.padStart(2, '0')}:00Z`, subject, silo,
    principal: { id: AccessRole.Admin, kind: MessageField.Human }, data: eventData });
  if (!parsed.success)
    throw new Error(`Bad ${type} fixture: ${parsed.reason}`);
  return parsed.event;
}

/** Write at the last position observed by this test so concurrent changes are visible. */
export async function append(event: EventEnvelope)
{
  const expectedSequence = streamSequences.get(event.subject) ?? 0;
  const result = await nats.store.append({ event, expectedSequence });
  assert.equal(result.status, WorkStatus.Appended);
  if (result.status === WorkStatus.Appended)
    streamSequences.set(event.subject, result.sequence);
}

/** Invite a member and apply the same role to the event store and OpenFGA. */
export async function member(memberId: string, role: typeof AccessRole[keyof typeof AccessRole])
{
  const subject = `member-${memberId}`;
  await append(fixture(SharedEvent.MemberInvited, subject, { memberId, role,
    invitationId: `invite-${memberId}`,
    invitedIdentity: { issuer: config.issuerUrl, sub: `oidc-${memberId}` },
      expiresAt: '2026-10-02T00:00:00Z' }));
  const joined = { ...fixture(SharedEvent.MemberJoined, subject, { memberId, role,
    email: `${memberId}@example.test`,
    displayName: memberId, invitationId: `invite-${memberId}` }), principal: { id: `oidc-${memberId}`,
      kind: MessageField.Human } };
  await append(joined);
  await authorisation.handler.handle(joined, pgDb(dbs.queue));
}

/** Add a saved MCP server event to the requested installation. */
export async function mcp(serverId: string, type: string, data: EventPayload,
  silo: string = AdministrationExample.Silo)
{
  await append(fixture(type, `mcp-${serverId}`, { serverId, ...data }, silo));
}

/** Sign a request for the specified member of this installation. */
export const headers = integrationSessionHeaders(config);

/** Give each case new chat, budget, permission and catalogue data. */
async function startIntegrationServices()
{
  dbs = await databases();
  nats = await natsFixture();
  id = 0;
  streamSequences.clear();
  runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader, createLogger('integration-test',
    { level: 'silent' }));
  await runner.initialise(members);
  await runner.initialise(auditTrail);
  await runner.initialise(budgets);
  actor = new BudgetActor(nats.store, AdministrationExample.Silo);
  const dailyCeilingCents = 2_000;
  const installationCeilingCents = 20_000;
  await actor.start(dailyCeilingCents, installationCeilingCents, 'installation-default');
  await runner.run(budgets);
  await runner.initialise(mcpCatalogue);
  await runner.initialise(computers);
  const store = await createStore(fga.apiUrl, AdministrationExample.Silo);
  authorisation = memberAuthorisation(store);
  await member(ActorId.Alice, AccessRole.Owner);
  await member('amina', AccessRole.Admin);
  await member(ActorId.Bob, AccessRole.Member);
  await runner.run(members);

  await catalogueExamples(mcp);
  await runner.run(mcpCatalogue);
  const assistant = fixture(SharedEvent.AssistantCreated, 'assistant-personal-alice', {
    assistantId: 'personal-alice', ownerId: ActorId.Alice, kind: AssistantKind.Personal,
  });
  await append(assistant);
  await authorisation.handler.handle(assistant, pgDb(dbs.queue));
  const permission = await authorisation.actsFor(ActorId.Alice, 'personal-alice');
  assert.equal(permission.allowed, true);
  await append(fixture(SharedEvent.ComputerClaimed, 'computer-personal-alice',
    { assistantId: 'personal-alice',
    computerId: 'computer-alice', sandboxUid: 'sandbox-alice', generation: 1, tokenId: 'token:alice' }));
  await append(fixture(SharedEvent.ComputerReady, 'computer-personal-alice',
    { assistantId: 'personal-alice', computerId: 'computer-alice' }));
  await runner.run(computers);

  const connectionString = String(dbs.queue.options.connectionString);
  feed = await connectMemberFeed(connectionString);
  catalogue = connectMcpCatalogue(connectionString);
  computerRows = connectComputers(connectionString);
  keyDirectory = await mkdtemp(`${tmpdir()}/budget-config-`);
  const privateFormat = SigningFormat.Private;
  const publicFormat = SigningFormat.Public;
  const keyOptions = {
    namedCurve: 'P-256',
    privateKeyEncoding: { type: privateFormat, format: 'pem' },
    publicKeyEncoding: { type: publicFormat, format: 'pem' },
  } as const;
  const key = generateKeyPairSync('ec', keyOptions);
  await writeFile(`${keyDirectory}/key.pem`, key.privateKey, { mode: 0o600 });
  tokens = await tokenIssuer({ privateKeyPath: `${keyDirectory}/key.pem`,
    issuer: 'https://lifecycle.test/' });
  const conversationHistory = conversationHistoryFixture(nats.store, AdministrationExample.Silo);
  decision = await startTestDecision(actor, { jwks: tokens.jwks,
    issuer: 'https://lifecycle.test/', conversationHistory }, authorisation.binding);
  const common = { silo: AdministrationExample.Silo, store: nats.store, feed,
    binding: authorisation.binding };
  const audit = { ...common, db: pgDb(dbs.queue) };
  const budget = { gatewayCommandUrl: decision.commandUrl, tokens };
  const integrations = { ...common, catalogue, budget, modelDb: pgDb(dbs.queue), now: observedAt };
  const inventory = { ...common, computers: computerRows, now: observedAt };
  const options = { audit, integrations, computers: inventory };
  app = buildServer(config, options);
}

/** Close callers before services and report every failure after releasing the key. */
async function closeIntegrationServices()
{
  const servers = [app?.close(), decision?.close()];
  const results: PromiseSettledResult<void>[] = await Promise.allSettled(servers);
  const readers = [feed?.close(), catalogue?.close(), computerRows?.close(), nats?.close()];
  results.push(...await Promise.allSettled(readers));
  results.push(...await Promise.allSettled([dbs?.close()]));
  const errors: Error[] = [];
  for (const result of results) {
    if (result.status !== AdministrationExample.Rejected)
      continue;
    if (result.reason instanceof Error)
      errors.push(result.reason);
    else
      errors.push(new Error('Integration service failed to close', { cause: result }));
  }
  if (keyDirectory)
    await rm(keyDirectory, { recursive: true, force: true });
  if (errors.length)
    throw new AggregateError(errors, 'Integration fixture cleanup failed');
}

/** Start one permission service per suite and a separate installation for every test. */
export function useIntegrationServices()
{
  const serviceTimeoutMs = 30_000;
  const permissionTimeoutMs = 120_000;
  beforeAll(startPermissions, permissionTimeoutMs);
  afterAll(stopPermissions);
  beforeEach(startIntegrationServices, serviceTimeoutMs);
  afterEach(closeIntegrationServices);
}
