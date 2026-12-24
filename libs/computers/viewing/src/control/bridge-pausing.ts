import { sha256HexOfJson } from '@opencrane/events/digest';
import { recordIdSchema } from '@opencrane/events';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { ComputerControl } from '@opencrane/auth';
import { readEventAt, type EventStore } from '@opencrane/event-store';
import { envelope } from '@opencrane/event-store';
import { pauseDeadline } from './bridge-pause-time.ts';

const identifier = recordIdSchema;
const stopReceipt = z.object({ kind: z.literal('executor_stop'),
  generation: z.int().positive(), podUid: identifier, takeoverId: identifier,
  affectedTurnIds: z.array(identifier).max(64), epoch: identifier,
  executionQuiet: z.literal(true), executionInventory: z.array(z.never()).max(0),
  desktopInventory: z.union([z.array(z.never()).max(0), z.literal('unavailable')]),
  quietProof: z.enum(['unavailable', 'complete']), controlEnabled: z.literal(false) }).strict();
type Control = Exclude<ComputerControl, { phase: 'unverified' }>;

/** Match the affected turns in the same order as the signed request. */
function controlBinding(control: Control) {
  const affectedTurnIds = [...control.affectedTurnIds];
  affectedTurnIds.sort();
  return { assistantId: control.assistantId, computerId: control.computerId,
    generation: control.generation, podUid: control.podUid,
    takeoverId: control.takeoverId, affectedTurnIds };
}
/** Accept only the supervisor report for this computer, request and exact set of turns. */
function checkedReceipt(control: Control, report: unknown) {
  const binding = controlBinding(control);
  const parsed = stopReceipt.safeParse(report);
  if (!parsed.success) throw new Error('Stop unavailable');
  const receipt = parsed.data;
  for (const key of ['generation', 'podUid', 'takeoverId', 'affectedTurnIds'] as const) {
    if (!isDeepStrictEqual(receipt[key], binding[key])) throw new Error('Stop unavailable');
  }
  return receipt;
}

/** Record that execution stopped before asking for final proof that the desktop is idle. */
export async function savePausing(store: EventStore, silo: string, control: Control,
  position: number, bridgeEpoch: string, report: unknown) {
  if (control.phase !== 'requested') return;
  const receipt = checkedReceipt(control, report);
  const data = { ...controlBinding(control), bridgeEpoch, supervisorEpoch: receipt.epoch,
    executionProof: 'exited', quietProof: 'unavailable' };
  await appendControl(store, silo, control, position, 'pausing', data);
}

/** Confirm the desktop is idle using a fresh receipt from the same supervisor. */
export async function savePaused(store: EventStore, silo: string, control: Control,
  position: number, bridgeEpoch: string, report: unknown) {
  const receipt = checkedReceipt(control, report);
  if (control.phase !== 'pausing' || receipt.epoch !== control.supervisorEpoch
    || receipt.quietProof !== 'complete' || !Array.isArray(receipt.desktopInventory)) {
    throw new Error('Stop unavailable');
  }
  const data = { ...controlBinding(control), bridgeEpoch, supervisorEpoch: receipt.epoch,
    quietProof: 'complete' };
  await appendControl(store, silo, control, position, 'paused', data);
}

/** Record a timeout only while the original pause request is still pending. */
export async function saveFailed(store: EventStore, silo: string, control: Control,
  position: number) {
  if (control.phase !== 'requested' && control.phase !== 'pausing') {
    throw new Error('Stop unavailable');
  }
  const data = { ...controlBinding(control), reason: 'pause_timeout' };
  await appendControl(store, silo, control, position, 'failed', data);
}

/** Save one transition at the checked position and verify the event read back from that slot. */
async function appendControl(store: EventStore, silo: string, control: Control,
  position: number, phase: 'pausing' | 'paused' | 'failed', data: unknown) {
  const subject = `computer-${control.assistantId}`;
  const event = envelope(silo, subject, `takeover.${phase}`, data);
  event.id = sha256HexOfJson([silo, subject, control.takeoverId, phase]);
  event.commandId = event.id;
  event.source = 'opencrane-server';
  event.principal = { kind: 'system', id: 'opencrane-server' };
  // Bound every progress publish and retry by the original takeover limit.
  // Allow failure to be saved after expiry so an outage cannot erase the outcome.
  let deadline = performance.now() + 10_000;
  if (phase !== 'failed') deadline = pauseDeadline(store, silo, control);
  const command = { event, expectedSequence: position, historyChecked: true as const, deadline };
  const result = await store.append(command);
  if (result.status !== 'appended') throw new Error('Stop unavailable');
  const saved = await readEventAt(store, subject, result.sequence, performance.now() + 10_000);
  if (!isDeepStrictEqual(saved?.event.data, data)) throw new Error('Stop unavailable');
}
