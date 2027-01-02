/** @file Prepare a private Recall session for the admitted assistant and its current generation. */

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { RecallMessage } from '@opencrane/events-memory-recall/receipt';
import { SessionContext, SessionProcess } from '@opencrane/events-conversations-session/types';
import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { chatTask } from '@opencrane/models-routing';
import type { GateIdentity } from '../bridge/socket/gate-authority.types.ts';
import { computerSessionConfiguration } from '../codex/codex-config.ts';
import { CodexItem } from '../codex/notifications/methods.ts';
import { jsonObject } from '../json/message.ts';
import type { JsonObject } from '../json/message.types.ts';
import { privateCatalogue, samePrivateTools } from './recall/catalogue.ts';
import type { RecallPending } from './recall/receipts.types.ts';
import { parseTools, requiredString } from '../turns/input/turn-frame.ts';
import type { Turn } from '../turns/input/turn-frame.types.ts';
import type { threadLoads } from '../turns/threads/thread-loads.ts';
import type {
  PrivateThreadBinding, RecallOwner, RecallToolBinding,
} from '../turns/threads/thread-loads.types.ts';

const refused = 'Private recall refused';
const loadByteLimit = 120 * 1024;
const toolCall = z.object({
  type: z.literal(CodexItem.McpToolCall),
  server: z.string(),
  tool: z.string(),
});

/** Select the admitted Memory tools and reject an incompatible session. */
function recallTools(input: Turn)
{
  const tools = parseTools(input.tools);
  const configuration = computerSessionConfiguration(input);
  if (configuration.process !== SessionProcess.Isolated
    || configuration.context === SessionContext.SharedExchanges || input.rootId
    || input.taskKind !== chatTask || !input.requesterId) {
    throw new Error(refused);
  }
  const server = privateCatalogue(tools, refused);
  return { tools, serverKey: server.key, modes: server.modes, requesterId: input.requesterId };
}

/** Only the tools field may accompany this exact thread and request identity. */
function requireMatchingLoad(value: JsonObject, receipt: RecallPending): void
{
  const fields = Object.keys(value);
  const expected = { ...receipt, type: RecallMessage.Load };
  if (fields.length !== Object.keys(expected).length + 1)
    throw new Error(refused);
  for (const [name, field] of Object.entries(expected)) {
    if (value[name] !== field)
      throw new Error(refused);
  }
}

/** Bind the private Recall thread to the checked session and assistant. */
export function privateRecall(input: Turn, owner: RecallOwner,
  session: PrivateThreadBinding['session'], identity: GateIdentity,
  loads: ReturnType<typeof threadLoads>)
{
  const { tools, serverKey, modes, requesterId } = recallTools(input);
  if (identity.assistant !== input.assistantId || identity.generation !== owner.generation) {
    throw new Error(refused);
  }
  const reviewed = structuredClone(tools);
  const local = { ...owner, session };
  let receipt: RecallPending | undefined;
  let used = false;
  let ready = false;
  /** Start work only for the authorised Recall request. */
  async function start()
  {
    const response = jsonObject(await loads.startPrivate(input, local));
    const thread = requiredString(jsonObject(response['thread']), 'id');
    receipt = { type: RecallMessage.Pending, loadId: randomUUID(), turnId: input.id,
      conversationId: input.conversationId, requesterId,
      assistantId: input.assistantId, computerId: identity.computer, silo: identity.silo,
      threadId: thread, generation: owner.generation, inputGeneration: owner.inputGeneration,
      expiresAt: input.expiresAt };
    return { response, receipt };
  }
  /** Load the private thread with the checked tool settings. */
  async function load<Request>(request: Request)
  {
    try {
      const value = jsonObject(request);
      if (!receipt || used || value['type'] !== RecallMessage.Load
        || input.expiresAt <= Date.now() || Buffer.byteLength(JSON.stringify(value)) > loadByteLimit) {
        throw new Error(refused);
      }
      used = true;
      requireMatchingLoad(value, receipt);
      const approved = parseTools(value['tools']);
      if (!samePrivateTools(approved, reviewed))
        throw new Error(refused);
      const grant = { turnId: input.id, conversation: input.conversationId,
        silo: identity.silo, computerId: identity.computer,
        requesterId, assistantId: input.assistantId,
        thread: receipt.threadId, generation: owner.generation,
        inputGeneration: owner.inputGeneration, expires: input.expiresAt };
      // Check the local caller again after every loader wait. No registry crosses the wire.
      /** Verify that the loaded tools still match the authorised set. */
      function checkTools(candidate: object, binding: RecallToolBinding)
      {
        return candidate === approved && samePrivateTools(approved, reviewed)
          && binding.caller === owner.caller && binding.grant === grant
          && input.expiresAt > Date.now() && owner.authority.check(grant);
      }
      const binding = { ...local, tools: approved, grant, checkTools };
      await loads.loadPrivate(input, binding);
      session.allowMemoryConsent?.(serverKey);
      ready = true;
      return { ...receipt, type: RecallMessage.Loaded };
    } catch (cause) {
      ready = false;
      session.close();
      throw new Error(refused, { cause });
    }
  }
  /** Check whether an item belongs to the permitted Recall operation. */
  function permitsItem<Item>(item: Item): boolean
  {
    if (!ready)
      return false;
    const call = toolCall.safeParse(item);
    return call.success && call.data.server === serverKey && modes[call.data.tool] === ToolMode.Allow;
  }
  return {
    start, load, permitsItem,
    /** Confirm that the session can accept its first request. */
    get ready()
    {
      return ready;
    }
  };
}
