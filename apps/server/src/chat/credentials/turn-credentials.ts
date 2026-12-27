/** @file Sign a turn for its Computer after checking the member, assistant and Memory again. */
import type { WebSocket } from 'ws';
import { z } from 'zod';
import { maximumPersonalSelections, type PersonalTurnSelection } from '@opencrane/auth-tokens';
import { sharedChildContext } from '@opencrane/events-conversations-membership/children';
import { TurnExecutionMode, TurnStatus } from '@opencrane/events-conversations-turns/fields';
import { SessionMemory } from '@opencrane/events-conversations-session/types';
import type { OAuthConfigurationLoader, PreparePersonalOAuth }
  from '@opencrane/tools-credentials-selection/types';
import { AssistantEventType, sessionAssistantSchema } from '@opencrane/events-agents';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { turnToolReaders } from '@opencrane/tools-offers/turn-readers';
import type { recallBridge } from '../recall-bridge.ts';
import { prepareInitialMemory } from '@opencrane/memory-initial-delivery/delivery';
import { logInitialMemoryRefusal } from '@opencrane/memory-operations/operations';
import { computerCredentials } from '@opencrane/auth-computers/credentials';
import type { tokenIssuer } from '@opencrane/auth-tokens';
import {
  approvalActivity,
  confirmDecisionAccess,
  requireActiveConversationTurn,
} from '@opencrane/models-decisions-activity';
import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { decisionAuthorityFence } from '@opencrane/authz-checks/authority';
import type { connectMcpCatalogue } from '@opencrane/projections-database/postgres';
import { modelForTask } from '@opencrane/models-routing';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';
import { requireTurnMember, TurnAdmissionRejected } from '@opencrane/conversations-admission-authority';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import type { ChatOptions } from '../options.ts';
import type { TurnStartReport } from '@opencrane/conversations-admission/types';
import { requireOpenConversation, turnContextFor, TurnContextUnavailable }
  from '@opencrane/conversations-history-replies/turn-context';

import { renderInitialInput, initialReply } from '@opencrane/conversations-history-replies/initial';
import type { TurnCredentialDelivery } from './turn-credentials.types.ts';

const initialDependenciesUnavailable = 'Initial Memory dependencies unavailable';
const initialReplay = 'Initial Memory start replayed';
const memoryCheckLimitMs = 10_000;

const assistantKindFields = { kind: true } as const;
const assistantKind = sessionAssistantSchema.pick(assistantKindFields);
const savedAssistantKindFields = { kind: z.string() };
const savedAssistantKind = assistantKind.extend(savedAssistantKindFields);

type BridgeOptions = { recall?: ReturnType<typeof recallBridge> } &
  Pick<ChatOptions, 'silo' | 'store'> &
  Partial<Pick<ChatOptions, 'binding' | 'db' | 'feed' | 'memoryDb'>> & { keyDirectory?: string;
    catalogue?: Pick<ReturnType<typeof connectMcpCatalogue>, 'rows'>;
    preparePersonalOAuth?: PreparePersonalOAuth;
    loadOAuthConfiguration?: OAuthConfigurationLoader };
type Tokens = Awaited<ReturnType<typeof tokenIssuer>>;

