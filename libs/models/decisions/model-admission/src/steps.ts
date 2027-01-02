/**
 * @file Tie each step of a personal plan turn to the tool results it depends on.
 *
 * A turn may send several requests when the model asks for tools. Each step gets one fixed id, so a
 * request can never be sent twice or continue with results that nobody asked for.
 */
import { personalToolRequestSchema } from '@opencrane/events-decisions/definitions';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { type BudgetActor } from '@opencrane/budgets-actor';
import { envelope } from '@opencrane/event-store/model-event';
import { AuthorityRefused } from '@opencrane/authz-checks/permission-refusals';
import type { LocalCall, ModelRequest } from '@opencrane/models-requests/types';
import { chatGptPlan } from '@opencrane/budgets-reservations/dispatch';
import type { BudgetState, ModelCall } from '@opencrane/budgets-replay/types';

type Dispatch = BudgetState['dispatches'][number];

/** Match the actual instructions. Codex can omit the provider's presentation id and status. */
function callFields(call: LocalCall) {
  const args = call.type === 'function_call' ? call.arguments : call.input;
  return [call.type, call.call_id, call.name, call.namespace ?? null, args];
}

/** Save no prompt, argument or returned fact in the decision stream. */
function callsDigest(calls: LocalCall[]) {
  const fields = calls.map(callFields);
  return sha256HexOfJson(fields);
}

/** Require the latest calls and one result of the right kind per call, even for parallel tools. */
function returnedCalls(input: ModelRequest['input'], count: number) {
  if (typeof input === 'string') throw new AuthorityRefused('Missing tool results');
  const calls: LocalCall[] = [];
  const pending = new Map<string, string>();
  const tail = input.slice(-2 * count);
  for (const item of tail) {
    if (item.type === 'function_call' || item.type === 'custom_tool_call') {
      if (pending.has(item.call_id)) throw new AuthorityRefused('Duplicate tool call');
      calls.push(item);
      pending.set(item.call_id, item.type + '_output');
    } else if (item.type === 'function_call_output' || item.type === 'custom_tool_call_output') {
      if (pending.get(item.call_id) !== item.type) throw new AuthorityRefused('Wrong tool result');
      pending.delete(item.call_id);
    }
  }
  if (calls.length !== count || pending.size) throw new AuthorityRefused('Missing tool result');
  return calls;
}

/** A finished model request can lead to one further step only if it actually requested tools. */
export async function personalStepId(actor: BudgetActor, call: ModelCall,
  input: ModelRequest['input'], deadline: number) {
  const { conversationId, turnId } = call;
  /** Ignore other conversations and the MCP dispatches between model requests. */
  function sameTurn({ modelCall }: Dispatch) {
    return modelCall.model === chatGptPlan && modelCall.conversationId === conversationId &&
      modelCall.turnId === turnId;
  }
  const previous = actor.state.dispatches.findLast(sameTurn);
  const turn = [chatGptPlan, actor.silo, conversationId, turnId];
  // Preserve the original id so previously admitted requests can never be repeated.
  if (!previous) return sha256HexOfJson(turn);
  const { requestId, requesterId, assistantId } = previous.modelCall;
  if (!requestId || requesterId !== call.requesterId || assistantId !== call.assistantId) {
    throw new AuthorityRefused('Personal turn changed');
  }
  const subject = 'decision-' + requestId;
  const head = await actor.store.head(subject, deadline);
  const { event } = await actor.store.readEvent(head, deadline);
  if (event.subject !== subject || event.silo !== actor.silo || event.source !== 'models' ||
      event.type !== 'model.personal_tools_requested') {
    throw new AuthorityRefused('Personal reply unavailable for continuation');
  }
  const proof = personalToolRequestSchema.parse(event.data);
  const calls = returnedCalls(input, proof.callCount);
  if (proof.decisionId !== previous.decisionId || proof.requestId !== requestId ||
      proof.callsDigest !== callsDigest(calls)) {
    throw new AuthorityRefused('Unexpected tool results');
  }
  // Contenders for this step share one id even if their output bytes differ.
  return sha256HexOfJson([...turn, previous.callId]);
}

/** Record only a complete provider response. A lost response cannot start another model call. */
export function recordRequestedTools(actor: BudgetActor, requestId: string, decisionId: string,
  expectedSequence: number) {
  /** Bind the next step to the admitted request, independently of any client metadata. */
  async function record(calls: LocalCall[]) {
    const payload = { requestId, decisionId, callsDigest: callsDigest(calls), callCount: calls.length };
    const event = envelope(actor.silo, 'decision-' + requestId, 'model.personal_tools_requested', payload);
    const saved = await actor.store.append({ event, expectedSequence, historyChecked: true });
    if (saved.status !== 'appended') throw new Error('Tool request could not be recorded');
  }
  return record;
}
