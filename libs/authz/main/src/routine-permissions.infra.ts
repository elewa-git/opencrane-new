/** @file Write who owns a Routine to OpenFGA when it is created, reassigned or retired. */
import {
  routineDefinitionSchema, routineRecordIdentitySchema, RoutineEventType,
} from '@opencrane/events-routines-records';
import { RoutineStatus } from '@opencrane/events-routines-state/models/routine-state';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { objectId, type TupleClient, type Tuple } from './client.ts';

import { field } from './routine-history.logic.ts';
import { readRoutine } from './routines.ts';
import type { History } from './models/routine-events.model.ts';

/**
 * Find who owned the Routine when it was retired. Refuse a retirement without its saved history.
 */
async function retiredOwner(store: History | undefined, event: EventEnvelope, routineId: string)
{
  if (!store) {
    throw new Error('Routine retirement requires saved history');
  }
  const saved = await readRoutine(store, event.silo, routineId, event.id);
  if (!saved.modernCreation || !saved.state?.definition ||
      saved.state.status !== RoutineStatus.Retired) {
    throw new Error('Routine retirement requires a saved modern creation and retirement');
  }
  return saved.state.definition.definition.ownerId;
}

/**
 * Replace the owner and activity relationships in one write with the event receipt. Events from
 * before Routines had versions leave only a receipt.
 */
export async function applyRoutine(client: TupleClient, event: EventEnvelope, receipt: Tuple,
  store?: History)
{
  const identity = routineRecordIdentitySchema.parse(event.data);
  if (event.subject !== `routine-${identity.routineId}`) {
    throw new Error('Routine subject mismatch');
  }
  if (!identity.version) {
    await client.write([receipt], []);
    return;
  }
  const target = objectId('routine', event.silo, identity.routineId);
  const silo = objectId('silo', event.silo);
  const filter = { object: target };
  const current = await client.read(filter);
  let ownerId: string;
  if (event.type === RoutineEventType.Retired) {
    // Reconstruct the owner at retirement even if earlier permission jobs have not run.
    ownerId = await retiredOwner(store, event, identity.routineId);
  } else {
    const definition = routineDefinitionSchema.parse(field(event, 'definition'));
    ownerId = definition.ownerId;
  }
  const desired: Tuple[] = [
    { user: silo, object: target, relation: 'silo' },
    { user: objectId('person', event.silo, ownerId), object: target, relation: 'owner' },
  ];
  if (event.type !== RoutineEventType.Retired) {
    desired.push({ user: silo, object: target, relation: 'active_silo' });
  }
  /** Select a relationship that still has to be added. */
  function missing(tuple: Tuple)
  {
    /** Recognise a relationship that OpenFGA already has. */
    function matches(existing: Tuple)
    {
      return existing.relation === tuple.relation && existing.user === tuple.user;
    }
    return !current.some(matches);
  }
  /** Select a relationship that no longer applies. */
  function unwanted(tuple: Tuple)
  {
    /** Recognise a relationship that still applies. */
    function matches(expected: Tuple)
    {
      return expected.relation === tuple.relation && expected.user === tuple.user;
    }
    return !desired.some(matches);
  }
  const writes = desired.filter(missing);
  writes.push(receipt);
  const deletes = current.filter(unwanted);
  await client.write(writes, deletes);
}
