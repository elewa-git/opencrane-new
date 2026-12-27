/** @file Describe the turn, resource and access check that a decision needs. */
import type { DecisionGrants } from '@opencrane/authz-grants/decisions';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { authorityFence } from '@opencrane/authz-checks/authority';

/** Hold the saved facts and the access check that every decision about a turn needs. */
type TurnFacts = {
  /** Confirm that access has not changed since the check began. */
  fresh: Awaited<ReturnType<typeof authorityFence>>;
  /** Give the conversation events read before the check. */
  conversation: StoredEvent[];
  /** Give the saved start of the turn, which names its payer. */
  turn: StoredEvent;
  /** Give the model's grants when they were read in advance. */
  grants?: DecisionGrants | undefined;
};

/** Name what a turn wants to use and hold the facts needed to check it. */
export type DecisionContextAccess = TurnFacts & {
  /** Say whether this is a model or a tool server. */
  resourceType: string;
  /** Name the exact model or tool server. */
  resourceId: string;
};

/** Supply the verified turn and the gateway's fresh check for both access changes and Stop. */
export type ModelAdmissionRequest = TurnFacts & {
  /** Give the exact request body sent by the computer. */
  raw: string;
  /** Show that the request came through the route for managed providers. */
  managedRoute: boolean;
  /** Show that this installation has turned on managed providers. */
  managedCallsEnabled: boolean;
};
