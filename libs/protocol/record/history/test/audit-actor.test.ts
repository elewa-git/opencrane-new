import { expect, it } from 'vitest';
import { auditRecordSchema } from '../src/audit.ts';

/** Keep actor labels tied to the information the server is allowed to provide. */
function _checkActors()
{
  const record = {
    eventId: 'event', type: 'member.joined', position: 8,
    source: 'authoritative', status: 'recorded',
  };
  const permitted = [
    { kind: 'person', id: 'member' },
    { kind: 'agent' },
    { kind: 'agent', id: 'assistant' },
    { kind: 'system' },
    { kind: 'system', id: 'worker' },
    { kind: 'unverified' },
  ];
  for (const actor of permitted)
    expect(auditRecordSchema.safeParse({ ...record, actor }).success).toBe(true);

  const invalid = [
    { kind: 'person' },
    { kind: 'person', id: '' },
    { kind: 'unverified', id: 'member' },
    { kind: 'unknown' },
    { kind: 'constructor' },
  ];
  for (const actor of invalid)
    expect(auditRecordSchema.safeParse({ ...record, actor }).success).toBe(false);
}

it('checks actor kinds and identifiers before showing history', _checkActors);
