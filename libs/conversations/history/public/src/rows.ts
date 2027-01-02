/**
 * @file Prepare one page of messages that a member may see.
 *
 * The server's history route must check access again after loading the page and before sending it.
 */
import { z } from 'zod';
import {
  readConversation, readConversationWindow,
} from '@opencrane/projections-conversations-feed/reading';
import { legacyParticipation } from '@opencrane/conversations-participation/legacy';
import { participation } from '@opencrane/conversations-participation';
import { chatDisplayData } from './display.ts';
import { requirePublicHistory } from './public-history.ts';
import type { HistoryOptions } from './rows.types.ts';

type History = Awaited<ReturnType<typeof readConversation>>;
/** Choose one way to page through messages so the starting position is unambiguous. */
function validHistoryPaging(value: {
  since?: number | undefined;
  tail?: number | undefined;
  before?: number | undefined;
  limit?: number | undefined;
}): boolean {
  if (value.tail !== undefined) {
    return value.before === undefined && value.since === undefined
      && value.limit === undefined;
  }
  if (value.before !== undefined) return value.since === undefined;
  return value.limit === undefined;
}
/**
 * Check the paging choices in a history request. A page starts from the newest messages, before a
 * position or after one, never a mixture.
 */
export const historyQuery = z.object({
  since: z.coerce.number().int().nonnegative().optional(),
  tail: z.coerce.number().int().min(1).max(100).optional(),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
}).refine(validHistoryPaging);
type HistoryPaging = z.infer<typeof historyQuery>;

/** Prepare the permitted rows only after Server has checked access. */
export async function displayHistory(options: HistoryOptions, conversationId: string,
  mode: 'agent_session' | 'direct' | 'group', result: History) {
  const computer = await conversationComputerState(options, conversationId, mode);
  const dispatcherReady = mode === 'agent_session'
    ? await options.dispatcherReady?.() ?? true : true;
  /** Return only fields that may be shown for this event. */
  function displayRow(row: (typeof result.rows)[number]) {
    const data = chatDisplayData(row.type, row.data);
    return { ...row, data };
  }
  const rows = result.rows.map(displayRow);
  return { ...result, ...computer, dispatcherReady, rows };
}

/** Read computer status with the creation record even when paging past the first message. */
async function conversationComputerState(options: HistoryOptions, conversationId: string,
  mode: 'agent_session' | 'direct' | 'group') {
  const computer = await requirePublicHistory(options, conversationId);
  // Use the mode from the event log; the read table may still be catching up.
  if (mode !== 'agent_session') {
    return { computerState: 'not_applicable' as const, computerRecovered: false,
      computerLostAt: undefined };
  }
  return { computerState: computer?.chat_state ?? 'starting',
    computerRecovered: computer?.recovered ?? false, computerLostAt: computer?.lost_at ?? undefined };
}

/** Limit the page to the current join. Server must still check access before returning it. */
export async function loadHistory(options: HistoryOptions, conversationId: string,
  memberId: string, paging: HistoryPaging) {
  const deadline = performance.now() + 10_000;
  // Load only the join facts here. They bound history but do not grant access.
  const legacy = await legacyParticipation(options.store, options.db, options.silo,
    conversationId, deadline);
  const facts = await participation(options.store, options.silo, conversationId,
    memberId, legacy, deadline);
  let result: History;
  if (paging.tail || paging.before) {
    const window = await readConversationWindow(options.db, options.silo, conversationId,
      paging.tail ?? paging.limit ?? 50, paging.before, facts.historyPosition);
    result = window;
  } else {
    const visibleSince = Math.max(paging.since ?? 0, facts.historyPosition - 1);
    result = await readConversation(options.db, options.silo, conversationId, visibleSince);
  }
  if (performance.now() >= deadline) throw new Error('Conversation history unavailable');
  return { result, joinEventId: facts.joinEventId, mode: facts.created.mode };
}
