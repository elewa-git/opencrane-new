/** @file Set up saved account choices for an OAuth connection. */
import { createHash } from 'node:crypto';
import { vi } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { ConnectionStage } from '@opencrane/secrets/connection-custody-stage';
import type { natsFixture } from '@opencrane/event-store/testing';
import { catalogueDigest, toolReviewDigest } from '@opencrane/events-tools-revisions';
import { losslessJson } from '@opencrane/events-json';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { oauthConfigurationDigest } from '@opencrane/tools-credentials-oauth/configuration';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';

function declaration(name: string) {
  const definition = JSON.stringify({ name, inputSchema: { type: 'object' } });
  return { name, definition, revision: losslessJson(definition).digest,
    reviewed: false, costCents: 0 as const,
    review: { action: 'Read a record', consequence: 'Show the record',
      targetArgument: 'id', fields: ['id'], stepUp: false } };
}
function choice(tool: ReturnType<typeof declaration>) {
  return { name: tool.name, revision: tool.revision,
    reviewDigest: toolReviewDigest(tool), mode: 'allow' };
}

export async function selectPersonalFixture(nats: Awaited<ReturnType<typeof natsFixture>>,
  saved: Awaited<ReturnType<typeof oauthSelectionFixture>>,
  consent: { allowedAssistantIds?: string[]; expectedSequence?: number } = {}) {
  const { userId, serverId, profile: profileId } = saved.fields;
  const subject = `connection-selection-${userId}-${serverId}`;
  const expectedSequence = consent.expectedSequence ?? 0;
  const commandId = `choice-${expectedSequence}`;
  const eventId = connectionOperationId('test', subject, commandId);
  const data = {
    action: 'select', userId, serverId, connectionId: 'installed', profileId,
    profileRevision: saved.revision, expectedSequence,
    ...(consent.allowedAssistantIds === undefined ? {}
      : { allowedAssistantIds: consent.allowedAssistantIds }),
  };
  const selected = envelope('test', subject, 'connection.selected', data, eventId);
  selected.source = 'opencrane-server';
  selected.principal = { kind: 'human', id: userId };
  selected.commandId = commandId;
  await nats.seed([selected]);
  return nats.store.head(subject);
}

