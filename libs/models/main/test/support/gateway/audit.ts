/** @file Check that Gateway replay joins only trusted request IDs and keeps private input out. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

import { expect } from 'vitest';
import { z } from 'zod';

import { until } from '@opencrane/authz/testing';
import { localUsageReporter } from '@opencrane/budgets-settlement/usage';
import { history } from '@opencrane/event-store/event-history';
import { auditTrail, readAudit } from '@opencrane/projections/audit';

import { ingestUsage } from '../../../src/admission/gateway.ts';
import { fixture } from '../../fixture.ts';

import type { UsageFixture } from './fixture.types.ts';
import { admittedRequest, decisionRecord, interruptAppends, securityAlert, silo } from './reports.ts';

const auditQuery = { conversationId: 'conversation', requesterId: 'alice' };
const privateInput = { input: 'private-audit-canary', instructions: 'bearer-audit-canary' };
const forgedBody = { input: 'private-secret-canary' };
const forgedToken = 'Bearer forged-secret-canary';
const missingFile = 'ENOENT';
const failedToken = 'jwt_failed';
const denied = 'dispatch_denied';
const auditExample = {
  /** Keep a failed observation distinct from a refused decision. */
  Error: 'error',
  /** Mark an admitted call after successful delivery. */
  Success: 'success',
  /** Show a positive permission check. */
  Allow: 'allow',
  /** Refuse the authenticated request before sending it to the provider. */
  Deny: 'deny',
  /** Reject a forged credential without an authenticated request. */
  Unauthenticated: 'not_recorded',
  /** Keep the failed permission check separate from a provider error. */
  NotDispatched: 'not_dispatched',
  /** Alert the operator when no known permit can explain the usage. */
  NoPermit: 'effect_without_permit',
} as const;
const failedWrite = 'secret-error-canary';
const auditMarker = 'audit-canary';
const secretMarker = 'secret-canary';
const requesterField = 'requesterId';
const failedTokenSchema = z.object({ reason: z.literal(failedToken) });
const missingFileSchema = z.object({ code: z.literal(missingFile) });
const deniedResponse = z.object({ requestId: z.uuid() });
const observation = z.object({ id: z.uuid(), reason: z.optional(z.string()) });
const tokenFailure = observation.extend({ reason: z.literal(failedToken) });
const refusal = observation.extend({ outcome: z.literal(auditExample.Error), reason: z.literal(denied) });
const refusalText = '"reason":"' + denied + '"';
const gatewayRecorded = 'gateway.observation_recorded';
const permitRecords = [
  decisionRecord, 'budget.reserved', 'effect.observed', 'budget.settled',
];

/** Count only complete failure lines while the child can still be writing to the file. */
async function waitForJwtLogs(setup: UsageFixture, count: number)
{
  /** Ignore a missing first report. Any other read failure must end the test. */
  async function allFailuresRecorded()
  {
    try
    {
      const text = await readFile(setup.options.usageFile, 'utf8');
      const lines = text.split('\n');
      lines.pop();
      let failures = 0;
      for (const line of lines)
      {
        const parsed = failedTokenSchema.safeParse(JSON.parse(line));
        if (parsed.success)
          failures++;
      }
      return failures === count;
    }
    catch (error)
    {
      const missing = missingFileSchema.safeParse(error);
      if (missing.success)
        return false;
      throw error;
    }
  }

  await until(allFailuresRecorded);
}

/** Verify the saved identity and charge of one admitted model call before and after replay. */
export async function explainModelCall()
{
  const setup = await fixture();
  try
  {
    await setup.runner.initialise(auditTrail);
    assert.equal((await setup.call({}, privateInput)).status, 200);
    await setup.settled();
    const requestId = await admittedRequest(setup);
    await setup.runner.run(auditTrail);
    const before = await readAudit(setup.db, silo, auditQuery);
    assert.equal(before.rows.length, 1);
    const first = before.rows[0]!;
    const decision = expect(first);
    decision.toMatchObject({
      requestId, conversationId: auditQuery.conversationId, turnId: 'turn',
      decision: auditExample.Allow, outcome: auditExample.Success, reservedCents: 0, settledCents: 1,
      permitId: setup.actor.state.reservations[0]?.id,
    });
    const types: string[] = [];
    for (const record of first.records)
      types.push(record.type);
    const observed = expect(types);
    observed.toEqual(expect.arrayContaining(permitRecords));
    const saved = JSON.stringify(before);
    assert.ok(!saved.includes(auditMarker));
    const usageReporter = localUsageReporter(setup.actor);
    await ingestUsage(usageReporter, setup.options.usageFile);
    await setup.runner.rebuild(auditTrail);
    const after = expect(await readAudit(setup.db, silo, auditQuery));
    after.toEqual(before);
    assert.equal(setup.received(), 1);
    assert.equal(setup.actor.state.reservations.length, 1);
  }
  finally
  {
    await setup.close();
  }
}

