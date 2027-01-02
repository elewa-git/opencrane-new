/** @file Collect and filter executor output before forwarding it to the terminal. */

import { StringDecoder } from 'node:string_decoder';
import { ExecutorMethod } from '../../executor/requests.types.ts';
import { jsonObject, parseJson } from '../../json/message.ts';
import type { JsonObject } from '../../json/message.types.ts';
import { terminalOutputFilter } from './terminal-output-filter.ts';
import { outputTail, terminalCommandLimit } from './history/terminal-output.ts';
import type { ExecutorCommandOutput, ExecutorOutputBatch } from './history/terminal-output.types.ts';

const ExecutorNotification = {
  Output: 'process/output',
  Closed: 'process/closed',
} as const;

const OutputStream = {
  Standard: 'stdout',
  Error: 'stderr',
} as const;

type Command = {
  owner: symbol;
  processId: string;
  value: ExecutorCommandOutput;
  stdout: StringDecoder;
  stderr: StringDecoder;
  filters: Record<typeof OutputStream[keyof typeof OutputStream], ReturnType<typeof terminalOutputFilter>>;
  sequence: number;
};

/** Read the command text needed to identify sensitive output. */
function executorCommandText(params: JsonObject): string
{
  const argumentsValue = params['argv'];
  if (!Array.isArray(argumentsValue)) {
    return '';
  }
  let text = '';
  for (const argument of argumentsValue) {
    if (typeof argument === 'string') {
      text += argument + '\n';
    }
  }
  return text;
}

/** Combine the process environment with the command's own settings. */
function commandEnvironment(environment: NodeJS.ProcessEnv,
  params: JsonObject): NodeJS.ProcessEnv
{
  const values = jsonObject(params['env'] ?? {});
  const combined = { ...environment };
  for (const [name, value] of Object.entries(values)) {
    if (typeof value === 'string') {
      combined[name] = value;
    }
  }
  return combined;
}

/** Match a response to the owning connection and process. */
function findCommand(commands: Command[], owner: symbol,
  params: JsonObject): Command | undefined
{
  const sequence = params['seq'];
  if (typeof sequence !== 'number' || !Number.isSafeInteger(sequence)) {
    return;
  }
  for (const command of commands) {
    if (command.owner === owner && command.processId === params['processId']
      && sequence > command.sequence) {
      // Use each sequence number once so repeated frames cannot append output twice.
      command.sequence = sequence;
      return command;
    }
  }
  return;
}

/** Finish decoding both streams before publishing the final result. */
function finishOutput(command: Command): void
{
  const streams = [OutputStream.Standard, OutputStream.Error];
  for (const stream of streams) {
    const text = command[stream].end();
    const output = command.filters[stream].append(text, true);
    command.value.output = outputTail(command.value.output + output);
  }
  command.value.complete = true;
}

/** Return the display fields without exposing internal stream state. */
function displayedOutput(command: Command): ExecutorCommandOutput
{
  return command.value;
}

// Observe the existing executor stream before Codex attaches its command watcher.
// Keep full bounded snapshots so a busy desktop pipe can discard older frames.
/** Track the recent commands for the active executor connections. */
export function executorOutput(publish: (batch: ExecutorOutputBatch, immediate?: boolean) => void,
  environment: NodeJS.ProcessEnv = process.env)
{
  let commands: Command[] = [];
  /** Allocate output buffers and filters when a process starts. */
  function request(owner: symbol, request: JsonObject): void
  {
    if (request['method'] !== ExecutorMethod.Start) {
      return;
    }
    const params = jsonObject(request['params']);
    const metadata = jsonObject(params['metadata'] ?? {});
    const processId = params['processId'];
    const threadId = metadata['threadId'];
    const itemId = metadata['toolCallId'];
    if (typeof processId !== 'string' || typeof threadId !== 'string'
      || typeof itemId !== 'string') {
      return;
    }
    const commandText = executorCommandText(params);
    const secrets = commandEnvironment(environment, params);
    const filters = { stdout: terminalOutputFilter(secrets, commandText),
      stderr: terminalOutputFilter(secrets, commandText) };
    const value = { threadId, itemId, output: '' };
    const command = { owner, processId, value, stdout: new StringDecoder('utf8'),
      stderr: new StringDecoder('utf8'), filters, sequence: -1 };
    commands.push(command);
    if (commands.length > terminalCommandLimit) {
      commands.shift();
    }
  }
  /** Publish the latest visible command output as one batch. */
  function changed(immediate = false): void
  {
    const outputs = commands.map(displayedOutput);
    const batch = { outputs };
    publish(batch, immediate);
  }
  /** Apply process output or a completion notification to the correct command. */
  function response(owner: symbol, line: string): void
  {
    const message = jsonObject(parseJson(line));
    const method = message['method'];
    if (method !== ExecutorNotification.Output && method !== ExecutorNotification.Closed) {
      return;
    }
    const params = jsonObject(message['params']);
    if (method === ExecutorNotification.Closed) {
      const command = findCommand(commands, owner, params);
      if (command) {
        finishOutput(command);
        changed(true);
      }
      return;
    }
    const stream = params['stream'];
    const chunk = params['chunk'];
    if ((stream !== OutputStream.Standard && stream !== OutputStream.Error) || typeof chunk !== 'string') {
      return;
    }
    const command = findCommand(commands, owner, params);
    if (!command) {
      return;
    }
    const bytes = Buffer.from(chunk, 'base64');
    const text = command[stream].write(bytes);
    const output = command.filters[stream].append(text);
    command.value.output = outputTail(command.value.output + output);
    changed();
  }

  /** Forget the commands of a disconnected executor. */
  function close(owner: symbol): void
  {
    /** Keep commands belonging to other connections. */
    function otherOwner(command: Command)
    {
      return command.owner !== owner;
    }
    commands = commands.filter(otherOwner);
  }
  return { request, response, close };
}
