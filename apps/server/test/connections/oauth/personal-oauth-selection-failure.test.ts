/** @file Verify that reconnect diagnostics keep the cause without disclosing private error text. */

import assert from 'node:assert/strict';
import type { FastifyRequest } from 'fastify';
import { it, vi } from 'vitest';

import { logPersonalConnectionFailure } from '../../../src/integrations/personal/personal-connection-failure.ts';

const refusals = [
  ['Selection conflict', 'selection_conflict'],
  ['Selection unavailable', 'selection_unavailable'],
  ['Selection access unavailable', 'selection_access_unavailable'],
  ['Selection append unconfirmed', 'selection_append_unconfirmed'],
  ['Authority changed', 'selection_authority_changed'],
] as const;

const reconnect = 'connection.oauth';

/** Give the connection logger only the method it needs. */
function describesSelectionRefusal(message: string, reason: string)
{
  const warn = vi.fn<FastifyRequest['log']['warn']>();
  const request = { log: { warn } };
  const privateCause = new Error('private-provider-failure-canary');
  const options = { cause: privateCause };
  const error = new Error(message, options);
  logPersonalConnectionFailure(request, error, reconnect);
  const diagnostic = { operation: reconnect, causes: [reason, 'unclassified'] };
  const expected = [[diagnostic, 'Personal connection unavailable']];
  assert.deepEqual(warn.mock.calls, expected);
  const logged = JSON.stringify(warn.mock.calls);
  assert.equal(logged.includes(privateCause.message), false);
}

it.each(refusals)('describes reconnect refusal %s without private error text',
  describesSelectionRefusal);
