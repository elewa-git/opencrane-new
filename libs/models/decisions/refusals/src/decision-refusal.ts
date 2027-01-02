/** @file Return a safe decision response and keep the underlying failure in the private log. */

import { ConversationHistoryApplying } from '@opencrane/models-decisions-conversation/catchup';
import type { ServerResponse } from 'node:http';
import { errors } from 'jose';
import { z, ZodError } from 'zod';
import { isEventStoreUnavailable } from '@opencrane/event-store-nats-connection';
import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';
import { ModelRequestRefused } from '@opencrane/budgets-replay';
import { TurnOriginRefused } from '@opencrane/authz-turns/origin';
import { ModelAccessRefused } from '@opencrane/authz-checks/permission-refusals';
import { BudgetRefused } from '@opencrane/budgets-root/refusal';
import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import { MemoryToolRefusal } from '@opencrane/memory-tools/tool-reply';
import { MemoryToolRefused } from '@opencrane/memory-tools/tool-context';
import { PayingGroupRefused, AuthorityApplying } from '@opencrane/people-access/paying-group';
import { NativeDelegationDisabled } from '@opencrane/models-decisions-native-delegation';

/**
 * Keep the original failure and cause for private logs, including a ZodError
 * that does not inherit from Error. Give other rejections a generic refusal.
 */
export const decisionFailureSchema = z.union([z.instanceof(Error), z.instanceof(ZodError)]);

/** Show a message only when its error class is safe to share with the caller. */
function decisionError(error: Error | undefined)
{
  if (error instanceof BudgetRefused || error instanceof ModelRequestRefused ||
      error instanceof LoadedMemoryRefused || error instanceof MemoryToolRefused ||
      error instanceof PayingGroupRefused || error instanceof TurnOriginRefused ||
      error instanceof AuthorityApplying || error instanceof NativeDelegationDisabled ||
      error instanceof ConversationHistoryApplying) {
    return error.message;
  }
  return DecisionRefusal.Message;
}

const unavailableReasons = new Set([
  'Authority snapshot expired',
  'Current authority unavailable',
  'Budget append unavailable',
  'Budget writer unavailable',
]);

/** Recognise a temporary failure before treating the decision as a refusal. */
function decisionUnavailable(error: Error | undefined): boolean
{
  if (isEventStoreUnavailable(error)) return true;
  return error instanceof Error && unavailableReasons.has(error.message);
}

/** Tell the gateway when to wait for the service or for conversation history. */
export function respondDecisionUnavailable(response: ServerResponse, error: Error | undefined,
  requestId: string): boolean
{
  if (error instanceof ConversationHistoryApplying) {
    const body = { requestId, error: error.message };
    response.writeHead(503);
    response.end(JSON.stringify(body));
    return true;
  }
  if (!decisionUnavailable(error)) {
    return false;
  }
  const body = { requestId, error: 'Decision service unavailable' };
  response.writeHead(503);
  response.end(JSON.stringify(body));
  return true;
}

const refusalReasons = new Map([
  ['Missing credentials', 'credentials_missing'],
  ['Credential binding mismatch', 'credential_binding_mismatch'],
  ['Computer control is pending', 'computer_control_pending'],
  ['Computer is not ready', 'computer_not_ready'],
  ['Computer generation mismatch', 'computer_generation_mismatch'],
  ['Computer silo mismatch', 'computer_silo_mismatch'],
  ['Computer changed', 'computer_changed'],
  ['Turn is not active', 'turn_not_active'],
  ['Invalid token lifetime', 'credential_lifetime_invalid'],
  ['Token has been rotated', 'credential_rotated'],
  ['Authority changed', 'authority_changed'],
  ['Authority snapshot expired', 'access_deadline_expired'],
  ['IAM projection behind', 'iam_projection_behind'],
  ['Current authority unavailable', 'iam_unavailable'],
  ['Budget append unavailable', 'budget_append_unavailable'],
  ['Budget writer unavailable', 'budget_writer_unavailable'],
  ['Current authority refused', 'current_authority_refused'],
  ['Membership unavailable or refused', 'membership_refused'],
  ['Assistant inactive', 'assistant_inactive'],
  ['Decision client disconnected', 'client_disconnected'],
]);

/** Give operators a fixed reason without logging the request or credentials. */
export function privateDecisionReason(error: Error | undefined): string
{
  if (error instanceof ModelAccessRefused) {
    return 'model_access_refused';
  }
  if (error instanceof errors.JWTExpired) {
    return 'credential_expired';
  }
  if (error instanceof errors.JOSEError) {
    return 'credential_invalid';
  }
  if (error instanceof ZodError) {
    return 'invalid_request';
  }
  if (isEventStoreUnavailable(error)) {
    return 'event_store_unavailable';
  }
  // Log only fixed labels. Exception text can contain credentials or request values.
  if (error instanceof Error) {
    const reason = refusalReasons.get(error.message);
    if (reason !== undefined) {
      return reason;
    }
  }
  return 'decision_unavailable';
}

/** Return the request id or a safe reason without exposing the private diagnosis. */
export function decisionRefusalBody(error: Error | undefined, requestId: string)
{
  if (error instanceof MemoryToolRefused && error.message === MemoryToolRefusal.Configuration) {
    return { status: 'refused', reason: error.message };
  }
  const body = { requestId, error: decisionError(error) };
  if (error instanceof ModelAccessRefused) {
    return { ...body, reason: privateDecisionReason(error) };
  }
  return body;
}
