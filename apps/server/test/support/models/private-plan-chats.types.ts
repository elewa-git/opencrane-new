/** @file Describe the personal plan choices that chat tests send to Server. */

import type { personalPlanOptions } from '../../../src/models/launch/models-route.ts';

/** Select the providers to make available before creating the two chat sessions. */
export interface PlanChatOptions
{
  /** Require the organisation's managed route. */
  managedOnly?: boolean;
  /** Enable account linking without offering a personal response. */
  linkOnly?: boolean;
  /** Use this model for the organisation's requests. */
  managedModel?: string;
  /** Override the provider setup for a specific test. */
  configure?: typeof personalPlanOptions;
}

/** Include malformed choices so the route must reject a copied reference or incomplete offer. */
export interface PlanMessageFields
{
  /** Ask for the personal plan, or send a false value to check rejection. */
  useChatGptPlan?: boolean;
  /** Identify the offer the signed-in member saw. */
  chatGptPlanOfferId?: string;
  /** Simulate a client submitting a server-only reference. */
  chatGptPlanRef?: string;
}
