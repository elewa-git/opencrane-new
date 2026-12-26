import { expect, it } from 'vitest';

import type { AccessOutcome } from '../model-access.types';
import { ProviderSetupAccessStore } from './provider-setup-access.store';

function summaryAcrossRecipients()
{
  const store = new ProviderSetupAccessStore();
  const other = new ProviderSetupAccessStore();
  const person: AccessOutcome = {
    modelId: 'one',
    commandId: 'first',
    operation: 'grant',
    grantee: {
      granteeKind: 'member', granteeId: 'same-id', displayName: 'Kim', action: 'grant',
    },
    phase: 'applying',
  };
  const assistant: AccessOutcome = {
    ...person,
    commandId: 'second',
    grantee: { ...person.grantee, granteeKind: 'assistant', displayName: 'Kim’s assistant' },
    phase: 'unknown',
  };

  expect(store.started()).toBe(false);
  store.start();
  expect(store.record(person)).toEqual(['one']);
  expect(store.record(assistant)).toEqual(['one', 'one']);
  store.start();
  expect(store.outcomes()).toEqual([person, assistant]);
  const saved: AccessOutcome = { ...person, phase: 'saved' };
  expect(store.record(saved)).toEqual(['one']);
  expect(store.outcomes()).toEqual([assistant, saved]);
  expect(store.record({ ...assistant, phase: 'saved' })).toEqual([]);
  expect(other.started()).toBe(false);
  expect(other.outcomes()).toEqual([]);
  expect('set' in store.started).toBe(false);
  expect('set' in store.outcomes).toBe(false);
}

it('keeps each recipient pending only in this setup until their grant is saved',
  summaryAcrossRecipients);
