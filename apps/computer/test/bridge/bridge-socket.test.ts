import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';
import { bridgeSocket } from '../../src/bridge/bridge-socket.ts';
import type { BridgeSocketState } from '../../src/bridge/socket/connection.types.ts';
import { approvalHolds } from '../../src/turns/approval-holds.ts';
import type { BridgeReport } from '../../src/reports/report-journal.types.ts';
import type { TurnDriver } from '../../src/turns/driver/turn-driver.types.ts';
import { jsonObject, parseJson } from '../../src/json/message.ts';
import type { JsonObject } from '../../src/json/message.types.ts';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { flushBridge } from '../support/bridge-socket.ts';

const partialReply = 'partial';
const ApprovalMessage = {
  Read: 'retained_call_read',
  SavedCall: 'retained_call_status',
  Settled: 'approval_settled',
  Approved: 'approved',
  Retry: 'retry',
  Retained: 'retained',
} as const;

function report(sequence: number, text = partialReply): BridgeReport
{
  return { sequence, conversationId: 'chat', turnId: 'turn', assistantId: 'assistant',
    type: BridgeExample.MessageDelta, messageId: 'reply', text };
}

async function fixture(retainedCall?: TurnDriver['retainedCall'],
  approvals?: ReturnType<typeof approvalHolds>)
{
  const server = createServer();
  const state: BridgeSocketState = { resumed: false };
  const reports: BridgeReport[] = [];
  const sockets: WebSocket[] = [];
  function credential()
  {
    return { value: 'test', expiresAt: Date.now() + 60_000 };
  }
  function rpc()
  {
    return Promise.resolve({});
  }
  function grant()
  {
    return Promise.resolve();
  }
  const driver: TurnDriver = { credential, rpc, grant, journal: 'unused',
    ...(retainedCall ? { retainedCall } : {}) };
  function start()
  {
    return Promise.resolve();
  }
  function interrupt()
  {
    return Promise.resolve();
  }
  function stopBridge()
  {
    return Promise.resolve({});
  }
  function connectionLost()
  {
  }
  function acknowledge()
  { /* Keep acknowledgements independent of the journal fixture. */
  }
  const runner = { gate: { closed: false }, start, prepareRoutine: rpc,
    interrupt, stopBridge, acknowledge,
    connectionLost };
  function reportCount()
  {
    return reports.length;
  }
  function replayReports(since: number, send: (value: BridgeReport) => void)
  {
    for (const saved of reports) {
      if (saved.sequence > since)
        send(saved);
    }
  }
  const options = { driver, state, runner, reportCount, replayReports, approvals };
  const bridge = bridgeSocket(server, options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing fixture port');
  const url = `ws://127.0.0.1:${address.port}/bridge`;
  async function connect(since: number)
  {
    const socket = new WebSocket(url, { headers: { 'x-bridge-token': 'test' } });
    sockets.push(socket);
    const received: JsonObject[] = [];
    function receive(bytes: Buffer)
    {
      const parsed = parseJson(bytes.toString());
      received.push(jsonObject(parsed));
    }
    socket.on('message', receive);
    await once(socket, 'open');
    socket.send(JSON.stringify({ type: BridgeExample.Resume, since,
      ...(approvals ? { approvalWaiting: true } : {}) }));
    await flushBridge(socket);
    return { socket, received };
  }
  async function close()
  {
    for (const socket of sockets) socket.terminate();
    await bridge.close();
    server.close();
  }
  return { bridge, reports, connect, flush: flushBridge, close, url };
}

async function answersOnlyAuthenticatedRetainedCallReads()
{
  const approvalId = 'a'.repeat(64);
  const expires = new Date(Date.now() + 5_000);
  const signal = { approvalId, callId: 'native-call', turnId: 'turn',
    conversationId: 'conversation', computerId: 'computer', generation: 1,
    serverId: 'server', connectionId: 'connection', toolName: 'write',
    expiresAt: expires.toISOString() };
  function retainedCall(requestedId: string)
  {
    return requestedId === approvalId ? signal : undefined;
  }
  const computer = await fixture(retainedCall);
  try {
    const refused = new WebSocket(computer.url, { headers: { 'x-bridge-token': 'wrong' } });
    await once(refused, 'error');
    const connection = await computer.connect(0);
    const readId = randomUUID();
    connection.socket.send(JSON.stringify({ type: ApprovalMessage.Read, readId, approvalId }));
    await computer.flush(connection.socket);
    function isStatus(value: JsonObject)
    {
      return value['type'] === ApprovalMessage.SavedCall;
    }
    const receipt = connection.received.find(isStatus);
    const savedStatus = expect(receipt);
    savedStatus.toEqual({ type: ApprovalMessage.SavedCall, readId, signal });
    const redactedArguments = expect(JSON.stringify(receipt));
    redactedArguments.not.toContain('arguments');
    const redactedToken = expect(JSON.stringify(receipt));
    redactedToken.not.toContain('bridge-secret');
  } finally {
    await computer.close();
  }
}
it('answers retained-call reads only on the authenticated computer bridge',
  answersOnlyAuthenticatedRetainedCallReads);

async function wakesOneReplacementOverAuthenticatedBridge()
{
  const approvalId = 'a'.repeat(64);
  const waiting = vi.fn();
  waiting.mockReturnValue(true);
  const renew = vi.fn();
  renew.mockResolvedValue(undefined);
  const holds = approvalHolds({ waiting, renew });
  const send = vi.fn();
  send.mockResolvedValue(ApprovalMessage.Retained);
  const retry = vi.fn();
  retry.mockResolvedValue(undefined);
  const answer = vi.fn();
  holds.resume(true);
  holds.add({ approvalId, thread: 'thread', send, retry, answer });
  const computer = await fixture(undefined, holds);
  try {
    const connection = await computer.connect(0);
    connection.socket.send(JSON.stringify({ type: ApprovalMessage.Settled,
      approvalId, state: ApprovalMessage.Approved }));
    function retained()
    {
      const heldApproval = expect(holds.isRetained(approvalId, 'thread'));
      heldApproval.toBe(true);
    }
    await vi.waitFor(retained);
    connection.socket.send(JSON.stringify({ type: ApprovalMessage.Settled,
      approvalId, state: ApprovalMessage.Retry }));
    connection.socket.send(JSON.stringify({ type: ApprovalMessage.Settled,
      approvalId, state: ApprovalMessage.Retry }));
    function replaced()
    {
      const replacement = expect(retry);
      replacement.toHaveBeenCalledOnce();
    }
    await vi.waitFor(replaced);
    const retryRenewals = expect(renew);
    retryRenewals.toHaveBeenCalledTimes(2);
    const delivered = expect(send);
    delivered.toHaveBeenCalledOnce();
    const replied = expect(answer);
    replied.not.toHaveBeenCalled();
  } finally {
    await computer.close();
  }
}
it('delivers one saved retry wake over the authenticated computer bridge',
  wakesOneReplacementOverAuthenticatedBridge);

async function doesNotSendAnInFlightSequenceTwice()
{
  const computer = await fixture();
  try {
    const connection = await computer.connect(0);
    const first = report(1);
    computer.bridge.send(first);
    await computer.flush(connection.socket);
    const firstDelivery = expect(connection.received);
    firstDelivery.toEqual([first]);
    computer.bridge.send(first);
    await computer.flush(connection.socket);
    const afterDuplicate = expect(connection.received);
    afterDuplicate.toEqual([first]);
  } finally {
    await computer.close();
  }
}
it('does not send a sequence again while its acknowledgement is pending',
  doesNotSendAnInFlightSequenceTwice);

async function rebuildsAFullWindowFromTheAdvancedSavedPosition()
{
  const computer = await fixture();
  try {
    for (let sequence = 1; sequence <= 33; sequence++) {
      computer.reports.push(report(sequence, 'p'.repeat(15_000)));
    }
    const first = await computer.connect(0);
    const firstWindow = expect(first.received);
    firstWindow.toEqual(computer.reports.slice(0, 32));
    first.socket.terminate();
    await once(first.socket, 'close');
    for (let sequence = 34; sequence <= 70; sequence++) {
      computer.reports.push(report(sequence, 'n'.repeat(64_000)));
    }
    // Recover a lost acknowledgement: the server has saved even the old pending report.
    const second = await computer.connect(33);
    const resumedWindow = expect(second.received);
    resumedWindow.toEqual(computer.reports.slice(33, 41));
    for (let index = 0; index < 37; index++) {
      const saved = second.received[index];
      const replayedReport = expect(saved);
      replayedReport.toEqual(computer.reports[index + 33]);
      second.socket.send(JSON.stringify({ type: BridgeExample.Acknowledge, sequence: saved!['sequence'] }));
      await computer.flush(second.socket);
    }
    const finalWindow = expect(second.received);
    finalWindow.toEqual(computer.reports.slice(33));
  } finally {
    await computer.close();
  }
}
it('reconnects with a full window and replays only reports after the advanced saved position',
  rebuildsAFullWindowFromTheAdvancedSavedPosition);
