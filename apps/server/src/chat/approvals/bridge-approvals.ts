/** @file Keep computer waits in sync with saved approvals and deliver stops before settlements. */
import { WebSocket } from 'ws';

import type { ComputerFrame } from '@opencrane/conversations-frames/types';
import { history } from '@opencrane/event-store/event-history';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import { pendingBudgetStops } from '@opencrane/budgets-stops/pending';
import { readApproval } from '@opencrane/tools-approval-decisions';
import {
  approvalCardsSchema, approvalDecisionSchema,
} from '@opencrane/protocol-tools-approvals';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import { ApprovalFrame } from '@opencrane/protocol-tools-call-status/frames';
import { waitingSchema } from '@opencrane/protocol-tools-approvals/waiting';
import type {
  ApprovalHistory, CheckedApprovalPositions, Waiting,
} from '@opencrane/tools-approvals/types';
import {
  hasSavedNonDispatch,
  isSavedRetry,
  matchesRequest,
  rememberPositions,
  shouldRead,
} from '@opencrane/tools-approvals/waiting';

import { sendBudgetStops } from '../budgets/bridge-budget-stops.ts';

const maximumWaitingCalls = 64;
const approvalReadTimeoutMs = 10_000;
const firstRetryDelayMs = 1_000;
const maximumRetryDelayMs = 30_000;

const states = approvalCardsSchema.element.shape.state.enum;
const decisions = approvalDecisionSchema.shape.decision.enum;

/** Send only an outcome or a checked retry to the waiting computer. */
type Settlement = Exclude<ApprovalCard['state'], typeof states.requested> | typeof decisions.retry;

/** Require only the connection state and the method used to send the reply. */
type ApprovalSocket = {
  readonly readyState: WebSocket['readyState'];
  send: WebSocket['send'];
};
type CheckApproval = (entry: Waiting) => Promise<void>;

/** Send saved decisions to this computer only while its connection and turn remain current. */
export function bridgeApprovals(
  source: ApprovalHistory,
  assistantId: string,
  socket: ApprovalSocket,
  sentStops = new Map<string, number>(),
  beforeSettlement?: () => Promise<void>,
)
{
  const { store, silo } = source;
  const delivery = approvalDelivery(source, assistantId, socket, sentStops, beforeSettlement);
  const { waiting, sendSettlement, keepUncertain, sendCheckedSettlement } = delivery;

  /** Confirm the original requester and the current permission before deciding what to send. */
  async function check(entry: Waiting)
  {
    const deadline = performance.now() + approvalReadTimeoutMs;
    const subject = `approval-${entry.approvalId}`;
    const approvalHead = await store.head(subject, deadline);
    const computerHead = await store.head(`computer-${assistantId}`, deadline);
    const conversationHead = await store.head(`conversation-${entry.conversationId}`, deadline);
    const participationHead = await store.head(`participation-${entry.conversationId}`, deadline);
    let policyHead: number | undefined;
    if (entry.serverId !== undefined) {
      policyHead = await store.head(`mcp-${entry.serverId}`, deadline);
    }
    const beforeRead = { approvalHead, computerHead, conversationHead,
      participationHead, policyHead };
    if (!shouldRead(entry, beforeRead))
      return;
    const rows = await history(store, subject, silo, deadline);
    if (rows.length === 0) {
      waiting.delete(entry.approvalId);
      sendSettlement(entry.approvalId, states.outcome_unknown);
      return;
    }
    const request = toolApprovalRequestedDataSchema.parse(rows[0]?.event.data);
    // Check ownership before the reader can cancel or expire an unrelated approval.
    if (!matchesRequest(request, entry, assistantId)) {
      waiting.delete(entry.approvalId);
      return;
    }
    entry.serverId = request.serverId;
    const checkedPolicyHead = policyHead ?? await store.head(`mcp-${request.serverId}`, deadline);
    const options = { deadline };
    const result = await readApproval(store, silo, entry.approvalId, options);
    if (socket.readyState !== WebSocket.OPEN)
      return;
    const last = rows.at(-1)?.event;
    if (isSavedRetry(last, result.state)) {
      if (!await hasSavedNonDispatch(store, silo, entry, deadline)) {
        waiting.delete(entry.approvalId);
        return;
      }
      await sendCheckedSettlement(entry, decisions.retry, computerHead, deadline);
      return;
    }
    const positions = { approvalHead, computerHead, conversationHead,
      participationHead, policyHead: checkedPolicyHead };
    if (result.state === states.outcome_unknown) {
      await keepUncertain(entry, deadline, positions, request.expiresAt);
      return;
    }
    if (result.state !== states.requested) {
      await sendCheckedSettlement(entry, result.state, computerHead, deadline);
      return;
    }
    // Keep the positions from before the read, so a concurrent change gets another look.
    rememberPositions(entry, positions, request.expiresAt);
  }

  return watchApprovals(socket, delivery, check);
}

