import { terminalOutputFilter } from './terminal-output-filter.ts';
import { StringDecoder } from 'node:string_decoder';
import { record } from '../../codex/http.ts';
import { outputTail, terminalCommandLimit, type ExecutorCommandOutput,
  type ExecutorOutputBatch } from './terminal-output.ts';

type Command = {
  owner: symbol;
  processId: string;
  value: ExecutorCommandOutput;
  stdout: StringDecoder;
  stderr: StringDecoder;
  filters: Record<'stdout' | 'stderr', ReturnType<typeof terminalOutputFilter>>;
  sequence: number;
};

function executorCommandText(params: Record<string, unknown>): string {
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

function commandEnvironment(environment: NodeJS.ProcessEnv,
  params: Record<string, unknown>): NodeJS.ProcessEnv {
  const values = record(params['env'] ?? {});
  const combined = { ...environment };
  for (const [name, value] of Object.entries(values)) {
    if (typeof value === 'string') {
      combined[name] = value;
    }
  }
  return combined;
}

function findCommand(commands: Command[], owner: symbol,
  params: Record<string, unknown>): Command | undefined {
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

function finishOutput(command: Command): void {
  const streams = ['stdout', 'stderr'] as const;
  for (const stream of streams) {
    const text = command[stream].end();
    const output = command.filters[stream].append(text, true);
    command.value.output = outputTail(command.value.output + output);
  }
  command.value.complete = true;
}

// Observe the existing executor stream before Codex attaches its command watcher.
// Keep full bounded snapshots so a busy desktop pipe can discard older frames.
export function executorOutput(publish: (batch: ExecutorOutputBatch, immediate?: boolean) => void,
  environment: NodeJS.ProcessEnv = process.env) {
  let commands: Command[] = [];
  function request(owner: symbol, request: Record<string, unknown>): void {
    if (request['method'] !== 'process/start') {
      return;
    }
    const params = record(request['params']);
    const metadata = record(params['metadata'] ?? {});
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
  function changed(immediate = false): void {
    function value(command: Command) {
      return command.value;
    }
    const outputs = commands.map(value);
    const batch = { outputs };
    publish(batch, immediate);
  }
  function response(owner: symbol, line: string): void {
    const message = record(JSON.parse(line));
    const method = message['method'];
    if (method !== 'process/output' && method !== 'process/closed') {
      return;
    }
    const params = record(message['params']);
    if (method === 'process/closed') {
      const command = findCommand(commands, owner, params);
      if (command) {
        finishOutput(command);
        changed(true);
      }
      return;
    }
    const stream = params['stream'];
    const chunk = params['chunk'];
    if ((stream !== 'stdout' && stream !== 'stderr') || typeof chunk !== 'string') {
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

  function close(owner: symbol): void {
    function otherOwner(command: Command) {
      return command.owner !== owner;
    }
    commands = commands.filter(otherOwner);
  }
  return { request, response, close };
}
