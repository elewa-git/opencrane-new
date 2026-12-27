/** @file Limit each private command to its caller identity and the fields supplied by that route. */

import type { IncomingMessage, ServerResponse } from 'node:http';

import type { JSONWebKeySet } from 'jose';
import type { z } from 'zod';

import type { Binding } from '@opencrane/authz/client';
import type { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';

/** Verify the computer pass with the issuer and keys of this installation. */
export interface DecisionIssuer
{
  /** Verify the signed command with this installation’s public keys. */
  jwks: JSONWebKeySet;
  /** Accept only passes from this installation. */
  issuer: string;
}

/** Verify a signed spending choice against the current member and the original writer. */
export interface BudgetCommandAuthority
{
  /** Use only this installation's issuer and public verification keys. */
  identity: DecisionIssuer;
  /** Check membership and administrator access within this silo. */
  binding: Binding;
  /** Check the original writer session without extending the caller's access deadline. */
  requireLease: (deadline: number) => Promise<void>;
}

/** Keep a private listener's trusted issuer with the silo it serves. */
export interface DecisionRouteContext
{
  /** Reject credentials issued for a different silo. */
  silo: string;
  /** Check the issuer and signature before entering the saved command handler. */
  identity: DecisionIssuer;
}

/** Match the saved chat turn, excluding native work delegated to a tool. */
type ChatStart = Extract<z.output<typeof computerTurnStartedDataSchema>, { task: 'chat_turn' }>;

/** Keep the signed Computer identity separate from the saved turn returned to the caller. */
type ChildComputer = Pick<ChatStart, 'assistantId' | 'computerId'>;

/** Combine the three requested ids with the computer details from its signed pass. */
export type ChildStartRequest = ChildComputer & Pick<ChatStart,
  'conversationId' | 'turnId' | 'threadId'
> & {
  /** Bind the saved start to the current Computer generation. */
  generation: number;
};

/** Return the saved binding without the computer identity used to record the start. */
type ChildStartBinding = Omit<ChatStart, keyof ChildComputer> & {
  executionMode: NonNullable<ChatStart['executionMode']>;
};

/** Check the request against the saved report and original child intent before admitting it. */
export type ChildStartHandler = (request: ChildStartRequest) => Promise<ChildStartBinding>;

/** Check one signed request and send the decision from its owner. */
export type SignedCommandHandler = (request: IncomingMessage, response: ServerResponse) => Promise<void>;

/** Keep the two private command handlers separate from any provider credentials. */
export interface CommandHandlers
{
  /** Use the existing writer directly when no separate transport has been installed. */
  budget?: SignedCommandHandler | undefined;
  /** Reconcile an existing child start through the service that holds the lease. */
  childStart?: ChildStartHandler | undefined;
}

/** Give the Gateway a separate signed operation for each command on its private port. */
export interface GatewayCommandRoutes
{
  /** Check the provider revision before the verification agent may use it. */
  readonly verifyProvider: SignedCommandHandler;
  /** Ask the current budget writer to apply a change or return its saved receipt. */
  readonly budget: SignedCommandHandler;
  /** Link or confirm a plan for the member named by the signed request. */
  readonly personalPlan: SignedCommandHandler;
  /** Return false for any other path so the Gateway can refuse it. */
  readonly childStart: (request: IncomingMessage, response: ServerResponse) => Promise<boolean>;
}
