/** @file Keep failed routine starts private without swallowing unrelated Computer failures. */
import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';

import * as turns from '@opencrane/computers-lifecycle/turns';
import { natsFixture } from '@opencrane/event-store/testing';

import { admitBridgeTurn } from '../../src/chat/turns/bridge-turn-admission.ts';

import { SharedEvent, WorkStatus } from '../conversations/examples.ts';

const computer = { computerId: 'computer', assistantId: 'assistant' };
const context = { ...computer, silo: 'test' };
const report = { type: SharedEvent.TurnStarted, conversationId: 'chat', turnId: 'turn' };

/** Suppress the private failure only when this report belongs to a routine sender. */
async function checkRefusals()
{
  const fixture = await natsFixture();
  const command = vi.spyOn(turns, 'turnCommand');
  try {
    const failure = new Error('Private provider failure');
    command.mockRejectedValue(failure);
    const options = { silo: context.silo, store: fixture.store };
    const attempt = { ...report, senderAttemptId: 'attempt' };
    const reply = {};
    const start = { context, report: attempt, status: WorkStatus.Started, replay: false,
      stage: 'legacy' } as const;
    await admitBridgeTurn(options, computer, start, undefined, reply);
    assert.deepEqual(reply, { refused: 'Routine start unavailable' });

    const message = { ...start, report };
    const ordinary = admitBridgeTurn(options, computer, message, undefined, {});
    const refusal = expect(ordinary);
    await refusal.rejects.toBe(failure);

    const completion = { ...attempt, type: SharedEvent.TurnCompleted };
    const finish = { ...start, report: completion, status: WorkStatus.Completed } as const;
    const closing = admitBridgeTurn(options, computer, finish, undefined, {});
    const closureFailure = expect(closing);
    await closureFailure.rejects.toBe(failure);
  } finally {
    command.mockRestore();
    await fixture.close();
  }
}

it('preserves the original failure outside a routine start', checkRefusals);
