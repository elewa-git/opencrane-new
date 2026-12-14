import type { FastifyBaseLogger } from 'fastify';
import { memberAuthorisation } from '@opencrane/authz';
import { modelForTask, personalBudgetStatus, providerModelAvailable,
  providerTurnAdmission } from '@opencrane/models';
import type { ChatContext } from '@opencrane/protocol';
import { surveyHistory } from '../onboarding/history.ts';
import { admissionChoice } from '../onboarding/welcome.ts';
import { availableChatGptPlan } from '../providers/personal-plan.ts';
import type { ChatOptions } from './access.ts';

type SetupOptions = Pick<ChatOptions, 'store' | 'silo' | 'managedOnly' | 'readOnly' | 'planVerification'>;
type Setup = Pick<ChatContext, 'personalChatIssue' | 'chatGptPlan' | 'chatGptTrial'>;
type ModelUse = ReturnType<typeof memberAuthorisation>['use'];

/** Return a usable chat model under the current provider policy, including managed-only mode. */
async function chatModel(options: SetupOptions, assistantId: string, deadline: number) {
  const { store, silo } = options;
  const admission = await providerTurnAdmission(store, silo, assistantId, deadline);
  if (admission.draining) return undefined;
  if (!admission.enabled) {
    if (options.managedOnly) return undefined;
    return { model: modelForTask('chat_turn'), managed: false };
  }
  const choice = admission.choice;
  if (choice?.state !== 'active') return undefined;
  if (!await providerModelAvailable(store, silo, choice, deadline)) return undefined;
  return { model: choice.model, managed: true };
}

/** Only a completed test makes a linked account a payer. An administrative stop blocks both. */
async function payerChoices(options: SetupOptions, memberId: string, assistantId: string,
  managed: boolean, deadline: number): Promise<Setup> {
  const { store, silo } = options;
  const status = await personalBudgetStatus(store, silo, assistantId, deadline);
  if (status === 'stopped') return { personalChatIssue: 'spending' };
  const organisationLimitReached = status === 'limit_reached';
  if (!managed) {
    const plan = await availableChatGptPlan(options.planVerification, { silo, memberId });
    if (plan) {
      const { tested, ...account } = plan;
      const offer = { ...account, organisationLimitReached };
      return tested ? { chatGptPlan: offer } : { chatGptTrial: offer };
    }
  }
  if (organisationLimitReached) return { personalChatIssue: 'spending' };
  return {};
}

/** Check welcome and both model grants before looking up a private payment option. */
export async function personalChatSetup(options: SetupOptions, context: ChatContext,
  use: ModelUse): Promise<Setup> {
  if (options.readOnly) return { personalChatIssue: 'read_only' };
  const { memberId, assistantId } = context;
  const deadline = performance.now() + 10_000;
  if (!assistantId && await admissionChoice(options, memberId, deadline) === 'none') {
    return { personalChatIssue: 'unassigned' };
  }
  const history = await surveyHistory(options, memberId);
  if (!history.welcome?.completion) return { personalChatIssue: 'welcome' };
  if (!assistantId) return {};
  const choice = await chatModel(options, assistantId, deadline);
  if (!choice) return { personalChatIssue: 'provider' };
  const { model } = choice;
  const member = use('person', memberId, 'model', model);
  const assistant = use('assistant', assistantId, 'model', model);
  const [memberGrant, assistantGrant] = await Promise.all([member, assistant]);
  if (memberGrant.status !== 'ok' || assistantGrant.status !== 'ok') {
    return { personalChatIssue: 'unavailable' };
  }
  if (!memberGrant.allowed || !assistantGrant.allowed) return { personalChatIssue: 'model_access' };
  return payerChoices(options, memberId, assistantId, choice.managed, deadline);
}

/** Keep other chats usable when the personal readiness check cannot complete. */
export async function withPersonalSetup(options: ChatOptions, context: ChatContext,
  logger: FastifyBaseLogger): Promise<ChatContext> {
  try {
    const auth = memberAuthorisation(options.binding);
    const setup = await personalChatSetup(options, context, auth.use.bind(auth));
    return { ...context, ...setup };
  } catch (err) {
    // A failed setup read must leave saved conversations and colleague chats usable.
    logger.warn({ err }, 'Could not check personal chat setup');
    return { ...context, personalChatIssue: 'unavailable' };
  }
}
