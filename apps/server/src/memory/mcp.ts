import { memoryRecallTool as recallTool, memoryServerInfo as serverInfo } from '@opencrane/events/memory-recall';
export { memoryRecallTool as recallTool } from '@opencrane/events/memory-recall';
export { rememberTool, correctTool, forgetTool } from '@opencrane/events/memory-recall';
import { personalMemoryReadiness } from './package-readiness.ts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { MemoryToolRefused, type MemoryContext, memoryRights,
  parseMemoryRequest, verifyMemoryContext } from '@opencrane/models';
import type { AuthConfig } from '@opencrane/auth';
import { MemoryRefused, type MemoryOptions } from './access.ts';
import { correct } from './correct.ts';
import { forget } from './forget.ts';
import { remember } from './commands.ts';
import { checkRecallProof, recallProof } from './recall-proof.ts';
import { memoryPreparations } from './preparation.ts';
import { confirmAgentLineage, checkAgentChange } from './agent-lineage.ts';
import { readRecallContext, recordRecall } from './recall-delivery.ts';
import { logMemoryToolRefusal, measureMemoryOperation } from './initial-refusal.ts';

const cache = { resultType: 'complete', ttlMs: 0, cacheScope: 'private' };
const toolList = { ...cache, tools: [recallTool] };
const discovery = { ...cache, supportedVersions: ['2026-07-28'], capabilities: { tools: {} },
  _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo } };

export function registerMemoryMcp(app: FastifyInstance, config: AuthConfig,
  options?: MemoryOptions) {
  const preparations = options ? memoryPreparations(options, config.cookieSecret) : undefined;
  const consume = memoryContextConsumer(options?.dispatchGeneration);
  // Keep the original JSON number text for the gateway's signed body digest.
  function register(instance: FastifyInstance, _options: unknown, done: () => void) {
    instance.removeContentTypeParser('application/json');
    const parserOptions = { parseAs: 'string' as const, bodyLimit: 16384 };
    instance.addContentTypeParser('application/json', parserOptions, keepBody);
    instance.post('/mcp/memory/server', handle);
    instance.post('/mcp/memory/server/prepare', handle);
    done();
  }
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
      logMemoryToolRefusal(error, stage);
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
    const rights = await measureMemoryOperation('signed_write_check', checkRights);
    if (context.dispatch.schemaDigest !== rights.policy.schemaDigest ||
        context.dispatch.policyRevision !== rights.policy.policy.policyRevision) {
      throw new Error('Memory catalogue changed');
    }
    return { prepared, evidence, rights, deadline, readiness, memory, rows };
  }
  async function execute(context: MemoryContext, parsed: ReturnType<typeof parseMemoryRequest>) {
    const { prepared, evidence, rights, deadline, readiness, memory, rows } =
      await admit(context, parsed);
    let result: unknown = discovery;
    if (parsed.request.method === 'tools/list') {
      result = toolList;
    }
    const change = await checkAgentChange(options!, context, evidence, parsed.input, config.cookieSecret,
      rights.confirm, deadline, prepared && 'rows' in prepared ? prepared.rows : undefined);
    if (change) {
      const { operation, scopeId, memoryId, recallProof: _proof, ...command } = change.input;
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
      const save = operation === 'correct' ? correct : forget;
      const receipt = await save(options!, context.requester, target, command, agent);
      // Withhold the receipt if access or the turn ended while the save reply was delayed.
      await confirm();
      result = { content: [], structuredContent: receipt };
    }
    if (parsed.input?.operation === 'remember') {
      const input = parsed.input;
      const writeAuthority = rights.writeAuthority!;
      if (input.sources.length > 0) throw new Error('Agent source refused');
      checkRecallProof(config.cookieSecret, context, input.recallProof, input.dependsOn,
        evidence.inputGeneration);
      // Recheck Stop and computer changes as well as the original access positions.
      const confirmLineage = confirmAgentLineage(options!, context, evidence, input.dependsOn,
        rights.confirm, deadline);
      async function confirmAccess() {
        await writeAuthority();
      }
      const fresh = Object.assign(confirmAccess, writeAuthority);
      async function confirmMemory() {
        await memory!.confirm(fresh);
      }
      async function confirm() {
        readiness?.confirm();
        if (memory) {
          await measureMemoryOperation('loaded_dependencies', confirmMemory);
        }
        // Finish reference reads before the full turn, computer and access confirmation.
        await measureMemoryOperation('lineage_confirmation', confirmLineage);
        readiness?.confirm();
      }
      const agent = { deadline: writeAuthority.deadline,
        conversation: context.conversation, turn: context.turn,
        requestId: context.requestId, confirm, checkAccess: rights.confirm,
        ...(rows ? { scopeRows: rows } : {}) };
      const { operation: _operation, scopeId: _scopeId, recallProof: _proof, ...command } = input;
      async function saveRemember() {
        return remember(options!, context.requester, rights.scope, command, agent);
      }
      const receipt = await measureMemoryOperation('save_command', saveRemember);
      await confirm();
      result = { content: [], structuredContent: receipt };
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

function keepBody(_request: FastifyRequest, body: string | Buffer,
  done: (error: Error | null, value?: unknown) => void) {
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
