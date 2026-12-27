/** @file Decide whether a Computer may start or finish the reported turn. */
import type { tokenIssuer } from '@opencrane/auth-tokens';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { recordBudgetRefusal } from '@opencrane/conversations-admission-refusals';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import {
  ChildStage, childRequestStage, waitsForChildStart,
} from '@opencrane/conversations-children-recovery/hold';
import {
  BudgetAdmissionRejected, TurnAdmissionRejected,
} from '@opencrane/conversations-admission-authority';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { TurnStatus } from '@opencrane/events-conversations-turns/fields';

import { routineStartRefusal } from '../../routines/delivery/routine-bridge.ts';
import { ChildStartStatus, requestChildStart } from '../children/child-start-client.ts';
import type { ReportAcknowledgement } from '../credentials/turn-credentials.types.ts';
import type {
  AdmissionOptions, AdmissionReport, ReportingComputer, TurnAttempt,
} from './bridge-turn-admission.types.ts';

type Tokens = Awaited<ReturnType<typeof tokenIssuer>>;
type AdmissionReply = Pick<ReportAcknowledgement, 'refused' | 'retryable'>;

/** Hold the first turn of a side conversation until it is activated. */
export async function checkedReportStage(options: AdmissionOptions, report: AdmissionReport)
{
  if (report.type !== ComputerReportType.TurnStarted)
    return ChildStage.Legacy;
  const facts = await readChatFacts(options.store, options.silo,
    report.conversationId, report.turnId);
  const stage = await childRequestStage(options, facts.created);
  if (waitsForChildStart(stage, Boolean(options.gatewayCommandUrl))) {
    throw new ReportRejected('Child request queued');
  }
  return stage;
}

/** Save the turn and explain a refusal without exposing its cause. */
export async function admitBridgeTurn(
  options: AdmissionOptions, computer: ReportingComputer, attempt: TurnAttempt,
  tokens: Tokens | undefined, acknowledgement: AdmissionReply,
)
{
  const { report, status, context, replay, stage } = attempt;
  if (status === TurnStatus.Started && stage === ChildStage.Activated)
  {
    if (!tokens)
    {
      acknowledgement.retryable = true;
      return undefined;
    }
    const child = await requestChildStart(options, computer, report, tokens);
    if (child.status === ChildStartStatus.Admitted)
      return child.binding;
    if (child.status === ChildStartStatus.Retryable)
      acknowledgement.retryable = true;
    else
      acknowledgement.refused = 'Child start unavailable';
    return undefined;
  }
  try
  {
    const command = { ...report, status, replay };
    return await turnCommand(options.store, context, command);
  }
  catch (error)
  {
    if (error instanceof BudgetAdmissionRejected)
    {
      const refused = {
        silo: options.silo, assistantId: computer.assistantId,
        conversationId: report.conversationId, turnId: report.turnId, stopId: error.stopId,
      };
      await recordBudgetRefusal(options.store, refused);
    }
    if (error instanceof TurnAdmissionRejected)
      acknowledgement.refused = error.message;
    else
    {
      const refusal = routineStartRefusal(report);
      if (refusal === undefined)
        throw error;
      acknowledgement.refused = refusal;
    }
    return undefined;
  }
}
