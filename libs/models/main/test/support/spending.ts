/** @file Exercise signed changes with the isolated writer owned by a single Models test. */

import assert from 'node:assert/strict';

import type { Binding } from '@opencrane/authz/client';

import type {
  BudgetCommandAuthority, DecisionIssuer, SignedCommandHandler,
} from '../../src/admission/decision-operations.types.ts';
import { changeBudget } from '../../src/admission/gateway-commands.ts';
import type { BudgetActor } from '../../src/budgets/actor.ts';

/** Model tests have no competing process. The Budget application tests use real session locks. */
export function testAuthority(identity: DecisionIssuer, binding: Binding): BudgetCommandAuthority
{
  /** Require the access deadline even when the test owns the only writer. */
  function requireLease(deadline: number)
  {
    assert.ok(Number.isFinite(deadline));
    return Promise.resolve();
  }

  return { identity, binding, requireLease };
}

/** Keep the same signed request parsing and administrator checks as the installed writer. */
export function testSpending(actor: BudgetActor, identity: DecisionIssuer, binding: Binding)
{
  const authority = testAuthority(identity, binding);

  const budget: SignedCommandHandler = function budget(request, response)
  {
    return changeBudget(request, response, actor, authority);
  };

  return budget;
}
