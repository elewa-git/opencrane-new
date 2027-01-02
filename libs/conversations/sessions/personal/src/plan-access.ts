/**
 * @file Check model access again when a member chooses to pay with their own plan.
 *
 * The chat route calls this before it confirms the plan offered during setup.
 */
import { memberAuthorisation } from '@opencrane/authz/members';
import { chatModel, modelAccess } from './personal-chat.ts';
import type { PersonalPlanAccess } from './personal-chat.types.ts';

/** Check the saved assistant's current model access before confirming the member's choice. */
export async function canChoosePersonalPlan(options: PersonalPlanAccess, memberId: string, assistantId: string) {
  const model = await chatModel(options, assistantId, performance.now() + 10_000);
  if (!model) return false;
  const auth = memberAuthorisation(options.binding);
  const access = await modelAccess(auth.use.bind(auth), memberId, assistantId, model);
  return access.planAllowed === true;
}
