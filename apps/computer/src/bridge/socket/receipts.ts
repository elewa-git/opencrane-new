/** @file Return private preparation, approval and file results to the requesting Server socket. */

import type { WebSocket } from 'ws';
import { RecallMessage } from '@opencrane/events-memory-recall/receipt';
import { BridgeStopFrame } from '@opencrane/events-computers-control/stop-proof';
import { ApprovalFrame } from '@opencrane/protocol-tools-call-status/frames';
import { recordIdPattern } from '@opencrane/events-fields/ids';
import type { filePackets } from '../../files/files.ts';
import type { JsonObject, JsonValue } from '../../json/message.types.ts';
import { BridgeFrame, RoutineFrame, fileFramePrefix } from '../frames.ts';
import { privateRecallUnavailable } from '../../turns/access/messages.ts';
import type { approvalHolds } from '../../turns/approval-holds.ts';
import type { TurnDriver } from '../../turns/driver/turn-driver.types.ts';
import type { TurnRunnerPort } from './connection.types.ts';

const approvalIdPattern = /^[a-f0-9]{64}$/u;

/** Send the delivery result to the connection that initiated it. */
function sendReceipt(next: WebSocket, receipt: Record<string, JsonValue | undefined> | undefined)
{
  if (receipt && next.readyState === next.OPEN) {
    next.send(JSON.stringify(receipt));
  }
}

/** Deliver an incoming file packet and return the receipt. */
export async function deliverFile(
  next: WebSocket,
  receiveFile: ReturnType<typeof filePackets>,
  input: JsonObject,
)
{
  try {
    const receipt = await receiveFile(input);
    sendReceipt(next, receipt);
  } catch {
    next.close(1008, 'File delivery refused');
  }
}

/** Wait for an interrupted turn to release its work. */
export async function interruptTurn(
  input: JsonObject,
  runner: TurnRunnerPort,
  next: WebSocket,
)
{
  try {
    /** Notify the requester when the interrupted work has cleared. */
    function cleared()
    {
      if (typeof input['threadId'] !== 'string')
        return;
      const receipt = { type: BridgeFrame.OutputCleared, conversationId: input['conversationId'],
        turnId: input['turnId'], threadId: input['threadId'] };
      sendReceipt(next, receipt);
    }
    await runner.interrupt(input, cleared);
  } catch {
    next.close(1011, 'Interrupt unavailable');
  }
}

/** Prepare an unattended run and keep failures local to that request. */
async function prepareRoutine(input: JsonObject, runner: TurnRunnerPort,
  next: WebSocket, resumed: boolean)
{
  try {
    if (!resumed)
      throw new Error('Bridge not resumed');
    const reply = await runner.prepareRoutine(input);
    sendReceipt(next, reply);
  } catch {
    // Keep other conversations running when only this preparation fails.
    const refusal = { type: RoutineFrame.Refused, id: input['id'] };
    sendReceipt(next, refusal);
  }
}

/** Load an authorised Recall session and send its result. */
async function loadRecall(input: JsonObject, runner: TurnRunnerPort,
  next: WebSocket, resumed: boolean)
{
  const turnId = input['turnId'];
  if (typeof turnId !== 'string' || !recordIdPattern.test(turnId)) {
    next.close(1008, 'Invalid recall request');
    return;
  }
  try {
    if (!resumed || !runner.loadRecall)
      throw new Error(privateRecallUnavailable);
    const reply = await runner.loadRecall(input);
    sendReceipt(next, reply);
  } catch {
    const refusal = { type: RecallMessage.Refused, turnId };
    sendReceipt(next, refusal);
  }
}

/** Begin private preparation for the incoming request. */
export function preparePrivate(input: JsonObject, runner: TurnRunnerPort,
  next: WebSocket, resumed: boolean)
{
  if (input['type'] === RecallMessage.Load) {
    void loadRecall(input, runner, next, resumed);
    return true;
  }
  if (input['type'] === RoutineFrame.Prepare) {
    void prepareRoutine(input, runner, next, resumed);
    return true;
  }
  return false;
}

/** Apply the approval answer to the matching pending request. */
function settleApproval(input: JsonObject,
  approvals: ReturnType<typeof approvalHolds> | undefined)
{
  const approvalId = input['approvalId'];
  const approvalState = input['state'];
  if (typeof approvalId === 'string' && approvalIdPattern.test(approvalId)
    && typeof approvalState === 'string') {
    void approvals?.settle(approvalId, approvalState);
  }
}

/** Check the resumed connection before accepting an approval result. */
export function settleApprovalFrame(input: JsonObject, resumed: boolean,
  approvals: ReturnType<typeof approvalHolds> | undefined)
{
  if (input['type'] !== ApprovalFrame.Settled || !resumed)
    return false;
  settleApproval(input, approvals);
  return true;
}

/** Report whether the original tool request is still held. */
export function readRetainedCall(input: JsonObject, next: WebSocket,
  resumed: boolean, retainedCall: TurnDriver['retainedCall'])
{
  if (input['type'] !== ApprovalFrame.Read)
    return false;
  const approvalId = input['approvalId'];
  const readId = input['readId'];
  if (!resumed || typeof approvalId !== 'string' ||
      !approvalIdPattern.test(approvalId) || typeof readId !== 'string' ||
      !/^[a-f0-9-]{36}$/u.test(readId)) {
    throw new Error('Invalid retained call read');
  }
  const signal = retainedCall?.(approvalId);
  const reply = { type: ApprovalFrame.Reply, readId, ...(signal ? { signal } : {}) };
  sendReceipt(next, reply);
  return true;
}

/** Handle a signed transfer before ordinary report delivery resumes. */
export function gateDispatch(input: JsonObject, next: WebSocket, runner: TurnRunnerPort)
{
  const type = input['type'];
  if (type === BridgeStopFrame.Request) {
    /** Return the gate acknowledgement to the authenticated caller. */
    function reply(value: JsonObject)
    {
      sendReceipt(next, value);
    }
    // Reply on this authenticated socket before reports resume. Repeat on every signed gate
    // so a lost connection cannot lose acceptance and delay the root supervisor stop.
    const receipt = runner.stopBridge(input, reply);
    void receipt.then(reply);
    return true;
  }
  if (runner.gate.closed && (type === BridgeFrame.Turn
    || (typeof type === 'string' && type.startsWith(fileFramePrefix))))
    return true;
  return false;
}

/** Read the requested artifact through the runner and reply on the same socket. */
export async function replyArtifact(runner: TurnRunnerPort, next: WebSocket,
  input: JsonObject)
{
  try {
    if (!runner.readArtifact || runner.gate.closed)
      throw new Error('Artifact read refused');
    const result = await runner.readArtifact(input);
    sendReceipt(next, result);
  } catch {
    next.close(1011, 'Artifact read unavailable');
  }
}
