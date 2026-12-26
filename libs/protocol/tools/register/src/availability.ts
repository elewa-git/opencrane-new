/** @file Describe the reviewed tool policy before a particular assistant requests a call. */
import { z } from 'zod';

const policyState = {
  /** The reviewed catalogue still applies. Individual calls still require permission. */
  Current: 'current',
  /** No current review establishes a policy for this installation. */
  Unavailable: 'unavailable',
} as const;

/** A register read cannot check access without a requester and an assistant. */
const missingParticipants = 'requester_assistant_required';

const integer = z.int();

/** Keep the policy position and review status separate from a decision about a tool call. */
export const settingsAvailabilitySchema = z.strictObject({
  status: z.literal(policyState.Unavailable),
  reason: z.literal(missingParticipants),
  policy: z.enum(policyState),
  sequence: integer.nonnegative(),
});

/** Report what the administrator can see without granting access on behalf of a member. */
export function settingsAvailability(current: boolean, sequence: number)
{
  const policy = current ? policyState.Current : policyState.Unavailable;
  return {
    status: policyState.Unavailable,
    reason: missingParticipants,
    policy,
    sequence,
  } as const;
}
