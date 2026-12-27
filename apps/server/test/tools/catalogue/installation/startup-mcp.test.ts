/** @file Verify which saved tool credentials can reach installation review without a live call. */

import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { afterEach, it } from 'vitest';
import type { z } from 'zod';

import { history } from '@opencrane/event-store/event-history';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import type { hostedCredentialContractSchema } from '@opencrane/events-tools-credentials/startup';
import {
  CredentialDelivery, CredentialMaterial, CredentialMode, CredentialRenewal,
} from '@opencrane/events-tools-credentials/values';
import { mcpServerRegisteredDataSchema } from '@opencrane/events-tools-registration/server';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { discoveryStatus } from '@opencrane/tools-catalogue/registration';

import { installWorker } from '../../../../../../infra/dev-stack/test/installation.ts';
import { AccessRole, WorkStatus } from '../../../conversations/examples.ts';

/** Accept a saved credential declaration even when the installer must reject it. */
type HostedDeclaration = z.input<typeof hostedCredentialContractSchema>;

const digestLength = 64;
const maxCapabilitySeconds = 30;
const maxOAuthSeconds = 600;
const hosted = 'hosted';
const withoutAccount = 'none';
const connectionRequired = 'connection_required';
const lastingSecret = 'lasting_startup_secret_required';
const unverified = 'startup_contract_unverified';
const needsInput = 'needs_input';
const pendingReview = 'pending_review';
const imageDigest = 'a'.repeat(digestLength);
const locator = `registry.example.test/startup@sha256:${imageDigest}`;
const contract: HostedDeclaration = {
  credentialMode: CredentialMode.ShortLived, materialKind: CredentialMaterial.Capability,
  maxLifetimeSeconds: maxCapabilitySeconds,
  delivery: CredentialDelivery.InMemory,
  renewal: CredentialRenewal.Provider,
  upstreamEnforcesExpiry: true, upstreamEnforcesBinding: true,
  imageDigest, launcherDigest: 'b'.repeat(digestLength), dependencyDigest: 'c'.repeat(digestLength),
  configurationDigest: 'd'.repeat(digestLength), upstreamBindingDigest: 'e'.repeat(digestLength),
  evidenceRef: 'evidence:synthetic-startup',
};
const cleanups: (() => Promise<void>)[] = [];

/** Close the HTTP worker before shutting down its event store. */
async function closeFixtures()
{
  cleanups.reverse();
  for (const close of cleanups) {
    await close();
  }
  cleanups.length = 0;
}

afterEach(closeFixtures);

/** Register the exact declaration supplied by the test and count attempted network calls. */
async function setup(credentialContract?: HostedDeclaration)
{
  const nats = await natsFixture();

  /** Release the disposable event store even when installation fails. */
  async function closeNats()
  {
    await nats.close();
  }
  cleanups.push(closeNats);
  const app = Fastify();

  /** Stop the installation worker before releasing its dependencies. */
  async function closeApp()
  {
    await app.close();
  }
  cleanups.push(closeApp);
  let networkRequests = 0;

  /** Fail any attempt to contact a provider during local review. */
  async function refuseNetwork(): Promise<never>
  {
    await Promise.resolve();
    networkRequests += 1;
    throw new Error('Hosted review must not contact an upstream');
  }
  const network = { resolve: refuseNetwork };
  const worker = installWorker(app, nats.store, 'test', network);
  const data = { serverId: 'startup', kind: hosted, locator, registeredBy: AccessRole.Admin,
    ...(credentialContract === undefined ? {} : { credentialContract }) };
  const registration = mcpServerRegisteredDataSchema.parse(data);
  const event = envelope('test', 'mcp-startup', 'mcp.server_registered', registration, 'register');
  const registered = await nats.store.append({ event, expectedSequence: 0 });
  assert.equal(registered.status, WorkStatus.Appended);

  /** Expose the number of attempts even if the worker handled the refusal. */
  function requests()
  {
    return networkRequests;
  }
  return { store: nats.store, worker, requests };
}

