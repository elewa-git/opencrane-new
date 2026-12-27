/** @file Check supervisor receipts before recording the pause of a Computer for desktop control. */

import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  QuietProof, executorExited, executorStop, maxBridgeTurns,
} from '@opencrane/events-computers-control/stop-proof';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { envelope } from '@opencrane/event-store/model-event';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { pauseDeadline } from './bridge-pause-time.ts';
import { PausePhase, type Control, type PauseData, type PauseEvidence,
  type PauseObservation } from './pause.types.ts';

/** Keep the event store limit separate from the time left to pause the computer. */
const storeTimeoutMs = 10_000;
/** Save the same system identity on the event and its principal. */
const server = 'opencrane-server';
/** Do not disclose the supervisor reply when a check fails. */
const unavailable = 'Stop unavailable';
/** Accept only a list that reports no remaining work. */
const emptyInventory = z.array(z.never()).max(0);
/** Refuse partial reports and unexpected supervisor fields. */
const stopReceipt = z.strictObject({
  kind: z.literal(executorStop),
  generation: z.int().positive(),
  podUid: recordIdSchema,
  takeoverId: recordIdSchema,
  affectedTurnIds: z.array(recordIdSchema).max(maxBridgeTurns),
  epoch: recordIdSchema,
  executionQuiet: z.literal(true),
  executionInventory: emptyInventory,
  desktopInventory: z.union([emptyInventory, z.literal(QuietProof.Unavailable)]),
  quietProof: z.enum(Object.values(QuietProof)),
  controlEnabled: z.literal(false),
});

/** Match the affected turns in the same order as the signed request. */
function controlBinding(control: Control)
{
  const affectedTurnIds = [...control.affectedTurnIds];
  affectedTurnIds.sort();
  return { assistantId: control.assistantId, computerId: control.computerId,
    generation: control.generation, podUid: control.podUid,
    takeoverId: control.takeoverId, affectedTurnIds };
}

/** Accept only the supervisor report for this computer, request and exact set of turns. */
function checkedReceipt(control: Control, report: PauseEvidence['report'])
{
  const binding = controlBinding(control);
  const parsed = stopReceipt.safeParse(report);
  if (!parsed.success)
    throw new Error(unavailable);
  const receipt = parsed.data;
  for (const key of ['generation', 'podUid', 'takeoverId', 'affectedTurnIds'] as const)
  {
    if (!isDeepStrictEqual(receipt[key], binding[key]))
      throw new Error(unavailable);
  }
  return receipt;
}

/** Record that execution stopped before asking for final proof that the desktop is idle. */
export async function savePausing(store: EventStore, silo: string, control: Control,
  position: number, evidence: PauseEvidence)
{
  if (control.phase !== PausePhase.Requested)
    return;
  const receipt = checkedReceipt(control, evidence.report);
  const data: PauseData[typeof PausePhase.Pausing] = {
    ...controlBinding(control), bridgeEpoch: evidence.bridgeEpoch, supervisorEpoch: receipt.epoch,
    executionProof: executorExited, quietProof: QuietProof.Unavailable,
  };
  const observed = { control, position };
  await appendControl(store, silo, observed, PausePhase.Pausing, data);
}

/** Confirm the desktop is idle using a fresh receipt from the same supervisor. */
export async function savePaused(store: EventStore, silo: string, control: Control,
  position: number, evidence: PauseEvidence)
{
  const receipt = checkedReceipt(control, evidence.report);
  if (control.phase !== PausePhase.Pausing || receipt.epoch !== control.supervisorEpoch
    || receipt.quietProof !== QuietProof.Complete || !Array.isArray(receipt.desktopInventory))
    throw new Error(unavailable);
  const data: PauseData[typeof PausePhase.Paused] = {
    ...controlBinding(control), bridgeEpoch: evidence.bridgeEpoch,
    supervisorEpoch: receipt.epoch, quietProof: QuietProof.Complete,
  };
  const observed = { control, position };
  await appendControl(store, silo, observed, PausePhase.Paused, data);
}

/** Record a timeout only while the original pause request is still pending. */
export async function saveFailed(store: EventStore, silo: string, control: Control, position: number)
{
  if (control.phase !== PausePhase.Requested && control.phase !== PausePhase.Pausing)
    throw new Error(unavailable);
  const data: PauseData[typeof PausePhase.Failed] = { ...controlBinding(control), reason: 'pause_timeout' };
  const observed = { control, position };
  await appendControl(store, silo, observed, PausePhase.Failed, data);
}

/** Save one transition at the checked position and verify the event at the returned sequence. */
async function appendControl(store: EventStore, silo: string, observed: PauseObservation,
  phase: 'pausing' | 'paused' | 'failed', data: PauseData[typeof phase])
{
  const { control, position } = observed;
  const subject = `computer-${control.assistantId}`;
  const event = envelope(silo, subject, `takeover.${phase}`, data);
  event.id = sha256HexOfJson([silo, subject, control.takeoverId, phase]);
  event.commandId = event.id;
  event.source = server;
  event.principal = { kind: 'system', id: server };
  // Bound progress by the original deadline. A failure must still be saved after expiry.
  let deadline = performance.now() + storeTimeoutMs;
  if (phase !== PausePhase.Failed)
    deadline = pauseDeadline(store, silo, control);
  const command = { event, expectedSequence: position, historyChecked: true as const, deadline };
  const result = await store.append(command);
  if (result.status !== 'appended')
    throw new Error(unavailable);
  const saved = await readEventAt(store, subject, result.sequence, performance.now() + storeTimeoutMs);
  if (!isDeepStrictEqual(saved?.event.data, data))
    throw new Error(unavailable);
}
