/** @file Describe one agent request and the claims Approver signs before loading Memory. */
import type { IncomingHttpHeaders } from 'node:http';

import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';

import type { DecisionConversationReader } from '@opencrane/models-decisions-conversation';
import type { ToolPermitIssuer } from '@opencrane/models-decisions-contracts';
import type { parseMemoryRequest } from '@opencrane/tools-mcp-policy';

/** Prepare only tool calls with an input. Discovery and execution use different credentials. */
export type MemoryPreparationClaims = Omit<MemoryContext,
  'iat' | 'exp' | 'preparing' | 'preparationId' | 'inputGeneration' | 'operation'> & {
  /** Name the single Memory operation being prepared. */
  operation: NonNullable<ReturnType<typeof parseMemoryRequest>['input']>['operation'];
  /** Mark the claims as preparation only, so they cannot be used to run the operation. */
  preparing: true;
};

/** The issuer signs the original preparation and bounds its lifetime separately. */
type MemoryPreparationSigner =
  (claims: MemoryPreparationClaims, expiresAt: number) => Promise<string>;

/** Keep the original transport fields together for protocol and digest checks. */
export interface MemoryDecisionRequest
{
  /** Prepare only a request from the verified built-in Memory route. */
  memoryRoute: boolean;
  /** Sign the exact body the agent supplied. */
  raw: string;
  /** Require the operation and protocol to match the request body. */
  headers: IncomingHttpHeaders;
  /** Bind the preparation to the audit entry for this decision. */
  requestId: string;
}

/** Supply only the approval services needed to check history and sign a preparation. */
interface MemoryDecisionIdentity
{
  /** Read the saved turn when a conversation reader is configured. */
  conversationHistory?: DecisionConversationReader;
  /** Refuse operations with input when no preparation signer is available. */
  memory?: {
    /** Sign a claim that cannot be used to execute the operation. */
    memoryContext: MemoryPreparationSigner;
  };
}

/** Keep signing in Approver and the choice of destination in Agent Gateway. */
export interface MemoryPreparationServices
{
  /** Read and sign claims for the verified turn. */
  identity: MemoryDecisionIdentity;
  /** Refuse preparation when no Gateway has supplied its route. */
  preparationRoute: ToolPermitIssuer['preparationRoute'] | undefined;
}
