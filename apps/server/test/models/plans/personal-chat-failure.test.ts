/** @file Keep colleague chat usable and protect the log when personal setup cannot finish. */

import assert from 'node:assert/strict';
import { it, vi } from 'vitest';

import { createLogger } from '@opencrane/observability';
import { REDACTED_VALUE } from '@opencrane/observability/redact';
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
  let failure: typeof failures[number] = error;

  /** Simulate a failed model lookup without changing the chat or assistant. */
  function failedRead(): never
  {
    throw failure;
  }

  const reads = vi.spyOn(options.store, 'readStream');
  reads.mockImplementation(failedRead);
  try {
    for (const rejected of failures) {
      failure = rejected;
      const result = await withPersonalSetup(options, context, logger);
      assert.deepEqual(result, expected);
    }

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
    reads.mockRestore();
    await fixture.close();
  }
}

it('keeps the chat context and logs a safe reason if personal setup fails', unavailableSetup);
