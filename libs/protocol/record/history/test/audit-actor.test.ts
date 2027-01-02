import { assert, it } from 'vitest';
import {
  auditDetailFilterSchema,
  auditDetailSchema,
  auditFilterSchema,
  auditRecordSchema,
  auditResponseSchema,
  auditRowSchema,
} from '../src/audit.ts';

/** Pin public words independently of the validators, including examples they must refuse. */
const wire = {
  Person: 'person',
  Agent: 'agent',
  System: 'system',
  Unverified: 'unverified',
  UnsupportedActor: 'unknown',
  InheritedName: 'constructor',
  MemberJoined: 'member.joined',
  RoleChanged: 'member.role_changed',
  People: 'members',
  Member: 'member',
  RoleChange: 'role_change',
  Admin: 'admin',
  UnsupportedManager: 'manager',
  Ask: 'ask',
  NotRecorded: 'not_recorded',
  Recorded: 'recorded',
  PrivateText: 'private',
} as const;

/** Keep actor labels tied to the information the server is allowed to provide. */
function _checkActors()
{
  const record = {
    eventId: 'event', type: wire.MemberJoined, position: 8,
    source: 'authoritative', status: wire.Recorded,
  };
  const permitted = [
    { kind: wire.Person, id: wire.Member },
    { kind: wire.Agent },
    { kind: wire.Agent, id: 'assistant' },
    { kind: wire.System },
    { kind: wire.System, id: 'worker' },
    { kind: wire.Unverified },
  ];
  for (const actor of permitted)
    assert.isTrue(auditRecordSchema.safeParse({ ...record, actor }).success);

  const invalid = [
    { kind: wire.Person },
    { kind: wire.Person, id: '' },
    { kind: wire.Unverified, id: wire.Member },
    { kind: wire.UnsupportedActor },
    { kind: wire.InheritedName },
  ];
  for (const actor of invalid)
    assert.isFalse(auditRecordSchema.safeParse({ ...record, actor }).success);
}

it('checks actor kinds and identifiers before showing history', _checkActors);

function checkHistoryLabels()
{
  const record = auditRecordSchema.shape;
  const operations = record.operation.unwrap();
  const row = auditRowSchema.shape;
  const filter = auditFilterSchema.shape.decision.unwrap();
  assert.equal(record.source.enum.authoritative, 'authoritative');
  assert.equal(record.status.enum.recorded, wire.Recorded);
  assert.equal(operations.enum.role_change, wire.RoleChange);
  assert.equal(row.decision.enum.not_recorded, wire.NotRecorded);
  assert.equal(row.outcome.enum.recorded, wire.Recorded);
  assert.equal(filter.enum.ask, wire.Ask);
}

it('keeps the labels that Web and accounting read from the schemas', checkHistoryLabels);

function checkPageBounds()
{
  for (const schema of [auditFilterSchema, auditDetailFilterSchema])
  {
    assert.deepEqual(schema.parse({}), { limit: 20 });
    const page = schema.parse({ before: '8', limit: '50' });
    assert.deepEqual(page, { before: 8, limit: 50 });
    for (const limit of ['0', '2.5', '51', 'many'])
      assert.isFalse(schema.safeParse({ limit }).success);
    for (const before of ['0', '-1', '1.5', Number.MAX_SAFE_INTEGER + 1])
      assert.isFalse(schema.safeParse({ before }).success);
    assert.isFalse(schema.safeParse({ private: 'text' }).success);
  }
}

it('checks the same page size and position on list and evidence reads', checkPageBounds);

function checkMemberHistory()
{
  const filter = {
    actorId: 'alice',
    type: wire.Member,
    family: wire.People,
    decision: wire.Ask,
    from: '2026-10-24T12:00:00Z', outcome: wire.Recorded,
  };
  assert.deepEqual(auditFilterSchema.parse(filter), { ...filter, limit: 20 });
  assert.isFalse(auditDetailFilterSchema.safeParse(filter).success);
  const invalid = [
    { ...filter, from: '2026-10-24T12:00:00+01:00' },
    { ...filter, decision: wire.NotRecorded },
    { ...filter, actorId: 'alice?' },
    { ...filter, family: wire.Member },
    { ...filter, type: wire.People },
  ];
  for (const query of invalid)
    assert.isFalse(auditFilterSchema.safeParse(query).success);
}

it('distinguishes a member event from the people group and a missing decision', checkMemberHistory);

function checkEvidencePages()
{
  const progress = {
    checkedAt: '2026-10-24T12:00:00Z', readModel: 'applying', iam: 'current',
  } as const;
  const record = {
    eventId: 'event', type: wire.RoleChanged, position: 8,
    operation: wire.RoleChange, previousRole: wire.Member, newRole: wire.Admin,
    actor: { kind: wire.Person, id: 'alice' }, source: 'authoritative', status: wire.Recorded,
    recordedAt: '2026-10-24T13:00:00+01:00', progress,
  } as const;
  const detail = { id: 'change', records: [record], nextBefore: 8 };
  const row = {
    id: 'change', decision: wire.NotRecorded, outcome: wire.Recorded, records: [record],
  };
  const page = { rows: [row], nextBefore: 8 };
  assert.deepEqual(auditDetailSchema.parse(detail), detail);
  assert.deepEqual(auditResponseSchema.parse(page), page);
  const invalid = [
    { ...record, newRole: wire.UnsupportedManager },
    { ...record, progress: { ...progress, iam: 'confirmed' } },
    { ...record, progress: { ...progress, credential: wire.PrivateText } },
    { ...record, reason: wire.PrivateText },
    { ...record, position: 0 },
  ];
  for (const evidence of invalid)
  {
    const records = [evidence];
    const detailReply = { ...detail, records };
    const listReply = { ...page, rows: [{ ...row, records }] };
    assert.isFalse(auditDetailSchema.safeParse(detailReply).success);
    assert.isFalse(auditResponseSchema.safeParse(listReply).success);
  }
}

it('checks role changes and processing receipts on both history pages', checkEvidencePages);
