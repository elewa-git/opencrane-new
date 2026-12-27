/** @file Distinguish revoked chat access from an unavailable lookup on the live socket. */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { REDACTED_VALUE } from '@opencrane/observability-redaction';
import { memorySink } from '@opencrane/observability/testing';
import { chatContextFixture } from '../../support/conversations/chat-context-fixture.ts';

const failureOperationName = 'chat.context';

/** Enable real error output only for these isolated log assertions. */
function enableErrors()
{
  vi.stubEnv('LOG_LEVEL', 'error');
}
beforeEach(enableErrors);

/** Restore the ordinary test logger once each fixture has closed. */
function restoreLogging()
{
  vi.unstubAllEnvs();
}
afterEach(restoreLogging);

/** Force a membership lookup to fail before Server can send personal details. */
async function unavailableLookup()
{
  const capture = memorySink();
  const fixture = await chatContextFixture(capture.stream);
  const secret = 'PRIVATE_CONTEXT_DETAIL';
  const details = { headers: { authorization: secret } };
  const rejection = Object.assign(new Error('Directory unavailable'), details);
  const causes = [rejection, Symbol(secret), 42n] as const;
  const lookup = vi.spyOn(fixture.chat.feed, 'memberId');
  try
  {
    for (const cause of causes)
    {
      lookup.mockRejectedValueOnce(cause);
      const connection = await fixture.connect();
      const [code, reason] = await connection.firstOutcome;
      assert.equal(code, 1013);
      assert.equal(reason.toString(), 'chat context unavailable');
      assert.equal(connection.messages.length, 0);
    }

    const text = capture.text();
    assert.equal(text.includes(secret), false);
    assert.ok(text.includes(REDACTED_VALUE));
    assert.match(text, /Directory unavailable/u);
    const records = capture.lines();

    /** Exclude connection logs so the assertions cover only context failures. */
    function contextFailure(line: typeof records[number])
    {
      return line['operation'] === failureOperationName;
    }
    const failures = records.filter(contextFailure);
    assert.equal(failures.length, causes.length);
    const [, unsupported, numeric] = failures;
    assert.ok(unsupported && numeric);
    assert.equal(Object.hasOwn(unsupported, 'err'), false);
    assert.equal(numeric['err'], 42);
  }
  finally
  {
    lookup.mockRestore();
    await fixture.close();
  }
}
it('closes a failed context lookup and logs only safe details', unavailableLookup);

/** An inactive member has lost permission even if a previous lookup succeeded. */
async function withdrawnAccess()
{
  const capture = memorySink();
  const fixture = await chatContextFixture(capture.stream);
  try
  {
    await fixture.remove('alice');
    const connection = await fixture.connect();
    const [code, reason] = await connection.firstOutcome;
    assert.equal(code, 1008);
    assert.equal(reason.toString(), 'subscription refused');
    assert.equal(connection.messages.length, 0);
    const text = capture.text();
    assert.equal(text.includes('chat context unavailable'), false);
  }
  finally
  {
    await fixture.close();
  }
}
it('closes revoked access without logging a service failure', withdrawnAccess);
