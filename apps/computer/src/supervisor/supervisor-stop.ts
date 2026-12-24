/** @file Close executor access and verify that work has stopped before returning a receipt. */

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  closeSync, existsSync, fsyncSync, openSync, readFileSync, writeFileSync,
} from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { body, json, record } from '../codex/http.ts';
import { EXECUTION_UIDS, hasLiveExecutionTasks, desktopInventory } from './execution-inventory.ts';

const execute = promisify(execFile);
const GATE_FILE = '/home/agent/supervisor/stopped.json';
const CONTROL_SOCKET = '/run/executor/supervisor/control.sock';
const EXIT_LIMIT_MS = 10_000;
interface StopRequest {
  generation: number;
  podUid: string;
  takeoverId: string;
  affectedTurnIds: string[];
}
interface Gate extends StopRequest {
  epoch: string;
}

/** Require a valid identifier for a stop request. */
function identifier(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 200) {
    throw new Error('Invalid stop reference');
  }
  return value;
}

/** Reject an incomplete or unexpected supervisor command. */
function readStopRequest(value: unknown): StopRequest {
  const input = record(value);
  const generation = input['generation'];
  if (typeof generation !== 'number' || !Number.isSafeInteger(generation) || generation < 1) {
    throw new Error('Invalid generation');
  }
  const podUid = identifier(input['podUid']);
  if (podUid !== process.env['POD_UID']) throw new Error('Different Pod');
  const takeoverId = identifier(input['takeoverId']);
  const turnIds = input['affectedTurnIds'];
  if (!Array.isArray(turnIds) || turnIds.length > 64) throw new Error('Invalid affected turns');
  const affectedTurnIds = turnIds.map(identifier);
  if (new Set(affectedTurnIds).size !== affectedTurnIds.length) {
    throw new Error('Repeated affected turn');
  }
  return { generation, podUid, takeoverId, affectedTurnIds };
}

/** Run the stop helper within the remaining deadline. */
async function stopProcesses(deadline: number) {
  for (const uid of EXECUTION_UIDS) {
    // Ignore tool-owned Python settings when running the termination helper.
    const args = [`--reuid=${uid}`, `--regid=${uid}`, '--clear-groups', '--no-new-privs', '--',
      '/usr/bin/python3', '-I', '/app/src/supervisor/stop-processes.py'];
    const remainingMs = Math.floor(deadline - performance.now());
    if (remainingMs <= 0) throw new Error('Executor exit unavailable');
    const options = { timeout: remainingMs };
    await execute('/usr/bin/setpriv', args, options);
  }
}

/** Require the execution inventory to stay empty before confirming the stop. */
async function proveExecutionStopped() {
  const deadline = performance.now() + EXIT_LIMIT_MS;
  while (true) {
    // Kill before scanning. The kernel prevents a fork from escaping this signal walk.
    await stopProcesses(deadline);
    await delay(25);
    const liveTasks = hasLiveExecutionTasks();
    if (performance.now() >= deadline) throw new Error('Executor exit unavailable');
    if (!liveTasks) return;
  }
}

/** Persist the refusal of new work across restarts. */
function saveGate(gate: Gate) {
  // Save denial before stopping work. A crash must never reopen executor admission.
  const descriptor = openSync(GATE_FILE, 'wx', 0o600);
  try {
    writeFileSync(descriptor, JSON.stringify(gate));
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  const directory = openSync('/home/agent/supervisor', 'r');
  try {
    fsyncSync(directory);
  } finally {
    closeSync(directory);
  }
}

/** Own the local stop socket and the decision to admit executor connections. */
export function supervisorStop() {
  // Keep even a damaged saved gate closed. This file records denial, never permission.
  let denied = existsSync(GATE_FILE);
  let gate: Gate | undefined;
  let stopping: Promise<void> | undefined;
  let desktopQuiet: (() => boolean) | undefined;
  const sockets = new Set<Socket>();

  /** Remember the actual desktop launcher for subsequent inventory checks. */
  function desktopStarted(pid: number | undefined) {
    if (pid === undefined) throw new Error('Desktop unavailable');
    desktopQuiet = desktopInventory(pid);
  }

  /** Track an admitted connection or reject it once stopping begins. */
  function admit(socket: Socket) {
    if (denied) {
      socket.destroy();
      return false;
    }
    sockets.add(socket);
    /** Forget an executor socket when it closes. */
    function closed() {
      sockets.delete(socket);
    }
    socket.once('close', closed);
    return true;
  }

  /** Load any stored stop decision before taking new work. */
  function restoreGate() {
    const saved = record(JSON.parse(readFileSync(GATE_FILE, 'utf8')) as unknown);
    const input = readStopRequest(saved);
    return { ...input, epoch: identifier(saved['epoch']) };
  }

  /** Match a repeated request against the saved operation. */
  function sameRequest(input: StopRequest, saved: Gate) {
    const previous = { generation: saved.generation, podUid: saved.podUid,
      takeoverId: saved.takeoverId, affectedTurnIds: saved.affectedTurnIds };
    return JSON.stringify(input) === JSON.stringify(previous);
  }

  /** Close access and return proof only after the required checks succeed. */
  async function stop(input: StopRequest) {
    if (denied && !gate) gate = restoreGate();
    if (gate && !sameRequest(input, gate)) throw new Error('Different stop request');
    if (!gate) {
      denied = true;
      for (const socket of sockets) {
        socket.destroy();
      }
      const nextGate = { ...input, epoch: randomUUID() };
      saveGate(nextGate);
      gate = nextGate;
    }
    for (const socket of sockets) {
      socket.destroy();
    }
    if (!stopping) stopping = proveExecutionStopped();
    try {
      await stopping;
    } finally {
      stopping = undefined;
    }
    const quietProof = desktopQuiet?.() ? 'complete' : 'unavailable';
    const desktopTasks = quietProof === 'complete' ? [] : 'unavailable';
    return { kind: 'executor_stop', ...gate, executionQuiet: true, executionInventory: [],
      desktopInventory: desktopTasks, quietProof, controlEnabled: false };
  }

  /** Read the local stop command and return its receipt. */
  async function receive(request: IncomingMessage, response: ServerResponse) {
    if (request.method !== 'POST' || request.url !== '/stop') throw new Error('Unknown request');
    const input = readStopRequest(await body(request));
    const receipt = await stop(input);
    json(response, receipt);
  }

  /** Handle a control connection without exposing internal errors. */
  function incoming(request: IncomingMessage, response: ServerResponse) {
    /** Report that execution could not be proved quiet. */
    function failed() {
      const refusal = { error: 'Stop proof unavailable', controlEnabled: false };
      json(response, refusal, 400);
    }
    void receive(request, response).catch(failed);
  }
  const server = createServer(incoming);
  server.requestTimeout = 2000;
  server.listen(CONTROL_SOCKET);
  return { admit, desktopStarted };
}
