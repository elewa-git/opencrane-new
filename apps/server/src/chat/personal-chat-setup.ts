import type { FastifyBaseLogger } from 'fastify';
import { memberAuthorisation } from '@opencrane/authz';
import { modelForTask, personalBudgetBlocked, providerModelAvailable,
  providerTurnAdmission } from '@opencrane/models';
import type { ChatContext } from '@opencrane/protocol';
import { surveyHistory } from '../onboarding/history.ts';
import { admissionChoice } from '../onboarding/welcome.ts';
import type { ChatOptions } from './access.ts';

type SetupOptions = Pick<ChatOptions, 'store' | 'silo' | 'managedOnly' | 'readOnly'>;
type ModelUse = ReturnType<typeof memberAuthorisation>['use'];

/** Return a usable chat model under the current provider policy, including managed-only mode. */
async function chatModel(options: SetupOptions, assistantId: string, deadline: number) {
  const { store, silo } = options;
  const admission = await providerTurnAdmission(store, silo, assistantId, deadline);
  if (admission.draining) return undefined;
  if (!admission.enabled) return options.managedOnly ? undefined : modelForTask('chat_turn');
  const choice = admission.choice;
  if (choice?.state !== 'active') return undefined;
  if (!await providerModelAvailable(store, silo, choice, deadline)) return undefined;
  return choice.model;
}

/**
 * Check whether both the assigned assistant and its member can use the selected chat model.
 * Keep a failed permission read distinct from a denied grant.
 */
async function chatModelAccessIssue(use: ModelUse, memberId: string, assistantId: string,
  model: string): Promise<'unavailable' | 'model_access' | undefined> {
  const member = use('person', memberId, 'model', model);
  const assistant = use('assistant', assistantId, 'model', model);
  const [memberGrant, assistantGrant] = await Promise.all([member, assistant]);
  if (memberGrant.status !== 'ok' || assistantGrant.status !== 'ok') return 'unavailable';
  if (!memberGrant.allowed || !assistantGrant.allowed) return 'model_access';
  return undefined;
}

/**
 * Find the first obstacle to a personal reply without starting or authorising a turn.
 * Return only the cause. Keep the model, payer and other members’ usage private.
 */
export async function personalChatIssue(options: SetupOptions, context: ChatContext,
  use: ModelUse): Promise<ChatContext['personalChatIssue']> {
  if (options.readOnly) return 'read_only';
  const { store, silo } = options;
  const { memberId, assistantId } = context;
  const deadline = performance.now() + 10_000;
  if (!assistantId && await admissionChoice(options, memberId, deadline) === 'none') {
    return 'unassigned';
  }
  // Let an assigned member see the model setup step during welcome.
  const model = assistantId ? await chatModel(options, assistantId, deadline) : undefined;
  if (assistantId && !model) return 'provider';
  const history = await surveyHistory(options, memberId);
  if (!history.welcome?.completion) return 'welcome';
  if (!assistantId || !model) return undefined;
  const modelIssue = await chatModelAccessIssue(use, memberId, assistantId, model);
  if (modelIssue) return modelIssue;
  if (await personalBudgetBlocked(store, silo, assistantId, deadline)) return 'spending';
  return undefined;
}

/** Keep other chats usable when the personal readiness check cannot complete. */
export async function withPersonalSetup(options: ChatOptions, context: ChatContext,
  logger: FastifyBaseLogger): Promise<ChatContext> {
  try {
    const auth = memberAuthorisation(options.binding);
    const issue = await personalChatIssue(options, context, auth.use.bind(auth));
    if (!issue) return context;
    return { ...context, personalChatIssue: issue };
  } catch (err) {
    // A failed setup read must leave saved conversations and colleague chats usable.
    logger.warn({ err }, 'Could not check personal chat setup');
    return { ...context, personalChatIssue: 'unavailable' };
  }
}