/** Recheck access around signing so that a revoked turn cannot receive credentials. */
export async function releaseTurnCredentials(options: BridgeOptions,
  context: Parameters<typeof turnCommand>[1],
  tokens: Tokens | undefined, delivery: TurnCredentialDelivery)
{
  const { report, binding, acknowledgement, deliverInitial } = delivery;
  try {
    const input = await turnContextFor(options, report, binding);
    const recall = await prepareRecallForStart(options, binding, report, input);
    await requireOpenConversation(options, report);
    if (!tokens) {
      throw new Error('Turn issuer unavailable');
    }
    const initial = input?.renewal ? undefined
      : await initialMemoryFor(options, context, binding, report.replay === true);
    // Finish recall history and deployment reads before starting the short credential check.
    await confirmRecall(recall);
    const personalSelections = await selectedPersonalProfiles(options,
      binding.requesterId, context.assistantId);
    const confirmMemory = await turnMemoryCheck(options, context, binding);
    await confirmMemory();
    await requireTurnMember(options.store, options.silo, binding.requesterId);
    const credentials = computerCredentials(options.store, tokens, options.silo);
    const turn = { ...binding, assistantId: context.assistantId,
      model: binding.model ?? modelForTask(binding.task), personalSelections };
    const grant = await credentials.turn(turn);
    // Check only new activity after signing; keep full history outside the access deadline.
    await requireTurnMember(options.store, options.silo, binding.requesterId);
    await confirmMemory();
    await confirmRecall(recall);
    if (initial && input) {
      const prepared = initial;
      const readyInput = input;
      /** Deliver the first Memory block only while the signed turn is still valid. */
      function release(block: string)
      {
        const rendered = renderInitialInput(readyInput, block);
        const reply = initialReply(turn, rendered, grant, acknowledgement, recall?.tools);
        recall?.check();
        deliverInitial(reply);
      }
      await prepared.pending.consume(release);
      return;
    }
    acknowledgement.model = turn.model;
    acknowledgement.token = grant.value;
    acknowledgement.expiresAt = grant.expiresAt;
    if (input?.history !== undefined) {
      acknowledgement.context = input.history;
    }
  } catch (error) {
    if (error instanceof TurnAdmissionRejected || error instanceof LoadedMemoryRefused ||
        error instanceof MemberAccessRefused) {
      acknowledgement.refused = error.message;
      return;
    }
    if (!(error instanceof TurnContextUnavailable)) {
      throw error;
    }
    const failure = { ...report, status: TurnStatus.Failed };
    await turnCommand(options.store, context, failure);
    acknowledgement.refused = error.message;
  }
}

/** Sign only personal account choices that allow this assistant to use them. */
async function selectedPersonalProfiles(options: BridgeOptions, requesterId: string,
  assistantId: string)
{
  const selected: PersonalTurnSelection[] = [];
  if (!options.binding || !options.catalogue) {
    return selected;
  }
  const readerOptions = { ...options, binding: options.binding };
  const readers = turnToolReaders(readerOptions);
  const servers = await options.catalogue.rows(options.silo);
  for (const server of servers) {
    if (selected.length === maximumPersonalSelections) {
      break;
    }
    try {
      const choice = await readers.readSelection(requesterId, server.serverId, assistantId);
      if (choice?.assistantAllowed) {
        const selection = { serverId: server.serverId, profileId: choice.profileId,
          selectionRevision: choice.selectionRevision };
        selected.push(selection);
      }
    } catch {
      // Leave an unavailable account out of the signed turn.
    }
  }
  return selected;
}

/** Reuse confirmed initial input on renewal to avoid preparing Recall twice. */
async function prepareRecallForStart(options: BridgeOptions,
  binding: NonNullable<Awaited<ReturnType<typeof turnCommand>>>, report: TurnStartReport,
  input: { renewal: boolean } | undefined)
{
  // Reuse proved initial delivery on renewal; keep checking loaded memory before signing.
  if (input?.renewal) {
    return undefined;
  }
  return options.recall?.prepare(binding, report.replay === true);
}

/** Confirm access to the facts chosen before the grant was signed. */
async function confirmRecall(recall: { confirm(): Promise<void> } | undefined)
{
  if (recall) {
    await recall.confirm();
  }
}

