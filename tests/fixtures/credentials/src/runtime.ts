/** @file Start isolated stores for account tests and restore the shared broker after each expiry check. */
import { onTestFinished } from 'vitest';
import { createStore } from '@opencrane/authz/client';
import { databases, openfga, until } from '@opencrane/authz/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture, shortenDuplicateWindow } from '@opencrane/event-store/testing';

let candidateCount = 0;

/** Generate one identifier for a member and its test service in creation order. */
export function nextCandidate()
{
  candidateCount += 1;
  return candidateCount;
}

/** Use a short duplicate window only for this test and restore the original store afterwards. */
export async function useDuplicateExpiryBroker()
{
  const sharedEvents = events;
  const isolatedEvents = await natsFixture();
  /** Restore the shared store even when the interrupted attempt failed. */
  async function restoreEvents()
  {
    events = sharedEvents;
    await isolatedEvents.close();
  }
  onTestFinished(restoreEvents);
  // Prepare a fresh stream before publishing so JetStream uses the short window immediately.
  await shortenDuplicateWindow(isolatedEvents.connection);
  events = isolatedEvents;
}

/** Give each suite its own broker and preserve the current instance during recovery. */
export let events: Awaited<ReturnType<typeof natsFixture>>;

/** Keep the profile locks and projections in an isolated test database. */
export let storage: Awaited<ReturnType<typeof databases>>;

let consentFga: Awaited<ReturnType<typeof openfga>>;

/** Bind permission checks to the test installation. */
export let consentBinding: Awaited<ReturnType<typeof createStore>>;

/** Start the services before any account is created. */
export async function startReconciliation()
{
  events = await natsFixture();
  storage = await databases();
  consentFga = await openfga();
  consentBinding = await createStore(consentFga.apiUrl, 'test');
}

/** Release all started services even if a later setup step failed. */
export async function stopReconciliation()
{
  await consentFga?.close();
  await storage?.close();
  await events?.close();
}

/** Poll a probe event until JetStream accepts a previously recorded identifier again. */
export async function waitForDuplicateExpiry(probe: ReturnType<typeof envelope>, sequence: number)
{
  // Wait for the broker's duplicate record to expire, not just its configured window.
  /** Detect acceptance by comparing stream positions after the duplicate probe. */
  async function expired()
  {
    await events.seed([probe]);
    return await events.store.head(probe.subject) > sequence;
  }
  await until(expired);
}
