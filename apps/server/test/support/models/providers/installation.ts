/** @file Give each verification case its own Gateway, key store, permissions and budget. */

import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { exportPKCS8, generateKeyPair } from 'jose';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { beforeEach, afterEach } from 'vitest';

import { sendProviderTest } from '@opencrane/agents-verification/agent';
import { conversationHistoryFixture } from '@opencrane/models-runtime-fixture';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { freePort } from '@opencrane/nats-network-fixture/ports';
import { tokenIssuer } from '@opencrane/auth-tokens';
import { BudgetActor } from '@opencrane/budgets-actor';
import { startTestGateway } from '@opencrane/models-gateway-fixture/process';
import { startTestDecision } from '@opencrane/models-requests-fixture/decision';
import { createLogger } from '@opencrane/observability';
import { providerSecrets } from '@opencrane/secrets-files/provider-secrets';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz-fixture';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import { pgDb } from '@opencrane/projections-database/postgres';
import { providers } from '@opencrane/projections-models-providers';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { testAuthConfig } from '@opencrane/auth-fixture';

import { buildServer } from '../../../../src/server.ts';
import { AccessRole, SharedEvent, MessageField } from '../../../conversations/examples.ts';
import { resetUpstream, recordUpstream } from './upstream.ts';
import { VerificationExample } from './examples.ts';

/** Issue sessions for the installation under test. */
export const config = testAuthConfig({ expectedOrgId: VerificationExample.Organisation });

/** Read each verification command and any money it reserved. */
export let nats: Awaited<ReturnType<typeof natsFixture>>;

/** Pause or rebuild the permission store for this installation. */
export let fga: Awaited<ReturnType<typeof openfga>>;

/** Rebuild the provider and permission projections on the test database. */
export let dbs: Awaited<ReturnType<typeof databases>>;

/** Apply saved changes before reading the provider settings. */
export let runner: ProjectionRunner;

/** Observe and delay the database queries used by the HTTP routes. */
export let database: ReturnType<typeof pgDb>;

/** Send requests through the real provider administration handlers. */
export let app: ReturnType<typeof buildServer>;

/** Inspect the isolated Gateway configuration and usage file. */
export let secretDirectory: string;

/** Check which saved credentials survive a competing edit. */
export let secrets: ReturnType<typeof providerSecrets>;

/** Observe reservations and change the installation’s spending limit. */
export let actor: BudgetActor;

let decision: Awaited<ReturnType<typeof startTestDecision>>;
let gateway: Awaited<ReturnType<typeof startTestGateway>>;
let upstream: ReturnType<typeof createServer>;

/** Apply permission changes and inspect the resulting grants. */
export let auth: ReturnType<typeof memberAuthorisation>;

/** Resolve only the signed owner identity and give other sessions the ordinary member. */
function memberId(_silo: string, _issuer: string, subject: string)
{
  if (subject === VerificationExample.OwnerSubject)
    return Promise.resolve(AccessRole.Owner);
  return Promise.resolve('bob');
}

/** Save both memberships and apply the same roles to the permission store. */
async function prepareMembers()
{
  const joined = {
    ...event('provider-owner', VerificationExample.OwnerStream, SharedEvent.MemberJoined),
    silo: 'acme', correlation: {},
    principal: { kind: MessageField.Human, id: AccessRole.Owner },
    data: { memberId: AccessRole.Owner, email: 'owner@example.test', displayName: 'Owner',
      role: AccessRole.Owner, invitationId: 'invite-owner' },
  };
  await nats.store.append({ event: joined, expectedSequence: 0 });
  await auth.handler.handle(joined, pgDb(dbs.queue));
  const bob = { ...event('provider-bob', 'member-bob', SharedEvent.MemberJoined),
    silo: 'acme', correlation: {},
    principal: { kind: MessageField.Human, id: AccessRole.Owner },
    data: { memberId: 'bob', email: 'bob@example.test',
      displayName: 'Bob', role: AccessRole.Member, invitationId: 'invite-bob' } };
  await nats.store.append({ event: bob, expectedSequence: 0 });
  await auth.handler.handle(bob, pgDb(dbs.queue));
}

