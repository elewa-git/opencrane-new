/** @file Check who may see a saved spending limit before returning its receipt. */

import type { Binding } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { AppendStatus } from '@opencrane/event-store-receipts';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { budgetCeilingSetDataSchema } from '@opencrane/events-budgets/limits';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import { MemberRole } from '@opencrane/events-people-membership';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { RequiredMemberPermission, unavailableMemberCheck }
  from '@opencrane/people-access/member-permissions';

import { ceilingReceiptFromHistory } from './ceiling-command.ts';

/** Keep the same refusal when the caller cannot see a spending receipt. */
const administratorRequired = 'Owner or Admin required';

/** A missing or incomplete history cannot prove whether a command was saved. */
const unconfirmedChange = 'unknown' as const;

/**
 * Return the saved spending change to a current administrator. Other active members can only
 * confirm that their own change was saved.
 */
export async function budgetChange(store: EventStore, binding: Binding,
  memberId: string, commandId: string)
{
  const subject = `budget-${binding.silo}`;
  let rows: StoredEvent[] | undefined;
  try {
    // Allow ten seconds to load the silo history before checking current membership.
    rows = await history(store, subject, binding.silo, performance.now() + 10_000);
  } catch {
    // Still check current access before revealing that the receipt is unconfirmed.
  }
  /**
   * Find the limit change by command and budget stream so a different change cannot supply the
   * receipt.
   */
  function matchesCommand(row: StoredEvent)
  {
    return row.event.type === BudgetEventType.CeilingSet && row.event.subject === subject &&
      row.event.commandId === commandId;
  }
  const saved = rows?.find(matchesCommand);
  const role = await readActiveMember(store, binding, memberId);
  if (role !== MemberRole.Owner && role !== MemberRole.Admin) {
    if (!saved)
      throw new MemberAccessRefused(administratorRequired);
    const payload = budgetCeilingSetDataSchema.parse(saved.event.data);
    if (payload.setBy !== memberId)
      throw new MemberAccessRefused(administratorRequired);
    return { status: AppendStatus.Appended, commandId };
  }
  const authorisation = memberAuthorisation(binding);
  const permission = await authorisation.check(memberId, RequiredMemberPermission.Admin);
  if (permission.status === unavailableMemberCheck)
    throw new Error('IAM unavailable');
  if (!permission.allowed)
    throw new MemberAccessRefused(administratorRequired);
  if (!saved || !rows)
    return { status: unconfirmedChange };
  return ceilingReceiptFromHistory(saved, rows);
}
