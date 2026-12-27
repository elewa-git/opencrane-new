/** @file Describe which sign-in and grant operations the personal plan route may use. */
import type { ChatGptGrants, ChatGptLink } from '@opencrane/models-chatgpt-link/types';
import type { DecisionIssuer } from '@opencrane/models-decisions-commands/types';

/** Use one store for all account actions. A link alone cannot authorise a reply. */
export type PersonalPlanOptions =
  | {
    /** Allow a connection or status check without granting access to a model. */
    chatGptLink?: ChatGptLink;
    /** Keep grants unavailable to a route that only handles account links. */
    chatGptGrants?: never;
  }
  | {
    /** Use the same grant store to link the account and confirm its plan. */
    chatGptGrants: ChatGptGrants;
    /** Prevent a separate link from referring to another account. */
    chatGptLink?: never;
  };

/** Verify the signed member command against the issuer for this installation. */
export type PersonalPlanService = PersonalPlanOptions & DecisionIssuer;
