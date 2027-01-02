/** @file Keep each wake measurement attached to one action in the running Computer. */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { computerTemplate, podImage } from '../../tests/fixtures/computer/pod-template.ts';
import { instrumentWake } from './wake-bridge.ts';

/** Read the files used by the real Computer build. */
async function sources()
{
  const folder = new URL('../../apps/computer/src/', import.meta.url);
  const bridge = await readFile(new URL('bridge.ts', folder), 'utf8');
  const connection = await readFile(new URL('codex/codex-connection.ts', folder), 'utf8');
  const socket = await readFile(new URL('bridge/bridge-socket.ts', folder), 'utf8');
  return { bridge, connection, socket };
}

/** Check which process records each time and how many times the probe was installed. */
function expectMarker(source: string, name: string)
{
  const pattern = `latency: '${name}', at: Date.now()`;
  const segments = source.split(pattern);
  assert.equal(segments.length, 2, name);
}

async function recordsEachStageOnce()
{
  const { bridge, connection, socket } = await sources();
  const marked = instrumentWake(bridge, connection, socket);
  expectMarker(marked.bridge, 'codex_ready');
  expectMarker(marked.bridge, 'process_ready');
  expectMarker(marked.bridge, 'health_ready');
  expectMarker(marked.bridge, 'first_token');
  expectMarker(marked.connection, 'turn_start');
  expectMarker(marked.socket, 'bridge_connected');
  assert.match(marked.connection, /if \(method === 'turn\/start'\)/u);
  assert.match(marked.bridge, /if \(message\['method'\] === 'item\/agentMessage\/delta'\)/u);
}

async function refusesUnmeasurableRuns()
{
  const { bridge, connection, socket } = await sources();
  const missing = instrumentWake.bind(null, bridge, '', socket);
  const duplicate = instrumentWake.bind(null, bridge, connection, socket + socket);
  assert.throws(missing, /turn_start/u);
  assert.throws(duplicate, /bridge_connected/u);
}

async function keepsSandboxSettings()
{
  const source = new URL('../../apps/computer/sandbox-template.json', import.meta.url);
  const text = await readFile(source, 'utf8');
  const { template, computer, hostImage } = await computerTemplate();
  assert.deepEqual(template, JSON.parse(text));
  assert.match(hostImage, /^127\.0\.0\.1:5001\/opencrane\/computer@sha256:[a-f0-9]{64}$/u);
  assert.equal(podImage(hostImage), computer.image);
}

test('measure every wake stage in its owning process', recordsEachStageOnce);
test('stop when an action is missing or ambiguous', refusesUnmeasurableRuns);
test('use the pinned Computer image and preserve every sandbox setting', keepsSandboxSettings);
