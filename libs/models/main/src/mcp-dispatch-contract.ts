/** @file Describe the permit and final access checks for a single tool call. */
import type { z } from 'zod';

import type { mcpDispatchRouteSchema } from '@opencrane/tools-dispatch/route';
import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';
import type { MemoryDispatch } from '@opencrane/memory/tool-context';
import type { ModelCall } from './budgets/state.ts';
import type { mcpPolicy } from './mcp.ts';

export type Route = z.infer<typeof mcpDispatchRouteSchema> & { locator?: string };
export interface McpAccessCheck {
  (): Promise<void>;
  prepare?: (deadline: number) => Promise<void>;
}

export interface MemorySend {
  method: string;
  sign: (dispatch: MemoryDispatch, expiresAt: number) => Promise<string>;
}
export interface BudgetBinding {
  confirmRoutine: () => Promise<void>;
  rootId?: string;
  modelCall: ModelCall;
  decisionId: string;
  admittedAt: number;
}
export interface Permit {
  gatewayBinding?: NonNullable<Awaited<ReturnType<typeof mcpPolicy>>['gatewayBinding']>;
  budget: BudgetBinding;
  memory?: MemorySend;
  memoryBinding: MemoryDispatch;
  requestId: string;
  silo: string;
  route: Route;
  policyRevision: number;
  reviewRevision: number | undefined;
  catalogueSequence: number;
  schemaDigest: string;
  toolRevision: string;
  toolName: string;
  bodyDigest: string;
  expiresAt: number;
  accessDeadline: number;
  confirmAccess: McpAccessCheck;
  release?: PersonalCredentialRelease;
  prepareCredential?: () => Promise<void>;
}
