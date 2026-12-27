/** @file Serve signed private Memory tool requests after checking the requesting turn. */
import { memoryRecallTool as recallTool, memoryServerInfo as serverInfo } from '@opencrane/events/memory-recall';
import { personalMemoryReadiness } from '@opencrane/isolation/workloads/package-readiness';
import type { FastifyInstance, FastifyReply, FastifyRequest, RegisterOptions } from 'fastify';
import { MemoryToolRefused, verifyMemoryContext } from '@opencrane/memory-tools/tool-context';
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';
import { memoryRights } from '@opencrane/models/memory-context';
import { parseMemoryRequest } from '@opencrane/models/mcp';
import type { AuthConfig } from '@opencrane/auth/config';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { correct } from '@opencrane/memory-changes/correct';
import { forget } from '@opencrane/memory-changes/forget';
import { recallProof } from '@opencrane/memory-recall/proof';
import { memoryPreparations } from '@opencrane/memory-recall/preparation';
import { checkAgentChange } from '@opencrane/memory-agent-evidence/lineage';
import type { AgentChangeAdmission } from '@opencrane/memory-agent-evidence/admission.types';
import { readRecallContext, recordRecall } from '@opencrane/memory-recall/delivery';
import { logMemoryToolRefusal, measureMemoryOperation } from '@opencrane/memory-operations/operations';
import { rememberToolResult } from '@opencrane/memory-tool-writes/remember';
import type { ChangeReceipt } from '@opencrane/memory-tool-writes/tool-receipts.types';
import type { MemoryCallReply } from './mcp.types.ts';

const cache = { resultType: 'complete', ttlMs: 0, cacheScope: 'private' };
const toolList = { ...cache, tools: [recallTool] };
const discovery = { ...cache, supportedVersions: ['2026-07-28'], capabilities: { tools: {} },
  _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo } };

