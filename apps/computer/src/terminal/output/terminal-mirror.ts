/** @file Maintain the read-only terminal's history of commands and visible output. */

import type { z } from 'zod';
import { terminalOutputFilter, maskTerminalOutput } from './terminal-output-filter.ts';
import { outputTail, terminalCommandLimit } from './history/terminal-output.ts';
import { commandActivityLabel } from '../../reports/command-label.ts';
import { redactCommand } from '../../reports/command-redaction.ts';
import { CodexItem, CodexNotification } from '../../codex/notifications/methods.ts';
import { terminalUpdate, type commandFields, type outputFields } from './terminal-update.ts';
import type { Turn } from '../../turns/input/turn-frame.types.ts';
import {
  TerminalOutputSource, type TerminalCommand, type TerminalSnapshot,
} from './history/terminal-snapshot.types.ts';

const runningLabel = 'Running';
const interruptedLabel = 'Interrupted';
const safeErrorName = 'Error';
const emptyOutput = '';
const hiddenOutput = '[Output hidden]';

type CommandFields = z.output<typeof commandFields>;
type OutputFields = z.output<typeof outputFields>;
type CommandRun = { turnId: string; startedAt: number };

/** Identify commands that have not yet finished. */
function runningCommand(command: TerminalCommand): boolean
{
  return command.result === runningLabel;
}

/** Describe the exit result and elapsed duration for the viewer. */
function commandResult(item: CommandFields, elapsedMs: number): string
{
  let result = interruptedLabel;
  if (typeof item['exitCode'] === 'number') {
    result = `Exit ${item['exitCode']}`;
  }
  const duration = item['durationMs'] ?? elapsedMs;
  if (typeof duration === 'number' && Number.isSafeInteger(duration) && duration >= 0) {
    result += ` · ${duration} ms`;
  }
  return result;
}

class TerminalMirror
{
  private turnId = '';
  private commands: TerminalCommand[] = [];
  private readonly snapshots = new Map<string, string>();
  private readonly executorCommands = new WeakSet<TerminalCommand>();
  private readonly streamedCommands = new WeakSet<TerminalCommand>();
  private readonly outputSource: TerminalOutputSource;
  private readonly filters = new WeakMap<TerminalCommand, ReturnType<typeof terminalOutputFilter>>();
  private readonly runs = new WeakMap<TerminalCommand, CommandRun>();
  private readonly publish: (snapshot: TerminalSnapshot) => void;

  /** Connect command updates to the selected output source. */
  constructor(publish: (snapshot: TerminalSnapshot) => void, source: TerminalOutputSource)
  {
    this.publish = publish;
    this.outputSource = source;
    this.changed();
  }

  /** Publish the visible command list and activity state after a change. */
  private changed(): void
  {
    const idle = !this.commands.some(runningCommand);
    const snapshot = { commands: this.commands, idle };
    this.publish(snapshot);
  }

  /** Record a running command for the turn that issued it. */
  private start(input: Turn, item: CommandFields): TerminalCommand | undefined
  {
    const id = item['id'];
    const text = item['command'];
    if (typeof id !== 'string' || typeof text !== 'string') {
      return;
    }
    for (const command of this.commands) {
      if (command.id === id && this.belongsToTurn(command, input.id)) {
        return command;
      }
    }
    const command = { id, command: commandActivityLabel(text), output: emptyOutput, result: runningLabel };
    const filter = terminalOutputFilter(process.env, text);
    this.filters.set(command, filter);
    const savedOutput = this.snapshots.get(`${input.id}:${id}`);
    if (savedOutput !== undefined) {
      command.output = this.maskedOutput(command, savedOutput);
      this.executorCommands.add(command);
    }
    const run = { turnId: input.id, startedAt: performance.now() };
    this.runs.set(command, run);
    this.commands.push(command);
    if (this.commands.length > terminalCommandLimit) {
      this.commands.shift();
    }
    const masked = this.mask.bind(this, command, text);
    void masked();
    return command;
  }

  /** Replace the displayed command with its reviewed label when available. */
  private async mask(command: TerminalCommand, text: string): Promise<void>
  {
    try {
      const preview = await redactCommand(text);
      if (!this.commands.includes(command)) {
        return;
      }
      if (preview) {
        command.command = preview;
      }
      this.changed();
    } catch (error) {
      // Keep command text and scanner errors out of logs; the fixed label stays visible.
      const name = error instanceof Error ? error.name : safeErrorName;
      const safeName = /^[A-Za-z][A-Za-z0-9]{0,60}$/u.test(name) ? name : safeErrorName;
      const failure = { event: 'terminal_mask_failed', name: safeName };
      const frame = JSON.stringify(failure);
      process.stderr.write(frame + '\n');
    }
  }

