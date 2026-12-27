import type { EventStore } from '@opencrane/event-store/jetstream';
import { authorityFence } from '@opencrane/authz/checks/authority';
import { chatMembership } from '@opencrane/conversations-participation';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';

export class TurnAdmissionRejected extends ReportRejected {}
export class BudgetAdmissionRejected extends TurnAdmissionRejected {
  readonly stopId: string;

  /** Keep the spending stop identifier so the refusal can be matched to its cause. */
  constructor(stopId: string) {
    super('Turn stopped by a spending cap');
    this.stopId = stopId;
  }
}

/** Check that the requester remains a member before issuing a pass or starting a turn. */
export async function requireTurnMember(store: EventStore, silo: string, requesterId: string) {
  const subjects = [`member-${requesterId}`];
  const fresh = await authorityFence(store, performance.now(), subjects);
  const active = await chatMembership(store, silo, requesterId, fresh.deadline);
  if (!active) throw new TurnAdmissionRejected('Active silo membership required');
  await fresh();
  return fresh;
}
