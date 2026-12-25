/** @file Drive the installed Computer bridge from inside the test Pod. */
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

import { WebSocket } from '/app/node_modules/ws/wrapper.mjs';
import { codexConnection } from '/app/src/codex/codex-connection.ts';

let socket;
let since = Number(process.env.P414_SINCE ?? 0);
const settings = new Map();
const textReportTypes = ['agent.message_delta', 'agent.message_completed',
  'agent.reasoning_summarised'];

/** Keep each reply on one line for the host reader. */
function write(value) {
  process.stdout.write(JSON.stringify(value) + '\n');
}
/** Close the failed connection so the host cannot continue using it. */
function socketFailed() {
  socket.terminate();
}
/** Let the host control when a turn receives its grant or its output receipt. */
function receiveReport(raw) {
  const report = JSON.parse(raw.toString());
  const setting = settings.get(report.turnId) ?? {};
  let acknowledged = true;
  if (setting.waitForGrant && report.type === 'agent.turn_started') acknowledged = false;
  if (setting.hold && textReportTypes.includes(report.type)) acknowledged = false;
  write({ report, acknowledged });
  if (!acknowledged) return;
  const acknowledgement = { type: 'ack', sequence: report.sequence,
    token: 'probe-turn', expiresAt: Date.now() + 120_000 };
  if (report.type === 'agent.turn_started' && setting.context !== undefined) {
    acknowledgement.context = setting.context;
  }
  socket.send(JSON.stringify(acknowledgement));
}
/** Install a signed generation before the bridge starts a private session. */
async function open(credential)
{
  const argumentsForInstaller = ['-u', 'NODE_OPTIONS', '/usr/local/bin/node',
    '--disable-sigusr1', '--experimental-strip-types', '/app/src/install-credential.ts'];
  const installerOptions = { input: JSON.stringify(credential), stdio: ['pipe', 'ignore', 'ignore'] };
  execFileSync('/usr/bin/env', argumentsForInstaller, installerOptions);
  const headers = { 'x-bridge-token': credential.value };
  socket = new WebSocket('ws://127.0.0.1:8081/bridge', { headers });
  socket.on('error', socketFailed);
  socket.on('message', receiveReport);
  await once(socket, 'open');
  socket.send(JSON.stringify({ type: 'resume', since }));
}
/** Return the notification name without exposing the private message. */
function eventName(event) {
  return event.method;
}
/** Wait for the turn to finish before requesting compaction. */
function isTurnCompleted(event) {
  return event.method === 'turn/completed';
}
/** Recognise both native completion notifications. */
function isCompactionCompleted(event) {
  if (event.method === 'thread/compacted') return true;
  return event.method === 'item/completed' && event.params?.item?.type === 'contextCompaction';
}
/** Only count notifications that arrived after the request. */
async function waitForNotification(notifications, predicate, after = 0) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const recent = notifications.slice(after);
    if (recent.some(predicate)) return true;
    await delay(20);
  }
  return false;
}
/** Start an ephemeral thread and verify that Codex can compact it. */
async function compact(connection, notifications, data, grant) {
  const options = { model: 'gpt-6.1-sol', approvalPolicy: 'never',
    sandbox: 'read-only', ephemeral: true, environments: [] };
  const response = await connection.rpc('thread/start', options);
  const threadId = response.thread.id;
  await grant(threadId);
  const input = [{ type: 'text', text: data.text, text_elements: [] }];
  await connection.rpc('turn/start', { threadId, input });
  if (!await waitForNotification(notifications, isTurnCompleted)) {
    throw new Error('Probe turn timed out');
  }
  const previousCount = notifications.length;
  await connection.rpc('thread/compact/start', { threadId });
  return waitForNotification(notifications, isCompactionCompleted, previousCount);
}
/** Run the native compaction request separately from the bridge-driven turn checks. */
async function direct(data)
{
  const { withPrivateChild } = await import('/fixture/compaction.mjs');
  /** Observe native notifications on the isolated child only. */
  async function measure(child, grant)
  {
    const notifications = [];
    /** Refuse interactive requests and retain notifications for the compaction check. */
    function received(message)
    {
      if (message.id !== undefined && typeof message.method === 'string')
      {
        const error = { code: -32601, message: 'Not available in a private turn' };
        connection.reply(message.id, error);
        return;
      }
      notifications.push(message);
    }
    /** Release the private child if its connection fails. */
    function failed()
    {
      child.stdin.destroy();
    }
    const handlers = { message: received, failed };
    const connection = codexConnection(child.stdin, child.stdout, handlers);
    const options = { clientInfo: { name: 'probe', version: '1' },
      capabilities: { experimentalApi: true } };
    await connection.rpc('initialize', options);
    connection.notify('initialized', {});
    const compactCompleted = await compact(connection, notifications, data, grant);
    const names = notifications.map(eventName);
    return { compactCompleted, notifications: names };
  }
  return withPrivateChild(measure);
}
/** Route each host command to the current test connection. */
async function execute(data) {
  if (data.operation === 'open') {
    await open(data.credential);
    return {};
  }
  if (data.operation === 'turn') {
    const setting = { context: data.context, hold: data.hold, waitForGrant: data.waitForGrant };
    settings.set(data.frame.id, setting);
    socket.send(JSON.stringify(data.frame));
    return {};
  }
  if (data.operation === 'stop' || data.operation === 'ack') {
    socket.send(JSON.stringify(data.frame));
    return {};
  }
  if (data.operation === 'reconnect') {
    socket.terminate();
    await once(socket, 'close');
    since = data.since;
    await open(data.credential);
    return {};
  }
  if (data.operation === 'direct') return direct(data);
  throw new Error('Unknown probe operation');
}

write({ ready: true });
const lines = createInterface({ input: process.stdin });
let queue = Promise.resolve();
/** Process each input line in order, including reconnects. */
function receiveCommand(line) {
  const data = JSON.parse(line);
  /** Return the operation result or just the error name to the host. */
  async function run() {
    try {
      const result = await execute(data);
      write({ id: data.id, result });
    } catch (error) {
      write({ id: data.id, error: error.name });
    }
  }
  queue = queue.then(run);
}
/** Release the bridge when the host closes standard input. */
function close() {
  socket?.terminate();
  process.exit(0);
}
lines.on('line', receiveCommand);
lines.on('close', close);
