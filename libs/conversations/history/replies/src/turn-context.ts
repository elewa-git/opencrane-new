/**
 * @file Choose the earlier messages an assistant receives when its turn starts.
 *
 * Shared work gets only messages the whole chat can see. Private work gets the requester's own
 * history.
 */
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { z } from 'zod';
import { privateContext } from '@opencrane/conversations-context/private';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';
import { sharedContext } from '@opencrane/conversations-context/shared';
import type {
  TurnHistoryBinding,
  TurnHistoryOptions,
  TurnStartReport,
} from '@opencrane/conversations-admission/types';
import { agentSessionData } from '@opencrane/conversations-turns/agent-session';
import { chatHistory } from '@opencrane/conversations-writes';
import type { ChatRows } from '@opencrane/conversations-bridge/input/types';
import { TurnAdmissionRejected } from '@opencrane/conversations-admission-authority';
import { readChatFacts } from '@opencrane/conversations-history-summary';


/** Check for a close before loading history and again before issuing credentials. */
async function requireOpenConversation(options: TurnHistoryOptions,
  report: TurnStartReport) {
  const facts = await readChatFacts(options.store, options.silo,
    report.conversationId, report.turnId);
  if (facts.conversationClosed) {
    throw new TurnAdmissionRejected('Conversation is closed');
  }
  return facts;
}

/**
 * Report that the permitted history could not be prepared. The bridge then ends the turn as failed.
 */
class TurnContextUnavailable extends Error {}

/** Choose the history allowed by the saved session, even when retrying a start. */
async function turnContextFor(options: TurnHistoryOptions,
  report: TurnStartReport, binding: TurnHistoryBinding) {
  /** Use the original message when the turn has a separate identifier. */
  function isMessage(row: ChatRows[number]) {
    const messageId = binding.messageId ?? report.turnId;
    return row.event.type === 'message.posted' && row.event.id === messageId;
  }
  try {
    const facts = await requireOpenConversation(options, report);
    // Check the saved creation before choosing either reader, including on retries.
    const event = await creationEvent(options.store, options.silo,
      `conversation-${report.conversationId}`, 'conversation.created');
    const created = agentSessionData(event.data);
    const sessionInput = { conversation: created, requestedMode: binding.executionMode,
      memoryEnabled: binding.executionMode === 'restricted' };
    const configuration = sessionConfiguration(sessionInput);
    const shared = configuration.context === 'shared_exchanges';
    if (shared !== (binding.sharingClass === 'shared_only')
      || (shared && binding.executionMode !== 'restricted')) {
      throw new TurnContextUnavailable('Turn context mismatch');
    }
    if (configuration.process !== 'fresh_isolated' && configuration.memory !== 'personal') {
      return undefined;
    }
    // Read history after admission, outside the two-second access check.
    const rows = await chatHistory(options.store, options.silo, report.conversationId);
    const message = rows.find(isMessage);
    if (!message) {
      throw new Error('Requested message unavailable');
    }
    const text = shared || binding.rootId === undefined
      ? conversationUtteranceSchema.parse(message.event.data) : '';
    const history = shared ? sharedContext(rows, message)
      : privateContext(rows, message, binding.requesterId);
    const renewal = canRenewTurnStart(rows, report, facts.memoryContext?.initialLoaded === true);
    return { text, history, renewal };
  } catch (error) {
    if (error instanceof TurnContextUnavailable || error instanceof TurnAdmissionRejected) {
      throw error;
    }
    const reason = binding.sharingClass === 'shared_only'
      ? 'Shared context unavailable' : 'Private context unavailable';
    const errorOptions = { cause: error };
    throw new TurnContextUnavailable(reason, errorOptions);
  }
}

/** Keep a repeated start from delivering private input twice. */
function canRenewTurnStart(rows: ChatRows, report: TurnStartReport, initialLoaded: boolean) {
  if (report.sequence === undefined) {
    return false;
  }
  /** Match the first saved start of this turn. */
  function isStart(row: ChatRows[number]) {
    if (row.event.type !== 'agent.turn_started') {
      return false;
    }
    const startFields = { turnId: z.string() };
    const startSchema = z.object(startFields);
    const start = startSchema.parse(row.event.data);
    return start.turnId === report.turnId;
  }
  const first = rows.find(isStart);
  if (!first) {
    return false;
  }
  // Older starts without report numbers predate the bridge report journal.
  if (!first.event.report) {
    return true;
  }
  // Require saved initial loading before a numbered start can renew. Saving a start
  // alone does not prove that preparation succeeded. The runner resends the same number.
  return initialLoaded && first.event.report.sequence <= report.sequence;
}

export { requireOpenConversation, turnContextFor, TurnContextUnavailable };
