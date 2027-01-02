/**
 * @file Issue and check the passes a Computer needs to make calls during a turn.
 *
 * A pass counts only while its Computer is ready and has not been replaced. A takeover also stops
 * it.
 */
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { providerTurnBindingSchema } from '@opencrane/events-models-providers/turn-binding';
import type { IncomingHttpHeaders } from 'node:http';
import { readStreamSummary, WrongSiloError } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { computerSummary } from './computer-summary.ts';
import type { ComputerSummary } from './models/computer-summary.model.ts';
import { z } from 'zod';
import {
  computerTokenAudience, turnTokenAudience, type tokenIssuer, type tokenVerifier,
  type PersonalTurnSelection, TokenType,
} from '@opencrane/auth-tokens';

type Verifier = ReturnType<typeof tokenVerifier> & Partial<Pick<Awaited<ReturnType<typeof tokenIssuer>>, 'turn'>>;
const recordedChoiceFields = providerTurnBindingSchema.extend({
  model: z.string().min(1), task: z.literal('chat_turn'),
});
const recordedChoiceSchema = recordedChoiceFields.strip();
const recordedPlan = z.object({ chatGptPlanRef: messagePostedDataSchema.shape.chatGptPlanRef.unwrap() });
const state = z.object({ assistantId: z.string(), computerId: z.string(), generation: z.int().positive() });
const grant = state.extend({ generation: z.int().positive().optional(), tokenId: z.string().min(1) });

/** Current event-backed computer grant; shared by lifecycle issuance and model admission. */
export function computerCredentials(store: Pick<EventStore, 'readStream' | 'clock'>, tokens: Verifier, silo: string)
{
  /** Find the current Computer grant. Throw while the Computer is not ready or under takeover. */
  async function active(assistantId: string, deadline = Infinity) {
    /** Copy out only the records that decide whether the Computer is current. */
    function take(summary: ComputerSummary) {
      return { control: summary.control, lifecycle: summary.lifecycle,
        claim: summary.claim, grant: summary.grant };
    }
    let facts: ReturnType<typeof take>;
    try {
      facts = await readStreamSummary(store, silo, `computer-${assistantId}`,
        computerSummary, deadline, take);
    } catch (error) {
      if (error instanceof WrongSiloError) {
        throw new Error('Computer silo mismatch', { cause: error });
      }
      throw error;
    }
    if (facts.control) throw new Error('Computer control is pending');
    const latest = facts.lifecycle;
    if (latest?.event.type !== 'computer.ready') throw new Error('Computer is not ready');
    const claim = state.parse(facts.claim?.event.data);
    const recorded = grant.parse(facts.grant?.event.data);
    // Older resume grants inherit their claim's generation; Ready must still state it explicitly.
    const current = { ...recorded, generation: recorded.generation ?? claim.generation };
    const ready = state.parse(latest.event.data);
    for (const value of [claim, current, ready]) {
      if (value.assistantId !== assistantId || value.computerId !== claim.computerId || value.generation !== claim.generation) {
        throw new Error('Computer generation mismatch');
      }
    }
    return { ...current, sequence: latest.sequence };
  }
  /** Require both passes to name the same current Computer, assistant and thread. */
  function checkBinding(computer: Awaited<ReturnType<Verifier['verify']>>,
    turn: Awaited<ReturnType<Verifier['verify']>>, current: Awaited<ReturnType<typeof active>>,
    sessionId: IncomingHttpHeaders['session-id'])
  {
    if (computer['typ'] !== TokenType.Computer || turn['typ'] !== TokenType.Turn ||
        computer['silo'] !== silo || turn['silo'] !== silo ||
        computer.jti !== current.tokenId || computer['computer'] !== current.computerId ||
        computer['generation'] !== current.generation ||
        turn['computerTokenId'] !== current.tokenId ||
        turn['assistant'] !== computer['assistant'] ||
        z.string().min(1).parse(turn['thread']) !== sessionId) {
      throw new Error('Credential binding mismatch');
    }
  }
  return {
    /** Sign the same route on first issue and renewal without exposing the plan reference. */
    async turn(input: {
      assistantId: string; conversationId: string; turnId: string; requesterId: string;
      threadId: string; task: string; model: string;
      sharingClass?: 'shared_only' | undefined;
      providerId?: string | undefined; bindingSequence?: number | undefined;
      personalSelections?: PersonalTurnSelection[] | undefined;
    }) {
      if (input.task === 'native_descendant') throw new Error('Native delegation is disabled');
      const computer = await active(input.assistantId);
      if (!tokens.turn) throw new Error('Turn issuer unavailable');
      const useChatGptPlan = await checkRecordedProviderChoice(store, silo, input);
      const turn = { ...input, silo, computerTokenId: computer.tokenId, useChatGptPlan };
      return tokens.turn(turn);
    },
    /** Verify the Computer and turn passes on a request against the current Computer. */
    async check(
      headers: IncomingHttpHeaders, activeTurnId?: string, deadline = Infinity,
    ) {
      const bearer = headers.authorization, turnValue = headers['x-turn-token'];
      if (!bearer?.startsWith('Bearer ') || typeof turnValue !== 'string') throw new Error('Missing credentials');
      const computer = await tokens.verify(bearer.slice(7), computerTokenAudience);
      const turn = await tokens.verify(turnValue, turnTokenAudience, activeTurnId);
      if (typeof computer['assistant'] !== 'string') throw new Error('Missing assistant');
      const current = await active(computer['assistant'], deadline);
      checkBinding(computer, turn, current, headers['session-id']);
      return { computer, turn, sequence: current.sequence };
    },
  };
}

/** Return a personal route hint only for a saved plan choice without a company binding. */
async function checkRecordedProviderChoice(
  store: Pick<EventStore, 'readStream' | 'clock'>, silo: string, input: {
    assistantId: string; turnId: string; model: string; task: string;
    providerId?: string | undefined; bindingSequence?: number | undefined;
  },
): Promise<true | undefined> {
  /** Use the first saved start even when the computer requests a fresh pass. */
  function take(summary: ComputerSummary) {
    return summary.turns.get(input.turnId)?.firstStart?.event.data;
  }
  const recorded = await readStreamSummary(store, silo, `computer-${input.assistantId}`,
    computerSummary, Infinity, take);
  const choice = recordedChoiceSchema.safeParse(recorded);
  if (input.providerId === undefined && input.bindingSequence === undefined &&
    !choice.success) {
    return recordedPlan.safeParse(recorded).success ? true : undefined;
  }
  const claimedChoice = {
    providerId: input.providerId, bindingSequence: input.bindingSequence,
  };
  const claimed = providerTurnBindingSchema.parse(claimedChoice);
  const saved = recordedChoiceSchema.parse(recorded);
  if (saved.providerId !== claimed.providerId ||
    saved.bindingSequence !== claimed.bindingSequence ||
    saved.model !== input.model || saved.task !== input.task) {
    throw new Error('Recorded turn provider choice mismatch');
  }
  return undefined;
}