/** Check every observation before selecting the distinct IDs assigned to rejected tokens. */
async function failedTokenIds(setup: UsageFixture)
{
  const text = await readFile(setup.options.usageFile, 'utf8');
  const trimmed = text.trim();
  const ids: string[] = [];
  for (const line of trimmed.split('\n'))
  {
    const parsed = observation.parse(JSON.parse(line));
    if (parsed.reason === failedToken)
      ids.push(parsed.id);
  }
  return ids;
}

/** Refuse two forged tokens without attaching either failure to the caller's chosen request. */
export async function separateForgedRequests()
{
  const setup = await fixture();
  try
  {
    await setup.runner.initialise(auditTrail);
    assert.equal((await setup.call()).status, 200);
    await setup.settled();
    const requestId = await admittedRequest(setup);
    await setup.runner.run(auditTrail);
    const query = { requestId };
    const request = await readAudit(setup.db, silo, query);
    const headers = {
      authorization: forgedToken, 'x-audit-id': requestId, 'x-request-id': requestId,
    };
    for (let i = 0; i < 2; i++)
      assert.equal((await setup.call(headers, forgedBody)).status, 401);

    await waitForJwtLogs(setup, 2);
    await setup.restart();
    const evidence = await failedTokenIds(setup);
    assert.equal(evidence.length, 2);
    assert.equal(new Set(evidence).size, 2);
    assert.ok(!evidence.includes(requestId));
    const usageReporter = localUsageReporter(setup.actor);
    await ingestUsage(usageReporter, setup.options.usageFile);
    await setup.runner.run(auditTrail);
    const original = expect(await readAudit(setup.db, silo, query));
    original.toEqual(request);
    const before = await readAudit(setup.db, silo);
    for (const id of evidence)
    {
      const failures: (typeof before.rows)[number][] = [];
      for (const entry of before.rows)
      {
        if (entry.requestId === id)
          failures.push(entry);
      }
      assert.equal(failures.length, 1);
      const failure = expect(failures[0]);
      failure.toMatchObject({ decision: auditExample.Unauthenticated, outcome: auditExample.Error });
      assert.equal(failures[0]?.requesterId, undefined);
      assert.equal(failures[0]?.records.length, 1);
    }
    await ingestUsage(usageReporter, setup.options.usageFile);
    await setup.runner.rebuild(auditTrail);
    const replay = expect(await readAudit(setup.db, silo));
    replay.toEqual(before);
    const usage = await readFile(setup.options.usageFile, 'utf8');
    assert.ok(!usage.includes(secretMarker));
  }
  finally
  {
    await setup.close();
  }
}

/** Wait for both refused calls before stopping the child and reading the complete report. */
async function refusedIds(setup: UsageFixture)
{
  /** Count only the refusal marker in the pending usage file. */
  async function bothRefused()
  {
    if (!existsSync(setup.options.usageFile))
      return false;
    const text = await readFile(setup.options.usageFile, 'utf8');
    let refusals = 0;
    for (const line of text.split('\n'))
    {
      if (line.includes(refusalText))
        refusals++;
    }
    return refusals === 2;
  }

  await until(bothRefused);
  await setup.restart();
  const text = await readFile(setup.options.usageFile, 'utf8');
  const trimmed = text.trim();
  const ids: string[] = [];
  for (const line of trimmed.split('\n'))
  {
    const record = refusal.parse(JSON.parse(line));
    ids.push(record.id);
  }
  return ids;
}

