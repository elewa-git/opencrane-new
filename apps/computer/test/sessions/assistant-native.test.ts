import { writeFile } from 'node:fs/promises';
import { assert, it } from 'vitest';
import type { WebSocket } from 'ws';
import { z } from 'zod';

import { until } from '@opencrane/authz/testing';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { openComputerBridge } from '../../../../tests/fixtures/computer/src/computer-bridge.ts';
import { uploadComputer } from '../../../../tests/fixtures/computer/src/upload-computer.ts';
import { parseJson } from '../../src/json/message.ts';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { memoryFreeExecution, readBridgeReport } from '../support/bridge-examples.ts';

const promptItem = z.record(z.string(), messageJsonSchema);
const promptFields = z.object({
  prompt_cache_key: z.string(),
  input: z.array(promptItem),
  instructions: z.optional(messageJsonSchema),
});
const modelRequest = promptFields.catchall(messageJsonSchema);
type Request = z.infer<typeof modelRequest>;
type TurnReport = ReturnType<typeof readBridgeReport>;
const personalAssistant = 'personal';
const InstructionRole = { Developer: 'developer', System: 'system' } as const;

function briefTurn(path: string)
{
  return {
    type: BridgeExample.Turn, id: 'brief-turn', conversationId: 'chat',
    assistantId: 'assistant', requesterId: 'alice', assistantKind: personalAssistant,
    executionMode: memoryFreeExecution, approvedPersona: 'Your name is Willow. Be warm and careful.',
    text: `UPLOAD_PDF_PROOF Read ${path} and tell me the project code.`,
    token: 'preparing', expiresAt: Date.now() + 60_000,
  };
}

function isTerminal(frame: TurnReport)
{
  return frame.type === BridgeExample.Completed || frame.type === BridgeExample.Failed;
}

function acknowledgeTurn(socket: WebSocket, frame: TurnReport)
{
  if (frame.type !== BridgeExample.Started) {
    return;
  }
  const acknowledgement = { type: BridgeExample.Acknowledge, sequence: frame.sequence,
    token: 'fixture-turn', model: 'gpt-6.1-sol', expiresAt: Date.now() + 60_000 };
  socket.send(JSON.stringify(acknowledgement));
}

async function captureRequests(computer: Awaited<ReturnType<typeof uploadComputer>>, name: string)
{
  const capture = await computer.requests();
  const directory = process.env['BRIEF_CAPTURE_DIRECTORY'];
  if (directory) {
    const options = { mode: 0o600 };
    await writeFile(`${directory}/${name}.jsonl`, capture, options);
  }
  return capture;
}

function lastRequest(capture: string)
{
  const trimmed = capture.trim();
  const lines = trimmed.split('\n');
  const line = lines.at(-1)!;
  return parseRequest(line);
}

function parseRequest(line: string)
{
  return modelRequest.parse(JSON.parse(line));
}

function expectBrief(request: Request, persona: string)
{
  assert.isString(request.prompt_cache_key);
  const instructions = [request.instructions];
  for (const item of request.input) {
    if (item['role'] === InstructionRole.Developer || item['role'] === InstructionRole.System) {
      instructions.push(item['content']);
    }
  }
  const modelInstructions = JSON.stringify(instructions);
  assert.include(modelInstructions, persona);
  assert.notInclude(modelInstructions, 'You are Codex');
  assert.include(modelInstructions, 'personal assistant');
  assert.include(modelInstructions, "You can reach the web through the organisation's gateway");
  assert.include(modelInstructions, 'When asked what you can do');
  assert.include(modelInstructions, "say plainly that you can reach the web through the organisation's gateway");
  assert.include(modelInstructions, '/workspace/artifacts');
  assert.include(modelInstructions, 'server checks and shares new or changed files');
}

async function checkSavedThread(computer: Awaited<ReturnType<typeof uploadComputer>>,
  turn: ReturnType<typeof briefTurn>, since: number)
{
  const before = await computer.requests();
  const trimmedBefore = before.trim();
  const beforeLines = trimmedBefore.split('\n');
  await computer.restart();
  const socket = await openComputerBridge(computer.url, computer.credential.value);
  let terminal: string | undefined;
  function receive(bytes: Buffer)
  {
    const frame = readBridgeReport(bytes);
    acknowledgeTurn(socket, frame);
    if (isTerminal(frame)) {
      terminal = frame.type;
    }
  }
  function finished()
  {
    return terminal !== undefined;
  }
  socket.on('message', receive);
  try {
    const resume = { type: BridgeExample.Resume, since };
    socket.send(JSON.stringify(resume));
    const nextTurn = { ...turn, id: 'brief-after-restart', expiresAt: Date.now() + 60_000 };
    socket.send(JSON.stringify(nextTurn));
    await until(finished, 30_000);
    assert.strictEqual(terminal, BridgeExample.Completed);
    const capture = await captureRequests(computer, 'saved-thread');
    const trimmed = capture.trim();
    const lines = trimmed.split('\n');
    const request = parseRequest(lines[beforeLines.length]!);
    assert.strictEqual(request.prompt_cache_key, lastRequest(before).prompt_cache_key);
    expectBrief(request, 'Your name is Cedar.');
    assert.notInclude(JSON.stringify(request), 'Your name is Willow.');
  } finally {
    socket.terminate();
  }
}