  /** Apply a relevant command or output notification to the display. */
  notification<Message>(input: Turn, message: Message): void
  {
    const event = terminalUpdate.parse(message);
    const params = event.params ?? {};
    const method = event['method'];
    if (method === CodexNotification.CommandOutputSnapshot) {
      this.snapshot(input.id, params);
      return;
    }
    if (method === CodexNotification.CommandOutputDelta) {
      this.output(input.id, params);
      return;
    }
    if (method !== CodexNotification.ItemStarted && method !== CodexNotification.ItemCompleted) {
      return;
    }
    const item = params.item ?? {};
    if (item['type'] !== CodexItem.CommandExecution) {
      return;
    }
    if (method === CodexNotification.ItemStarted && this.turnId !== input.id) {
      // Keep commands still running in other chats when a new request begins.
      this.commands = this.commands.filter(runningCommand);
      this.turnId = input.id;
    }
    const command = this.start(input, item);
    if (!command) {
      return;
    }
    if (method === CodexNotification.ItemCompleted) {
      this.complete(command, item);
    }
    this.changed();
  }

  /** Record the final status and duration of a command. */
  private complete(command: TerminalCommand, item: CommandFields): void
  {
    const output = item['aggregatedOutput'];
    // Keep checked streams because native final text may have lost a private-key header.
    if (this.outputSource === TerminalOutputSource.Native && typeof output === 'string'
      && !this.executorCommands.has(command) && !this.streamedCommands.has(command)) {
      command.output = this.maskedOutput(command, output);
    } else {
      this.flush(command);
    }
    const elapsed = this.elapsed(command);
    command.result = commandResult(item, elapsed);
  }

  /** Append new output to the matching command. */
  private output(turnId: string, params: OutputFields): void
  {
    // Wait for the supervisor's copy: only it knows the command's environment values.
    if (this.outputSource === TerminalOutputSource.Executor || typeof params['delta'] !== 'string') {
      return;
    }
    for (const command of this.commands) {
      if (command.id !== params['itemId'] || !this.belongsToTurn(command, turnId)
        || !runningCommand(command)) {
        continue;
      }
      if (this.executorCommands.has(command)) {
        return;
      }
      this.streamedCommands.add(command);
      const filter = this.filters.get(command);
      const output = filter?.append(params['delta']) ?? emptyOutput;
      command.output = outputTail(command.output + output);
      this.changed();
      return;
    }
  }

  /** Apply the latest executor output for this turn. */
  private snapshot(turnId: string, params: OutputFields): void
  {
    if (typeof params['itemId'] !== 'string' || typeof params['output'] !== 'string') {
      return;
    }
    const key = `${turnId}:${params['itemId']}`;
    const output = outputTail(maskTerminalOutput(params['output']));
    // Keep early output because the executor can write before Codex reports the command start.
    // Prefer its complete snapshots over Codex deltas, which repeat the same bytes.
    this.snapshots.set(key, output);
    if (this.snapshots.size > terminalCommandLimit) {
      const keys = this.snapshots.keys();
      const first = keys.next();
      const oldest = first.value;
      if (oldest !== undefined) {
        this.snapshots.delete(oldest);
      }
    }
    for (const command of this.commands) {
      // Accept final executor output even when native completion arrived on its other pipe first.
      if (command.id !== params['itemId'] || !this.belongsToTurn(command, turnId)
        || (!runningCommand(command) && params['complete'] !== true)) {
        continue;
      }
      command.output = this.maskedOutput(command, params['output']);
      this.executorCommands.add(command);
      this.changed();
      return;
    }
  }

  /** Filter sensitive output before it becomes visible. */
  private maskedOutput(command: TerminalCommand, output: string): string
  {
    const filter = this.filters.get(command);
    const masked = filter?.maskSnapshot(output) ?? hiddenOutput;
    return outputTail(masked);
  }

  /** Finish processing buffered characters when a command ends. */
  private flush(command: TerminalCommand): void
  {
    const filter = this.filters.get(command);
    const output = filter?.append('', true) ?? emptyOutput;
    command.output = outputTail(command.output + output);
  }

  /** Prevent output from another turn changing this command. */
  private belongsToTurn(command: TerminalCommand, turnId: string): boolean
  {
    const run = this.runs.get(command);
    return run?.turnId === turnId;
  }

  /** Measure how long the command has been running. */
  private elapsed(command: TerminalCommand): number
  {
    const run = this.runs.get(command);
    const startedAt = run?.startedAt ?? performance.now();
    return Math.round(performance.now() - startedAt);
  }

  /** Mark unfinished commands as interrupted when their turn ends. */
  end(turnId: string): void
  {
    let interrupted = false;
    for (const command of this.commands) {
      if (!this.belongsToTurn(command, turnId) || !runningCommand(command)) {
        continue;
      }
      this.flush(command);
      const item = {};
      const elapsed = this.elapsed(command);
      command.result = commandResult(item, elapsed);
      interrupted = true;
    }
    if (interrupted) {
      this.changed();
    }
  }
}

/** Create a terminal history for the selected stream of command output. */
export function terminalMirror(publish: (snapshot: TerminalSnapshot) => void,
  source: TerminalOutputSource = TerminalOutputSource.Native)
{
  return new TerminalMirror(publish, source);
}
