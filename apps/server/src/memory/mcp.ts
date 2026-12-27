/** @file Serve signed private Memory tool requests after checking the requesting turn. */

import type { FastifyInstance, FastifyReply, FastifyRequest, RegisterOptions } from 'fastify';

import type { AuthConfig } from '@opencrane/auth/config';
import {
  memoryRecallTool as recallTool, memoryServerInfo as serverInfo,
} from '@opencrane/events-memory-catalogue';
import { MemoryTool } from '@opencrane/events-memory-recall/server';
import { personalMemoryReadiness } from '@opencrane/isolation-workloads-readiness';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import type { AgentChangeAdmission } from '@opencrane/memory-agent-evidence/admission.types';
import { checkAgentChange } from '@opencrane/memory-agent-evidence/lineage';
import { correct } from '@opencrane/memory-changes/correct';
import { forget } from '@opencrane/memory-changes/forget';
import { MemoryOperation, ToolStage } from '@opencrane/memory-operations/measurements.types';
import { logMemoryToolRefusal, measureMemoryOperation } from '@opencrane/memory-operations/operations';
import { readRecallContext, recordRecall } from '@opencrane/memory-recall/delivery';
import { memoryPreparations } from '@opencrane/memory-recall/preparation';
import { recallProof } from '@opencrane/memory-recall/proof';
import type { RecallDelivery, RecallEvidence } from '@opencrane/memory-recall/types';
import { MemoryToolRefused, verifyMemoryContext } from '@opencrane/memory-tools/tool-context';
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';
import { rememberToolResult } from '@opencrane/memory-tool-writes/remember';
import type { ChangeReceipt } from '@opencrane/memory-tool-writes/tool-receipts.types';
import { parseMemoryRequest } from '@opencrane/tools-mcp-policy';
import { memoryRights } from '@opencrane/models-decisions-memory/context';
import {
  CacheScope, completeReply, InventoryMethod,
} from '@opencrane/protocol-tools-requests/inventory';
import { jsonRpcVersion, toolProtocolVersion } from '@opencrane/protocol-tools-requests/request';

import type { MemoryCallReply } from './mcp.types.ts';

type ParsedRequest = ReturnType<typeof parseMemoryRequest>;
type Preparations = ReturnType<typeof memoryPreparations>;

const toolPath = '/mcp/memory/server';
const prepareSuffix = '/prepare';
const preparationPath = `${toolPath}${prepareSuffix}`;
const contextHeader = 'x-memory-context';
const maximumRequestBytes = 16_384;
const millisecondsPerSecond = 1_000;
const maximumLivePermits = 1_024;
const refused = 'refused';
const forbidden = 403;

// Supply a fresh catalogue on every request and never let another client reuse it.
const cache = { resultType: completeReply, ttlMs: 0, cacheScope: CacheScope.Private };
const toolList = { ...cache, tools: [recallTool] };
const discovery = { ...cache, supportedVersions: [toolProtocolVersion], capabilities: { tools: {} },
  _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo } };

/** Register the private Memory tool routes with a separate preparation step. */
export function registerMemoryMcp(app: FastifyInstance, config: AuthConfig, options?: MemoryOptions)
{
  const preparations = options ? memoryPreparations(options, config.cookieSecret) : undefined;
  const consume = memoryContextConsumer(options?.dispatchGeneration);
  // Keep the original JSON number text for the gateway's signed body digest.
  /** Use a private parser so other routes retain the default JSON parser. */
  function register(instance: FastifyInstance, _options: RegisterOptions, done: () => void)
  {
    instance.removeContentTypeParser('application/json');
    const parserOptions = { parseAs: 'string' as const, bodyLimit: maximumRequestBytes };
    instance.addContentTypeParser('application/json', parserOptions, keepBody);
    instance.post(toolPath, handle);
    instance.post(preparationPath, handle);
    done();
  }
  /** Keep a refused tool call private even when a dependency throws a value other than an error. */
  async function handle(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const preparing = request.url.endsWith(prepareSuffix);
    try {
      if (!options?.identity || !preparations)
        throw new Error('Memory unavailable');
      if (typeof request.body !== 'string')
        throw new Error('Memory body refused');
      const parsed = parseMemoryRequest(request.body, request.headers);
      const token = request.headers[contextHeader];
      if (typeof token !== 'string')
        throw new Error('Memory context missing');
      const context = await verifyMemoryContext(token, options.identity, parsed);
      if (preparing) {
        return await preparations.prepare(context, parsed);
      }
      const admission = await admit(options, preparations, context, parsed, consume);
      return await execute(options, config.cookieSecret, context, parsed, admission);
    } catch (error) {
      const stage = preparing ? ToolStage.Prepare : ToolStage.Execute;
      const refusalError = error instanceof Error ? error : undefined;
      logMemoryToolRefusal(refusalError, stage);
      reply.code(forbidden);
      if (error instanceof MemoryToolRefused) {
        const refusal = { status: refused, reason: error.message };
        return reply.send(refusal);
      }
      const refusal = { status: refused };
      return reply.send(refusal);
    }
  }

  void app.register(register);
}

