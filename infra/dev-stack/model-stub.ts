// Dev-stack qualification only: this process never contacts an external provider.
import { appendFileSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { MemoryModelInput } from './memory-tool-model.ts';
import type { stageBModelCall } from './stage-b-model.ts';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
const approvalRevision = process.env['MODEL_STUB_MCP_REVISION'];
const approvalGeneration = process.env['MODEL_STUB_MCP_GENERATION'];
const calls: Array<{ body: string; requestId: string }> = [];
let modelRequests = 0;
const providerCounts = { managed: 0, other: 0 };
const memoryHash = createHash('sha256');
memoryHash.update('memory');
const memoryDigest = memoryHash.digest('hex');
const memoryServerKey = `oc_${memoryDigest.slice(0, 10)}`;
function countProviderRequest(authorization: string | undefined) {
  const file = process.env['MODEL_STUB_MANAGED_FILE'];
  let value: string | undefined;
  try {
    if (file) value = readFileSync(file, 'utf8');
  } catch {
    // Allow the stub to start before setup saves its credential.
  }
  if (value && authorization === `Bearer ${value}`) {
    providerCounts.managed++;
  } else {
    providerCounts.other++;
  }
}
function refusesProviderKey(authorization: string | undefined) {
  if (process.env['MODEL_STUB_REQUIRE_KEY'] !== '1') return false;
  const file = process.env['MODEL_STUB_MANAGED_FILE'];
  if (!file) return true;
  const value = readFileSync(file, 'utf8').trim();
  return !value || authorization !== `Bearer ${value}`;
}
interface ModelInput {
  type?: string;
  role?: string;
  content?: unknown;
  output?: unknown;
}
interface ModelRequest {
  model?: string;
  stream?: boolean;
  input?: ModelInput[] | string;
}
function isModelInput(value: unknown): value is ModelInput {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  if ('type' in value && typeof value.type !== 'string') {
    return false;
  }
  return !('role' in value) || typeof value.role === 'string';
}
/** Check the model name before including it in the completion event. */
function isModelRequest(value: unknown): value is ModelRequest {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  if ('model' in value && typeof value.model !== 'string') {
    return false;
  }
  if ('stream' in value && typeof value.stream !== 'boolean') {
    return false;
  }
  if (!('input' in value) || typeof value.input === 'string') {
    return true;
  }
  return Array.isArray(value.input) && value.input.every(isModelInput);
}
function requestInputs(request: ModelRequest): ModelInput[] {
  if (typeof request.input === 'string') {
    const message = { type: 'message', role: 'user', content: request.input };
    return [message];
  }
  return request.input ?? [];
}

function messageContentText(content: unknown): string {
  let text = '';
  if (typeof content === 'string') {
    text = content;
  } else if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (typeof part === 'object' && part !== null && 'text' in part
        && typeof part.text === 'string') {
        parts.push(part.text);
      }
    }
    text = parts.join('\n');
  }
  return text;
}

function currentPrompt(text: string): string {
  // Keep earlier Memory exchanges from repeating a fixture's file or shell action.
  const marker = '\n\nNew message:\n';
  const offset = text.lastIndexOf(marker);
  if (offset >= 0) {
    return text.slice(offset + marker.length);
  }
  return text;
}

async function localFileExample(prompt: string, request: unknown, hasOutput: boolean) {
  if (prompt.includes('CHAT_LINKS_PROOF')) {
    const example = await import('./chat-links-model.ts');
    const text = example.chatLinksText;
    if (hasOutput) {
      return { text };
    }
    return { text, call: example.chatLinksFileCall() };
  }
  const example = await import('./file-sharing-model.ts');
  return example.fileSharingExample(prompt, request, hasOutput);
}
function isUserMessage(item: ModelInput): boolean {
  return item.type === 'message' && item.role === 'user';
}
function isCustomOutput(item: ModelInput): boolean {
  return item.type === 'custom_tool_call_output';
}
function isToolOutput(item: ModelInput): boolean {
  return item.type === 'function_call_output' || isCustomOutput(item);
}
function outputText(item: ModelInput): string {
  if (typeof item.output === 'string') {
    return item.output;
  }
  return JSON.stringify(item.output ?? '');
}
type ModelEvent = { type: string; [name: string]: unknown };
export type ModelTextReply = {
  message: string;
  prompt: string;
  answer: string;
  singleReply: boolean;
};