async function usesToolsWithTheReplacementSoul()
{
  // Exercise the installed bridge and templates; a source mount hides stale image pins.
  const fixtureOptions = { installedSource: true };
  const computer = await uploadComputer(true, '', fixtureOptions);
  const frames: TurnReport[] = [];
  let terminals = 0;
  let expectedTerminals = 1;
  const socket = await openComputerBridge(computer.url, computer.credential.value);
  function receive(bytes: Buffer)
  {
    const frame = readBridgeReport(bytes);
    frames.push(frame);
    if (isTerminal(frame)) {
      terminals++;
    }
    acknowledgeTurn(socket, frame);
  }
  function finished()
  {
    return terminals === expectedTerminals;
  }
  socket.on('message', receive);
  try {
    const version = await computer.exec('node', '/usr/local/bin/codex', '--version');
    assert.strictEqual(version, 'codex-cli 0.159.2');
    const path = '/workspace/uploads/chat/file/project.pdf.md';
    await computer.write(path, 'Project code: Willow-47.');
    const resume = { type: BridgeExample.Resume, since: 0 };
    socket.send(JSON.stringify(resume));
    const turn = briefTurn(path);
    socket.send(JSON.stringify(turn));
    await until(finished, 30_000);
    assert.strictEqual(frames.at(-1)?.type, BridgeExample.Completed);
    const capture = await captureRequests(computer, 'new-thread');
    const trimmedCapture = capture.trim();
    const lines = trimmedCapture.split('\n');
    const firstRequest = parseRequest(lines[0]!);
    expectBrief(firstRequest, 'Your name is Willow.');
    assert.include(capture, 'custom_tool_call_output');
    assert.include(capture, 'Project code: Willow-47.');
    assert.include(JSON.stringify(frames), 'The project code is Willow-47.');
    expectedTerminals = 2;
    const sameTurn = { ...turn, id: 'brief-same-persona' };
    socket.send(JSON.stringify(sameTurn));
    await until(finished, 30_000);
    assert.strictEqual(frames.at(-1)?.type, BridgeExample.Completed);
    const loadedCapture = await captureRequests(computer, 'loaded-thread');
    const loadedRequest = lastRequest(loadedCapture);
    expectBrief(loadedRequest, 'Your name is Willow.');
    assert.strictEqual(loadedRequest.prompt_cache_key, firstRequest.prompt_cache_key);
    expectedTerminals = 3;
    const nextTurn = { ...turn, id: 'brief-second', approvedPersona: 'Your name is Cedar.' };
    socket.send(JSON.stringify(nextTurn));
    await until(finished, 30_000);
    assert.strictEqual(frames.at(-1)?.type, BridgeExample.Completed);
    const nextCapture = await captureRequests(computer, 'resumed-thread');
    const trimmedNextCapture = nextCapture.trim();
    const nextLines = trimmedNextCapture.split('\n');
    const loadedLines = loadedCapture.trim();
    const loadedRequestLines = loadedLines.split('\n');
    const nextRequest = parseRequest(nextLines[loadedRequestLines.length]!);
    expectBrief(nextRequest, 'Your name is Cedar.');
    assert.strictEqual(nextRequest.prompt_cache_key, firstRequest.prompt_cache_key);
    assert.notInclude(JSON.stringify(nextRequest), 'Your name is Willow.');
    const sequence = Number(frames.at(-1)?.sequence);
    socket.terminate();
    await checkSavedThread(computer, nextTurn, sequence);
  } finally {
    socket.terminate();
    await computer.close();
  }
}
it('delivers the installed brief to new, loaded and resumed model turns',
  usesToolsWithTheReplacementSoul, 60_000);

async function keepsShellSocketBlockWithWebExchange()
{
  const computer = await uploadComputer();
  const script = `
import { workspaceProcess } from '/app/src/files/files.ts';
const command = ['/opt/python/bin/python', '/app/src/web/opencrane-web.py', '--session',
  'conversation', 'https://example.com'];
const refused = await workspaceProcess(command, Buffer.alloc(0));
const probe = ['import socket', 'try:', '    socket.socket()', '    print("opened")',
  'except PermissionError:', '    print("blocked")'].join('\\n');
const directArgv = ['/opt/python/bin/python', '-c', probe];
const direct = await workspaceProcess(directArgv, Buffer.alloc(0));
const result = { webExit: refused.exitCode, socketExit: direct.exitCode,
  socketOutput: direct.output.toString('utf8') };
process.stdout.write(JSON.stringify(result));
`;
  try {
    const output = await computer.exec('node', '--experimental-strip-types',
      '--input-type=module', '-e', script);
    const result = parseJson(output);
    assert.deepEqual(result, { webExit: 1, socketExit: 0, socketOutput: 'blocked\n' });
    const responseNames = await computer.exec('ls', '/run/computer-web/responses');
    assert.match(responseNames, /^[a-f0-9-]{36}\.json$/u);
  } finally {
    await computer.close();
  }
}
it('keeps direct shell sockets blocked while a supervised web request reaches the bridge',
  keepsShellSocketBlockWithWebExchange, 60_000);
