/** @file Specify what the silo must supply to open its private permission listener. */

import type { Binding } from '@opencrane/authz/client';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type {
  DecisionHandlerOptions, DecisionServiceIdentity,
} from '@opencrane/models/decision-types';

/** Reuse the installed handler options and allow the listener to supply its default logger. */
export interface ApproverSettings extends Partial<DecisionHandlerOptions>
{
  /** Use the current leader's writer so a second writer cannot charge the same request. */
  actor: BudgetActor;
  /** Verify tokens against this installation and read the corresponding conversation history. */
  identity: DecisionServiceIdentity;
  /** Check membership in the silo's configured authorisation store. */
  binding: Binding;
  /** Request this loopback port or let the operating system choose a free one. */
  port?: number;
}