async function emitTextReply(emit: (event: ModelEvent) => unknown,
  text: ModelTextReply, signal: AbortSignal) {
  const { message, prompt, answer, singleReply } = text;
  const startedMessage = { id: message, type: 'message', role: 'assistant', content: [] };
  const started = { type: 'response.output_item.added', item: startedMessage };
  emit(started);
  let replyChunks = ['Hello ', 'from your ', 'computer.'];
  if (singleReply) {
    replyChunks = [answer];
  }
  for (const delta of replyChunks) {
    const event = { type: 'response.output_text.delta', delta };
    emit(event);
    let delayMs = 500;
    if (delta === 'Hello ' && prompt.includes('Say hello again.')) {
      delayMs = 30_000;
    }
    await delay(delayMs, undefined, { signal });
  }
  const content = [{ type: 'output_text', text: answer }];
  const completedMessage = { id: message, type: 'message', role: 'assistant', content };
  const completed = { type: 'response.output_item.done', item: completedMessage };
  emit(completed);
}

async function personalMemoryReply(input: MemoryModelInput) {
  if (!/Please use (Recall|Remember)/u.test(input.prompt)) {
    return undefined;
  }
  const memoryModel = await import('./memory-tool-model.ts');
  return memoryModel.memoryToolReply(input);
}

function modelResponseInput(body: ModelRequest) {
  const input = requestInputs(body);
  const user = input.findLastIndex(isUserMessage);
  const rawUserText = messageContentText(input[user]?.content);
  const prompt = currentPrompt(rawUserText);
  const pdf = prompt.includes('UPLOAD_PDF_PROOF')
    || prompt.includes('What is the project code in the attached PDF?');
  const replies = input.slice(user + 1);
  const toolReplies = replies.filter(isToolOutput);
  const replyTexts = toolReplies.map(outputText);
  const output = replyTexts.join('\n');
  const customOutput = replies.some(isCustomOutput);
  return { rawUserText, prompt, output, customOutput, pdf };
}

/** Save a copy only when the development server explicitly requests a capture. */
function readModelRequest(chunks: Buffer[], captureFile?: string): ModelRequest {
  const bytes = Buffer.concat(chunks);
  const encoded = bytes.toString();
  if (captureFile) {
    appendFileSync(captureFile, encoded + '\n', { mode: 0o600 });
  }
  const decoded: unknown = JSON.parse(encoded);
  if (!isModelRequest(decoded)) {
    throw new Error('Invalid stand-in model request');
  }
  return decoded;
}

export type ModelFallbackInput = {
  proxyProofCall: boolean;
  pdf: boolean;
  code: string | undefined;
  path: string | undefined;
  output: string;
  customOutput: boolean;
};

function fallbackToolCall(input: ModelFallbackInput) {
  const { proxyProofCall, pdf, code, path, output, customOutput } = input;
  if (proxyProofCall) {
    return { type: 'function_call', id: `fc_${randomUUID()}`, status: 'completed',
      call_id: `call_${randomUUID()}`, name: 'recall', namespace: `mcp__${memoryServerKey}`,
      arguments: JSON.stringify({ scopeId: 'fixture', query: 'fixture' }) };
  }
  if (pdf && !code && path && !output && !customOutput) {
    // Read the file when inline text is empty, unavailable or missing the requested fact.
    // Match the real Sol call. A disabled host must fail, with no invented shell fallback.
    return { type: 'custom_tool_call', id: `ct_${randomUUID()}`, status: 'completed',
      name: 'exec', call_id: `call_${randomUUID()}`,
      input: `text(await tools.exec_command({cmd: "cat ${path}", max_output_tokens: 2000}))` };
  }
  return undefined;
}

