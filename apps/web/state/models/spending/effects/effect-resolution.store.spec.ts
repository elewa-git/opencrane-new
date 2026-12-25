import { isSignal, signal } from '@angular/core';
import type { EffectDetail, EffectStatus } from '@opencrane/protocol-models-effects/types';
import { expect, it, vi } from 'vitest';
import { EffectResolutionStore } from './effect-resolution.store';
import type { DrawerReadState, DrawerSubmitState } from '../spending.types';

const detail: EffectDetail = {
  permitId: 'permit-2', reservationId: 'permit-2', reservedAt: '2026-10-05T08:00:00.000Z',
  reservedCents: 0, settledCents: null, model: 'model-a', priceTableId: 'prices-1',
  sequence: 9, state: 'outcome_unknown', label: 'Outcome unknown', conflict: false,
  reasons: ['settle_timeout'], observations: [], resolution: null, csrf: 'c'.repeat(64),
};

/** Keep the current evidence and submission status under the page's control. */
function visit()
{
  const effect = signal<EffectDetail | undefined>(detail);
  const listEffect = signal<EffectStatus | undefined>(undefined);
  const reading = signal<DrawerReadState>('ready');
  const saving = signal<DrawerSubmitState>('idle');
  const invalid = vi.fn();
  const store = new EffectResolutionStore(effect, listEffect, reading, saving, invalid);
  return { store, invalid, effect, reading, saving };
}

/** Normalise the submitted evidence without changing the visible text in another drawer. */
function checkSettlement()
{
  const { store } = visit();
  const other = visit();
  store.changeCents('0');
  store.changeReference('  record-1  ');
  store.changeDigest('A'.repeat(64));
  expect(store.command()).toMatchObject({
    outcome: 'settled', settledCents: 0, expectedSequence: 9,
    evidence: [{
      kind: 'provider_receipt', reference: 'record-1', digest: 'a'.repeat(64), amountCents: 0,
    }],
  });
  expect(store.referenceText()).toBe('  record-1  ');
  expect(other.store.referenceText()).toBe('');
  expect(other.store.digestText()).toBe('');
  for (const field of [store.centsText, store.outcome, store.referenceText, store.digestText,
    store.checkedNotDispatched])
  {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

/** A release requires explicit confirmation and cannot override a newly reported cost. */
function requireDispatchRecord()
{
  const { store, invalid, effect } = visit();
  store.changeOutcome('released');
  store.changeReference('record-2');
  store.changeDigest('b'.repeat(64));
  expect(store.notDispatchedError()).toBeUndefined();
  expect(store.command()).toBeUndefined();
  expect(invalid).toHaveBeenCalledOnce();
  expect(store.notDispatchedError()).toBe('Confirm that your record shows this call was never sent.');
  store.confirmNotDispatched(true);
  expect(store.command()).toMatchObject({
    outcome: 'released', settledCents: 0, expectedSequence: 9,
    evidence: [{
      kind: 'dispatch_record', reference: 'record-2', digest: 'b'.repeat(64), notDispatched: true,
    }],
  });
  effect.set({
    ...detail, observations: [{ eventId: 'usage-1', outcome: 'success', costCents: 10 }],
  });
  expect(store.releasable()).toBe(false);
  expect(store.command()).toBeUndefined();
}

/** Do not construct another command while the page is waiting for evidence or a reply. */
function blockRepeat()
{
  const { store, reading, saving } = visit();
  store.changeCents('10');
  store.changeReference('record-3');
  store.changeDigest('d'.repeat(64));
  reading.set('reading');
  expect(store.command()).toBeUndefined();
  reading.set('ready');
  saving.set('saving');
  expect(store.command()).toBeUndefined();
  saving.set('lost');
  expect(store.command()).toBeUndefined();
  expect(store.formAvailable()).toBe(false);
}

it('keeps the draft private and supports an explicit zero charge', checkSettlement);
it('requires an unsent record and rejects release after a reported cost', requireDispatchRecord);
it('keeps a pending or uncertain decision from being sent again', blockRepeat);
