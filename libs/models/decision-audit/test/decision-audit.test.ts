/** @file Verify that a caller can release a permit only after the first audit append succeeds. */
import assert from 'node:assert/strict';

import { onTestFinished, test } from 'vitest';

import { readFirstEvent } from '@opencrane/event-store-reads-positions/first';
import { natsFixture } from '@opencrane/nats-broker-fixture';

import { DecisionAudit } from '../src/decision-audit.ts';

const decisionRecord = 'decision.recorded';
const pendingApproval = 'ask';
const approvalRequired = 'approval_required';

async function keepsFirstDecision()
{
  const log = await natsFixture();
  onTestFinished(log.close);
  const audit = new DecisionAudit(log.store, 'test', 'mcp');
  assert.equal(audit.attempted, false);
  audit.callId = 'call_42';
  audit.context = { requesterId: 'reader', assistantId: 'assistant' };
  audit.correlation = { conversationId: 'chat', turnId: 'turn' };
  const id = await audit.record('ask', 'approval_required', undefined, 'request_1');
  assert.equal(audit.attempted, true);

  const subject = `decision-${audit.requestId}`;
  const first = {
    silo: 'test', subject, type: decisionRecord, deadline: performance.now() + 2000,
  };
  const saved = await readFirstEvent(log.store, first);
  assert.equal(saved.event.id, id);
  assert.equal(saved.event.correlation.approval, 'request_1');
  const expected = {
    requestId: audit.requestId, callId: 'call_42', route: 'mcp', outcome: pendingApproval,
    reason: approvalRequired, contextDigest: audit.contextDigest,
    requesterId: 'reader', assistantId: 'assistant', conversationId: 'chat', turnId: 'turn',
  };
  assert.deepEqual(saved.event.data, expected);
  await assert.rejects(audit.record('allow', 'model_allowed'), /Decision audit unavailable/u);
  const latest = await log.store.head(subject);
  assert.equal(latest, saved.sequence);
}

async function refusesInvalidRecord()
{
  const log = await natsFixture();
  onTestFinished(log.close);
  const audit = new DecisionAudit(log.store, 'test', 'model');
  await assert.rejects(audit.record('deny', ''), /Invalid model event/u);
  assert.equal(audit.attempted, true);
  const latest = await log.store.head(`decision-${audit.requestId}`);
  assert.equal(latest, 0);
}

test('only the original decision can release a permit for one request', keepsFirstDecision);
test('marks an attempted write even when the event fails validation', refusesInvalidRecord);
