/** @file Read owners and check appointments and step-down requests against saved receipts. */

import { memberChangeConflictSchema } from '@opencrane/protocol-people-members';
import {
  OwnershipAction, ownershipChangeSchema, ownershipCommandSchema, ownershipResponseSchema,
} from '@opencrane/protocol-people-ownership';
import type {
  OwnershipCommand, OwnershipChange, OwnershipResponse,
} from '@opencrane/protocol-people-ownership/types';

import {
  OwnershipResult, type OwnershipOutcome, type OwnershipFailure, type PendingOwnershipChange,
} from './ownership.types';

/** Keep an incomplete appointment invalid so the command check refuses to send it. */
const missingSuccessor = '';

/** Include a successor only when the action appoints another owner. */
export function ownershipCommandFor(pendingChange: PendingOwnershipChange): OwnershipCommand
{
  if (pendingChange.action === OwnershipAction.Transfer)
  {
    return {
      action: OwnershipAction.Transfer,
      commandId: pendingChange.commandId,
      expectedSequence: pendingChange.expectedSequence,
      successorId: pendingChange.successorId ?? missingSuccessor,
    };
  }
  return {
    action: OwnershipAction.StepDown,
    commandId: pendingChange.commandId,
    expectedSequence: pendingChange.expectedSequence,
  };
}

/** Return only a checked owner list and distinguish lost access from a failed read. */
export async function fetchOwnership(signal: AbortSignal): Promise<OwnershipOutcome<OwnershipResponse>>
{
  try
  {
    const response = await fetch('/api/ownership', {
      headers: { accept: 'application/json' },
      signal,
    });
    if (!response.ok)
      return { kind: readFailure(response.status) };
    const result = ownershipResponseSchema.safeParse(await response.json());
    if (!result.success)
      return { kind: OwnershipResult.Unavailable };
    return { kind: OwnershipResult.Ok, value: result.data };
  }
  catch
  {
    return { kind: OwnershipResult.Unavailable };
  }
}

/** Validate the reviewed request before sending it and check the returned receipt. */
export async function sendOwnershipCommand(
  raw: OwnershipCommand,
  signal: AbortSignal,
): Promise<OwnershipOutcome<OwnershipChange>>
{
  const command = ownershipCommandSchema.safeParse(raw);
  if (!command.success)
    return { kind: OwnershipResult.Invalid };
  try
  {
    const response = await fetch('/api/ownership', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command.data),
      signal,
    });
    if (response.status === 401)
      return { kind: OwnershipResult.AccessChanged };
    if (response.status === 400)
      return { kind: OwnershipResult.Invalid };
    if (response.status === 403)
      return await refusalFrom(response);
    if (response.status === 409)
      return await conflictFrom(response);
    if (!response.ok)
      return { kind: OwnershipResult.Unavailable };
    const receipt = ownershipChangeSchema.safeParse(await response.json());
    if (!receipt.success)
      return { kind: OwnershipResult.Unavailable };
    return { kind: OwnershipResult.Ok, value: receipt.data };
  }
  catch
  {
    return { kind: OwnershipResult.Unavailable };
  }
}

/** Keep the last-owner warning distinct from a change made by another person. */
async function conflictFrom(response: Response): Promise<OwnershipOutcome<never>>
{
  const reason = await responseReason(response);
  if (reason === OwnershipResult.LastOwner)
    return { kind: OwnershipResult.LastOwner, reason };
  if (reason)
    return { kind: OwnershipResult.Conflict, reason };
  return { kind: OwnershipResult.Conflict };
}

/** Preserve the server’s explanation when it can identify a refusal. */
async function refusalFrom(response: Response): Promise<OwnershipOutcome<never>>
{
  const reason = await responseReason(response);
  if (reason)
    return { kind: OwnershipResult.Refused, reason };
  return { kind: OwnershipResult.Refused };
}

/** Use a reason only when the reply contains a readable string. */
async function responseReason(response: Response): Promise<string | undefined>
{
  try
  {
    const parsed = memberChangeConflictSchema.safeParse(await response.json());
    if (!parsed.success)
      return undefined;
    return parsed.data.reason;
  }
  catch
  {
    return undefined;
  }
}

/** Distinguish lost access and a missing record from a temporary read failure. */
function readFailure(status: number): OwnershipFailure
{
  if (status === 401 || status === 403)
    return OwnershipResult.AccessChanged;
  if (status === 404)
    return OwnershipResult.NotFound;
  return OwnershipResult.Unavailable;
}

/** Check one saved command by ID without repeating an appointment or step-down. */
export async function fetchOwnershipChange(
  commandId: string,
  signal: AbortSignal,
): Promise<OwnershipOutcome<OwnershipChange>>
{
  try
  {
    const url = `/api/ownership/changes/${encodeURIComponent(commandId)}`;
    const response = await fetch(url, { headers: { accept: 'application/json' }, signal });
    if (!response.ok)
      return { kind: readFailure(response.status) };
    const change = ownershipChangeSchema.safeParse(await response.json());
    if (!change.success)
      return { kind: OwnershipResult.Unavailable };
    return { kind: OwnershipResult.Ok, value: change.data };
  }
  catch
  {
    return { kind: OwnershipResult.Unavailable };
  }
}
