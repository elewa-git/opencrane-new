/** @file Check that audit entries remain private when access changes during a read. */

import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';

import { auditTrail } from '@opencrane/projections/audit';
import { pgDb } from '@opencrane/projections/postgres';
import type { Query } from '@opencrane/projections/db';
import { auditResponseSchema } from '@opencrane/protocol-record-history';

import { buildServer } from '../../../../src/server.ts';
import {
  ActorId, AccessRole, SessionFrame, SessionContext, SharedEvent,
} from '../../../conversations/examples.ts';
import { IntegrationExample } from '../support/examples.ts';
import { AdministrationExample } from '../../../support/tools/administration/examples.ts';
import {
  config, dbs, nats, feed, app, runner, authorisation, headers, useIntegrationServices,
  fixture, append,
} from '../../../support/tools/administration/installation.ts';

useIntegrationServices();

/** Keep administration history separate from private requester activity. */
async function checksAuditScope()
{
  const created = fixture(SharedEvent.ConversationCreated, 'conversation-private',
    { conversationId: 'private', assistantId: 'personal-alice', createdBy: ActorId.Alice,
    mode: SessionContext.Agent });
  await append(created); await authorisation.handler.handle(created, pgDb(dbs.queue));
  await append(fixture('decision.recorded', 'decision-safe-request', { requestId: 'safe-request',
    conversationId: 'private', turnId: SessionFrame.Turn, requesterId: ActorId.Alice,
    outcome: AdministrationExample.Deny, reason: AdministrationExample.RequestRefused }));
  await append(fixture('approval.decided', 'approval-private',
    { reason: AdministrationExample.PrivateApproval }));
  const privateMessageData = {
    conversationId: 'private',
    utterance: 'private-text-canary',
  };
  const privateMessage = fixture(SharedEvent.MessagePosted, 'conversation-private', privateMessageData);
  await append(privateMessage);
  await runner.run(auditTrail);
  const url = '/api/conversations/private/history';
  for (const [sub, status] of [['oidc-alice', 200], [AdministrationExample.AdminSubject, 403],
    ['oidc-bob', 403], ['oidc-mallory', 403]] as const) {
    const response = await app.inject({ url, headers: headers(sub) });
    assert.equal(response.statusCode, status);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('canary');
    if (status === 200) {
      const visible = expect(auditResponseSchema.parse(response.json()));
      visible.toMatchObject({ rows: [{ requestId: 'safe-request', decision: AdministrationExample.Deny,
        outcome: AdministrationExample.NotDispatched }] });
    }
  }
  for (const [sub, status] of [['oidc-alice', 200], [AdministrationExample.AdminSubject, 200],
    ['oidc-bob', 403]] as const) {
    const response = await app.inject({ url: '/api/org/history', headers: headers(sub) });
    assert.equal(response.statusCode, status); const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('canary');
  }
  const change = await app.inject({ url: '/api/org/history', headers: headers('oidc-alice') });
  const auditId = auditResponseSchema.parse(change.json()).rows[0]!.id;
  for (const [sub, status] of [['oidc-alice', 200], [AdministrationExample.AdminSubject, 200],
    ['oidc-bob', 403], ['oidc-mallory', 403]] as const) {
    const response = await app.inject({ url: `/api/org/history/${auditId}`, headers: headers(sub) });
    assert.equal(response.statusCode, status);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('canary');
  }
  assert.equal((await app.inject({ url: `/api/org/history/${auditId}?limit=51`,
    headers: headers('oidc-alice') })).statusCode, 400);
  assert.equal((await app.inject({ url: '/api/org/history?limit=51',
    headers: headers('oidc-alice') })).statusCode, 400);
  assert.equal((await app.inject({ url: '/api/org/history?outcome=allow',
    headers: headers('oidc-alice') })).statusCode, 400);
  assert.equal((await app.inject({ url: '/api/org/history?from=2026-10-03T01%3A00%3A00%2B01%3A00',
    headers: headers('oidc-alice') })).statusCode, 400);
  assert.equal((await app.inject({ url })).statusCode, 401);
  assert.equal((await app.inject({ url, headers: headers('oidc-alice',
    IntegrationExample.Foreign) })).statusCode, 403);
  assert.equal((await app.inject({ url: '/api/org/history?arguments=raw-canary',
    headers: headers('oidc-alice') })).statusCode, 400);
  const readStream = nats.store.readStream.bind(nats.store);
  /** Refuse any attempt to load a wildcard stream during this scoped read. */
  function scopedRead(...args: Parameters<typeof readStream>)
  {
    assert.doesNotMatch(args[0], /[* >]/u);
    return readStream(...args);
  }
  const scoped = vi.spyOn(nats.store, 'readStream');
  scoped.mockImplementation(scopedRead);
  try {
    const allowed = await app.inject({ url, headers: headers('oidc-alice') });
    assert.equal(allowed.statusCode, 200);
  } finally {
    scoped.mockRestore();
  }
  await append(fixture(IntegrationExample.MemberRemoved, 'member-alice', { memberId: ActorId.Alice }));
  // Refuse without waiting for OpenFGA's projection.
  assert.equal((await app.inject({ url, headers: headers('oidc-alice') })).statusCode, 403);
  assert.equal((await app.inject({ url: '/api/org/history',
    headers: headers('oidc-alice') })).statusCode, 403);
  assert.equal((await app.inject({ url: `/api/org/history/${auditId}`,
    headers: headers('oidc-alice') })).statusCode, 403);
}
it('serves safe admin changes and requester actions while refusing foreign users, silos and stale authority', checksAuditScope);