/** Start an isolated provider, Gateway, permission store and budget writer for one test. */
async function initialise()
{
  resetUpstream();
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader,
    createLogger('provider-test', { level: 'silent' }));
  await runner.initialise(providers);
  const binding = await createStore(fga.apiUrl, 'acme');
  auth = memberAuthorisation(binding);
  await prepareMembers();
  secretDirectory = await mkdtemp(`${tmpdir()}/provider-secrets-`);
  const issuer = 'https://provider-test.invalid';
  const keyPair = await generateKeyPair('ES256', { extractable: true });
  const privateKeyPath = `${secretDirectory}/issuer.pem`;
  await writeFile(privateKeyPath, await exportPKCS8(keyPair.privateKey));
  const tokens = await tokenIssuer({ privateKeyPath, issuer });
  upstream = createServer(recordUpstream);
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const upstreamAddress = upstream.address();
  if (!upstreamAddress || typeof upstreamAddress === 'string')
    throw new Error('Missing upstream');
  let port = await freePort();
  let readinessPort = await freePort();
  actor = new BudgetActor(nats.store, 'acme');
  await actor.start(100, 100, 'installation-default');
  secrets = providerSecrets(secretDirectory);
  const verificationOptions = { secrets,
    sendProviderTest,
    gatewayUrl: `http://127.0.0.1:${port}` };
  const conversationHistory = conversationHistoryFixture(nats.store, 'acme');
  decision = await startTestDecision(actor, { issuer, jwks: tokens.jwks, conversationHistory }, binding,
    { providers: verificationOptions });
  await writeFile(`${secretDirectory}/legacy-key`, 'fixture-only');
  const binary = resolve('spikes/s0-1c-real-model-smoke/.tools/agentgateway-linux-amd64');
  const gatewayOptions = { binary, port, readinessPort, decisionUrl: decision.url,
    issuer, upstream: `127.0.0.1:${upstreamAddress.port}`, keyFile: `${secretDirectory}/legacy-key`,
    configFile: `${secretDirectory}/gateway.json`, usageFile: `${secretDirectory}/usage.jsonl` };
  for (let attempt = 0; ; attempt++) {
    try {
      gateway = await startTestGateway(gatewayOptions);
      break;
    } catch (error) {
      const addressInUse = error instanceof Error &&
        /address (?:already )?in use/iu.test(error.message);
      if (!addressInUse || attempt >= 2) {
        throw error;
      }
      port = await freePort();
      readinessPort = await freePort();
      gatewayOptions.port = port;
      gatewayOptions.readinessPort = readinessPort;
      verificationOptions.gatewayUrl = `http://127.0.0.1:${port}`;
    }
  }
  database = pgDb(dbs.queue);
  app = buildServer(config, { providers: {
    silo: 'acme', store: nats.store, binding, db: database, feed: { memberId }, secrets,
    verification: { gatewayCommandUrl: decision.commandUrl, tokens },
  } });
}

/** Stop each service and remove the temporary credentials before the next case. */
async function close()
{
  await app?.close();
  await gateway?.stop();
  await decision?.close();
  if (upstream) {
    upstream.closeAllConnections();
    await new Promise<void>(closeUpstream);
  }
  await dbs?.close();
  await fga?.close();
  await nats?.close();
  if (secretDirectory)
    await rm(secretDirectory, { recursive: true, force: true });
}

/** Wait for the local provider to release its listening socket. */
function closeUpstream(resolve: () => void)
{
  upstream.close(resolve);
}

/** Give each selected test its own provider, event log, budget writer and real Gateway. */
export function useProviderServices()
{
  const startupTimeoutMs = 120_000;
  beforeEach(initialise, startupTimeoutMs);
  afterEach(close);
}

/** Reopen the Server from the saved store without starting another provider verification. */
export async function reopenProviderServer()
{
  await app.close();
  nats.store = await createEventStore(nats.connection);

  /** Use the same owner on the restarted Server. */
  function memberId()
  {
    return Promise.resolve(AccessRole.Owner);
  }
  const options = { silo: 'acme', store: nats.store, binding: auth.binding, db: database,
    feed: { memberId }, secrets };
  app = buildServer(config, { providers: options });
}
