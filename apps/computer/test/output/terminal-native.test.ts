import { terminalSessionSecret } from '../../../../infra/dev-stack/terminal-masking-example.ts';
import { screenshotDesktop } from '../../../server/test/support/screenshot-desktop.ts';
import { expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { openComputerBridge } from '../../../../tests/fixtures/computer/src/computer-bridge.ts';
import { uploadComputer } from '../../../../tests/fixtures/computer/src/upload-computer.ts';
import { record } from '../../src/codex/http.ts';

async function mirrorsNativeCommandOutput(maskSecrets = false) {
  const environment = { SESSION_SECRET: terminalSessionSecret };
  const fixtureOptions = { installedSource: true, environment };
  const computer = await uploadComputer(true, '', fixtureOptions);
  let socket: Awaited<ReturnType<typeof openComputerBridge>> | undefined;
  try {
    async function title() {
      return computer.exec('setpriv', '--reuid=1002', '--regid=1002', '--clear-groups',
        'env', 'DISPLAY=:1', 'xdotool', 'search', '--onlyvisible', '--name',
        '^Assistant terminal:', 'getwindowname');
    }
    await expect.poll(title).toBe('Assistant terminal: Idle');
    const widgetTest = readFileSync('apps/computer/test/qualification/desktop/terminal-window.py', 'utf8');
    const widgets = await computer.exec('setpriv', '--reuid=1002', '--regid=1002',
      '--clear-groups', 'env', 'DISPLAY=:1', '/usr/bin/python3', '-c', widgetTest);
    expect(widgets).toContain('PASS read-only terminal widgets');
    socket = await openComputerBridge(computer.url, computer.credential.value);
    const connected = socket;
    const reports: Record<string, unknown>[] = [];
    const finished = Promise.withResolvers<void>();
    function report(bytes: Buffer) {
      const frame = bytes.toString();
      const parsed: unknown = JSON.parse(frame);
      const value = record(parsed);
      reports.push(value);
      if (turnCompleted(value)) {
        finished.resolve();
      }
      const acknowledgement = { type: 'ack', sequence: value['sequence'],
        token: 'test-turn', expiresAt: Date.now() + 120_000 };
      connected.send(JSON.stringify(acknowledgement));
    }
    connected.on('message', report);
    const resume = { type: 'resume', since: 0 };
    connected.send(JSON.stringify(resume));
    let text = 'TERMINAL_MIRROR_PROOF Please run a command that prints output.';
    if (maskSecrets) {
      text = 'TERMINAL_MASKING_PROOF Print a dummy API key, bearer token and session secret.';
    }
    const turn = { type: 'turn', id: 'terminal', conversationId: 'conversation',
      assistantId: 'assistant', executionMode: 'memory_free',
      text,
      token: 'test-turn', expiresAt: Date.now() + 120_000 };
    connected.send(JSON.stringify(turn));
    const commandProgress = { timeout: 30_000 };
    await expect.poll(title, commandProgress).toBe('Assistant terminal: Running');
    let displayed = '';
    async function liveOutput() {
      displayed = await displayedOutput(computer);
      return displayed;
    }
    const liveProgress = { timeout: 3000 };
    const liveText = maskSecrets ? 'Ordinary output is readable' : 'Terminal output is live';
    const finalText = maskSecrets ? 'Normal command finished' : 'Terminal command finished';
    await expect.poll(liveOutput, liveProgress).toContain(liveText);
    expect(displayed).toContain('Running');
    expect(displayed).not.toContain(finalText);
    if (maskSecrets) {
      await expect.poll(liveOutput, liveProgress).toContain('[Binary output hidden]');
      checkMaskedText(displayed);
    }
    await expect.poll(title, commandProgress).toBe('Assistant terminal: Idle');
    const result = await displayedOutput(computer);
    expect(result).toContain(finalText);
    expect(result).toMatch(/Exit 0 · [0-9]+ ms/u);
    await finished.promise;
    await checkCommandRecords(computer, reports, maskSecrets);

  } finally {
    socket?.terminate();
    await computer.close();
  }
}
async function checkCommandRecords(computer: Awaited<ReturnType<typeof uploadComputer>>,
  reports: Record<string, unknown>[], maskSecrets: boolean) {
  const requests = await computer.requests();
  const liveText = maskSecrets ? 'Ordinary output is readable' : 'Terminal output is live';
  const finalText = maskSecrets ? 'Normal command finished' : 'Terminal command finished';
  expect(requests).toContain(liveText);
  expect(requests).toContain(finalText);
  expect(JSON.stringify(reports)).not.toContain(liveText);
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

async function captureMaskedDesktop(computer: Awaited<ReturnType<typeof uploadComputer>>) {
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

async function mirrorsOrdinaryOutput() {
  await mirrorsNativeCommandOutput();
}
it('mirrors real native command output before it exits', mirrorsOrdinaryOutput, 90_000);

async function masksNativeSecrets() {
  await mirrorsNativeCommandOutput(true);
}
it('hides native secrets in the live desktop, completed desktop, reports and logs',
  masksNativeSecrets, 90_000);

function checkNoSecrets(text: string) {
  expect(text).not.toContain(`sk-proj-${'aB7'.repeat(20)}`);
  expect(text).not.toContain('dummy-bearer-value');
  expect(text).not.toContain(terminalSessionSecret);
  expect(text).not.toContain('dummy-private-content');
  expect(text).not.toContain('eyJhbGciOiJIUzI1NiJ9');
}

function checkMaskedText(text: string) {
  expect(text).toContain('API key: [hidden]');
  expect(text).toContain('Session secret: [hidden]');
  expect(text).toContain('JWT: [hidden]');
  expect(text).toContain('[Long line hidden]');
  expect(text).toContain('[Binary output hidden]');
  checkNoSecrets(text);
}

function turnCompleted(report: Record<string, unknown>) {
  return report['type'] === 'agent.turn_completed';
}

async function displayedOutput(computer: Awaited<ReturnType<typeof uploadComputer>>) {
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

async function keepsStandaloneDesktopIdle() {
  const desktop = await screenshotDesktop();
  try {
    async function title() {
      return desktop.exec('setpriv', '--reuid=1002', '--regid=1002', '--clear-groups',
        'env', 'DISPLAY=:1', 'xdotool', 'search', '--onlyvisible', '--name',
        '^Assistant terminal:', 'getwindowname');
    }
    await expect.poll(title).toBe('Assistant terminal: Idle');
  } finally {
    await desktop.close();
  }
}
it('keeps the standalone desktop terminal open with an idle message',
  keepsStandaloneDesktopIdle, 60_000);

async function keepsLongPdfTextForTheModel() {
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
    const finished = Promise.withResolvers<Record<string, unknown>>();
    const reports: Record<string, unknown>[] = [];
    function receive(bytes: Buffer) {
      const line = bytes.toString();
      const parsed: unknown = JSON.parse(line);
      const frame = record(parsed);
      reports.push(frame);
      const acknowledgement = { type: 'ack', sequence: frame['sequence'],
        token: 'test-turn', expiresAt: Date.now() + 60_000 };
      connected.send(JSON.stringify(acknowledgement));
      if (frame['type'] === 'agent.turn_completed' || frame['type'] === 'agent.turn_failed') {
        finished.resolve(frame);
      }
    }
    connected.on('message', receive);
    const resume = { type: 'resume', since: 0 };
    connected.send(JSON.stringify(resume));
    const turn = { type: 'turn', id: 'long-pdf', conversationId: 'chat',
      assistantId: 'assistant', executionMode: 'memory_free',
      text: `UPLOAD_PDF_PROOF Read ${path} and tell me the project code.`,
      token: 'test-turn', expiresAt: Date.now() + 60_000 };
    connected.send(JSON.stringify(turn));
    const completed = await finished.promise;
    expect(completed['type']).toBe('agent.turn_completed');
    const requests = await computer.requests();
    expect(requests).toContain('custom_tool_call_output');
    expect(requests).toContain(longText);
    let answer: unknown;
    for (const report of reports) {
      if (report['type'] === 'agent.message_completed') {
        answer = report['text'];
      }
    }
    expect(answer).toBe('The project code is Willow-47.');
    const displayed = await displayedOutput(computer);
    expect(displayed).toContain('[Long line hidden]');
    expect(displayed).not.toContain(longText);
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
