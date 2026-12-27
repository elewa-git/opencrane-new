/** @file Describe the services and choices used to set up a personal chat. */
import type { memberAuthorisation } from '@opencrane/authz/members';
import type { ProviderVerificationOptions } from '@opencrane/models-chatgpt-client/verification.types';
import type { ChatContext } from '@opencrane/protocol-chat-context/types';
import type { ParticipationOptions } from '@opencrane/people-groups/options';

/** Server supplies the model policy and the service that checks an offered plan. */
export interface PersonalModelSettings
{
  /** Offer no model unless managed provider calls are turned on. */
  managedOnly?: boolean;
  /** Check the member's own ChatGPT plan. Without this service, no plan is offered. */
  planVerification?: ProviderVerificationOptions['verification'];
}

/** Read the current model and spending status in the member's own silo. */
export type PersonalModelOptions = PersonalModelSettings &
  Pick<ParticipationOptions, 'store' | 'silo'>;

/** Confirm a personal plan only against permissions for the same silo. */
export type PersonalPlanAccess = PersonalModelOptions & Pick<ParticipationOptions, 'binding'>;

/** Return only the personal setup fields used by the browser. */
export type Setup = Pick<ChatContext, 'personalChatIssue' | 'chatGptPlan' | 'chatGptTrial'>;
/** Check the member and assistant grants through the existing permission service. */
export type ModelUse = ReturnType<typeof memberAuthorisation>['use'];
