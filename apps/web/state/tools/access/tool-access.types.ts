/** @file Describe a request to explain a person’s and an assistant’s access to one tool. */

import { memberAccessSchema } from '@opencrane/protocol-people-inventory';

/** Identify direct permission and permission inherited through a group or assistant. */
export const GrantSource = memberAccessSchema.shape.rows.element.shape.sources.element.shape.kind.enum;

/** Use this label until the current person’s name can be displayed. */
export const unnamedRequester = 'This person';

/** Explain what is available after checking a tool access link. */
export const AccessCheck = {
  /** Wait for the first reply. */
  Loading: 'loading',
  /** Show the checked explanation, including any missing permissions. */
  Ready: 'ready',
  /** Offer a retry when the first read failed. */
  Failed: 'failed',
  /** Ask the person to reopen a link with all required details. */
  Incomplete: 'incomplete',
  /** Clear the explanation when the viewer no longer has permission. */
  Refused: 'refused',
  /** Ask the person to sign in before checking again. */
  SignIn: 'sign-in',
} as const;

/** Limit the page to the states produced by the access check. */
export type AccessCheck = typeof AccessCheck[keyof typeof AccessCheck];
