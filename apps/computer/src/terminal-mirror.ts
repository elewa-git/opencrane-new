import { outputTail, terminalCommandLimit } from './terminal-output.ts';
import { commandActivityLabel } from './command-label.ts';
import { redactCommand } from './command-redaction.ts';
import { record } from './http.ts';
import type { Turn } from './turn-frame.ts';

type TerminalCommand = {
  id: string;
  command: string;
  output: string;
  result: string;
};
export type TerminalSnapshot = { commands: TerminalCommand[]; idle: boolean };

function commandResult(item: Record<string, unknown>, elapsedMs: number): string {
  let result = 'Interrupted';
  if (typeof item['exitCode'] === 'number') result = `Exit ${item['exitCode']}`;
  const duration = item['durationMs'] ?? elapsedMs;
  if (typeof duration === 'number' && Number.isSafeInteger(duration) && duration >= 0) {
    result += ` · ${duration} ms`;
  }
  return result;
}

class TerminalMirror {
  private turnId = '';
  private commands: TerminalCommand[] = [];
  private readonly snapshots = new Map<string, string>();
  private readonly executorCommands = new WeakSet<TerminalCommand>();
  private readonly starts = new WeakMap<TerminalCommand, number>();
  private readonly publish: (snapshot: TerminalSnapshot) => void;

  constructor(publish: (snapshot: TerminalSnapshot) => void) {
    this.publish = publish;
    this.changed();
  }

  private changed(): void {
    function running(command: TerminalCommand) { return command.result === 'Running'; }
    const idle = !this.commands.some(running);
    const snapshot = { commands: this.commands, idle };
    this.publish(snapshot);
  }

  private start(input: Turn, item: Record<string, unknown>): TerminalCommand | undefined {
    const id = item['id'];
    const text = item['command'];
    if (typeof id !== 'string' || typeof text !== 'string') return;
    if (this.turnId !== input.id) {
      this.turnId = input.id;
      this.commands = [];
    }
    for (const command of this.commands) {
      if (command.id === id) return command;
    }
    const command = { id, command: commandActivityLabel(text), output: '', result: 'Running' };
    const savedOutput = this.snapshots.get(`${input.id}:${id}`);
    if (savedOutput !== undefined) {
      command.output = savedOutput;
      this.executorCommands.add(command);
    }
    this.starts.set(command, performance.now());
    this.commands.push(command);
    if (this.commands.length > terminalCommandLimit) this.commands.shift();
    const masked = this.mask.bind(this, command, text);
    void masked();
    return command;
  }

  private async mask(command: TerminalCommand, text: string): Promise<void> {
    try {
      const preview = await redactCommand(text);
      if (!this.commands.includes(command)) return;
      if (preview) command.command = preview;
      this.changed();
    } catch (error) {
      // Keep command text and scanner errors out of logs; the fixed label stays visible.
      const name = error instanceof Error ? error.name : 'Error';
      const safeName = /^[A-Za-z][A-Za-z0-9]{0,60}$/u.test(name) ? name : 'Error';
      const failure = { event: 'terminal_mask_failed', name: safeName };
      const frame = JSON.stringify(failure);
      process.stderr.write(frame + '\n');
    }
  }

  notification(input: Turn, event: Record<string, unknown>): void {
    const params = record(event['params'] ?? {});
    const method = event['method'];
    if (method === 'item/commandExecution/outputSnapshot') {
      this.snapshot(input.id, params);
      return;
    }
    if (method === 'item/commandExecution/outputDelta') {
      this.output(input.id, params);
      return;
    }
    if (method !== 'item/started' && method !== 'item/completed') return;
    const item = record(params['item'] ?? {});
    if (item['type'] !== 'commandExecution') return;
    const command = this.start(input, item);
    if (!command) return;
    if (method === 'item/completed') {
      const output = item['aggregatedOutput'];
      if (typeof output === 'string') command.output = outputTail(output);
      const elapsed = Math.round(performance.now() - (this.starts.get(command) ?? performance.now()));
      command.result = commandResult(item, elapsed);
    }
    this.changed();
  }

  private output(turnId: string, params: Record<string, unknown>): void {
    if (turnId !== this.turnId || typeof params['delta'] !== 'string') return;
    for (const command of this.commands) {
      if (command.id !== params['itemId'] || command.result !== 'Running') continue;
      if (this.executorCommands.has(command)) return;
      command.output = outputTail(command.output + params['delta']);
      this.changed();
      return;
    }
  }

  private snapshot(turnId: string, params: Record<string, unknown>): void {
    if (typeof params['itemId'] !== 'string' || typeof params['output'] !== 'string') return;
    const key = `${turnId}:${params['itemId']}`;
    const output = outputTail(params['output']);
    this.snapshots.set(key, output);
    if (this.snapshots.size > terminalCommandLimit) {
      const oldest = this.snapshots.keys().next().value;
      if (oldest !== undefined) this.snapshots.delete(oldest);
    }
    if (turnId !== this.turnId) return;
    for (const command of this.commands) {
      if (command.id !== params['itemId'] || command.result !== 'Running') continue;
      command.output = output;
      this.executorCommands.add(command);
      this.changed();
      return;
    }
  }

  end(turnId: string): void {
    if (turnId !== this.turnId) return;
    for (const command of this.commands) {
      if (command.result === 'Running') command.result = 'Interrupted';
    }
    this.changed();
  }
}

export function terminalMirror(publish: (snapshot: TerminalSnapshot) => void) {
  return new TerminalMirror(publish);
}