/** Consume the signed permission once and check the original catalogue before use. */
async function admit(
  runtime: MemoryOptions, pending: Preparations, context: MemoryContext, parsed: ParsedRequest,
  consume: ReturnType<typeof memoryContextConsumer>,
)
{
  if (context.preparing)
    throw new Error('Memory preparation cannot act');
  consume(context);
  const needsPreparation = parsed.input !== undefined
    && (parsed.input.operation !== MemoryTool.Remember || context.preparationId !== undefined);
  const prepared = needsPreparation ? pending.consume(context) : undefined;
  const remaining = context.exp * millisecondsPerSecond - Date.now();
  const deadline = performance.now() + remaining;
  const evidence = prepared?.evidence ?? await readRecallContext(runtime, context);
  // Recheck the same private keys used for the personal turn’s initial Memory load.
  const personalWrite = needsWriteReadiness(parsed.input, evidence);
  requirePersonalRememberHistory(personalWrite, context.operation, prepared !== undefined);
  const readiness = personalWrite ? await personalMemoryReadiness(runtime.keyDirectory) : undefined;
  const memory = prepared?.operation === MemoryTool.Remember ? prepared.memory : undefined;
  const rows = prepared?.operation === MemoryTool.Remember ? prepared.rows : undefined;
  /** Use the remaining time for this signed call when checking the saved grants. */
  async function checkRights()
  {
    return memoryRights(runtime.store, runtime.binding, context, parsed,
      deadline, undefined, prepared?.access);
  }
  const rights = await measureMemoryOperation(MemoryOperation.SignedAccess, checkRights);
  if (context.dispatch.schemaDigest !== rights.policy.schemaDigest ||
      context.dispatch.policyRevision !== rights.policy.policy.policyRevision) {
    throw new Error('Memory catalogue changed');
  }
  return { prepared, evidence, rights, deadline, readiness, memory, rows };
}

