/** @file Ask Agent Gateway to admit the first turn of a side conversation. */
import { z } from 'zod';

import { computerTokenAudience, type tokenIssuer } from '@opencrane/auth/tokens';
import { binding } from '@opencrane/conversations/admission/schema';
import {
  TurnExecutionMode, turnSharingClassSchema,
} from '@opencrane/events-conversations-turns/fields';
import { createLogger } from '@opencrane/observability';

import { readyBridgePass } from '../bridge/bridge-control.ts';
import type { ReportingComputer } from '../turns/bridge-turn-admission.types.ts';

type Tokens = Awaited<ReturnType<typeof tokenIssuer>>;
type Options = Parameters<typeof readyBridgePass>[0] & { gatewayCommandUrl?: string };
type Report = { conversationId: string; turnId: string; threadId?: string | undefined };

/** Tell the bridge whether it can send a start, wait for the same answer or stop. */
export const ChildStartStatus = {
  /** The writer returned the saved turn and its approved limits. */
  Admitted: 'admitted',
  /** The bridge can ask again using the same identifiers. */
  Retryable: 'retryable',
  /** The current pass or saved request does not permit this start. */
  Refused: 'refused',
} as const;

const childStartTimeoutMs = 15_000;
const failureName = 'ChildStartUnavailable';
const logger = createLogger('child-start');
const text = z.string();
const number = z.number();
const position = number.int();
const admittedChild = z.object({
  conversationId: text, turnId: text, threadId: text,
  requesterId: text, payingGroupId: text, rootId: text,
  task: binding.shape.task, executionMode: z.literal(TurnExecutionMode.Restricted),
  sharingClass: turnSharingClassSchema, model: text.optional(),
  providerId: text.optional(), bindingSequence: position.optional(),
});

type ChildStartResult =
  | { status: typeof ChildStartStatus.Admitted; binding: z.output<typeof admittedChild> }
  | { status: typeof ChildStartStatus.Retryable }
  | { status: typeof ChildStartStatus.Refused };

/** Send the saved child identifiers with a current pass for the parent computer. */
export async function requestChildStart(
  options: Options, computer: ReportingComputer, report: Report, tokens: Tokens,
): Promise<ChildStartResult>
{
  if (!options.gatewayCommandUrl || !report.threadId || computer.generation === undefined)
    return { status: ChildStartStatus.Refused };

  try
  {
    const pass = await readyBridgePass(options, computer, tokens);
    const claims = await tokens.verify(pass.value, computerTokenAudience);
    if (claims['generation'] !== computer.generation)
      return { status: ChildStartStatus.Refused };
    const body = {
      conversationId: report.conversationId, turnId: report.turnId, threadId: report.threadId,
    };
    const headers = { authorization: `Bearer ${pass.value}`, 'content-type': 'application/json' };
    const signal = AbortSignal.timeout(childStartTimeoutMs);
    const request: RequestInit = {
      method: 'POST', redirect: 'error', headers, body: JSON.stringify(body), signal,
    };
    const response = await fetch(`${options.gatewayCommandUrl}/child-start`, request);
    if (response.status >= 500)
      return { status: ChildStartStatus.Retryable };
    if (!response.ok)
      return { status: ChildStartStatus.Refused };
    const parsed = admittedChild.safeParse(await response.json());
    if (!parsed.success)
      return { status: ChildStartStatus.Retryable };
    return { status: ChildStartStatus.Admitted, binding: parsed.data };
  }
  catch (cause)
  {
    // A lost reply cannot prove whether the saved start was accepted.
    const errorName = cause instanceof Error ? cause.name : failureName;
    const details = { errorName };
    logger.warn(details, 'Could not confirm the start of a side conversation');
    return { status: ChildStartStatus.Retryable };
  }
}
