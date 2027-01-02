/** @file Replay connection choices without granting access to another account. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { envelope } from '@opencrane/event-store/model-event';
import { connectionSelectedDataSchema } from '@opencrane/events-connections/profiles';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { sha256HexOfJson } from '@opencrane/events-digest';

import { foldConnectionSelection } from '../src/selection.ts';

const choice = {
  Select: 'select',
  Clear: 'clear',
} as const;
type Choice = typeof choice[keyof typeof choice];

const saved = {
  Selected: 'connection.selected',
  Created: 'connection.created',
  Server: 'opencrane-server',
  Company: 'company',
  Human: 'human',
  System: 'system',
} as const;

const subject = 'connection-selection-person-server';
const otherSubject = 'connection-selection-person-another-server';
const silo = 'test';
const firstId = '10340ff20c3323c512347d3807d5b2254750df87ebdde72c8bad2a4633d9c190';

/** Supply a matching member and stream identity for every example before changing one field. */
function selectionRow(
  sequence: number, expectedSequence: number, action: Choice = choice.Select,
): StoredEvent
{
  const commandId = `change-${sequence}`;
  const fields = {
    action,
    userId: 'person',
    serverId: 'server',
    connectionId: 'installed',
    expectedSequence,
  };
  let data: EventPayload = fields;
  if (action === choice.Select)
    data = { ...fields, profileId: 'personal', profileRevision: 1 };
  const id = sha256HexOfJson([silo, subject, commandId]);
  const event = envelope(silo, subject, saved.Selected, data, id);
  event.commandId = commandId;
  event.source = saved.Server;
  event.principal = { kind: saved.Human, id: 'person' };
  return { sequence, event };
}

/** Preserve the original command identity and require a fresh choice after clearing it. */
function replayAfterClear()
{
  const first = selectionRow(10, 0);
  assert.equal(first.event.id, firstId);
  const second = selectionRow(20, 10);
  const clear = selectionRow(30, 20, choice.Clear);
  const original = foldConnectionSelection([first, second]);
  assert.deepEqual(original.selected, second.event.data);
  const rows = [first, second, clear, first, second];
  const cleared = { sequence: 30, selected: null };
  assert.deepEqual(foldConnectionSelection(rows), cleared);
  const fresh = selectionRow(40, 30);
  const expected = { sequence: 40, selected: fresh.event.data };
  assert.deepEqual(foldConnectionSelection([...rows, fresh]), expected);
}

it('never restores an older choice when duplicate rows follow a clear', replayAfterClear);

/** Keep the event ID valid so each refusal tests the changed stream or silo independently. */
function updateDigest(row: StoredEvent)
{
  const event = row.event;
  event.id = sha256HexOfJson([event.silo, event.subject, event.commandId]);
}

const invalid = {
  Schema: 'schema',
  WrongEvent: 'type',
  Source: 'source',
  ServicePrincipal: 'principal kind',
  DifferentMember: 'principal id',
  Digest: 'digest',
  Silo: 'silo',
  SubjectIdentity: 'subject identity',
  SubjectContinuity: 'subject continuity',
  ExpectedPosition: 'expected position',
  Order: 'order',
} as const;
type InvalidField = typeof invalid[keyof typeof invalid];

/** Alter one record after a valid choice, including records valid only for another server. */
function changeField(row: StoredEvent, field: InvalidField)
{
  const selected = connectionSelectedDataSchema.parse(row.event.data);
  if (field === invalid.Schema) {
    row.event.data = { ...selected, profileRevision: 0 };
  } else if (field === invalid.WrongEvent) {
    row.event.type = saved.Created;
  } else if (field === invalid.Source) {
    row.event.source = 'untrusted';
  } else if (field === invalid.ServicePrincipal) {
    row.event.principal = { kind: saved.System, id: 'person' };
  } else if (field === invalid.DifferentMember) {
    row.event.principal = { kind: saved.Human, id: 'another-person' };
  } else if (field === invalid.Digest) {
    row.event.id = '0'.repeat(64);
  } else if (field === invalid.Silo) {
    row.event.silo = 'another-silo';
    updateDigest(row);
  } else if (field === invalid.SubjectIdentity) {
    row.event.subject = otherSubject;
    updateDigest(row);
  } else if (field === invalid.SubjectContinuity) {
    row.event.subject = otherSubject;
    row.event.data = { ...selected, serverId: 'another-server' };
    updateDigest(row);
  } else if (field === invalid.ExpectedPosition) {
    row.event.data = { ...selected, expectedSequence: 0 };
  } else if (field === invalid.Order) {
    row.sequence = 10;
  }
}

/** Discard an invalid choice and retain the highest position seen. */
function invalidRow(field: InvalidField)
{
  const first = selectionRow(10, 0);
  const second = selectionRow(20, 10);
  const original = foldConnectionSelection([first, second]);
  assert.deepEqual(original.selected, second.event.data);
  changeField(second, field);
  const state = foldConnectionSelection([first, second]);
  assert.equal(state.selected, null);
  let expectedPosition = 20;
  if (field === invalid.Order)
    expectedPosition = 10;
  assert.equal(state.sequence, expectedPosition);
}

const fields = Object.values(invalid);
it.each(fields)('leaves no usable choice after a row with an invalid %s', invalidRow);

/** Refuse a company profile for another installation even when the user ID matches. */
function companySilo()
{
  const row = selectionRow(10, 0);
  const personal = connectionSelectedDataSchema.parse(row.event.data);
  const company = {
    ...personal,
    ownerKind: saved.Company,
    siloId: silo,
    generation: 1,
    accountDigest: 'b'.repeat(64),
  };
  row.event.data = company;
  const accepted = foldConnectionSelection([row]);
  assert.deepEqual(accepted.selected, company);
  row.event.data = { ...company, siloId: 'another-silo' };
  const rejected = foldConnectionSelection([row]);
  assert.equal(rejected.selected, null);
  assert.equal(rejected.sequence, 10);
}

it('requires a company selection to name the event silo', companySilo);
