/** @file Return private preparation, approval and file results to the requesting Server socket. */

import type { WebSocket } from 'ws';
import { recordIdPattern } from '@opencrane/events-fields/ids';
import type { filePackets } from '../../files/files.ts';
import type { approvalHolds } from '../../turns/approval-holds.ts';
import type { TurnDriver } from '../../turns/driver/turn-driver.types.ts';
import type { TurnRunnerPort } from './connection.types.ts';

/** Send the delivery result to the connection that initiated it. */
function sendFileReceipt(next: WebSocket, receipt: unknown) {
  if (receipt && next.readyState === next.OPEN) {
    next.send(JSON.stringify(receipt));
  }
}

/** Deliver an incoming file packet and return the receipt. */
export async function deliverFile(
  next: WebSocket,
  receiveFile: ReturnType<typeof filePackets>,
  input: Record<string, unknown>,
) {
  try {
    const receipt = await receiveFile(input);
    sendFileReceipt(next, receipt);
  } catch {
    next.close(1008, 'File delivery refused');
  }
}

/** Wait for an interrupted turn to release its work. */
export async function interruptTurn(
  input: Record<string, unknown>,
  runner: TurnRunnerPort,
  next: WebSocket,
) {
  try {
    /** Notify the requester when the interrupted work has cleared. */
    function cleared() {
      if (typeof input['threadId'] !== 'string') return;
      const receipt = { type: 'private_output_cleared', conversationId: input['conversationId'],
        turnId: input['turnId'], threadId: input['threadId'] };
      sendFileReceipt(next, receipt);
    }
    await runner.interrupt(input, cleared);
  } catch {
    next.close(1011, 'Interrupt unavailable');
  }
}

/** Prepare an unattended run and keep failures local to that request. */
async function prepareRoutine(input: Record<string, unknown>, runner: TurnRunnerPort,
  next: WebSocket, resumed: boolean) {
  try {
    if (!resumed) throw new Error('Bridge not resumed');
    const reply = await runner.prepareRoutine(input);
    sendFileReceipt(next, reply);
  } catch {
    // Keep other conversations running when only this preparation fails.
    const refusal = { type: 'routine_prepare_refused', id: input['id'] };
    sendFileReceipt(next, refusal);
  }
}

/** Load an authorised Recall session and send its result. */
async function loadRecall(input: Record<string, unknown>, runner: TurnRunnerPort,
  next: WebSocket, resumed: boolean) {
  const turnId = input['turnId'];
  if (typeof turnId !== 'string' || !recordIdPattern.test(turnId)) {
    next.close(1008, 'Invalid recall request');
    return;
  }
  try {
    if (!resumed || !runner.loadRecall) throw new Error('Private recall unavailable');
    const reply = await runner.loadRecall(input);
    sendFileReceipt(next, reply);
  } catch {
    const refusal = { type: 'recall_refused', turnId };
    sendFileReceipt(next, refusal);
  }
}

/** Begin private preparation for the incoming request. */
export function preparePrivate(input: Record<string, unknown>, runner: TurnRunnerPort,
  next: WebSocket, resumed: boolean) {
  if (input['type'] === 'recall_load') {
    void loadRecall(input, runner, next, resumed);
    return true;
  }
  if (input['type'] === 'routine_prepare') {
    void prepareRoutine(input, runner, next, resumed);
    return true;
  }
  return false;
}

/** Apply the approval answer to the matching pending request. */
function settleApproval(input: Record<string, unknown>,
  approvals: ReturnType<typeof approvalHolds> | undefined) {
  const approvalId = input['approvalId'];
  const approvalState = input['state'];
  if (typeof approvalId === 'string' && /^[a-f0-9]{64}$/u.test(approvalId)
    && typeof approvalState === 'string') {
    void approvals?.settle(approvalId, approvalState);
  }
}

/** Check the resumed connection before accepting an approval result. */
export function settleApprovalFrame(input: Record<string, unknown>, resumed: boolean,
  approvals: ReturnType<typeof approvalHolds> | undefined) {
  if (input['type'] !== 'approval_settled' || !resumed) return false;
  settleApproval(input, approvals);
  return true;
}

/** Report whether the original tool request is still held. */
export function readRetainedCall(input: Record<string, unknown>, next: WebSocket,
  resumed: boolean, retainedCall: TurnDriver['retainedCall']) {
  if (input['type'] !== 'retained_call_read') return false;
  const approvalId = input['approvalId'];
  const readId = input['readId'];
  if (!resumed || typeof approvalId !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(approvalId) || typeof readId !== 'string' ||
      !/^[a-f0-9-]{36}$/u.test(readId)) {
    throw new Error('Invalid retained call read');
  }
  const signal = retainedCall?.(approvalId);
  sendFileReceipt(next, { type: 'retained_call_status', readId,
    ...(signal ? { signal } : {}) });
  return true;
}

/** Handle a signed transfer before ordinary report delivery resumes. */
export function gateDispatch(input: Record<string, unknown>, next: WebSocket, runner: TurnRunnerPort) {
  const type = input['type'];
  if (type === 'bridge_gate') {
    /** Return the gate acknowledgement to the authenticated caller. */
    function reply(value: Record<string, unknown>) { sendFileReceipt(next, value); }
    // Reply on this authenticated socket before reports resume. Repeat on every signed gate
    // so a lost connection cannot lose acceptance and delay the root supervisor stop.
    const receipt = runner.stopBridge(input, reply);
    void receipt.then(reply);
    return true;
  }
  if (runner.gate.closed && (type === 'turn'
    || (typeof type === 'string' && type.startsWith('file_')))) return true;
  return false;
}

/** Read the requested artifact through the runner and reply on the same socket. */
export async function replyArtifact(runner: TurnRunnerPort, next: WebSocket,
  input: Record<string, unknown>) {
  try {
    if (!runner.readArtifact || runner.gate.closed) throw new Error('Artifact read refused');
    sendFileReceipt(next, await runner.readArtifact(input));
  } catch { next.close(1011, 'Artifact read unavailable'); }
}
