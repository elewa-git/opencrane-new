/**
 * @file Confirm that the requester still belongs to the silo before a turn starts or gets a pass.
 *
 * The bridge and turn admission share these refusals, so both can tell a spending stop from any
 * other reason.
 */
import type { EventStore } from '@opencrane/event-store/jetstream';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { chatMembership } from '@opencrane/conversations-participation/membership';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';

/** Report a turn that must not start. The turn is closed as failed instead of being tried again. */
export class TurnAdmissionRejected extends ReportRejected {}
/** Report a turn blocked by a spending cap, so the bridge can record why it was refused. */
export class BudgetAdmissionRejected extends TurnAdmissionRejected {
  /** Identify the spending stop that blocked the turn. */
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
