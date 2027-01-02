/**
 * @file Decide which model a personal chat may use and who can pay for it.
 *
 * Setup offers a member's own ChatGPT plan only when the personal model is allowed.
 */
import { chatModelPolicy } from '@opencrane/models-providers-policy';
import { modelForTask } from '@opencrane/models-routing';
import { personalBudgetStatus } from '@opencrane/models-providers-turns';
import { availableChatGptPlan } from '@opencrane/models-chatgpt-client';
import type { ModelUse, PersonalModelOptions, Setup } from './personal-chat.types.ts';

/** A grant for the organisation's model cannot authorise a different personal model. */
async function modelIssue(use: ModelUse, memberId: string, assistantId: string, model: string) {
  const member = use('person', memberId, 'model', model);
  const assistant = use('assistant', assistantId, 'model', model);
  const [memberGrant, assistantGrant] = await Promise.all([member, assistant]);
  if (memberGrant.status !== 'ok' || assistantGrant.status !== 'ok') return 'unavailable' as const;
  if (!memberGrant.allowed || !assistantGrant.allowed) return 'model_access' as const;
  return undefined;
}

/** Check model readiness during welcome without looking up the member's plan. */
export async function chatModel(options: PersonalModelOptions, assistantId: string, deadline: number) {
  const { enabled, model } = await chatModelPolicy(options.store, options.silo, assistantId, deadline);
  if (options.managedOnly && !enabled) return undefined;
  return model;
}

/** Keep a working company option when only the personal model is unavailable. */
export async function modelAccess(use: ModelUse, memberId: string, assistantId: string, model: string) {
  const issue = await modelIssue(use, memberId, assistantId, model);
  if (issue) return { issue };
  const personal = modelForTask('chat_turn');
  const planAllowed = model === personal || !await modelIssue(use, memberId, assistantId, personal);
  return { planAllowed, organisationModel: model };
}

/** Only a completed test makes a linked account a payer. An administrative stop blocks both. */
export async function payerChoices(options: PersonalModelOptions, memberId: string, assistantId: string,
  access: { planAllowed: boolean; organisationModel: string }, deadline: number): Promise<Setup> {
  const { store, silo } = options;
  const status = await personalBudgetStatus(store, silo, assistantId, deadline);
  if (status === 'stopped') return { personalChatIssue: 'spending' };
  const organisationLimitReached = status === 'limit_reached';
  const service = access.planAllowed ? options.planVerification : undefined;
  const plan = await availableChatGptPlan(service, { silo, memberId });
  if (plan) {
    const { tested, ...account } = plan;
    const offer = { ...account, organisationLimitReached, organisationModel: access.organisationModel };
    return tested ? { chatGptPlan: offer } : { chatGptTrial: offer };
  }
  if (organisationLimitReached) return { personalChatIssue: 'spending' };
  return {};
}
