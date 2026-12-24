/** @file Check membership when Web reads saved grants and confirms who may use a tool server. */
import { z } from 'zod';

/** Describe the membership result that accompanied a saved grant. */
const states = {
  /** The person joined the organisation. */
  joined: 'joined',
  /** The invitation is still outstanding. */
  invited: 'invited',
  /** The person has left. */
  departed: 'departed',
  /** The permission check did not establish membership. */
  unknown: 'unknown',
} as const;

const membership = z.enum(states);

/** Accept a missing membership result when the grant does not identify a person. */
export const toolGrantMembershipSchema = membership.nullable();
