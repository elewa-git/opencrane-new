import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { assert, expect, it } from 'vitest';

import { terminalSessionSecret } from '../../../../infra/dev-stack/terminal-masking-example.ts';
import { openComputerBridge } from '../../../../tests/fixtures/computer/src/computer-bridge.ts';
import { uploadComputer } from '../../../../tests/fixtures/computer/src/upload-computer.ts';
import { screenshotDesktop } from '../../../server/test/support/desktop/screenshot-desktop.ts';
import { BridgeExample } from '../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { memoryFreeExecution, readBridgeReport } from '../support/bridge-examples.ts';

type TerminalReport = ReturnType<typeof readBridgeReport>;

const plainOutput = { liveText: 'Terminal output is live', finalText: 'Terminal command finished' };
const maskedOutput = { liveText: 'Ordinary output is readable', finalText: 'Normal command finished' };
const idleTitle = 'Assistant terminal: Idle';
const activeTitle = 'Assistant terminal: Running';

async function mirrorsNativeCommandOutput(maskSecrets = false)
{
  const environment = { SESSION_SECRET: terminalSessionSecret };
  const fixtureOptions = { installedSource: true, environment };
  const computer = await uploadComputer(true, '', fixtureOptions);
  let socket: Awaited<ReturnType<typeof openComputerBridge>> | undefined;
  try {
    async function title()
    {
      return computer.exec('setpriv', '--reuid=1002', '--regid=1002', '--clear-groups',
        'env', 'DISPLAY=:1', 'xdotool', 'search', '--onlyvisible', '--name',
        '^Assistant terminal:', 'getwindowname');
    }
    const openingTitle = expect.poll(title);
    await openingTitle.toBe(idleTitle);
    const widgetPath = 'apps/computer/test/qualification/desktop/terminal-window.py';
    const widgetTest = readFileSync(widgetPath, 'utf8');
    const widgets = await computer.exec('setpriv', '--reuid=1002', '--regid=1002',
      '--clear-groups', 'env', 'DISPLAY=:1', '/usr/bin/python3', '-c', widgetTest);
    assert.include(widgets, 'PASS read-only terminal widgets');
    socket = await openComputerBridge(computer.url, computer.credential.value);
    const connected = socket;
    const reports: TerminalReport[] = [];
    const finished = Promise.withResolvers<void>();
    function report(bytes: Buffer)
    {
      const value = readBridgeReport(bytes);
      reports.push(value);
      if (value.type === BridgeExample.Completed) {
        finished.resolve();
      }
      const acknowledgement = { type: BridgeExample.Acknowledge, sequence: value.sequence,
        token: 'test-turn', expiresAt: Date.now() + 120_000 };
      connected.send(JSON.stringify(acknowledgement));
    }
    connected.on('message', report);
    const resume = { type: BridgeExample.Resume, since: 0 };
    connected.send(JSON.stringify(resume));
    let text = 'TERMINAL_MIRROR_PROOF Please run a command that prints output.';
    if (maskSecrets) {
      text = 'TERMINAL_MASKING_PROOF Print a dummy API key, bearer token and session secret.';
    }
    const turn = { type: BridgeExample.Turn, id: 'terminal', conversationId: 'conversation',
      assistantId: 'assistant', executionMode: memoryFreeExecution,
      text,
      token: 'test-turn', expiresAt: Date.now() + 120_000 };
    connected.send(JSON.stringify(turn));
    const commandProgress = { timeout: 30_000 };
    const activeCommand = expect.poll(title, commandProgress);
    await activeCommand.toBe(activeTitle);
    let displayed = '';
    async function liveOutput()
    {
      displayed = await displayedOutput(computer);
      return displayed;
    }
    const liveProgress = { timeout: 3000 };
    const { liveText, finalText } = maskSecrets ? maskedOutput : plainOutput;
    const commandOutput = expect.poll(liveOutput, liveProgress);
    await commandOutput.toContain(liveText);
    assert.include(displayed, 'Running');
    assert.notInclude(displayed, finalText);
    if (maskSecrets) {
      const binaryOutput = expect.poll(liveOutput, liveProgress);
      await binaryOutput.toContain('[Binary output hidden]');
      checkMaskedText(displayed);
    }
    const completedTitle = expect.poll(title, commandProgress);
    await completedTitle.toBe(idleTitle);
    const result = await displayedOutput(computer);
    assert.include(result, finalText);
    assert.match(result, /Exit 0 · [0-9]+ ms/u);
    await finished.promise;
    await checkCommandRecords(computer, reports, maskSecrets);

  } finally {
    socket?.terminate();
    await computer.close();
  }
}
async function checkCommandRecords(
  computer: Awaited<ReturnType<typeof uploadComputer>>,
  reports: TerminalReport[], maskSecrets: boolean,
)
{
  const requests = await computer.requests();
  const { liveText, finalText } = maskSecrets ? maskedOutput : plainOutput;
  assert.include(requests, liveText);
  assert.include(requests, finalText);
  assert.notInclude(JSON.stringify(reports), liveText);
  if (maskSecrets) {
    checkMaskedText(await displayedOutput(computer));
    checkNoSecrets(JSON.stringify(reports));
    const execute = promisify(execFile);
    const args = ['logs', computer.containerId];
    const logs = await execute('docker', args);
    checkNoSecrets(logs.stdout + logs.stderr);
    await captureMaskedDesktop(computer);
  }
}

