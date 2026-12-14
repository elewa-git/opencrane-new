import { sha256HexOfJson } from '@opencrane/events/digest';
import { chatGptPlan } from '../state.ts';

/** Bind the member's explicit choice to one model request in one private conversation. */
export interface ChatGptPlanConfirmation {
  confirmed: boolean;
  silo: string;
  memberId: string;
  conversationId: string;
  turnId: string;
  model: string;
}

/** Keep the consent id inside models. A new sign-in invalidates earlier queued choices. */
export function planReference(owner: string, consentId: string,
  turn: Pick<ChatGptPlanConfirmation, 'conversationId' | 'turnId' | 'model'>) {
  return sha256HexOfJson([chatGptPlan, owner, consentId, turn.conversationId, turn.turnId, turn.model]);
}
