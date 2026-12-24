/** @file Prepare a private Recall session for the admitted assistant and its current generation. */

import { RecallMessage } from '@opencrane/events/recall-receipt';
import type { RecallPending } from './recall/receipts.types.ts';
import { computerSessionConfiguration } from '../codex/codex-config.ts';
import { randomUUID } from 'node:crypto';
import type { GateIdentity } from '../bridge/bridge-gate-authority.ts';
import { record } from '../codex/http.ts';
import { parseTools, requiredString } from '../turns/input/turn-frame.ts';
import type { Turn } from '../turns/input/turn-frame.types.ts';
import type { threadLoads } from '../turns/threads/thread-loads.ts';
import type {
  PrivateThreadBinding, RecallOwner, RecallToolBinding,
} from '../turns/threads/thread-loads.types.ts';

/** Select the admitted Memory tools and reject an incompatible session. */
function recallTools(input: Turn) {
  const tools = parseTools(input.tools);
  const server = tools[0];
  const configuration = computerSessionConfiguration(input);
  if (configuration.process !== 'fresh_isolated'
    || configuration.context === 'shared_exchanges' || input.rootId
    || input.taskKind !== 'chat_turn' || !input.requesterId
    || tools.length !== 1 || server?.serverId !== 'memory' || server.connectionId !== 'server') {
    throw new Error('Private recall refused');
  }
  requireRecallDefinitions(server);
  return { tools, serverKey: server.key, modes: server.modes, requesterId: input.requesterId };
}

/** Require only the permitted definitions in the expected order. */
function requireRecallDefinitions(server: ReturnType<typeof parseTools>[number]) {
  if (server.definitions.length < 1 || server.definitions.length > 4
    || Object.keys(server.modes).length !== server.definitions.length) {
    throw new Error('Private recall refused');
  }
  const names = ['recall', 'remember', 'correct', 'forget'];
  let previousPosition = -1;
  for (const encoded of server.definitions) {
    const definition = record(JSON.parse(encoded));
    const name = definition['name'];
    if (typeof name !== 'string') {
      throw new Error('Private recall refused');
    }
    const position = names.indexOf(name);
    if (position <= previousPosition || server.modes[name] !== 'allow') {
      throw new Error('Private recall refused');
    }
    previousPosition = position;
  }
}

/** Bind the private Recall thread to the checked session and assistant. */
export function privateRecall(input: Turn, owner: RecallOwner,
  session: PrivateThreadBinding['session'], identity: GateIdentity,
  loads: ReturnType<typeof threadLoads>) {
  const { tools, serverKey, modes, requesterId } = recallTools(input);
  if (identity.assistant !== input.assistantId || identity.generation !== owner.generation) {
    throw new Error('Private recall refused');
  }
  const encoded = JSON.stringify(tools);
  const local = { ...owner, session };
  let receipt: RecallPending | undefined;
  let used = false;
  let ready = false;
  /** Start work only for the authorised Recall request. */
  async function start() {
    const response = await loads.startPrivate(input, local);
    const thread = requiredString(record(response['thread']), 'id');
    receipt = { type: RecallMessage.Pending, loadId: randomUUID(), turnId: input.id,
      conversationId: input.conversationId, requesterId,
      assistantId: input.assistantId, computerId: identity.computer, silo: identity.silo,
      threadId: thread, generation: owner.generation, inputGeneration: owner.inputGeneration,
      expiresAt: input.expiresAt };
    return { response, receipt };
  }
  /** Load the private thread with the checked tool settings. */
  async function load(value: Record<string, unknown>) {
    try {
      if (!receipt || used || value['type'] !== 'recall_load'
        || input.expiresAt <= Date.now() || Buffer.byteLength(JSON.stringify(value)) > 120 * 1024) {
        throw new Error();
      }
      used = true;
      const fields = Object.keys(value);
      if (fields.length !== Object.keys(receipt).length + 1) throw new Error();
      for (const [name, expected] of Object.entries(receipt)) {
        if (name !== 'type' && value[name] !== expected) throw new Error();
      }
      const approved = parseTools(value['tools']);
      if (JSON.stringify(approved) !== encoded) throw new Error();
      const grant = { turnId: input.id, conversation: input.conversationId,
        silo: identity.silo, computerId: identity.computer,
        requesterId, assistantId: input.assistantId,
        thread: receipt.threadId, generation: owner.generation,
        inputGeneration: owner.inputGeneration, expires: input.expiresAt };
      // Check the local caller again after every loader wait. No registry crosses the wire.
      /** Verify that the loaded tools still match the authorised set. */
      function checkTools(candidate: object, binding: RecallToolBinding) {
        return candidate === approved && JSON.stringify(candidate) === encoded
          && binding.caller === owner.caller && binding.grant === grant
          && input.expiresAt > Date.now() && owner.authority.check(grant);
      }
      const binding = { ...local, tools: approved, grant, checkTools };
      await loads.loadPrivate(input, binding);
      session.allowMemoryConsent?.(serverKey);
      ready = true;
      return { ...receipt, type: 'recall_loaded' };
    } catch {
      ready = false;
      session.close();
      throw new Error('Private recall refused');
    }
  }
  /** Check whether an item belongs to the permitted Recall operation. */
  function permitsItem(item: Record<string, unknown>) {
    const name = item['tool'];
    return ready && typeof name === 'string' && modes[name] === 'allow' && item['type'] === 'mcpToolCall'
      && item['server'] === serverKey;
  }
  return {
    start, load, permitsItem,
    /** Confirm that the session can accept its first request. */
    get ready() { return ready; }
  };
}