/** Register the private Memory tool routes with a separate preparation step. */
export function registerMemoryMcp(app: FastifyInstance, config: AuthConfig,
  options?: MemoryOptions) {
  const preparations = options ? memoryPreparations(options, config.cookieSecret) : undefined;
  const consume = memoryContextConsumer(options?.dispatchGeneration);
  // Keep the original JSON number text for the gateway's signed body digest.
  /** Use a private parser so other routes retain the default JSON parser. */
  function register(instance: FastifyInstance, _options: RegisterOptions, done: () => void)
  {
    instance.removeContentTypeParser('application/json');
    const parserOptions = { parseAs: 'string' as const, bodyLimit: 16384 };
    instance.addContentTypeParser('application/json', parserOptions, keepBody);
    instance.post('/mcp/memory/server', handle);
    instance.post('/mcp/memory/server/prepare', handle);
    done();
  }
  /** Keep a refused tool call private even when a dependency throws a value other than an error. */
  async function handle(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    try {
      if (!options?.identity) throw new Error('Memory unavailable');
      if (typeof request.body !== 'string') throw new Error('Memory body refused');
      const parsed = parseMemoryRequest(request.body, request.headers);
      const token = request.headers['x-memory-context'];
      if (typeof token !== 'string') throw new Error('Memory context missing');
      const context = await verifyMemoryContext(token, options.identity, parsed);
      if (request.url.endsWith('/prepare')) {
        return await preparations!.prepare(context, parsed);
      }
      return await execute(context, parsed);
    } catch (error) {
      const stage = request.url.endsWith('/prepare') ? 'prepare' : 'execute';
      const refusalError = error instanceof Error ? error : undefined;
      logMemoryToolRefusal(refusalError, stage);
      if (error instanceof MemoryToolRefused) {
        const refusal = { status: 'refused', reason: error.message };
        return reply.code(403).send(refusal);
      }
      return reply.code(403).send({ status: 'refused' });
    }
  }
  async function admit(context: MemoryContext, parsed: ReturnType<typeof parseMemoryRequest>) {
    if (context.preparing) throw new Error('Memory preparation cannot act');
    consume(context);
    const needsPreparation = parsed.input !== undefined
      && (parsed.input.operation !== 'remember' || context.preparationId !== undefined);
    const prepared = needsPreparation ? preparations!.consume(context) : undefined;
    const remaining = context.exp * 1000 - Date.now();
    const deadline = performance.now() + remaining;
    const evidence = prepared?.evidence ?? await readRecallContext(options!, context);
    // Recheck the same private keys used for the personal turn’s initial Memory load.
    const personalWrite = needsWriteReadiness(parsed.input, evidence);
    requirePersonalRememberHistory(personalWrite, context.operation, prepared !== undefined);
    const readiness = personalWrite ? await personalMemoryReadiness(options!.keyDirectory) : undefined;
    const memory = prepared?.operation === 'remember' ? prepared.memory : undefined;
    const rows = prepared?.operation === 'remember' ? prepared.rows : undefined;
    async function checkRights() {
      return memoryRights(options!.store, options!.binding, context, parsed,
        deadline, undefined, prepared?.access);
    }
    const rights = await measureMemoryOperation('signed_access_check', checkRights);
    if (context.dispatch.schemaDigest !== rights.policy.schemaDigest ||
        context.dispatch.policyRevision !== rights.policy.policy.policyRevision) {
      throw new Error('Memory catalogue changed');
    }
    return { prepared, evidence, rights, deadline, readiness, memory, rows };
  }
  /** Admit the original signed request before returning a tool list or a private result. */
  async function execute(context: MemoryContext, parsed: ReturnType<typeof parseMemoryRequest>)
  {
    const { prepared, evidence, rights, deadline, readiness, memory, rows } =
      await admit(context, parsed);
    let result: typeof discovery | typeof toolList | MemoryCallReply = discovery;
    if (parsed.request.method === 'tools/list') {
      result = toolList;
    }
    const changeAdmission: AgentChangeAdmission = {
      evidence,
      confirmRights: rights.confirm,
      deadline,
      preparedRows: prepared && 'rows' in prepared ? prepared.rows : undefined,
    };
    const change = await checkAgentChange(options!, config.cookieSecret, context,
      changeAdmission, parsed.input);
    if (change) {
      const { scopeId, memoryId, recallProof: _proof, ...input } = change.input;
      function confirmReadiness() {
        try {
          readiness?.confirm();
        } catch {
          throw new MemoryRefused();
        }
      }
      async function confirm() {
        confirmReadiness();
        // Check the full turn with its original access positions and deadline.
        await change!.confirm();
        confirmReadiness();
      }
      const agent = { ...change, confirm, checkAccess: rights.writeAuthority!,
        conversation: context.conversation, turn: context.turn, requestId: context.requestId };
      const target = { scopeId, memoryId };
      let receipt: ChangeReceipt;
      if (input.operation === 'correct')
      {
        const { operation: _operation, ...correction } = input;
        receipt = await correct(options!, context.requester, target, correction, agent);
      }
      else
      {
        const { operation: _operation, ...deletion } = input;
        receipt = await forget(options!, context.requester, target, deletion, agent);
      }
      // Withhold the receipt if access or the turn ended while the save reply was delayed.
      await confirm();
      result = { content: [], structuredContent: receipt };
    }
    if (parsed.input?.operation === 'remember') {
      const admission = { evidence, rights, deadline, readiness, memory, rows };
      result = await rememberToolResult(options!, config.cookieSecret, context, admission,
        parsed.input);
    }
    if (parsed.input?.operation === 'recall') {
      if (prepared?.operation !== 'recall') {
        throw new Error('Memory preparation missing');
      }
      const { snapshot, facts } = prepared;
      const proof = recallProof(config.cookieSecret, context, facts.facts, evidence.inputGeneration);
      result = { content: [], structuredContent: { ...facts, recallProof: proof } };
      const response = { jsonrpc: '2.0', id: parsed.request.id, result };
      const byteCount = Buffer.byteLength(JSON.stringify(response));
      await recordRecall(options!, context, rights, snapshot, facts, byteCount, evidence,
        prepared.references);
    }
    return { jsonrpc: '2.0', id: parsed.request.id, result };
  }
  void app.register(register);
}

/**
 * Preserve the exact request body for the signature check, including its numeric spelling.
 */
function keepBody(_request: FastifyRequest, body: string | Buffer,
  done: (error: Error | null, value?: string | Buffer) => void)
{
  done(null, body);
}

function memoryContextConsumer(generation: string | undefined) {
  const startedAt = Date.now() / 1000;
  const consumed = new Map<string, number>();
  function consume(context: MemoryContext) {
    if (!generation ||
        context.dispatch.backendGeneration !== generation ||
        context.iat <= startedAt) {
      throw new Error('Memory backend changed');
    }
    const now = Date.now() / 1000;
    for (const [permit, expiresAt] of consumed) {
      if (expiresAt <= now) {
        consumed.delete(permit);
      }
    }
    const permit = context.dispatch.permitDigest;
    if (consumed.has(permit) || consumed.size >= 1024) {
      throw new Error('Memory context already used or unavailable');
    }
    // Consume before awaiting access checks. A refused or interrupted call cannot be replayed.
    consumed.set(permit, context.exp);
  }
  return consume;
}

// Use the gateway's one-use history for live personal writes.
function requirePersonalRememberHistory(personalWrite: boolean,
  operation: MemoryContext['operation'], hasPreparation: boolean) {
  if (personalWrite && operation === 'remember' && !hasPreparation) {
    throw new MemoryRefused();
  }
}

function needsWriteReadiness(input: ReturnType<typeof parseMemoryRequest>['input'],
  evidence: Awaited<ReturnType<typeof readRecallContext>>) {
  if (!evidence.chat.memoryContext?.initialLoaded) {
    return false;
  }
  return input?.operation === 'remember' || input?.operation === 'correct'
    || input?.operation === 'forget';
}
