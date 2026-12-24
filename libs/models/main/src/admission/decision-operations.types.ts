import type { computerTurnStartedDataSchema } from '@opencrane/events';
import type { JSONWebKeySet } from 'jose';
import type { z } from 'zod';
import type { signedValue } from '@opencrane/models-decision-request/signed-value';

/** Retain the original JSON for verification. Only a signed command can supply budget fields. */
export type UnverifiedCommand = z.output<typeof signedValue>;

/** Verify the computer pass with the issuer and keys of this installation. */
export interface DecisionIssuer
{
  jwks: JSONWebKeySet;
  issuer: string;
}

/** Keep a private listener's trusted issuer with the silo it serves. */
export interface DecisionRouteContext
{
  silo: string;
  identity: DecisionIssuer;
}

/** Match the saved chat turn, excluding native work delegated to a tool. */
type ChatStart = Extract<z.output<typeof computerTurnStartedDataSchema>, { task: 'chat_turn' }>;

/** Combine the three requested ids with the computer details from its signed pass. */
export type ChildStartRequest = Pick<ChatStart,
  'conversationId' | 'turnId' | 'threadId' | 'assistantId' | 'computerId'
> & { generation: number };

/** Return the saved binding without the computer identity used to record the start. */
type ChildStartBinding = Omit<ChatStart, 'assistantId' | 'computerId' | 'executionMode'> & {
  executionMode: NonNullable<ChatStart['executionMode']>;
};

/** Check the request against the saved report and original child intent before admitting it. */
export type ChildStartHandler = (request: ChildStartRequest) => Promise<ChildStartBinding>;

/** Ask the budget holder to prepare the saved night and report whether a retry is needed. */
export type MaintenancePrepare = (scopeId: string, nightId: string) =>
  Promise<{ outcome: string }>;