async function captureMaskedDesktop(computer: Awaited<ReturnType<typeof uploadComputer>>)
{
  const script = `from PIL import ImageGrab
import base64, io
picture = ImageGrab.grab(xdisplay=':1')
output = io.BytesIO()
picture.save(output, format='PNG')
pixels = output.getvalue()
encoded = base64.b64encode(pixels)
text = encoded.decode()
print(text)
`;
  const encoded = await computer.exec('setpriv', '--reuid=1002', '--regid=1002', '--clear-groups',
    'env', 'DISPLAY=:1', '/opt/python/bin/python3', '-c', script);
  const output = 'apps/computer/.state/terminal-masking';
  const options = { recursive: true };
  await mkdir(output, options);
  const pixels = Buffer.from(encoded, 'base64');
  await writeFile(`${output}/native.png`, pixels);
}

async function mirrorsOrdinaryOutput()
{
  await mirrorsNativeCommandOutput();
}
it('mirrors real native command output before it exits', mirrorsOrdinaryOutput, 90_000);

async function masksNativeSecrets()
{
  await mirrorsNativeCommandOutput(true);
}
it('hides native secrets in the live desktop, completed desktop, reports and logs',
  masksNativeSecrets, 90_000);

function checkNoSecrets(text: string)
{
  assert.notInclude(text, `sk-proj-${'aB7'.repeat(20)}`);
  assert.notInclude(text, 'dummy-bearer-value');
  assert.notInclude(text, terminalSessionSecret);
  assert.notInclude(text, 'dummy-private-content');
  assert.notInclude(text, 'eyJhbGciOiJIUzI1NiJ9');
}

function checkMaskedText(text: string)
{
  assert.include(text, 'API key: [hidden]');
  assert.include(text, 'Session secret: [hidden]');
  assert.include(text, 'JWT: [hidden]');
  assert.include(text, '[Long line hidden]');
  assert.include(text, '[Binary output hidden]');
  checkNoSecrets(text);
}

