/** @file Prove that a refused desktop view does not prevent later member records from replaying. */

import { expect, it } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';
import { createLogger } from '@opencrane/observability';

import { members } from '../src/members.ts';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { database } from '@opencrane/projections-database/testing';

type InventoryRow = {
  silo: string;
  subject: string;
  category: string;
  link_kind: string;
  link_id: string;
  event_type: string;
  position: string;
  event_id: string;
};

type MemberRow = { member_id: string; status: string };
type ComputerRow = { subject: string; link_id: string };

async function keepsMembersUpdatingAfterViewRefusal(): Promise<void>
{
  const nats = await natsFixture();
  const storage = await database('pg');
  const logger = createLogger('inventory-test', { level: 'silent' });
  const runner = new ProjectionRunner(storage.db, nats.reader, logger);
  // Pin the historical values independently of the live record definitions.
  const admission = 'admission';
  const joinedWireValue = 'joined';
  let position = 0;
  async function append(type: string, subject: string, data: EventPayload)
  {
    position += 1;
    const fixture = event(`inventory-${position}`, subject, type);
    const parsed = parseEventByType({ ...fixture, data });
    if (!parsed.success)
      throw new Error('Invalid inventory fixture');
    const expectedSequence = await nats.store.head(subject);
    const result = await nats.store.append({ event: parsed.event, expectedSequence });
    expect(result.status).toBe('appended');
  }
  async function appendExample(type: string, subject: string)
  {
    const definition = getEventDefinition(type);
    if (!definition || typeof definition.example !== 'object' || !definition.example) {
      throw new Error('Missing inventory fixture');
    }
    const data = { ...definition.example };
    if (subject.startsWith('member-')) {
      data['memberId'] = subject.slice('member-'.length);
    }
    await append(type, subject, data);
  }
  async function inventoryRows()
  {
    const result = await storage.db.query<InventoryRow>('SELECT * FROM inventory_inputs '
      + 'ORDER BY silo, subject, link_kind, link_id');
    return result.rows;
  }
  try {
    await runner.initialise(members);
    await appendExample('computer.claimed', 'computer-asst_1');
    const refusal = { attemptId: 'refused-view', reason: admission };
    await append('computer.view_refused', 'view-refused-view', refusal);
    await appendExample('computer.view_started', 'view-started-view');
    await appendExample('member.invited', 'member-alice');
    await appendExample('member.joined', 'member-alice');
    await runner.run(members);
    const joined = await storage.db.query<MemberRow>('SELECT member_id, status FROM members');
    expect(joined.rows).toEqual([{ member_id: 'alice', status: joinedWireValue }]);
    expect(await runner.checkpoint(members)).toBe(5);
    const computers = await storage.db.query<ComputerRow>('SELECT subject, link_id FROM inventory_inputs '
      + "WHERE category = 'computer' AND link_kind = 'assistant'");
    expect(computers.rows).toEqual([{ subject: 'computer-asst_1', link_id: 'asst_1' }]);
    const views = await storage.db.query<{ subject: string }>('SELECT subject FROM inventory_inputs '
      + "WHERE category = 'view' AND link_kind = 'assistant'");
    expect(views.rows).toEqual([]);
    const incremental = await inventoryRows();
    await runner.rebuild(members);
    expect(await inventoryRows()).toEqual(incremental);
    const replayed = await storage.db.query<MemberRow>('SELECT member_id, status FROM members');
    expect(replayed.rows).toEqual(joined.rows);
    expect(await runner.checkpoint(members)).toBe(5);
  } finally {
    await storage.close();
    await nats.close();
  }
}

it('projects later members and rebuilds inventory after a view refusal without an assistant id',
  keepsMembersUpdatingAfterViewRefusal);