export async function oauthSelectionFixture(nats: Awaited<ReturnType<typeof natsFixture>>,
  userId: string, serverId: string, profileId = 'oauth',
  stageMaterial?: (stage: ConnectionStage) => ReturnType<ReturnType<typeof connectionCustody>['stage']>,
  options: { locator?: string; grantedScopes?: string[] } = {}) {
  const subject = `connection-${userId}-${serverId}-${profileId}`;
  const serverSubject = `mcp-${serverId}`;
  const tools = ['read', 'write'].map(declaration);
  const choices = tools.map(choice);
  const now = Date.now();
  const locator = options.locator ?? 'https://example.test/mcp';
  const hash = createHash('sha256');
  hash.update(JSON.stringify(locator));
  const endpointDigest = hash.digest('hex');
  const registered = envelope('test', serverSubject, 'mcp.server_registered',
    { serverId, kind: 'remote', locator, registeredBy: 'admin' });
  const discovered = envelope('test', serverSubject, 'mcp.server_discovered', {
    serverId, connectionId: 'installed', accountMode: 'personal', tools, toolCount: 2,
    schemaDigest: catalogueDigest(tools), checkedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 300_000).toISOString(),
  });
  const existing = await nats.store.head(serverSubject);
  if (existing === 0) {
    await nats.seed([registered, discovered]);
  }
  const reviewed = envelope('test', serverSubject, 'mcp.server_reviewed', {
    serverId, connectionId: 'installed', accountMode: 'personal', tools: choices,
    catalogueDigest: catalogueDigest(tools), policyRevision: await nats.store.head(serverSubject),
    reviewedBy: 'admin',
  });
  reviewed.principal = { kind: 'human', id: 'admin' };
  const published = envelope('test', serverSubject, 'mcp.server_published',
    { serverId, publishedBy: 'admin' });
  if (existing === 0) {
    await nats.seed([reviewed, published]);
  }
  const rows = await history(nats.store, serverSubject, 'test');
  const policy = toolPolicyFromRows(rows);
  const configuration = { serverId, connectionId: 'installed', endpointDigest,
    policyRevision: policy.policyRevision, issuer: 'https://issuer.example.test/',
    consentEndpoint: 'https://issuer.example.test/consent',
    redirectUri: 'https://app.example.test/callback', clientId: 'client',
    protocolScopes: ['openid'], toolScopes: { read: ['read'], write: ['write'] } };
  const fields = { userId, serverId, connectionId: 'installed', profile: profileId };
  const appendUntil = now + 60_000;
  async function seed(type: string, data: EventPayload, eventId: string, commandId = eventId) {
    const event = envelope('test', subject, type, data, eventId);
    event.time = new Date(Date.now()).toISOString();
    event.source = 'opencrane-server';
    event.principal = { kind: 'human', id: userId };
    event.commandId = commandId;
    await nats.seed([event]);
    return nats.store.head(subject);
  }
  const attemptId = connectionOperationId('test', subject, 'consent');
  const identity = { secretRef: 'secret:synthetic', uid: 'uid', resourceVersion: '1' };
  const start = { ...fields, ...identity, attemptId, attemptDigest: 'a'.repeat(64),
    stateDigest: 'b'.repeat(64), expectedSequence: 0, appendUntil };
  const started = await seed('connection.oauth_started', start, attemptId, 'consent');
  const claimId = connectionOperationId('test', subject, `${attemptId}-exchange`);
  const claim = { ...fields, ...identity, attemptId, workerId: 'worker', purpose: 'consent',
    expectedSequence: started, appendUntil };
  const claimed = await seed('connection.oauth_exchange_claimed', claim, claimId);
  const resultId = connectionOperationId('test', subject, `${claimId}-result`);
  const operationId = connectionOperationId('test', subject, `${resultId}-confirm`);
  const activation = { connectionId: 'installed', ownerKind: 'personal', purpose: 'personal',
    generation: 1, uid: 'uid', resourceVersion: '1', endpointDigest, operationId,
    changedBy: userId, expectedSequence: claimed, appendUntil, reason: 'oauth_confirmed',
    configurationDigest: oauthConfigurationDigest(configuration),
    account: { issuer: configuration.issuer, subject: userId,
      scopes: options.grantedScopes ?? ['openid', 'read'],
      expiresAt: now + 120_000 } };
  const saved = { userId, serverId, profile: profileId, secretRef: 'secret:synthetic', activation };
  if (stageMaterial) {
    const stage: ConnectionStage = { siloId: 'test', userId, serverId,
      profileId, purpose: 'personal', connectionId: 'installed', generation: 1,
      endpointDigest, operationId, expectedSequence: claimed, appendUntil };
    const staged = await stageMaterial(stage);
    if (!staged.identity) {
      throw new Error('Fixture custody unavailable');
    }
    saved.secretRef = `secret:${staged.identity.reference}`;
    activation.uid = staged.identity.uid;
    activation.resourceVersion = staged.identity.resourceVersion;
  }
  const revision = await seed('connection.created', saved, operationId, 'consent');
  function loadConfiguration() {
    return Promise.resolve(configuration);
  }
  const command = { action: 'select', serverId, connectionId: 'installed', profileId,
    profileRevision: revision, expectedSequence: 0, changeRef: 'choice' };
  return { subject, revision, configuration, loadConfiguration, command, saved, seed, fields };
}

export async function refreshPersonalFixture(
  test: Awaited<ReturnType<typeof oauthSelectionFixture>>) {
  const before = test.saved.activation;
  const attemptId = connectionOperationId('test', test.subject, 'renew-refresh');
  const attempt = { ...test.fields, attemptId, configurationDigest: before.configurationDigest,
    generation: 1, expectedSequence: test.revision, scopes: before.account.scopes };
  const started = await test.seed('connection.refresh_started', attempt, attemptId, 'renew');
  const claimId = connectionOperationId('test', test.subject, `${attemptId}-exchange`);
  const appendUntil = Date.now() + 60_000;
  const claim = { ...test.fields, attemptId, workerId: 'worker', purpose: 'refresh',
    secretRef: test.saved.secretRef, uid: before.uid, resourceVersion: before.resourceVersion,
    expectedSequence: started, appendUntil };
  // Match the worker's fixed claim lifetime exactly.
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(now);
  const claimData = { ...claim, appendUntil: now + 60_000 };
  const claimed = await test.seed('connection.oauth_exchange_claimed', claimData, claimId);
  clock.mockRestore();
  const resultId = connectionOperationId('test', test.subject, `${claimId}-result`);
  const operationId = connectionOperationId('test', test.subject, `${resultId}-confirm`);
  const activation = { ...before, generation: 2, expectedSequence: claimed,
    appendUntil: now + 60_000, operationId,
    account: { ...before.account, expiresAt: before.account.expiresAt + 60_000 } };
  const refreshed = { ...test.saved, activation };
  return test.seed('connection.refreshed', refreshed, operationId, 'renew');
}
