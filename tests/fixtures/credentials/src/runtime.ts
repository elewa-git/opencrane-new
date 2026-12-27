/** @file Start isolated stores for account tests and restore the shared broker after each expiry check. */
import { jetstreamManager } from '@nats-io/jetstream';
import { onTestFinished } from 'vitest';
import { createStore } from '@opencrane/authz/client';
import { databases, openfga, until } from '@opencrane/authz/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture } from '@opencrane/event-store/testing';

let candidateCount = 0;

/** Generate one identifier for a member and its test service in creation order. */
export function nextCandidate()
{
  candidateCount += 1;
  return candidateCount;
}

export async function useDuplicateExpiryBroker() {
  const sharedEvents = events;
  const isolatedEvents = await natsFixture();
  async function restoreEvents() {
    events = sharedEvents;
    await isolatedEvents.close();
  }
  onTestFinished(restoreEvents);
  // Set the short window before publishing: changing an active NATS timer can keep its old delay.
  const manager = await jetstreamManager(isolatedEvents.connection);
  await manager.streams.update('EVENTS', { duplicate_window: 100_000_000 });
  events = isolatedEvents;
}

export let events: Awaited<ReturnType<typeof natsFixture>>;

export let storage: Awaited<ReturnType<typeof databases>>;

let consentFga: Awaited<ReturnType<typeof openfga>>;

export let consentBinding: Awaited<ReturnType<typeof createStore>>;

export async function startReconciliation() {
  events = await natsFixture();
  storage = await databases();
  consentFga = await openfga();
  consentBinding = await createStore(consentFga.apiUrl, 'test');
}

export async function stopReconciliation() {
  await consentFga?.close();
  await storage?.close();
  await events?.close();
}

export async function waitForDuplicateExpiry(probe: ReturnType<typeof envelope>, sequence: number) {
  // Wait for the broker's duplicate record to expire, not just its configured window.
  async function expired() {
    await events.seed([probe]);
    return await events.store.head(probe.subject) > sequence;
  }
  await until(expired);
}