async function displayedOutput(computer: Awaited<ReturnType<typeof uploadComputer>>)
{
  await computer.exec('setpriv', '--reuid=1002', '--regid=1002', '--clear-groups',
    'env', 'DISPLAY=:1', 'xdotool', 'mousemove', '100', '200', 'click', '1',
    'key', 'ctrl+Home', 'ctrl+shift+End', 'ctrl+c');
  const readClipboard = `import tkinter as tk
root = tk.Tk()
root.withdraw()
print(root.clipboard_get())
root.destroy()
`;
  return computer.exec('setpriv', '--reuid=1002', '--regid=1002', '--clear-groups',
    'env', 'DISPLAY=:1', '/usr/bin/python3', '-c', readClipboard);
}

async function keepsStandaloneDesktopIdle()
{
  const desktop = await screenshotDesktop();
  try {
    async function title()
    {
      return desktop.exec('setpriv', '--reuid=1002', '--regid=1002', '--clear-groups',
        'env', 'DISPLAY=:1', 'xdotool', 'search', '--onlyvisible', '--name',
        '^Assistant terminal:', 'getwindowname');
    }
    const desktopTitle = expect.poll(title);
    await desktopTitle.toBe(idleTitle);
  } finally {
    await desktop.close();
  }
}
it('keeps the standalone desktop terminal open with an idle message',
  keepsStandaloneDesktopIdle, 60_000);

async function keepsLongPdfTextForTheModel()
{
  const environment = { SESSION_SECRET: terminalSessionSecret };
  const fixtureOptions = { installedSource: true, environment };
  const computer = await uploadComputer(true, '', fixtureOptions);
  let socket: Awaited<ReturnType<typeof openComputerBridge>> | undefined;
  try {
    const path = '/workspace/uploads/chat/file/project.pdf.md';
    const longText = 'Project code: Willow-47. ' + 'x'.repeat(5000)
      + ` Session secret: ${terminalSessionSecret}`;
    await computer.write(path, longText);
    socket = await openComputerBridge(computer.url, computer.credential.value);
    const connected = socket;
    const finished = Promise.withResolvers<TerminalReport>();
    const reports: TerminalReport[] = [];
    function receive(bytes: Buffer)
    {
      const frame = readBridgeReport(bytes);
      reports.push(frame);
      const acknowledgement = { type: BridgeExample.Acknowledge, sequence: frame.sequence,
        token: 'test-turn', expiresAt: Date.now() + 60_000 };
      connected.send(JSON.stringify(acknowledgement));
      if (frame.type === BridgeExample.Completed || frame.type === BridgeExample.Failed) {
        finished.resolve(frame);
      }
    }
    connected.on('message', receive);
    const resume = { type: BridgeExample.Resume, since: 0 };
    connected.send(JSON.stringify(resume));
    const turn = { type: BridgeExample.Turn, id: 'long-pdf', conversationId: 'chat',
      assistantId: 'assistant', executionMode: memoryFreeExecution,
      text: `UPLOAD_PDF_PROOF Read ${path} and tell me the project code.`,
      token: 'test-turn', expiresAt: Date.now() + 60_000 };
    connected.send(JSON.stringify(turn));
    const completed = await finished.promise;
    assert.strictEqual(completed.type, BridgeExample.Completed);
    const requests = await computer.requests();
    assert.include(requests, 'custom_tool_call_output');
    assert.include(requests, longText);
    let answer: string | undefined;
    for (const report of reports) {
      if (report.type === BridgeExample.Message) {
        answer = report.text;
      }
    }
    assert.strictEqual(answer, 'The project code is Willow-47.');
    const displayed = await displayedOutput(computer);
    assert.include(displayed, '[Long line hidden]');
    assert.notInclude(displayed, longText);
    checkNoSecrets(displayed);
    checkNoSecrets(JSON.stringify(reports));
    const execute = promisify(execFile);
    const argumentsValue = ['logs', computer.containerId];
    const logs = await execute('docker', argumentsValue);
    checkNoSecrets(logs.stdout + logs.stderr);
  } finally {
    socket?.terminate();
    await computer.close();
  }
}
it('keeps long extracted PDF text unchanged for the model while masking the desktop',
  keepsLongPdfTextForTheModel, 60_000);
