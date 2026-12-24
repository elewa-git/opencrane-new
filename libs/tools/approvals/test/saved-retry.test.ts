/** @file Check which saved requests let the bridge look for evidence of a safe retry. */
import { expect, it } from 'vitest';

import { isSavedRetry } from '../src/waiting.ts';

const retry = 'approval.retry_requested';
const approval = 'approval.decided';
const server = 'opencrane-server';
const models = 'models';
const approved = 'approved';
const denied = 'denied';
const request = { type: retry, source: server };

function acceptsServerRetry()
{
  const result = isSavedRetry(request, approved);
  const saved = expect(result);
  saved.toBe(true);
}

function rejectsOtherRecords()
{
  const otherWriter = { type: retry, source: models };
  const earlierDecision = { type: approval, source: server };
  const cases = [undefined, otherWriter, earlierDecision];
  for (const last of cases)
  {
    const result = isSavedRetry(last, approved);
    const saved = expect(result);
    saved.toBe(false);
  }
}

function rejectsDeniedRequest()
{
  const result = isSavedRetry(request, denied);
  const saved = expect(result);
  saved.toBe(false);
}

it('recognises an approved retry recorded by Server', acceptsServerRetry);
it('requires the latest record to be a request from Server', rejectsOtherRecords);
it('refuses a retry when the current approval is denied', rejectsDeniedRequest);
