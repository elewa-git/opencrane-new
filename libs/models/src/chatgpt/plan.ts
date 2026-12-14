import { chatIdSchema } from '@opencrane/events';
import { sha256HexOfJson } from '@opencrane/events/digest';
import { z } from 'zod';
import { modelForTask } from '../routing.ts';
import { chatGptPlan } from '../state.ts';

// The signed command supplies the message details. Its pass identifies the member and silo.
const confirm = z.strictObject({
  action: z.literal('confirm'),
  conversationId: chatIdSchema,
  turnId: chatIdSchema,
  model: z.literal(modelForTask('chat_turn')),
});
const availability = z.strictObject({ action: z.literal('availability'), model: confirm.shape.model });
export const chatGptPlanCommandSchema = z.discriminatedUnion('action', [confirm, availability]);
export type ChatGptPlanCommand = z.infer<typeof chatGptPlanCommandSchema>;

/** Bind the member's explicit choice to one model request in one private conversation. */
export interface ChatGptPlanConfirmation extends Omit<z.infer<typeof confirm>, 'action'> {
  confirmed: boolean;
  silo: string;
  memberId: string;
}

/** Keep the consent id inside models. A new sign-in invalidates earlier queued choices. */
export function planReference(owner: string, consentId: string,
  turn: Pick<ChatGptPlanConfirmation, 'conversationId' | 'turnId' | 'model'>) {
  return sha256HexOfJson([chatGptPlan, owner, consentId, turn.conversationId, turn.turnId, turn.model]);
}
