/** @file Check supervisor receipts before recording the pause of a Computer for desktop control. */

import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { ComputerControlPhase } from '@opencrane/auth-computers/control-phase';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { AppendStatus } from '@opencrane/event-store-receipts';
import {
  TakeoverEvent, TakeoverPreparation, takeoverPausingDataSchema,
} from '@opencrane/events-computers-control/control';
import {
  QuietProof, executorExited, executorStop, maxBridgeTurns,
} from '@opencrane/events-computers-control/stop-proof';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { recordIdSchema } from '@opencrane/events-fields/ids';

import { pauseDeadline } from './bridge-pause-time.ts';
import type { Control, PauseData, PauseEvidence, PauseObservation } from './pause.types.ts';

/** Keep the event store limit separate from the time left to pause the computer. */
const storeTimeoutMs = 10_000;
/** Keep the phase used for retries distinct from the event name saved for each outcome. */
const pauseEvents = {
  [ComputerControlPhase.Pausing]: TakeoverEvent.Pausing,
  [ComputerControlPhase.Paused]: TakeoverEvent.Paused,
  [ComputerControlPhase.Failed]: TakeoverEvent.Failed,
} as const;
/** Do not disclose the supervisor reply when a check fails. */
const unavailable = 'Stop unavailable';
/** Any entry means work remains, so it cannot prove a complete stop. */
const inventoryEntry = z.never();
/** Require an explicit list from the supervisor, even when that list is empty. */
const inventory = z.array(inventoryEntry);
/** Accept only record IDs that the supervisor can include in a signed stop request. */
const turnIds = z.array(recordIdSchema);
/** Recognise the supervisor’s desktop checks in the stop receipt. */
const quietStates = Object.values(QuietProof);

/** Accept only a list that reports no remaining work. */
const emptyInventory = inventory.max(0);
/** Refuse partial reports and unexpected supervisor fields. */
const stopReceipt = z.strictObject({
  kind: z.literal(executorStop),
  generation: takeoverPausingDataSchema.shape.generation,
  podUid: recordIdSchema,
  takeoverId: recordIdSchema,
  affectedTurnIds: turnIds.max(maxBridgeTurns),
  epoch: recordIdSchema,
  executionQuiet: z.literal(true),
  executionInventory: emptyInventory,
  desktopInventory: z.union([emptyInventory, z.literal(QuietProof.Unavailable)]),
  quietProof: z.enum(quietStates),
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
  if (control.phase !== ComputerControlPhase.Requested)
    return;
  const receipt = checkedReceipt(control, evidence.report);
  const data: PauseData[typeof ComputerControlPhase.Pausing] = {
    ...controlBinding(control), bridgeEpoch: evidence.bridgeEpoch, supervisorEpoch: receipt.epoch,
    executionProof: executorExited, quietProof: QuietProof.Unavailable,
  };
  const observed = { control, position };
  await appendControl(store, silo, observed, ComputerControlPhase.Pausing, data);
}

/** Confirm the desktop is idle using a fresh receipt from the same supervisor. */
export async function savePaused(store: EventStore, silo: string, control: Control,
  position: number, evidence: PauseEvidence)
{
  const receipt = checkedReceipt(control, evidence.report);
  if (control.phase !== ComputerControlPhase.Pausing
    || receipt.epoch !== control.supervisorEpoch
    || receipt.quietProof !== QuietProof.Complete || !Array.isArray(receipt.desktopInventory))
    throw new Error(unavailable);
  const data: PauseData[typeof ComputerControlPhase.Paused] = {
    ...controlBinding(control), bridgeEpoch: evidence.bridgeEpoch,
    supervisorEpoch: receipt.epoch, quietProof: QuietProof.Complete,
  };
  const observed = { control, position };
  await appendControl(store, silo, observed, ComputerControlPhase.Paused, data);
}

/** Record a timeout only while the original pause request is still pending. */
export async function saveFailed(store: EventStore, silo: string, control: Control, position: number)
{
  if (control.phase !== ComputerControlPhase.Requested &&
      control.phase !== ComputerControlPhase.Pausing)
    throw new Error(unavailable);
  const data: PauseData[typeof ComputerControlPhase.Failed] = {
    ...controlBinding(control),
    reason: TakeoverPreparation.PauseTimeout,
  };
  const observed = { control, position };
  await appendControl(store, silo, observed, ComputerControlPhase.Failed, data);
}

/** Save one transition at the checked position and verify the event at the returned sequence. */
async function appendControl<Phase extends keyof PauseData>(
  store: EventStore, silo: string, observed: PauseObservation, phase: Phase, data: PauseData[Phase],
)
{
  const { control, position } = observed;
  const subject = `computer-${control.assistantId}`;
  const event = envelope(silo, subject, pauseEvents[phase], data);
  event.id = sha256HexOfJson([silo, subject, control.takeoverId, phase]);
  event.commandId = event.id;
  event.source = EventSource.Server;
  event.principal = { kind: PrincipalKind.System, id: EventSource.Server };
  // Bound progress by the original deadline. A failure must still be saved after expiry.
  let deadline = performance.now() + storeTimeoutMs;
  if (phase !== ComputerControlPhase.Failed)
    deadline = pauseDeadline(store, silo, control);
  const command = { event, expectedSequence: position, historyChecked: true as const, deadline };
  const result = await store.append(command);
  if (result.status !== AppendStatus.Appended)
    throw new Error(unavailable);
  const saved = await readEventAt(store, subject, result.sequence, performance.now() + storeTimeoutMs);
  if (!isDeepStrictEqual(saved?.event.data, data))
    throw new Error(unavailable);
}
