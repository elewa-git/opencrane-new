/** @file Keep the kinds of grant recipient consistent across events and access checks. */
import { z } from 'zod';

/** Identify whose permission a grant or revocation changes. */
export const GranteeKind = {
  /** Give an individual member access to the resource. */
  Member: 'member',
  /** Give access through membership of a team. */
  Team: 'team',
  /** Give an assistant access in its own right. */
  Assistant: 'assistant',
} as const;

/** Reject a recipient outside the kinds supported by a resource grant. */
export const granteeKindSchema = z.enum(Object.values(GranteeKind));

/** Distinguish a personal grant from access through a group or assistant. */
export const grantSources = ['direct', 'group', 'assistant'] as const;
