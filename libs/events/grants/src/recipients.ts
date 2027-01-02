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
export const GrantSource = {
  /** The member received permission in their own name. */
  Direct: 'direct',
  /** Membership of a team gives this person access. */
  Group: 'group',
  /** The member can act through an assistant that holds this grant. */
  Assistant: 'assistant',
} as const;

/** Check how the person under review gained access to the resource. */
export const grantSourceSchema = z.enum(Object.values(GrantSource));
