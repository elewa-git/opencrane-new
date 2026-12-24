/** @file Save the outcome of one permission request before returning a permit to its caller. */
import { randomUUID } from 'node:crypto';

import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { sha256Hex } from '@opencrane/events/digest';
import { DecisionEventType, type DecisionOutcome, type DecisionRoute }
  from '@opencrane/events-decisions';
import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';

type Route = typeof DecisionRoute[keyof typeof DecisionRoute];
type Outcome = typeof DecisionOutcome[keyof typeof DecisionOutcome];

const unverifiedDigest = sha256Hex('unverified');
const saved = 'appended';

/** Carry only the facts established by this request's checks into the audit event. */
export class DecisionAudit
{
  private readonly store: Pick<EventStore, 'append'>;
  private readonly silo: string;
  /** Distinguish the route requested even when credentials fail. */
  readonly route: Route;
  /** Replace this with the original request ID when recovering a model reservation. */
  requestId: string = randomUUID();
  /** Keep an unverified digest until the caller has proved its identity. */
  contextDigest = unverifiedDigest;
  /** Include the member and assistant only after confirming access to the active turn. */
  context?: { requesterId: string; assistantId: string };
  /** Link a checked decision to its conversation and turn. */
  correlation?: { conversationId: string; turnId: string };
  /** Keep the caller's tool identifier separate from the logical request used for retries. */
  callId?: string;
  /** Bind an approval to the same tool even if a retry uses a new call identifier. */
  toolFacts?: { logicalRequestId: string; serverId: string; toolName: string };
  private started = false;

  /** Limit the writer to one silo and the event store's conditional append. */
  constructor(store: Pick<EventStore, 'append'>, silo: string, route: Route)
  {
    this.store = store;
    this.silo = silo;
    this.route = route;
  }

  /** Prevent a second denial audit after an uncertain append or a failed validation. */
  get attempted(): boolean
  {
    return this.started;
  }

  /** Require a new stream for this request. A conflicting or uncertain write releases no permit. */
  async record(
    outcome: Outcome, reason: string, permitId?: string, approvalId?: string,
    release?: PersonalCredentialRelease,
  ): Promise<string>
  {
    this.started = true;
    const { requestId, route, contextDigest, correlation, toolFacts, callId, context } = this;
    const data = {
      requestId, route, outcome, reason, contextDigest, ...correlation, ...toolFacts,
      ...(callId ? { callId } : {}),
      ...(context ? { requesterId: context.requesterId, assistantId: context.assistantId } : {}),
      ...(permitId ? { permitId } : {}),
      ...(release ? { release } : {}),
    };
    const subject = `decision-${requestId}`;
    const event = envelope(this.silo, subject, DecisionEventType.Recorded, data);
    if (approvalId)
      event.correlation.approval = approvalId;
    const command = { event, expectedSequence: 0, historyChecked: true as const };
    const result = await this.store.append(command);
    if (result.status !== saved)
      throw new Error('Decision audit unavailable');
    return event.id;
  }
}