/** Load a fresh personal turn once and refuse a replay before exposing the first input. */
async function initialMemoryFor(options: BridgeOptions,
  context: Parameters<typeof turnCommand>[1],
  turn: NonNullable<Awaited<ReturnType<typeof turnCommand>>>, replay: boolean)
{
  const conversation = { contextKind: turn.sharingClass ? sharedChildContext : undefined } as const;
  const input = { conversation, requestedMode: turn.executionMode,
    memoryEnabled: turn.executionMode === TurnExecutionMode.Restricted };
  const configuration = sessionConfiguration(input);
  if (turn.executionMode !== TurnExecutionMode.Restricted || configuration.sharingClass
    || turn.rootId !== undefined) {
    return undefined;
  }
  const assistant = await creationEvent(options.store, options.silo,
    `assistant-${context.assistantId}`, AssistantEventType.Created);
  const details = savedAssistantKind.parse(assistant.data);
  const personalInput = { ...input, assistantKind: details.kind };
  const personal = sessionConfiguration(personalInput);
  if (personal.memory !== SessionMemory.Personal) {
    return undefined;
  }
  if (replay || !options.db || !options.binding || !options.feed) {
    let reason = initialDependenciesUnavailable;
    if (replay) {
      reason = initialReplay;
    }
    const cause = new Error(reason);
    const refusal = new LoadedMemoryRefused({ cause });
    logInitialMemoryRefusal(refusal, 'credentials');
    throw refusal;
  }
  const activity = await approvalActivity(options.store, options.silo, context.assistantId,
    turn.conversationId, turn.turnId, performance.now() + memoryCheckLimitMs);
  const generationInteger = z.int();
  const computerFields = { computerId: z.literal(context.computerId),
    generation: generationInteger.positive() };
  const computerSchema = z.object(computerFields);
  const computer = computerSchema.safeParse(activity.computer.lifecycle?.event.data);
  if (!computer.success) {
    const cause = new Error('Initial Memory computer mismatch');
    const refusal = new LoadedMemoryRefused({ cause });
    logInitialMemoryRefusal(refusal, 'credentials');
    throw refusal;
  }
  const claims = { silo: options.silo, requester: turn.requesterId,
    assistant: context.assistantId, computer: context.computerId, generation: computer.data.generation,
    conversation: turn.conversationId, turn: turn.turnId, thread: turn.threadId };
  const memoryOptions = { ...options, db: options.memoryDb ?? options.db, scopeDb: options.db,
    binding: options.binding, feed: options.feed };
  const pending = await prepareInitialMemory(memoryOptions, claims);
  await pending.load();
  return { pending };
}

/** Recheck the saved membership and Memory positions around credential signing. */
async function turnMemoryCheck(options: BridgeOptions,
  context: Parameters<typeof turnCommand>[1],
  turn: NonNullable<Awaited<ReturnType<typeof turnCommand>>>)
{
  try {
    const deadline = performance.now() + memoryCheckLimitMs;
    const activity = await approvalActivity(options.store, options.silo, context.assistantId,
      turn.conversationId, turn.turnId, deadline);
    // Refuse Stops already saved before the later activity checks begin watching new events.
    requireActiveConversationTurn(activity.conversation, turn.turnId);
    const generationInteger = z.int();
    const computerFields = { computerId: z.string(), generation: generationInteger.positive() };
    const computerSchema = z.object(computerFields);
    const computer = computerSchema.parse(activity.computer.lifecycle?.event.data);
    if (computer.computerId !== context.computerId) {
      throw new LoadedMemoryRefused();
    }
    const claims = { silo: options.silo, requester: turn.requesterId,
      assistant: context.assistantId, computer: context.computerId, generation: computer.generation,
      conversation: turn.conversationId, turn: turn.turnId, thread: turn.threadId };
    const memory = await prepareLoadedMemory(options.store, options.binding, claims,
      activity.conversation, deadline);
    const subjects = [`member-${turn.requesterId}`, `assistant-${context.assistantId}`];
    const authority = await decisionAuthorityFence(options.store, performance.now(), subjects,
      turn.requesterId, context.assistantId);
    /** Compare the original access positions with the latest activity. */
    async function confirmAccess()
    {
      await confirmDecisionAccess(activity, authority, false, true);
    }
    const snapshot = { include: authority.include, head: authority.head,
      deadline: authority.deadline };
    const fresh = Object.assign(confirmAccess, snapshot);
    /** Preserve the member refusal when a Memory check races a revocation. */
    async function confirm()
    {
      try {
        await memory.confirm(fresh);
      } catch (error) {
        if (error instanceof MemberAccessRefused) {
          throw error;
        }
        // Keep the closed-chat reason after abandoning a failed memory-free check.
        if (!memory.loaded) {
          await requireOpenConversation(options, turn);
        }
        throw new LoadedMemoryRefused();
      }
    }
    return confirm;
  } catch (error) {
    if (error instanceof MemberAccessRefused) {
      throw error;
    }
    throw new LoadedMemoryRefused();
  }
}

/** Reply once for every sequence in a batch while the Computer is connected. */
export function sendAcknowledgement(socket: WebSocket, sequences: number[], acknowledgement: object)
{
  if (socket.readyState === socket.OPEN) {
    for (const sequence of sequences) {
      const reply = { ...acknowledgement, sequence };
      socket.send(JSON.stringify(reply));
    }
  }
}