/** Prevent a failed audit read from logging private query and token values. */
async function keepsPrivateFiltersOutOfLogs()
{
  const { Writable } = await import('node:stream');
  let logs = AdministrationExample.Empty;
  const sink = new Writable({ write(chunk: Buffer, _encoding, callback)
  {
    logs += chunk.toString(); callback();
  } });
  vi.stubEnv('LOG_LEVEL', 'info');
  const logged = buildServer(config, { logDestination: sink, audit: { silo: AdministrationExample.Silo,
    store: nats.store, db: pgDb(dbs.queue), feed, binding: authorisation.binding } });

  /** Fail the detail read with private information that must stay out of logs. */
  async function* failEventRead()
  {
    const failure = new Error('private-dependency-canary');
    const rejectedRead = Promise.reject(failure);
    yield await rejectedRead;
  }
  const failed = vi.spyOn(nats.store, 'readStream');
  failed.mockImplementation(failEventRead);
  try {
    const reply = await logged.inject({ url: '/api/org/history', headers: { ...headers('oidc-alice'),
      authorization: 'Bearer private-bearer-canary' } });
    assert.equal(reply.statusCode, 503); const bodyCheck = expect(reply.body);
    bodyCheck.not.toContain('canary');
    const invalid = await logged.inject({
      url: '/api/org/history?arguments=private-arguments-canary&review=private-review-canary',
      headers: headers('oidc-alice'),
    });
    assert.equal(invalid.statusCode, 400);
    const invalidDetail = await logged.inject({
      url: '/api/org/history/private-detail-canary?arguments=private-arguments-canary',
      headers: headers('oidc-alice'),
    });
    assert.equal(invalidDetail.statusCode, 400);
    const invalidDetailReply = expect(invalidDetail.body);
    invalidDetailReply.not.toContain('canary');
    await logged.inject({
      url: '/api/conversations/private-conversation-canary/history?requestId=private-request-canary',
      headers: headers('oidc-alice'),
    });
    const logsCheck = expect(logs);
    logsCheck.not.toContain('canary');
  } finally {
    failed.mockRestore();
    await logged.close();
    vi.unstubAllEnvs();
  }
}
it('never logs private audit filters, tokens or dependency error bodies', keepsPrivateFiltersOutOfLogs);

/** Withdraw access before a delayed audit query returns the record. */
async function refusesAfterMembershipEnds()
{
  const event = fixture('decision.recorded', 'decision-detail', {
    requestId: 'detail-request', outcome: IntegrationExample.Allow,
      reason: AdministrationExample.ModelAllowed,
  });
  await append(event);
  await runner.run(auditTrail);
  const database = pgDb(dbs.queue);
  const loading = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();
  type AuditRow = Awaited<ReturnType<typeof database.query>>['rows'][number];

  /** Hold the detail read long enough to remove the requesting administrator. */
  async function query<Row extends AuditRow, Args extends Parameters<typeof database.query>>(
    ...args: Args
  )
  {
    if (args[0].startsWith('SELECT e.* FROM audit_entries e WHERE e.silo = $1')) {
      loading.resolve();
      await held.promise;
    }
    return database.query<Row>(args[0], args[1]);
  }
  const blockedDatabase: Query = { query };
  const detailServer = buildServer(config, { audit: { silo: AdministrationExample.Silo, store: nats.store,
    db: blockedDatabase, feed, binding: authorisation.binding } });
  try {
    // Start the request before waiting for its record query to begin.
    const pending = Promise.resolve(detailServer.inject({ url: `/api/org/history/${event.id}`,
      headers: headers('oidc-alice') }));
    await loading.promise;
    await append(fixture(IntegrationExample.MemberRemoved, 'member-alice', { memberId: ActorId.Alice }));
    held.resolve();
    const response = await pending;
    assert.equal(response.statusCode, 403);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain(event.id);
  } finally {
    held.resolve();
    await detailServer.close();
  }
}
it('refuses detail when membership ends while its records load', refusesAfterMembershipEnds);

/** Check that OpenFGA can still confirm the administrator’s access. */
async function requiresAdminPermission()
{
  const event = fixture('decision.recorded', 'decision-iam-detail', {
    requestId: 'iam-detail', outcome: IntegrationExample.Allow, reason: AdministrationExample.ModelAllowed,
  });
  await append(event);
  await runner.run(auditTrail);
  const unavailableBinding = { ...authorisation.binding, apiUrl: 'http://127.0.0.1:1' };
  const unavailableServer = buildServer(config, { audit: { silo: AdministrationExample.Silo,
    store: nats.store,
    db: pgDb(dbs.queue), feed, binding: unavailableBinding } });
  try {
    const response = await unavailableServer.inject({ url: `/api/org/history/${event.id}`,
      headers: headers(AdministrationExample.AdminSubject) });
    assert.equal(response.statusCode, 503);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain(event.id);
  } finally {
    await unavailableServer.close();
  }

  const roleChange = fixture(SharedEvent.MemberRoleChanged, AdministrationExample.AdminStream, {
    memberId: 'amina', previousRole: AccessRole.Admin, newRole: AccessRole.Member, changedBy: ActorId.Alice,
  });
  await authorisation.handler.handle(roleChange, pgDb(dbs.queue));
  const denied = await app.inject({ url: `/api/org/history/${event.id}`,
    headers: headers(AdministrationExample.AdminSubject) });
  assert.equal(denied.statusCode, 403);
  const bodyCheck = expect(denied.body);
  bodyCheck.not.toContain(event.id);
}
it('refuses detail when OpenFGA denies or cannot answer', requiresAdminPermission);
