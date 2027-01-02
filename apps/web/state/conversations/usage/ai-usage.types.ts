/** @file Select which account controls and allowance to show next to the current chat. */

import { DraftPayment } from '../drafts/session-drafts.types';

/** Match the usage display to the payment source available for the next message. */
export const UsageMode = {
  /** Ask the member to choose an available model before showing its limits. */
  Unselected: 'unselected',
  /** Show allowance windows for the member’s own ChatGPT plan. */
  Personal: 'personal',
  /** Show spending against the organisation’s budget. */
  Organisation: DraftPayment.Organisation,
} as const;
