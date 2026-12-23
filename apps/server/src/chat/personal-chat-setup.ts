import type { FastifyBaseLogger } from 'fastify';
import { memberAuthorisation } from '@opencrane/authz';
import { chatModelPolicy, modelForTask, personalBudgetStatus } from '@opencrane/models';
import type { ChatContext } from '@opencrane/protocol';
import { surveyHistory } from '../onboarding/history.ts';
import { admissionChoice } from '../onboarding/welcome.ts';
import { availableChatGptPlan } from '../providers/personal-plan.ts';
import type { ChatOptions } from './options.ts';

type SetupOptions = Pick<ChatOptions, 'store' | 'silo' | 'managedOnly' | 'readOnly' | 'planVerification'>;
type Setup = Pick<ChatContext, 'personalChatIssue' | 'chatGptPlan' | 'chatGptTrial'>;
type ModelUse = ReturnType<typeof memberAuthorisation>['use'];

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
async function chatModel(options: SetupOptions, assistantId: string, deadline: number) {
  const { enabled, model } = await chatModelPolicy(options.store, options.silo, assistantId, deadline);
  if (options.managedOnly && !enabled) return undefined;
  return model;
}

/** Keep a working company option when only the personal model is unavailable. */
async function modelAccess(use: ModelUse, memberId: string, assistantId: string, model: string) {
  const issue = await modelIssue(use, memberId, assistantId, model);
  if (issue) return { issue };
  const personal = modelForTask('chat_turn');
  const planAllowed = model === personal || !await modelIssue(use, memberId, assistantId, personal);
  return { planAllowed, organisationModel: model };
}

/** Check the saved assistant's current model access before confirming the member's choice. */
export async function canChoosePersonalPlan(options: ChatOptions, memberId: string, assistantId: string) {
  const model = await chatModel(options, assistantId, performance.now() + 10_000);
  if (!model) return false;
  const auth = memberAuthorisation(options.binding);
  const access = await modelAccess(auth.use.bind(auth), memberId, assistantId, model);
  return access.planAllowed === true;
}

/** Only a completed test makes a linked account a payer. An administrative stop blocks both. */
async function payerChoices(options: SetupOptions, memberId: string, assistantId: string,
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

/** Check welcome and both model grants before looking up a private payment option. */
export async function personalChatSetup(options: SetupOptions, context: ChatContext,
  use: ModelUse): Promise<Setup> {
  if (options.readOnly) return { personalChatIssue: 'read_only' };
  const { memberId, assistantId } = context;
  const deadline = performance.now() + 10_000;
  if (!assistantId && await admissionChoice(options, memberId, deadline) === 'none') {
    return { personalChatIssue: 'unassigned' };
  }
  const model = assistantId ? await chatModel(options, assistantId, deadline) : undefined;
  if (assistantId && !model) return { personalChatIssue: 'provider' };
  const history = await surveyHistory(options, memberId);
  if (!history.welcome?.completion) return { personalChatIssue: 'welcome' };
  if (!assistantId || !model) return {};
  const access = await modelAccess(use, memberId, assistantId, model);
  if (access.issue) return { personalChatIssue: access.issue };
  return payerChoices(options, memberId, assistantId, access, deadline);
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
