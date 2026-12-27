/** @file Explain a spending stop after rechecking membership against the saved chat. */
import { ComputerTurnEventType } from '@opencrane/events-computers/delegation';
import { computerLost } from '@opencrane/events-computers/lifecycle';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { PrincipalKind } from '@opencrane/events-envelope';
import { BudgetStopExecution, BudgetStopRemedy, BudgetStopState }
  from '@opencrane/protocol-models-spending/values';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { agentTurnStopRequestedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { queuedPayer } from '@opencrane/models/budget-stop-handler';
import { turnBudgetStopDetails } from '@opencrane/budgets-stops/turn';
import { history } from '@opencrane/event-store/event-history';
import { budgetStopStatusSchema } from '@opencrane/protocol-models-budgets';
import type { BudgetStopStatus } from '@opencrane/protocol-models-budgets/types';
import { z } from 'zod';
import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';
import { MemberAccessStatus, MemberRefusal } from '@opencrane/people/member-refusal';
import { requireMember } from '../../members/guard.ts';
import { sessionFor } from '@opencrane/auth-sessions/request';
import type { ChatOptions } from '../options.ts';

const historyTimeoutMs = 10_000;
const unavailableTurn = 'Turn unavailable';
const optionalId = z.string();
const parameters = z.object({ conversationId: idSchema });
const query = z.strictObject({ turnId: idSchema });
const fields = z.object({ turnId: optionalId.optional(), authorKind: optionalId.optional(),
  authorId: optionalId.optional() });

/** Read only the fields used to match a saved turn, keeping unrelated data private. */
function data(row: StoredEvent)
{
  return fields.parse(row.event.data);
}

/** Hide failed history reads from callers who no longer have access to the turn. */
function sendFailure(reply: FastifyReply, code: number, status: MemberRefusal['status'])
{
  reply.code(code);
  return reply.send({ status });
}

/** Register the status route for the current member. */
export function registerBudgetStopRoutes(app: FastifyInstance, config: AuthConfig,
  options?: ChatOptions)
{
  app.get('/api/conversations/:conversationId/budget-stops', handler);
  /** Load the evidence before checking current access and filter it for the reader. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
      return sendFailure(reply, 401, MemberAccessStatus.Refused);
    if (!isOrganisationSession(config, session) ||
        (options && options.silo !== options.binding.silo)) {
      return sendFailure(reply, 403, MemberAccessStatus.Refused);
    }
    if (!options)
      return sendFailure(reply, 503, MemberAccessStatus.Unavailable);
    try {
      const { conversationId } = parameters.parse(request.params);
      const { turnId } = query.parse(request.query);
      let loaded: Awaited<ReturnType<typeof load>>;
      let loadingError: Error | undefined;
      try {
        loaded = await load(options, conversationId, turnId);
      } catch (error) {
        const source = error === undefined ? undefined : { cause: error };
        loadingError = new Error(unavailableTurn, source);
      }
      const checks = { write: false, conversationId };
      // Check access even after failed reads so outsiders cannot discover saved turns.
      // Keep this check after loading so a removal during loading takes effect.
      const { memberId, access } = await requireMember(request, reply, config, options, checks);
      if (loadingError) {
        throw loadingError;
      }
      if (!loaded || loaded.message.sequence < access.historyPosition) {
        return sendFailure(reply, 403, MemberAccessStatus.Refused);
      }
      const result = status(loaded, turnId, memberId, access.historyPosition);
      return reply.send(budgetStopStatusSchema.parse(result));
    } catch (error) {
      if (error instanceof MemberRefusal) {
        return sendFailure(reply, error.statusCode, error.status);
      }
      return sendFailure(reply, 503, MemberAccessStatus.Unavailable);
    }
  }
}

/** Reconstruct the original payer and spending evidence at the saved turn. */
async function load(options: ChatOptions, conversationId: string, turnId: string)
{
  const deadline = performance.now() + historyTimeoutMs;
  const rows = await history(options.store, `conversation-${conversationId}`, options.silo, deadline);
  /** Locate the record that fixes the conversation mode. */
  function isCreation(row: StoredEvent)
  {
    return row.event.type === ConversationEventType.Created;
  }
  /** Match a human request rather than a message sent by the Computer. */
  function isMessage(row: StoredEvent)
  {
    return row.event.id === turnId && row.event.type === ConversationEventType.MessagePosted &&
      data(row).authorKind === PrincipalKind.Human;
  }
  const creation = rows.find(isCreation);
  const message = rows.find(isMessage);
  if (!creation || !message)
    return undefined;
  const session = conversationCreatedDataSchema.parse(creation.event.data);
  if (session.mode !== ConversationMode.Assistant)
    return undefined;
  const computer = await history(options.store, `computer-${session.assistantId}`,
    options.silo, deadline);
  const start = started(computer, turnId);
  let payingGroupId: string | undefined;
  if (start) {
    const saved = computerTurnStartedDataSchema.parse(start.event.data);
    if (saved.conversationId !== conversationId)
      throw new Error(unavailableTurn);
    payingGroupId = saved.payingGroupId;
  } else {
    payingGroupId = await queuedPayer(options.store, options.silo, session,
      message.sequence, deadline);
  }
  const recorded = stopRecord(rows, turnId);
  const work = { conversationId, turnId, assistantId: session.assistantId, payingGroupId };
  const query = { work, admittedAt: message.sequence, recordedStopId: recorded?.stopId };
  const budget = await turnBudgetStopDetails(options.store, options.silo, query, deadline);
  if (performance.now() >= deadline)
    throw new Error('History unavailable');
  return { rows, computer, message, recorded, budget };
}
/** Find the first Computer start bound to this request. */
function started(rows: StoredEvent[], turnId: string)
{
  /** Ignore starts that belong to another turn. */
  function matches(row: StoredEvent)
  {
    return row.event.type === ComputerTurnEventType.Started && data(row).turnId === turnId;
  }
  return rows.find(matches);
}
/** Find the explicit stop reason when the assistant has recorded one. */
function stopRecord(rows: StoredEvent[], turnId: string)
{
  for (const row of rows) {
    if (row.event.type !== ConversationEventType.TurnStopRequested)
      continue;
    const saved = agentTurnStopRequestedDataSchema.parse(row.event.data);
    if (saved.turnId === turnId && 'reason' in saved)
      return { ...saved, position: row.sequence };
  }
  return undefined;
}
/** Use the first terminal event or loss after admission to order the stop. */
function ended(rows: StoredEvent[], computer: StoredEvent[], turnId: string)
{
  const start = started(computer, turnId);
  const terminalTypes: string[] = [
    ComputerReportType.TurnCompleted, ComputerReportType.TurnFailed, ComputerTurnEventType.Closed,
  ];
  /** Ignore a Computer loss that predates this turn. */
  function isEnd(row: StoredEvent)
  {
    if (row.event.type === computerLost)
      return !!start && row.sequence > start.sequence;
    return terminalTypes.includes(row.event.type) && data(row).turnId === turnId;
  }
  const candidates = [...rows, ...computer];
  const ends = candidates.filter(isEnd);
  /** Compare terminal evidence by saved position. */
  function earlier(first: StoredEvent, second: StoredEvent)
  {
    return first.sequence - second.sequence;
  }
  ends.sort(earlier);
  return ends[0]?.sequence;
}
/** Keep spending amounts private to the requester. */
function status(loaded: NonNullable<Awaited<ReturnType<typeof load>>>, turnId: string,
  memberId: string, historyPosition: number): BudgetStopStatus
{
  const { rows, computer, message, recorded, budget } = loaded;
  const stop = budget.stop;
  const close = ended(rows, computer, turnId);
  if (!recorded && (!stop || (close !== undefined && close < stop.position))) {
    return { status: BudgetStopState.NotStopped };
  }
  if (!stop || (!recorded && close === undefined))
    throw new Error('Stop unavailable');
  /** Show the remedy but withhold the ceiling from other readers. */
  function reason(saved: NonNullable<typeof stop>['reasons'][number])
  {
    const remedy = saved.ceilingCents === 0
      ? BudgetStopRemedy.AskAdmin : BudgetStopRemedy.AskAdminOrWait;
    const safe = { scope: saved.scope, period: saved.kind, cause: saved.reason,
      resetAt: saved.resetAt, remedy } as const;
    if (data(message).authorId === memberId)
      return { ...safe, limitCents: saved.ceilingCents };
    return safe;
  }
  const reasons = stop.reasons.map(reason);
  const work = stoppedWork(rows, computer, stop.id, historyPosition);
  /** Keep the reference and outcome visible without leaking another member’s costs. */
  function visibleCall(call: typeof budget.calls[number])
  {
    if (data(message).authorId === memberId)
      return call;
    return { reference: call.reference, status: call.status };
  }
  const calls = budget.calls.map(visibleCall);
  return { status: BudgetStopState.Stopped, stopId: stop.id, reasons, work, calls,
    positions: { stop: stop.position, turn: recorded?.position ?? null,
      conversation: rows.at(-1)?.sequence ?? 0,
      computer: computer.at(-1)?.sequence ?? 0, budget: budget.position } };
}

/** Report only the turns visible to the member at the checked join. */
function stoppedWork(rows: StoredEvent[], computer: StoredEvent[], stopId: string,
  historyPosition: number)
{
  type Stopped = Extract<BudgetStopStatus, { status: typeof BudgetStopState.Stopped }>;
  const work: Stopped['work'] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.event.type !== ConversationEventType.TurnStopRequested)
      continue;
    const saved = agentTurnStopRequestedDataSchema.parse(row.event.data);
    if (!('stopId' in saved) || saved.stopId !== stopId || seen.has(saved.turnId))
      continue;
    /** Match an input or admission visible since the reader joined. */
    function visible(candidate: StoredEvent)
    {
      const human = candidate.event.id === saved.turnId;
      const admitted = candidate.event.type === ComputerReportType.TurnStarted &&
        data(candidate).turnId === saved.turnId;
      return (human || admitted) && candidate.sequence >= historyPosition;
    }
    if (!rows.some(visible))
      continue;
    seen.add(saved.turnId);
    let execution: typeof work[number]['execution'] = BudgetStopExecution.NotStarted;
    if (started(computer, saved.turnId))
      execution = BudgetStopExecution.Stopping;
    if (ended(rows, computer, saved.turnId) !== undefined)
      execution = BudgetStopExecution.Ended;
    work.push({ turnId: saved.turnId, execution });
  }
  return work;
}
