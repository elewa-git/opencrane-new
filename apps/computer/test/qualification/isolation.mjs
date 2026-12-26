/** @file Exercise the installed bridge, its local proxy and the test gateway on a live Computer. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

import { until } from '../../../../spikes/s0-3-warm-pool/lab.mjs';
import { probeCredential } from './credential.ts';

const grantLifetimeMs = 120_000;
const operation = { open: 'open', turn: 'turn', acknowledge: 'ack' };
const reportType = {
  start: 'agent.turn_started', complete: 'agent.turn_completed', failed: 'agent.turn_failed',
};

/** Send test passes through standard input. Read replies from the driver over the same connection. */
function connect(namespace, pod)
{
  const driver = new URL('./private/private-driver.mjs', import.meta.url);
  const source = readFileSync(driver, 'utf8');
  const args = [
    '-n', namespace, 'exec', '-i', pod, '--', 'node', '--experimental-strip-types',
    '--input-type=module', '-e', source,
  ];
  const child = spawn('kubectl', args);
  const options = { input: child.stdout };
  const lines = createInterface(options);
  const reports = [];
  const completed = new Set();
  let sequence = 0;
  let failure;
  /** Preserve the transport error for the pending operation. */
  function failed(error)
  {
    failure = error;
  }
  /** Separate asynchronous reports from command receipts. */
  function receive(line)
  {
    const message = JSON.parse(line);
    if (message.error)
      failure = new Error('Image probe operation failed');
    if (message.report)
      reports.push(message.report);
    else if (message.id)
      completed.add(message.id);
  }
  /** Stop waiting if the Pod exits before the driver replies. */
  function closed()
  {
    failure ??= new Error('The Computer probe closed unexpectedly');
  }
  child.on('error', failed);
  child.stdin.on('error', failed);
  child.once('close', closed);
  child.stderr.resume();
  lines.on('line', receive);
  /** Report the first problem before polling the bridge again. */
  function check()
  {
    if (failure)
      throw failure;
  }
  /** Wait for the matching receipt so two commands cannot race. */
  async function send(command)
  {
    check();
    const id = ++sequence;
    const request = JSON.stringify({ ...command, id });
    child.stdin.write(request + '\n');
    /** Accept a receipt only for this request. */
    function received()
    {
      check();
      return completed.has(id);
    }
    await until(received, 'bridge operation ' + command.operation);
  }
  /** Let the driver close its WebSocket before kubectl exits. */
  function close()
  {
    child.stdin.end();
    lines.close();
  }
  return { reports, send, close, check };
}

/** Issue the acknowledgement only after Codex has assigned the thread on this Pod. */
async function runTurn(connection, issue, id, text)
{
  const frame = {
    type: operation.turn, id, conversationId: id, assistantId: 'probe', requesterId: 'alice',
    text, token: 'preparing', expiresAt: Date.now() + grantLifetimeMs,
  };
  const request = { operation: operation.turn, frame, waitForGrant: true };
  await connection.send(request);
  /** Select the final report for this turn only. */
  function terminal(report)
  {
    return report.turnId === id && [reportType.complete, reportType.failed].includes(report.type);
  }
  /** Find the thread assigned to this turn before issuing its grant. */
  function started(report)
  {
    return report.turnId === id && report.type === reportType.start;
  }
  /** Expose early refusals without waiting for a thread that will never start. */
  function firstReport()
  {
    connection.check();
    return connection.reports.find(started) ?? connection.reports.find(terminal);
  }
  /** Wait for the final result after delivering the grant. */
  function lastReport()
  {
    connection.check();
    return connection.reports.find(terminal);
  }
  const start = await until(firstReport, 'bridge turn admission');
  assert.equal(start.type, reportType.start);
  assert.ok(start.threadId);
  const grant = await issue(start.threadId);
  const ack = {
    type: operation.acknowledge, sequence: start.sequence, token: grant.token,
    expiresAt: grant.expires,
  };
  const receipt = { operation: operation.acknowledge, frame: ack };
  await connection.send(receipt);
  const end = await until(lastReport, 'terminal bridge report');
  return { thread: start.threadId, result: end.type };
}

/** Prove that a valid turn executes and that each refusal is made at the intended boundary. */
export async function checkGrants({ namespace, pod, phase, admin, exec })
{
  const credential = await probeCredential();
  const rotation = { computer: credential.value };
  await admin('rotate', rotation);
  const connection = connect(namespace, pod);
  /** Ask the local issuer for a grant that names the new thread. */
  function issue(thread)
  {
    const request = { thread, ttl: grantLifetimeMs };
    return admin('issue', request);
  }
  /** Keep the valid token but exceed the local limit on its lifetime. */
  async function overlong(thread)
  {
    const grant = await issue(thread);
    return { ...grant, expires: Date.now() + 2 * grantLifetimeMs };
  }
  /** Use a real token that belongs to a different thread. */
  function wrongThread()
  {
    return issue('another-thread');
  }
  try
  {
    const delivery = { operation: operation.open, credential };
    await connection.send(delivery);
    const prompt = 'ISOLATION: run the probe.';
    const probe = await runTurn(connection, issue, 'isolation-' + phase, prompt);
    assert.equal(probe.result, reportType.complete);
    const local = `import {readFileSync} from 'node:fs';
      process.setgroups([]); process.setgid(1000); process.setuid(1000);
      const authorization = 'Bearer ' + readFileSync('/home/codex/caller','utf8');
      const headers = {authorization, 'session-id':${JSON.stringify(probe.thread)}};
      const options = {method:'POST', headers, body:'{}'};
      const response = await fetch('http://127.0.0.1:8080/v1/responses',options);
      console.log(response.status);`;
    assert.equal(await exec(pod, local), '403');
    const tooLong = await runTurn(connection, overlong, 'overlong-' + phase, 'Refuse late expiry');
    assert.equal(tooLong.result, reportType.failed);
    const mismatch = await runTurn(connection, wrongThread, 'wrong-' + phase, 'Refuse another thread');
    assert.equal(mismatch.result, reportType.failed);
    const decisions = await exec('backend', `import {readFileSync} from 'node:fs';
      const lines = readFileSync('/tmp/decisions.jsonl','utf8').trim().split(String.fromCharCode(10));
      console.log(JSON.stringify(lines.map(JSON.parse)));`);
    const results = JSON.parse(decisions);
    /** Detect any attempt to forward a grant that should have failed locally. */
    function forLongPass(item)
    {
      return item.thread === tooLong.thread;
    }
    /** Check the reason for refusal so unrelated failures cannot pass the test. */
    function forWrongThread(item)
    {
      return item.thread === mismatch.thread && item.reason === 'thread mismatch';
    }
    assert.ok(!results.some(forLongPass), 'Overlong pass reached the gateway');
    assert.ok(results.some(forWrongThread), 'Gateway did not reject the wrong thread');
  }
  finally
  {
    connection.close();
  }
}
