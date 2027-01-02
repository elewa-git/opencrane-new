/** @file Keep the first turn of a side conversation waiting for its matching activation. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import {
  childActivated, childActivatedEventSchema,
} from '@opencrane/events-conversations-children/activation';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';

type ChildHistory = { store: EventStore; silo: string };
type StartOptions = ChildHistory & { gatewayCommandUrl?: string };
type Creation = StoredEvent['event']['data'] | undefined;

const historyTimeoutMs = 10_000;
const activationUnavailable = 'Child activation unavailable';

/** Distinguish older conversations from children that require a confirmed first input. */
export const ChildStage = {
  /** These conversations have no matching parent intent and follow ordinary turn admission. */
  Legacy: 'legacy',
  /** Wait for an activation tied to the same intent, message and conversation. */
  Held: 'held',
  /** The bridge can now ask the gateway to check the parent computer and remaining allowance. */
  Activated: 'activated',
} as const;

type Stage = typeof ChildStage[keyof typeof ChildStage];

/** Match the saved activation to its parent request before preparing a child thread. */
export async function childRequestStage(options: ChildHistory, data: Creation): Promise<Stage>
{
  const created = conversationCreatedDataSchema.parse(data);
  if (!('contextKind' in created))
    return ChildStage.Legacy;

  const origin = created.origin;
  const intent = await readEventAt(options.store, `conversation-${origin.parentConversationId}`,
    origin.intentPosition, performance.now() + historyTimeoutMs);
  if (intent?.event.id !== origin.intentEventId || intent.event.silo !== options.silo)
    return ChildStage.Legacy;

  const subject = `conversation-${created.conversationId}`;
  const deadline = performance.now() + historyTimeoutMs;
  for await (const row of options.store.readStream(subject, 1, deadline))
  {
    if (row.event.silo !== options.silo)
      throw new Error(activationUnavailable);
    if (row.event.type !== childActivated)
      continue;
    const parsed = childActivatedEventSchema.safeParse(row.event);
    if (!parsed.success)
      throw new Error(activationUnavailable, { cause: parsed.error });
    const activation = parsed.data.data;
    if (activation.intentEventId !== origin.intentEventId ||
        activation.firstInputId !== origin.firstInputId ||
        activation.conversationId !== created.conversationId)
      return ChildStage.Held;
    return ChildStage.Activated;
  }
  return ChildStage.Held;
}

/** Use the same admission rule before delivery and when the computer reports its first turn. */
export function waitsForChildStart(stage: Stage, hasGateway: boolean): boolean
{
  return stage === ChildStage.Held || (stage === ChildStage.Activated && !hasGateway);
}

/** Keep the child waiting until activation and the private gateway are both available. */
export async function childRequestHeld(options: StartOptions, data: Creation)
{
  const stage = await childRequestStage(options, data);
  return waitsForChildStart(stage, Boolean(options.gatewayCommandUrl));
}