/** Check the member-facing result separately from the stored event. */
async function checkDiscovery(
  fixture: Awaited<ReturnType<typeof setup>>,
  state: typeof WorkStatus.Failed | typeof needsInput,
  reason: typeof lastingSecret | typeof unverified | typeof pendingReview,
)
{
  const result = await discoveryStatus(fixture.store, 'test', 'startup');
  assert.equal(result?.state, state);
  assert.equal(result?.reason, reason);
  return result;
}

const refusedContracts = [
  { name: 'lasting', value: { credentialMode: CredentialMode.Lasting },
    reason: lastingSecret },
  { name: 'environment-only', value: { ...contract, delivery: CredentialDelivery.Environment },
    reason: lastingSecret },
  { name: 'raw bearer', value: { ...contract, materialKind: CredentialMaterial.RawBearer },
    reason: lastingSecret },
  { name: 'per-call lease', value: { ...contract, materialKind: CredentialMaterial.Lease },
    reason: unverified },
  { name: 'unknown', value: { credentialMode: CredentialMode.Unspecified },
    reason: unverified },
  { name: 'missing evidence', value: { ...contract, evidenceRef: undefined },
    reason: unverified },
  { name: 'changed image', value: { ...contract, imageDigest: 'f'.repeat(digestLength) },
    reason: unverified },
  { name: 'unenforced expiry', value: { ...contract, upstreamEnforcesExpiry: false },
    reason: unverified },
  { name: 'unbound upstream', value: { ...contract, upstreamEnforcesBinding: false },
    reason: unverified },
  { name: 'missing dependencies', value: { ...contract, dependencyDigest: undefined },
    reason: unverified },
  { name: 'launch-only capability', value: { ...contract, renewal: CredentialRenewal.Restart },
    reason: unverified },
  { name: 'long OAuth access', value: { ...contract, materialKind: CredentialMaterial.OAuth,
    maxLifetimeSeconds: maxOAuthSeconds + 1 }, reason: unverified },
  { name: 'unbounded lifetime', value: { ...contract, maxLifetimeSeconds: maxCapabilitySeconds + 1 },
    reason: unverified },
] as const;

/** Require one rejection and no extra events when the worker retries discovery. */
async function refusesContract(testCase: (typeof refusedContracts)[number])
{
  const fixture = await setup(testCase.value);
  await fixture.worker.discover('startup');
  const status = await checkDiscovery(fixture, WorkStatus.Failed, testCase.reason);
  assert.equal(status?.inventory, undefined);
  assert.equal(fixture.requests(), 0);
  const rows = await history(fixture.store, 'mcp-startup', 'test');
  assert.equal(rows.length, 2);
  assert.equal(rows[1]?.event.type, 'mcp.server_rejected');
  await fixture.worker.discover('startup');
  const recorded = await history(fixture.store, 'mcp-startup', 'test');
  assert.equal(recorded.length, 2);
}

it.each(refusedContracts)('refuses $name before offering Connect or publication', refusesContract);

/** Keep an accepted declaration unpublished until an administrator completes review. */
async function acceptsReviewOnly()
{
  const fixture = await setup(contract);
  await fixture.worker.discover('startup');
  await checkDiscovery(fixture, needsInput, pendingReview);
  assert.equal(fixture.requests(), 0);
  const recorded = await history(fixture.store, 'mcp-startup', 'test');
  assert.equal(recorded.length, 1);
  const policy = await readToolPolicy(fixture.store, 'test', 'startup');
  assert.equal(policy.published, false);
  assert.equal(policy.connectionId, null);
}

it('accepts the compatible synthetic contract for review without starting a callable process',
  acceptsReviewOnly);

