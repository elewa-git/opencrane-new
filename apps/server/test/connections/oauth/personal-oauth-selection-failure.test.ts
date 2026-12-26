import type { FastifyRequest } from 'fastify';
import { expect, it, vi } from 'vitest';
import { logPersonalConnectionFailure } from '../../../src/integrations/personal-connection-failure.ts';

const refusals = [
  ['Selection conflict', 'selection_conflict'],
  ['Selection unavailable', 'selection_unavailable'],
  ['Selection access unavailable', 'selection_access_unavailable'],
  ['Selection append unconfirmed', 'selection_append_unconfirmed'],
  ['Authority changed', 'selection_authority_changed'],
];

function describesSelectionRefusal(message: string, reason: string) {
  const warn = vi.fn();
  // Supply only the structured logger used by this failure handler.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- No request data is read.
  const request = { log: { warn } } as unknown as FastifyRequest;
  const privateCause = new Error('private-provider-failure-canary');
  const error = new Error(message, { cause: privateCause });
  logPersonalConnectionFailure(request, error, 'connection.oauth');
  expect(warn).toHaveBeenCalledWith({ operation: 'connection.oauth',
    causes: [reason, 'unclassified'] }, 'Personal connection unavailable');
  expect(JSON.stringify(warn.mock.calls)).not.toContain(privateCause.message);
}

it.each(refusals)('describes reconnect refusal %s without private error text',
  describesSelectionRefusal);