/** Preserve the two trusted IDs through replay and refuse a forged correlation header. */
export async function keepTrustedDecisions()
{
  const setup = await fixture();
  const forged = randomUUID();
  try
  {
    await setup.runner.initialise(auditTrail);
    const requestIds: string[] = [];
    const headers = { 'x-audit-id': forged, 'x-request-id': forged };
    const patch = { max_output_tokens: 0 };
    for (let i = 0; i < 2; i++)
    {
      const response = await setup.call(headers, patch);
      assert.equal(response.status, 403);
      const { requestId } = deniedResponse.parse(JSON.parse(response.text));
      requestIds.push(requestId);
      assert.notEqual(requestId, forged);
    }
    assert.equal(new Set(requestIds).size, 2);
    assert.deepEqual(await refusedIds(setup), requestIds);
    const usageReporter = localUsageReporter(setup.actor);
    await ingestUsage(usageReporter, setup.options.usageFile);
    await setup.runner.run(auditTrail);
    const before = await readAudit(setup.db, silo, auditQuery);
    assert.equal(before.rows.length, 2);
    for (const row of before.rows)
    {
      assert.ok(row.requestId);
      assert.ok(requestIds.includes(row.requestId));
      const decision = expect(row);
      decision.toMatchObject({ decision: auditExample.Deny, outcome: auditExample.NotDispatched });
      const records: string[] = [];
      for (const record of row.records)
        records.push(record.type);
      assert.deepEqual(records, [decisionRecord, gatewayRecorded]);
    }
    assert.equal(setup.received(), 0);
    await ingestUsage(usageReporter, setup.options.usageFile);
    await setup.runner.rebuild(auditTrail);
    const replay = expect(await readAudit(setup.db, silo, auditQuery));
    replay.toEqual(before);
  }
  finally
  {
    await setup.close();
  }
}

/** Record an anonymous refusal and alert once for usage that has no matching permit. */
export async function refuseDuringAuditOutage()
{
  const setup = await fixture();
  const correlation = randomUUID();
  const unmatched = randomUUID();
  try
  {
    await setup.runner.initialise(auditTrail);
    const headers = { authorization: forgedToken, 'x-audit-id': correlation };
    assert.equal((await setup.call(headers, forgedBody)).status, 401);
    await waitForJwtLogs(setup, 1);
    await setup.restart();
    const text = await readFile(setup.options.usageFile, 'utf8');
    const evidence = tokenFailure.parse(JSON.parse(text.trim()));
    assert.notEqual(evidence.id, correlation);
    const usageReporter = localUsageReporter(setup.actor);
    await ingestUsage(usageReporter, setup.options.usageFile);
    const failure = await history(setup.nats.store, `gateway-${evidence.id}`, silo);
    const record = expect(failure[0]?.event.data);
    record.toEqual({ requestId: evidence.id, outcome: auditExample.Error, reason: failedToken });
    const stored = JSON.stringify(failure);
    assert.ok(!stored.includes(requesterField));
    const usage = { inputTokens: 1, outputTokens: 1 };
    await setup.actor.effect(unmatched, usage);
    await setup.actor.effect(unmatched, usage);
    const alerts = await history(setup.nats.store, `security-${unmatched}`, silo);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0]?.event.type, securityAlert);
    const alert = expect(alerts[0]?.event.data);
    alert.toMatchObject({ reason: auditExample.NoPermit });
    const fault = interruptAppends(setup, decisionRecord, failedWrite);
    try
    {
      assert.equal((await setup.call()).status, 503);
    }
    finally
    {
      fault.mockRestore();
    }
    assert.equal(setup.received(), 0);
    const unaudited = setup.actor.state.reservations.at(-1)!;
    await setup.actor.effect(unaudited.id, usage);
    const saved = await history(setup.nats.store, `security-${unaudited.id}`, silo);
    const reason = expect(saved[0]?.event.data);
    reason.toMatchObject({ reason: auditExample.NoPermit });
    assert.equal(unaudited.settledCents, 0);
    await setup.runner.run(auditTrail);
    const audit = await readAudit(setup.db, silo);
    for (const row of audit.rows)
      assert.notEqual(row.outcome, auditExample.Success);
    const result = JSON.stringify(audit);
    assert.ok(!result.includes(secretMarker));
    const file = await readFile(setup.options.usageFile, 'utf8');
    assert.ok(!file.includes(secretMarker));
  }
  finally
  {
    await setup.close();
  }
}