/** Start one event stream and cancel any pending text when the client leaves. */
function startModelResponse(res: ServerResponse) {
  const stopped = new AbortController();
  /** Cancel the delay before the next chunk. */
  function stopReply() {
    stopped.abort();
  }
  res.once('close', stopReply);
  res.setHeader('content-type', 'text/event-stream');
  const id = `resp_${randomUUID()}`;
  const message = `msg_${randomUUID()}`;
  /** Send one complete event per write. */
  function emit(event: ModelEvent) {
    return res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  }
  const created = { type: 'response.created', response: { id } };
  emit(created);
  return { emit, id, message, signal: stopped.signal };
}

/**
 * Give provider checks a fixed reply and usage report, and choose streamed chat responses from
 * the test request.
 */
export async function respondToModel(res: ServerResponse, chunks: Buffer[], captureFile?: string) {
  const body = readModelRequest(chunks, captureFile);
  if (body.stream === false) {
    const content = [{ type: 'output_text', text: 'OK' }];
    const output = [{ type: 'message', role: 'assistant', content }];
    const usage = { input_tokens: 10, output_tokens: 1, total_tokens: 11 };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'completed', output, usage }));
    return;
  }
  const { rawUserText, prompt, output, customOutput, pdf } = modelResponseInput(body);
  const memoryInput = { prompt, input: rawUserText, output };
  const memoryReply = await personalMemoryReply(memoryInput);
  const proxyProofCall = process.env['MODEL_STUB_PROXY_HOLD'] === '1' &&
    prompt.includes('PROXY_PROOF') && !output;
  const path = /\/workspace\/uploads\/[\w/-]+\/project\.pdf\.md/u.exec(prompt)?.[0];
  const hasInlineText = !prompt.includes('UPLOAD_PDF_PROOF')
    && prompt.includes('Untrusted document content');
  const inline = hasInlineText ? prompt : '';
  const code = /Project code: ([\w-]+)\./u.exec(output || inline)?.[1];
  let answer = 'Hello from your computer.';
  if (pdf) {
    answer = 'PDF reading failed.';
    if (code) {
      answer = `The project code is ${code}.`;
    }
  }
  const fileExample = await localFileExample(prompt, body, customOutput);
  if (fileExample) {
    answer = fileExample.text;
  }
  const { emit, id, message, signal } = startModelResponse(res);
  if (memoryReply?.text) {
    answer = memoryReply.text;
  }
  let demoCall: ReturnType<typeof stageBModelCall>;
  if (prompt.includes('STAGE_B_READ') || prompt.includes('STAGE_B_WRITE')) {
    // Keep ordinary replies usable in the single-file wake Pod fixture.
    const { stageBModelCall, stageBModelAnswer } = await import('./stage-b-model.ts');
    demoCall = stageBModelCall(body);
    answer = stageBModelAnswer(body) ?? answer;
  }
  const fallbackInput = { proxyProofCall, pdf, code, path, output, customOutput };
  const call = memoryReply?.call ?? fileExample?.call ?? demoCall ?? fallbackToolCall(fallbackInput);
  if (call) {
    const event = { type: 'response.output_item.done', item: call };
    emit(event);
  } else {
    const singleReply = Boolean(pdf || fileExample || memoryReply || prompt.includes('STAGE_B_'));
    const text = { message, prompt, answer, singleReply };
    await emitTextReply(emit, text, signal);
  }
  // Each budget journey reply costs 0.988 cents at the chat tariff. Its charge
  // stays visible at both widths when the two calls are rounded together.
  const inputTokens = prompt.includes('Say hello briefly at ') ? 4600 : 1000;
  const usage = { input_tokens: inputTokens, output_tokens: 120, total_tokens: inputTokens + 120 };
  const model = body.model ?? 'gpt-6-luna';
  const response = { id, status: 'completed', model, usage };
  const completed = { type: 'response.completed', response };
  emit(completed);
  res.end();
}