/** Admit the original signed request before returning a tool list or a private result. */
async function execute(
  runtime: MemoryOptions, secret: string, context: MemoryContext, parsed: ParsedRequest,
  admission: Awaited<ReturnType<typeof admit>>,
)
{
  const { prepared, evidence, rights, deadline, readiness, memory, rows } = admission;
  let result: typeof discovery | typeof toolList | MemoryCallReply = discovery;
  if (parsed.request.method === InventoryMethod.List) {
    result = toolList;
  }
  const changeAdmission: AgentChangeAdmission = {
    evidence,
    confirmRights: rights.confirm,
    deadline,
    preparedRows: prepared && 'rows' in prepared ? prepared.rows : undefined,
  };
  const change = await checkAgentChange(runtime, secret, context,
    changeAdmission, parsed.input);
  if (change) {
    const { scopeId, memoryId, recallProof: _proof, ...input } = change.input;
    const approved = change;
    /** Refuse the change if the private key directory has changed. */
    function confirmReadiness()
    {
      try {
        readiness?.confirm();
      } catch (cause) {
        if (cause instanceof Error)
          throw new MemoryRefused(undefined, { cause });
        throw new MemoryRefused();
      }
    }
    /** Recheck the private keys on both sides of the awaited permission check. */
    async function confirm()
    {
      confirmReadiness();
      // Check the full turn with its original access positions and deadline.
      await approved.confirm();
      confirmReadiness();
    }
    const checkAccess = rights.writeAuthority;
    if (!checkAccess)
      throw new MemoryRefused();
    const agent = { ...change, confirm, checkAccess,
      conversation: context.conversation, turn: context.turn, requestId: context.requestId };
    const target = { scopeId, memoryId };
    let receipt: ChangeReceipt;
    if (input.operation === MemoryTool.Correct)
    {
      const { operation: _operation, ...correction } = input;
      receipt = await correct(runtime, context.requester, target, correction, agent);
    }
    else
    {
      const { operation: _operation, ...deletion } = input;
      receipt = await forget(runtime, context.requester, target, deletion, agent);
    }
    // Withhold the receipt if access or the turn ended while the save reply was delayed.
    await confirm();
    result = { content: [], structuredContent: receipt };
  }
  if (parsed.input?.operation === MemoryTool.Remember) {
    const remember = { evidence, rights, deadline, readiness, memory, rows };
    result = await rememberToolResult(runtime, secret, context, remember,
      parsed.input);
  }
  if (parsed.input?.operation === MemoryTool.Recall) {
    if (prepared?.operation !== MemoryTool.Recall) {
      throw new Error('Memory preparation missing');
    }
    const { snapshot, facts } = prepared;
    const proof = recallProof(secret, context, facts.facts, evidence.inputGeneration);
    result = { content: [], structuredContent: { ...facts, recallProof: proof } };
    const response = { jsonrpc: jsonRpcVersion, id: parsed.request.id, result };
    const body = JSON.stringify(response);
    const byteCount = Buffer.byteLength(body);
    const delivery: RecallDelivery = {
      rights, snapshot, page: facts, byteCount, evidence, references: prepared.references,
    };
    await recordRecall(runtime, context, delivery);
  }
  return { jsonrpc: jsonRpcVersion, id: parsed.request.id, result };
}

/**
 * Preserve the exact request body for the signature check, including its numeric spelling.
 */
function keepBody(_request: FastifyRequest, body: string | Buffer,
  done: (error: Error | null, value?: string | Buffer) => void)
{
  done(null, body);
}

/** Remember each signed permission until expiry so even a failed call cannot be replayed. */
function memoryContextConsumer(generation: string | undefined)
{
  const startedAt = Date.now() / millisecondsPerSecond;
  const consumed = new Map<string, number>();
  /** Require this process generation before recording the permission as spent. */
  function consume(context: MemoryContext)
  {
    if (!generation ||
        context.dispatch.backendGeneration !== generation ||
        context.iat <= startedAt) {
      throw new Error('Memory backend changed');
    }
    const now = Date.now() / millisecondsPerSecond;
    for (const [permit, expiresAt] of consumed) {
      if (expiresAt <= now) {
        consumed.delete(permit);
      }
    }
    const permit = context.dispatch.permitDigest;
    if (consumed.has(permit) || consumed.size >= maximumLivePermits) {
      throw new Error('Memory context already used or unavailable');
    }
    // Consume before awaiting access checks. A refused or interrupted call cannot be replayed.
    consumed.set(permit, context.exp);
  }
  return consume;
}

/** Require the Gateway's one-use history for live personal writes. */
function requirePersonalRememberHistory(
  personalWrite: boolean, operation: MemoryContext['operation'], hasPreparation: boolean,
)
{
  if (personalWrite && operation === MemoryTool.Remember && !hasPreparation) {
    throw new MemoryRefused();
  }
}

/** Recheck personal keys for a write on a turn that loaded private facts. */
function needsWriteReadiness(input: ParsedRequest['input'], evidence: RecallEvidence)
{
  if (!evidence.chat.memoryContext?.initialLoaded) {
    return false;
  }
  return input?.operation === MemoryTool.Remember || input?.operation === MemoryTool.Correct
    || input?.operation === MemoryTool.Forget;
}
