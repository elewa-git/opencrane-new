import { activeMember, MemberAccessRefused } from '@opencrane/people/member-authority';
import { authorityFence } from '@opencrane/authz/checks/authority';
import { CommandAccessRefused, verifyCommand } from '@opencrane/auth/command-capability';
import type { UnverifiedCommand } from '@opencrane/models-decision-request/types';
import type { BudgetCommandAuthority } from '../admission/decision-operations.types.ts';
import { BudgetActor } from './actor.ts';
import { currentMembership } from '@opencrane/people/ownership/state';
import { budgetSummary } from '@opencrane/budgets-replay/totals';
import { budgetCommandSchema } from '@opencrane/protocol-models-budgets';
import { BudgetChoiceRefused, spendingChoiceUnavailable } from '@opencrane/budgets-choices/refusal';
import { budgetScope } from '@opencrane/budgets-choices/scope';

/** Apply the signed spending choice only while the member still has admin access. */
export async function configureBudget(
  actor: BudgetActor, authority: BudgetCommandAuthority, raw: UnverifiedCommand, authorization?: string,
)
{
  const { binding, identity, requireLease } = authority;
  const checked = await verifyCommand(identity, raw, actor.silo, authorization, 'budget-admin');
  if (binding.silo !== actor.silo) {
    throw new CommandAccessRefused('Access changed');
  }
  let fresh: Awaited<ReturnType<typeof authorityFence>> | undefined;
  /** Pin membership and resource revisions once, then recheck them before each write. */
  async function confirmAccess(newCommand = false) {
    if (!fresh) {
      let choiceUnavailable = false;
      let scopePositions = new Map<string, number>();
      try {
        if (newCommand) {
          scopePositions = await budgetScope(actor.store, actor.silo, raw);
        }
      } catch (error) {
        if (error instanceof MemberAccessRefused ||
            (error instanceof Error && error.message === 'Wrong silo')) {
          choiceUnavailable = true;
        } else {
          throw error;
        }
      }
      const membership = await currentMembership(actor.store, actor.silo, checked.memberId,
        undefined, performance.now() + 10_000);
      const subjects = [...membership.positions.keys(), ...scopePositions.keys()];
      fresh = await authorityFence(actor.store, performance.now(), subjects);
      // Refuse changes saved between loading the choices and starting the write check.
      for (const [subject, position] of scopePositions) {
        if (await actor.store.head(subject, fresh.deadline) !== position) {
          choiceUnavailable = true;
        }
      }
      const authority = { requiredRole: 'admin' as const, fresh, membership };
      try {
        await activeMember(actor.store, binding, checked.memberId, authority);
      } catch (error) {
        if (error instanceof MemberAccessRefused) {
          throw new CommandAccessRefused(error.message);
        }
        throw error;
      }
      // Check the caller before reporting an invalid choice, so lost access still clears the page.
      if (choiceUnavailable) {
        throw new BudgetChoiceRefused(spendingChoiceUnavailable);
      }
    }
    // The session probe shares the original deadline. Recheck access after it completes.
    await requireLease(fresh.deadline);
    await fresh();
  }
  /** Let history preparation start the deadline that the write must also respect. */
  function currentDeadline() {
    return fresh?.deadline;
  }
  Object.defineProperty(confirmAccess, 'deadline', { get: currentDeadline });
  const { commandId, expectedSequence, ...payload } = budgetCommandSchema.parse(raw);
  const configuration = { ...payload, setBy: checked.memberId };
  const result = await actor.configure(configuration, commandId, expectedSequence, confirmAccess);
  return { ...result, budget: budgetSummary(actor.state, actor.now()) };
}