/** Check that forged discovery and publication claims cannot enable hosted access. */
async function keepsHostedClosed(credentialContract?: HostedDeclaration)
{
  const fixture = await setup(credentialContract);
  await fixture.worker.discover('startup');
  const registrationPosition = await fixture.store.head('mcp-startup');
  const discovered = { serverId: 'startup', toolCount: 0, schemaDigest: imageDigest,
    connectionId: 'forged-connection', accountMode: withoutAccount, tools: [] };
  const discovery = envelope('test', 'mcp-startup', 'mcp.server_discovered', discovered, 'discover');
  const discoveredResult = await fixture.store.append({ event: discovery,
    expectedSequence: registrationPosition });
  assert.equal(discoveredResult.status, WorkStatus.Appended);
  const publication = envelope('test', 'mcp-startup', 'mcp.server_published',
    { serverId: 'startup', publishedBy: AccessRole.Admin }, 'publish');
  const publicationPosition = await fixture.store.head('mcp-startup');
  const publishedResult = await fixture.store.append({ event: publication,
    expectedSequence: publicationPosition });
  assert.equal(publishedResult.status, WorkStatus.Appended);
  const policy = await readToolPolicy(fixture.store, 'test', 'startup');
  assert.equal(policy.published, false);
  if (credentialContract === undefined) {
    await checkDiscovery(fixture, WorkStatus.Failed, unverified);
  }
}

/** Withhold hosted access when the old record lacks a credential declaration. */
async function keepsLegacyClosed()
{
  const fixture = await setup();
  await fixture.worker.discover('startup');
  await checkDiscovery(fixture, WorkStatus.Failed, unverified);
  await keepsHostedClosed();
}

it('keeps legacy hosted records closed even after a credential-free publication claim',
  keepsLegacyClosed);

/** Withhold access even if an otherwise valid declaration accompanies the claim. */
async function keepsCompatibleClosed()
{
  await keepsHostedClosed(contract);
}

it('keeps compatible startup evidence closed even after a publication claim', keepsCompatibleClosed);

const rawFields = ['token', 'bearer', 'refreshToken', 'clientSecret'];

/** Refuse raw secrets before a registration can be appended. */
function rejectsMaterial(field: string)
{
  const data = { serverId: 'startup', kind: hosted, locator, registeredBy: AccessRole.Admin,
    credentialContract: { ...contract, [field]: 'synthetic-secret' } };
  const result = mcpServerRegisteredDataSchema.safeParse(data);
  assert.equal(result.success, false);
}

it.each(rawFields)('refuses raw %s material in the saved contract', rejectsMaterial);

/** Accept the maximum allowed OAuth lifetime for review without contacting the tool. */
async function acceptsBoundedOAuth()
{
  const oauth: HostedDeclaration = {
    ...contract, materialKind: CredentialMaterial.OAuth, maxLifetimeSeconds: maxOAuthSeconds,
  };
  const fixture = await setup(oauth);
  await fixture.worker.discover('startup');
  await checkDiscovery(fixture, needsInput, pendingReview);
  assert.equal(fixture.requests(), 0);
}

it('accepts bounded OAuth access for review without delivering material', acceptsBoundedOAuth);

/** Leave per-call credentials to the hosted installer. */
async function leavesPerCallHostedReviewClosed()
{
  const perCall = { credentialMode: CredentialMode.PerCall };
  const fixture = await setup(perCall);
  await fixture.worker.discover('startup');
  const recorded = await history(fixture.store, 'mcp-startup', 'test');
  assert.equal(recorded.length, 1);
  const policy = await readToolPolicy(fixture.store, 'test', 'startup');
  assert.equal(policy.published, false);
}

it('leaves hosted per-call review to the hosted installer without enabling it',
  leavesPerCallHostedReviewClosed);

/** Reject an early Connect request without proof of bounded startup access. */
async function refusesLegacyConnectionRequest()
{
  const fixture = await setup();
  const rejection = envelope('test', 'mcp-startup', 'mcp.server_rejected',
    { serverId: 'startup', reason: connectionRequired }, 'old-discovery');
  const rejected = await fixture.store.append({ event: rejection, expectedSequence: 1 });
  assert.equal(rejected.status, WorkStatus.Appended);
  await checkDiscovery(fixture, WorkStatus.Failed, unverified);
}

it('refuses an older hosted request for Connect without startup evidence',
  refusesLegacyConnectionRequest);
