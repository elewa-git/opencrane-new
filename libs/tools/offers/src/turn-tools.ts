/** @file Choose reviewed tools for a chat message and check the exact list issued to a private turn. */
import type { TurnToolServer } from '@opencrane/conversations-tools';
import {
  correctTool, forgetTool, memoryRecallTool as recallTool, rememberTool, personalMemoryTools,
} from '@opencrane/events-memory-catalogue';
import { memoryPolicyServerId } from '@opencrane/events-memory-recall/server';
import { personalRecallQualified } from './recall-qualification.ts';
import type { TurnToolInput } from './models/turn-tool-request.model.ts';
import { assembleTurnTools } from './offer-assembly.procedure-step.ts';
import type {
  QualifiedPrivateMemoryInput, PrivateToolIdentity, PersonalMemoryInput,
} from './models/private-memory-request.model.ts';
import { hasPrivateBinding } from './private-turn-binding.logic.ts';
import type { MemoryTool } from './models/memory-tool.model.ts';

/** Offer reviewed tools within the space left in the computer message. */
export async function buildTurnTools(
  input: TurnToolInput,
  personalMemory = false,
): Promise<TurnToolServer[]>
{
  const definitions = personalMemory ? personalMemoryTools
    : undefined;
  return assembleTurnTools(input, definitions);
}

// Offer definitions before a native thread exists; discovery still needs saved admission.
/** Restrict the initial offer to the fixed personal Memory tools. */
export function buildRecallOffer(input: TurnToolInput)
{
  const memory = { serverId: memoryPolicyServerId };
  const restricted = { ...input, rows: [memory], approvalWaiting: false };
  return assembleTurnTools(restricted, personalMemoryTools);
}

const privateCatalogues = new WeakMap<object, {
  identity: string;
  definitions: string;
  input: QualifiedPrivateMemoryInput;
}>();

/** Bind the offer to the caller and the exact private turn that received it. */
function privateToolIdentity(identity: PrivateToolIdentity)
{
  const grant = identity.grant;
  return JSON.stringify([identity.caller, grant.silo, grant.requesterId, grant.assistantId,
    grant.computerId, grant.turnId, grant.conversation, grant.thread,
    grant.generation, grant.inputGeneration, grant.expires]);
}

// Keep approval in RAM on the exact assembled list, never on a copied public frame.
/** Reject a copy, a changed list or a grant that no longer matches the private turn. */
export function checkPrivateTurnTools(tools: object, identity: PrivateToolIdentity)
{
  const approved = privateCatalogues.get(tools);
  if (!approved || approved.identity !== privateToolIdentity(identity)
    || approved.definitions !== JSON.stringify(tools)) {
    return false;
  }
  const input = approved.input;
  if (!input.caller || !input.grant)
    return false;
  const current = { caller: input.caller, grant: input.grant };
  return approved.identity === privateToolIdentity(current)
    && personalRecallQualified(input.runtime, input.qualification) && hasPrivateBinding(input);
}

/** Limit a private read to the reviewed Recall definition. */
export async function buildPrivateTurnRecallTools(input: QualifiedPrivateMemoryInput)
{
  return buildPrivateMemoryTools(input, [recallTool]);
}

// Prepare definitions only. Recall qualification does not approve native writes.
/** Limit a request to save a fact to the reviewed Remember definition. */
export async function buildPrivateTurnRememberTools(input: QualifiedPrivateMemoryInput)
{
  return buildPrivateMemoryTools(input, [rememberTool]);
}

/** Limit a request to amend a fact to the reviewed Correct definition. */
export async function buildPrivateTurnCorrectTools(input: QualifiedPrivateMemoryInput)
{
  return buildPrivateMemoryTools(input, [correctTool]);
}

/** Limit a removal request to the reviewed Forget definition. */
export async function buildPrivateTurnForgetTools(input: QualifiedPrivateMemoryInput)
{
  return buildPrivateMemoryTools(input, [forgetTool]);
}

/** Use the fixed list when a private turn requests all four Memory operations. */
export async function buildPrivateTurnMemoryTools(input: QualifiedPrivateMemoryInput)
{
  return buildPrivateMemoryTools(input, personalMemoryTools);
}

/** Repeat the private checks after the catalogue reads in case access changed. */
async function buildPrivateMemoryTools(input: QualifiedPrivateMemoryInput,
  definitions: readonly MemoryTool[])
{
  if (!personalRecallQualified(input.runtime, input.qualification) || !hasPrivateBinding(input)
    || !input.caller || !input.grant) {
    return [];
  }
  const original = { caller: input.caller, grant: input.grant };
  const identity = privateToolIdentity(original);
  const tools = await buildPersonalMemoryTools(input, definitions);
  const approved = { identity, definitions: JSON.stringify(tools), input };
  privateCatalogues.set(tools, approved);
  // Repeat qualification and recorded identity checks after catalogue and access reads.
  if (!input.caller || !input.grant)
    return [];
  const current = { caller: input.caller, grant: input.grant };
  if (!checkPrivateTurnTools(tools, current))
    return [];
  return tools;
}

/** Exclude external servers when assembling a private Memory request. */
async function buildPersonalMemoryTools(input: PersonalMemoryInput, tools: readonly MemoryTool[])
{
  const restricted = { ...input, rows: [{ serverId: memoryPolicyServerId }], approvalWaiting: false };
  return assembleTurnTools(restricted, tools);
}
