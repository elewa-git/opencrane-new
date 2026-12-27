/** @file Keep colleague chat usable and protect the log when personal setup cannot finish. */

import assert from 'node:assert/strict';
import { it, vi } from 'vitest';

import { createLogger } from '@opencrane/observability';
import { REDACTED_VALUE } from '@opencrane/observability-redaction';
import { memorySink } from '@opencrane/observability/testing';

import { withPersonalSetup } from '../../../src/chat/commands/personal-chat-setup.ts';
import { ActorId } from '../../conversations/examples.ts';
import { directFixture } from '../../support/conversations/sessions/direct-fixture.ts';

/** Keep the same public fallback for an error and for values the logger handles differently. */
async function unavailableSetup()
{
  const fixture = await directFixture();
  const { options } = fixture;
  const sink = memorySink();
  const settings = { destination: sink.stream, level: 'warn' };
  const logger = createLogger('chat-setup-test', settings);
  const context = { memberId: ActorId.Alice, assistantId: 'assistant' };
  const expected = { ...context, personalChatIssue: 'unavailable' };
  const privateDetail = 'PRIVATE_SETUP_DETAIL';
  const details = { headers: { authorization: privateDetail } };
  const error = Object.assign(new Error('Model history unavailable'), details);
  /** Prove the logger does not call or describe a rejected function. */
  function privateFunction()
  {
    return privateDetail;
  }
  const failures = [error, Symbol(privateDetail), privateFunction, 42n] as const;
  const lookup = vi.spyOn(options.store, 'readStream');
  try {
    for (const rejected of failures) {
      const cancelled = AbortSignal.abort(rejected);

      /** Preserve the original cancellation reason when the provider check reads its history. */
      function rejectHistory(): never
      {
        cancelled.throwIfAborted();
        assert.fail('The cancelled history read must throw');
      }

      lookup.mockImplementationOnce(rejectHistory);
      const result = await withPersonalSetup(options, context, logger);
      assert.deepEqual(result, expected);
    }

    assert.equal(lookup.mock.calls.length, failures.length);
    for (const [stream] of lookup.mock.calls)
      assert.equal(stream, `budget-${options.silo}`);

    const records = sink.lines();
    assert.equal(records.length, failures.length);
    const text = sink.text();
    assert.match(text, /Model history unavailable/u);
    assert.equal(text.includes(privateDetail), false);
    assert.ok(text.includes(REDACTED_VALUE));
    const [, unsupportedSymbol, unsupportedFunction, numeric] = records;
    assert.ok(unsupportedSymbol && unsupportedFunction && numeric);
    assert.equal(Object.hasOwn(unsupportedSymbol, 'err'), false);
    assert.equal(Object.hasOwn(unsupportedFunction, 'err'), false);
    assert.equal(numeric['err'], 42);
  } finally {
    lookup.mockRestore();
    await fixture.close();
  }
}

it('keeps the chat context and logs a safe reason if personal setup fails', unavailableSetup);
