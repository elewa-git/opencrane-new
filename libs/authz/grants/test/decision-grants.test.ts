import type { EventPayload } from '@opencrane/events-definitions/types';
import { systemClock } from '@opencrane/event-store-nats-connection/clock';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { grantStream } from '@opencrane/authz/members';
import { readDecisionGrants } from '../src/decision-grants.ts';

const silo = 'test';
const modelId = '17';
const subject = grantStream('model', modelId);
const resource = { resourceType: 'model', resourceId: 17 };

/** Recreate saved fields without first applying today's writer validation. */
function saved(sequence: number, type: string, data: EventPayload): StoredEvent
{
  const event = {
    id: 'receipt-' + sequence, type, data, silo, subject, source: 'models',
    time: '2026-10-09T00:00:00Z', correlation: {},
  };
  return { sequence, event };
}

/** Supply a separate store per case so saved summaries cannot leak between tests. */
function readGrants(rows: StoredEvent[])
{
  function head()
  {
    return Promise.resolve(rows.length);
  }

  async function* readStream()
  {
    await setImmediate();
    yield* rows;
  }

  const store = { head, readStream, clock: systemClock };
  return readDecisionGrants(store, silo, modelId, Infinity);
}

/** Keep earlier team access visible for the final permission check. */
async function remembersRevokedTeams()
{
  const granted = { ...resource, granteeKind: 'team', granteeId: 23 };
  const revoked = { ...resource, granteeId: 23 };
  const other = { ...resource, granteeId: 29, granteeKind: false };
  const rows = [
    saved(1, 'grant.given', granted),
    saved(2, 'grant.revoked', revoked),
    saved(3, 'grant.revoked', other),
  ];
  const grants = await readGrants(rows);
  expect(grants.teamGrantees).toEqual(new Set(['team-23']));
  expect(grants.rows).toHaveLength(6);
  for (const granteeId of ['23', '29'])
  {
    const sequence = granteeId === '23' ? 2 : 3;
    for (const granteeKind of ['member', 'team', 'assistant'])
    {
      const data = { resourceType: 'model', resourceId: modelId, granteeId, granteeKind };
      const event = { id: 'receipt-' + sequence, type: 'grant.revoked', subject, silo, data };
      expect(grants.rows).toContainEqual({ sequence, event });
    }
  }
}

/** A different model must be refused even if the grantee cannot be read. */
async function checksResourceFirst()
{
  const granteeId = { toString: false };
  const wrong = { ...resource, resourceId: 18, granteeId };
  const right = { ...resource, granteeId };
  await expect(readGrants([saved(1, 'grant.given', wrong)])).rejects.toThrow('Authority changed');
  await expect(readGrants([saved(1, 'grant.given', right)])).rejects.toThrow(TypeError);
}

/** Do not expand an unrecognised saved string into grants for all three kinds. */
async function keepsSpecificGrantees()
{
  const fields = { ...resource, granteeId: 'alice', granteeKind: 'historical' };
  const grants = await readGrants([saved(1, 'grant.given', fields)]);
  expect(grants.rows).toHaveLength(1);
  expect(grants.rows[0]?.event.data).toEqual({ ...fields, resourceId: modelId });
}

it('keeps the earlier team grant when a legacy revocation covers all kinds', remembersRevokedTeams);
it('checks the model stream before converting a saved grantee id', checksResourceFirst);
it('keeps a saved string kind specific to its own grantee', keepsSpecificGrantees);
