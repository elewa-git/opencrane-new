/** @file Check who may see a saved spending limit before returning its receipt. */

import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { budgetCeilingSetDataSchema } from '@opencrane/events-budgets/limits';
import { history } from '@opencrane/event-store/event-history';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people/member-authority';
import { ceilingReceiptFromHistory } from './ceiling-command.ts';

/**
 * Return the saved spending change to a current administrator. Other active members can only
 * confirm that their own change was saved.
 */
export async function budgetChange(store: EventStore, binding: Binding,
  memberId: string, commandId: string) {
  const subject = `budget-${binding.silo}`;
  let rows: StoredEvent[] | undefined;
  try {
    rows = await history(store, subject, binding.silo, performance.now() + 10_000);
  } catch {
    // Keep an incomplete read unknown; it cannot prove that a command was not saved.
  }
  /**
   * Find the limit change by command and budget stream so a different change cannot supply the
   * receipt.
   */
  function matchesCommand(row: StoredEvent) {
    return row.event.type === 'budget.ceiling_set' && row.event.subject === subject &&
      row.event.commandId === commandId;
  }
  const saved = rows?.find(matchesCommand);
  const role = await readActiveMember(store, binding, memberId);
  if (role !== 'owner' && role !== 'admin') {
    if (!saved) throw new MemberAccessRefused('Owner or Admin required');
    const payload = budgetCeilingSetDataSchema.parse(saved.event.data);
    if (payload.setBy !== memberId) throw new MemberAccessRefused('Owner or Admin required');
    return { status: 'appended', commandId };
  }
  const authorisation = memberAuthorisation(binding);
  const permission = await authorisation.check(memberId, 'admin');
  if (permission.status === 'unavailable') throw new Error('IAM unavailable');
  if (!permission.allowed) throw new MemberAccessRefused('Owner or Admin required');
  if (!saved || !rows) return { status: 'unknown' };
  return ceilingReceiptFromHistory(saved, rows);
}