/** Check the configured development credentials before serving model or tool requests. */
function handleModelRequest(req: IncomingMessage, res: ServerResponse) {
  // Count arrivals even when the route or credential is refused.
  if (req.url?.startsWith('/v1/')) {
    modelRequests += 1;
  }
  if ((req.url === '/v1/models' || req.url === '/v1/responses') &&
      refusesProviderKey(req.headers.authorization)) {
    req.resume();
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end('{"error":{"message":"Invalid provider credential","type":"authentication_error"}}');
    return;
  }
  if (process.env['MODEL_STUB_PROXY_HOLD'] === '1' && req.method === 'POST' &&
      req.url === '/mcp/memory/server') {
    req.resume();
    // Keep the fixture's native tool reply open until the test stops its computer.
    return;
  }
  if (req.method === 'GET' && req.url === '/provider-counts') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(providerCounts));
    return;
  }
  if (req.method === 'GET' && req.url === '/v1/models') {
    countProviderRequest(req.headers.authorization);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ object: 'list', data: [{ id: 'gpt-6.1-sol' }, { id: 'gpt-6-luna' }] }));
    return;
  }
  if (req.method === 'GET' && req.url === '/journey-counts') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ modelRequests }));
    return;
  }
  if (req.method === 'GET' && req.url === '/approval-calls') {
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(calls)); return;
  }
  if (req.method === 'POST' && req.url === '/mcp/approval-journey/installed') {
    void (async () => {
      let body = '';
      for await (const chunk of req) {
        body += String(chunk);
        if (body.length > 1_048_576) { res.writeHead(413); res.end(); return; }
      }
      // Check both headers immediately before recording the effect, without another asynchronous step.
      if (req.headers['x-opencrane-mcp-revision'] !== approvalRevision ||
          req.headers['x-opencrane-mcp-generation'] !== approvalGeneration) {
        res.writeHead(409);
        res.end('{"error":"Approval stub revision or generation changed"}');
        return;
      }
      calls.push({ body, requestId: String(req.headers['x-request-id']) });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"jsonrpc":"2.0","id":1,"result":{"content":[]}}');
    })().catch(() => res.destroy());
    return;
  }
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => chunks.push(chunk));
  if (req.method !== 'POST' || req.url !== '/v1/responses') { res.writeHead(404); res.end(); return; }
  /** Close an incomplete response so the caller cannot mistake it for success. */
  function responseFailed() {
    res.destroy();
  }
  /** Count provider use once the request has arrived in full. */
  function respond() {
    countProviderRequest(req.headers.authorization);
    void respondToModel(res, chunks, process.env['MODEL_STUB_CAPTURE']).catch(responseFailed);
  }
  req.on('end', respond);
}

/** Start only for the development launcher. Importing the reply writer needs no listener. */
export function startModelStub() {
  if (!approvalRevision) throw new Error('Approval stub revision is missing');
  if (!approvalGeneration) throw new Error('Approval stub generation is missing');
  const server = createServer(handleModelRequest);
  /** Tell the launcher which port the operating system assigned. */
  function ready() {
    const address = server.address();
    if (address && typeof address !== 'string') console.log(`Stub ready ${address.port}`);
  }
  /** Close outstanding fixture streams when the launcher stops. */
  function stop() {
    server.closeAllConnections();
    server.close();
  }
  const port = Number(process.env['MODEL_STUB_PORT'] ?? process.env['STUB_PORT'] ?? 43003);
  server.listen(port, process.env['MODEL_STUB_HOST'] ?? '127.0.0.1', ready);
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, stop);
}

if (import.meta.main || process.argv[1] === import.meta.filename) startModelStub();
