import { expect, it } from 'vitest';
import {
  memberAccessApplyingSchema, memberChangeConflictSchema, memberRemovalReceiptSchema,
} from '../src/members.ts';

const removal = {
  status: 'recorded', removedAt: '2026-10-18T10:00:00Z', access: 'revoked',
};

function pendingAccess() {
  const pending = { status: 'access_applying' };
  expect(memberAccessApplyingSchema.parse(pending)).toEqual(pending);
  expect(memberAccessApplyingSchema.safeParse({ status: 'try_later' }).success).toBe(false);
  expect(memberAccessApplyingSchema.safeParse({ ...pending, extra: true }).success).toBe(false);
}

function conflictReason() {
  const reason = 'ownership_stream_required';
  expect(memberChangeConflictSchema.parse({ reason, extra: true })).toEqual({ reason });
  expect(memberChangeConflictSchema.parse({})).toEqual({});
  expect(memberChangeConflictSchema.safeParse({ reason: 1 }).success).toBe(false);
}

function removalProgress() {
  const projection = { iam: 'current', content: 'applying' };
  const reply = { ...removal, projection };
  expect(memberRemovalReceiptSchema.parse(removal)).toEqual(removal);
  expect(memberRemovalReceiptSchema.parse({ ...reply, extra: true })).toEqual(reply);
  const partial = { ...removal, projection: { iam: 'current' } };
  expect(memberRemovalReceiptSchema.safeParse(partial).success).toBe(false);
  const invalid = { ...removal, projection: { ...projection, content: 'unknown' } };
  expect(memberRemovalReceiptSchema.safeParse(invalid).success).toBe(false);
}

function invalidRemoval() {
  const waiting = { ...removal, status: 'pending' };
  const active = { ...removal, access: 'granted' };
  const missingTime = { ...removal, removedAt: undefined };
  expect(memberRemovalReceiptSchema.safeParse(waiting).success).toBe(false);
  expect(memberRemovalReceiptSchema.safeParse(active).success).toBe(false);
  expect(memberRemovalReceiptSchema.safeParse(missingTime).success).toBe(false);
}

it('recognises only the exact reply that asks Web to wait for access', pendingAccess);
it('reads the optional conflict reason for role changes and removals', conflictReason);
it('allows a removal receipt before both progress readings arrive', removalProgress);
it('requires a recorded removal, revocation and the removal time', invalidRemoval);
