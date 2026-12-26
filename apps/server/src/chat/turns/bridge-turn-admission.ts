/** @file Decide whether a Computer may start or finish the reported turn. */
import type { tokenIssuer } from '@opencrane/auth/tokens';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { routineStartRefusal } from '../../routines/delivery/routine-bridge.ts';
import { recordBudgetRefusal } from '@opencrane/conversations/budget-refusal';
import { ChildStage, childRequestStage, waitsForChildStart } from '@opencrane/conversations/children/hold';
import { requestChildStart } from '../child-start-client.ts';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import { BudgetAdmissionRejected, TurnAdmissionRejected } from '@opencrane/conversations/turn-authority';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';

type Tokens = Awaited<ReturnType<typeof tokenIssuer>>;
type Options = { store: EventStore; silo: string; gatewayCommandUrl?: string };
type Computer = { computerId: string; assistantId: string; generation?: number };
type Report = Omit<Parameters<typeof turnCommand>[2], 'status'> & { type: string };
type Context = Parameters<typeof turnCommand>[1];
type Stage = Awaited<ReturnType<typeof childRequestStage>>;

/** Hold the first turn of a side conversation until it is activated. */
export async function checkedReportStage(options: Options, report: Report): Promise<Stage> {
  if (report.type !== 'agent.turn_started') return ChildStage.Legacy;
  const facts = await readChatFacts(options.store, options.silo,
    report.conversationId, report.turnId);
  const stage = await childRequestStage(options, facts.created);
  if (waitsForChildStart(stage, Boolean(options.gatewayCommandUrl))) {
    throw new ReportRejected('Child request queued');
  }
  return stage;
}

/** Save the turn and explain a refusal without exposing its cause. */
export async function admitBridgeTurn(options: Options, computer: Computer,
  context: Context, report: Report, status: Parameters<typeof turnCommand>[2]['status'],
  replay: boolean, stage: Stage, tokens: Tokens | undefined,
  acknowledgement: { refused?: string; retryable?: boolean }) {
  if (status === 'started' && stage === ChildStage.Activated) {
    if (!tokens) {
      acknowledgement.retryable = true;
      return undefined;
    }
    const child = await requestChildStart(options, computer, report, tokens);
    if (child.status === 'admitted') return child.binding;
    if (child.status === 'retryable') acknowledgement.retryable = true;
    else acknowledgement.refused = 'Child start unavailable';
    return undefined;
  }
  try {
    return await turnCommand(options.store, context, { ...report, status, replay });
  } catch (error) {
    if (error instanceof BudgetAdmissionRejected) {
      const refused = { silo: options.silo, assistantId: computer.assistantId,
        conversationId: report.conversationId, turnId: report.turnId, stopId: error.stopId };
      await recordBudgetRefusal(options.store, refused);
    }
    if (error instanceof TurnAdmissionRejected) {
      acknowledgement.refused = error.message;
    } else {
      const refusal = routineStartRefusal(report);
      if (refusal === undefined)
        throw error;
      acknowledgement.refused = refusal;
    }
    return undefined;
  }
}