/** Keep the original computer and the stop history together for this connection. */
function approvalDelivery(
  source: ApprovalHistory,
  assistantId: string,
  socket: ApprovalSocket,
  sentStops: Map<string, number>,
  beforeSettlement?: () => Promise<void>,
)
{
  const { store, silo } = source;
  const waiting = new Map<string, Waiting>();

  /** Send only the saved approval id and outcome on an open connection. */
  function sendSettlement(approvalId: string, state: Settlement)
  {
    if (socket.readyState !== WebSocket.OPEN)
      return;
    const signal = { type: ApprovalFrame.Settled, approvalId, state };
    const encoded = JSON.stringify(signal);
    socket.send(encoded);
  }

  /** Deliver uncertainty once and watch until the original approval expires. */
  async function keepUncertain(
    entry: Waiting, deadline: number, positions: CheckedApprovalPositions, expiresAt: string,
  )
  {
    if (!entry.outcomeSent) {
      await sendSavedStop(entry, deadline);
      sendSettlement(entry.approvalId, states.outcome_unknown);
      entry.outcomeSent = true;
    }
    // Release the watch at its original deadline. Unknown dispatch stays saved.
    if (Date.parse(expiresAt) <= Date.now()) {
      waiting.delete(entry.approvalId);
      return;
    }
    rememberPositions(entry, positions, expiresAt);
  }

  /** Deliver a pending stop and recheck control before waking the computer. */
  async function sendCheckedSettlement(entry: Waiting, state: Settlement,
    computerHead: number, deadline: number)
  {
    await sendSavedStop(entry, deadline);
    await beforeSettlement?.();
    // Retry if control changed during the read or gate delivery, before sending any wake.
    if (await store.head(`computer-${assistantId}`, deadline) !== computerHead)
      return;
    sendSettlement(entry.approvalId, state);
    waiting.delete(entry.approvalId);
  }

  /** Deliver every outstanding budget stop for this turn before sending the outcome. */
  async function sendSavedStop(entry: Waiting, deadline: number)
  {
    // Check after approval reads: a Stop may have been saved while they were waiting.
    const rows = await history(store, `conversation-${entry.conversationId}`, silo, deadline);
    const closed = new Set<string>();
    const stops = pendingBudgetStops(rows, closed);

    /** Ignore budget stops from another turn in the same chat. */
    function isWaitingTurn(stop: typeof stops[number])
    {
      return stop.turnId === entry.turnId;
    }
    const matchingStops = stops.filter(isWaitingTurn);
    if (socket.readyState !== WebSocket.OPEN)
      return;
    const link = { socket, sentStops };
    sendBudgetStops(link, matchingStops);
  }

  return { waiting, sendSettlement, keepUncertain, sendCheckedSettlement };
}

/** Accept checked notifications, poll each call independently and drain active checks on close. */
function watchApprovals(
  socket: ApprovalSocket,
  delivery: ReturnType<typeof approvalDelivery>,
  check: CheckApproval,
)
{
  const { waiting, sendSettlement } = delivery;

  /** Store the identity of a wait only after checking every field supplied by the computer. */
  function receive<Frame extends ComputerFrame>(value: Frame): boolean
  {
    if (!value || value.type !== waitingSchema.shape.type.value)
      return false;
    const parsed = waitingSchema.safeParse(value);
    // Treat a signal as a hint to read events. It cannot supply an approval decision.
    if (!parsed.success || waiting.has(parsed.data.approvalId))
      return true;
    if (waiting.size >= maximumWaitingCalls) {
      sendSettlement(parsed.data.approvalId, states.outcome_unknown);
      return true;
    }
    waiting.set(parsed.data.approvalId, parsed.data);
    return true;
  }

  /** Start checks without blocking other calls or continuing after disconnection. */
  function poll(overallHead: number)
  {
    if (socket.readyState !== WebSocket.OPEN) {
      waiting.clear();
      return;
    }
    // Start each read independently. A slow approval must not hold up reports or other chats.
    for (const entry of waiting.values())
      startCheck(entry, overallHead, check);
  }

  /** Wait for checks already in progress when the connection closes. */
  async function settled()
  {
    const pending: Promise<void>[] = [];
    for (const entry of waiting.values()) {
      if (entry.pending)
        pending.push(entry.pending);
    }
    await Promise.all(pending);
  }

  return {
    receive, poll, settled,
    /** Let the bridge detect when the last pending call has left the queue. */
    get size()
    {
      return waiting.size;
    },
  };
}

/** Allow at most one pending read per call and wait for a change or expiry. */
function startCheck(entry: Waiting, overallHead: number, check: CheckApproval)
{
  if (entry.pending)
    return;
  const now = Date.now();
  if (entry.retryAt !== undefined) {
    if (now < entry.retryAt)
      return;
  } else {
    const expiryDue = entry.expiresAt !== undefined && now >= entry.expiresAt;
    if (entry.overallHead === overallHead && !expiryDue)
      return;
  }

  /** Delay only the failing call even if unrelated events keep arriving. */
  function retryLater()
  {
    const delay = entry.retryDelay ?? firstRetryDelayMs;
    entry.retryAt = Date.now() + delay;
    entry.retryDelay = Math.min(delay * 2, maximumRetryDelayMs);
  }

  /** Keep the earlier position to detect changes during the check. */
  function checkedSuccessfully()
  {
    entry.overallHead = overallHead;
    delete entry.retryAt;
    delete entry.retryDelay;
  }

  /** Let a later poll start another check for this call. */
  function finished()
  {
    entry.pending = undefined;
  }
  const checked = check(entry);
  const handled = checked.then(checkedSuccessfully, retryLater);
  entry.pending = handled.finally(finished);
}
