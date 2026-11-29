import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { uploadComputer, openComputerBridge } from '../../server/test/support/upload-computer.ts';
import { record } from '../src/http.ts';

it('mirrors real native command output before it exits', async () => {
  const computer = await uploadComputer();
  let socket: Awaited<ReturnType<typeof openComputerBridge>> | undefined;
  try {
    async function title() {
      return computer.exec('setpriv', '--reuid=1002', '--regid=1002', '--clear-groups',
        'env', 'DISPLAY=:1', 'xdotool', 'search', '--onlyvisible', '--name',
        '^Assistant terminal:', 'getwindowname');
    }
    await expect.poll(title).toBe('Assistant terminal: Idle');
    const widgetTest = readFileSync('apps/computer/test/terminal-window.py', 'utf8');
    const widgets = await computer.exec('setpriv', '--reuid=1002', '--regid=1002',
      '--clear-groups', 'env', 'DISPLAY=:1', '/usr/bin/python3', '-c', widgetTest);
    expect(widgets).toContain('PASS read-only terminal widgets');
    socket = await openComputerBridge(computer.url, computer.credential.value);
    const connected = socket;
    const reports: Record<string, unknown>[] = [];
    function report(bytes: Buffer) {
      const parsed: unknown = JSON.parse(bytes.toString());
      const value = record(parsed);
      reports.push(value);
      connected.send(JSON.stringify({ type: 'ack', sequence: value['sequence'],
        token: 'test-turn', expiresAt: Date.now() + 120_000 }));
    }
    connected.on('message', report);
    connected.send(JSON.stringify({ type: 'resume', since: 0 }));
    connected.send(JSON.stringify({ type: 'turn', id: 'terminal', conversationId: 'conversation',
      assistantId: 'assistant', executionMode: 'memory_free',
      text: 'TERMINAL_MIRROR_PROOF Please run a command that prints output.',
      token: 'test-turn', expiresAt: Date.now() + 120_000 }));
    await expect.poll(title, { timeout: 30_000 }).toBe('Assistant terminal: Running');
    await expect.poll(title, { timeout: 30_000 }).toBe('Assistant terminal: Idle');
    function completed() { return reports.some(turnCompleted); }
    await expect.poll(completed).toBe(true);
    const requests = await computer.requests();
    expect(requests).toContain('Terminal output is live');
    expect(requests).toContain('Terminal command finished');
    expect(JSON.stringify(reports)).not.toContain('Terminal output is live');
  } finally {
    socket?.terminate();
    await computer.close();
  }
}, 90_000);

function turnCompleted(report: Record<string, unknown>) {
  return report['type'] === 'agent.turn_completed';
}
