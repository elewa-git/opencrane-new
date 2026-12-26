/** @file Share the account and access choices saved in a tool catalogue across its readers. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';

const maxToolNameLength = 200;

/** Accept the same tool names when an administrator or a member changes a policy. */
export const toolChoiceNameSchema = id.max(maxToolNameLength);

/** Identify the account a tool server uses when carrying out a request. */
export const ToolAccountMode = {
  /** The server requires no account. */
  None: 'none',
  /** Use the requesting member's connection. */
  Personal: 'personal',
  /** Use a connection held by the organisation. */
  Company: 'company',
} as const;

/** Check the account choice in a discovered catalogue or a review. */
export const accountModeSchema = z.enum(Object.values(ToolAccountMode));

/** Describe the approval step a policy requires for one tool. Other access checks still apply. */
export const ToolMode = {
  /** This policy permits the call without a separate approval. */
  Allow: 'allow',
  /** Require approval before making the call. */
  Ask: 'ask',
  /** Refuse the call even if another policy would permit it. */
  Block: 'block',
} as const;

/** Check the mode selected in a review or a later change to a tool policy. */
export const toolModeSchema = z.enum(Object.values(ToolMode));
