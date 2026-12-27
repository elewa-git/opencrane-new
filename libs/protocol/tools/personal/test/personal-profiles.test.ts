import { expect, it } from 'vitest';
import {
  pendingPersonalRevokeSchema,
  personalProfileDetailSchema,
  personalProfileListSchema,
  personalRevokeChangeSchema,
  personalRevokeReceiptSchema,
} from '../src/personal-connections.ts';

/** Check the safe fields used for a revocation separately from selection and ownership. */
function _checkProfiles()
{
  const profile = {
    serverId: 'app', profileId: 'alex', profileRevision: 1,
    status: 'verified', generation: 1, adminBlocked: false,
    serverAvailable: true, callsAvailable: false,
  };
  const row = { ...profile, ownerKind: 'personal', selected: true };
  const list = { rows: [row], next: null, complete: true };
  expect(personalProfileDetailSchema.parse(row)).toEqual(profile);
  expect(personalProfileListSchema.parse(list)).toEqual(list);
  const company = { ...row, ownerKind: 'company' };
  expect(personalProfileListSchema.safeParse({ ...list, rows: [company] }).success).toBe(false);
  expect(personalProfileListSchema.safeParse({ ...list, rows: [profile] }).success).toBe(false);
}

/** Only a confirmed revocation can settle the original command. */
function _checkRevoke()
{
  const pending = { profileId: 'alex', changeRef: 'request' };
  expect(pendingPersonalRevokeSchema.parse(pending)).toEqual(pending);
  const saved = { status: 'revoked', changeRef: 'request', sequence: 1 };
  expect(personalRevokeReceiptSchema.parse(saved)).toEqual(saved);
  expect(personalRevokeReceiptSchema.safeParse({ ...saved, sequence: 0 }).success).toBe(false);
  const change = {
    status: 'confirmed', changeRef: 'request', action: 'revoke', eventType: 'connection.revoked',
  };
  expect(personalRevokeChangeSchema.parse(change)).toEqual(change);
  expect(personalRevokeChangeSchema.safeParse({ ...change, action: 'select' }).success).toBe(false);
  expect(personalRevokeChangeSchema.safeParse({ ...change, eventType: 'other' }).success).toBe(false);
}

it('strips selection details from a profile and accepts only personal rows', _checkProfiles);
it('distinguishes a saved change from an unrelated confirmation', _checkRevoke);
