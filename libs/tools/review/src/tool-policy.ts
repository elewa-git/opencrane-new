/** @file Check and save administrative tool reviews, publications and mode changes. */
import type { EventPayload } from '@opencrane/events-definitions/types';
import { digestSchema } from '@opencrane/events-fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { publicationEntry, publicationDigest } from './publication.ts';
import { readActiveMember } from '@opencrane/people/member-authority';
import { z } from 'zod';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  ToolMode,
  toolChoiceNameSchema,
  toolModeSchema,
} from '@opencrane/events-tools-catalogue/modes';
import {
  mcpServerReviewedDataSchema,
  mcpToolModeSetDataSchema,
  ToolReviewEventType,
} from '@opencrane/events-tools-catalogue/review';
import { mcpPublicationIntentDataSchema } from '@opencrane/events-tools-catalogue/publication';
import { isToolPolicyAvailable, isToolReviewCurrent,
  reviewedToolChoices } from '@opencrane/projections/tool-policy';
import type { Binding } from '@opencrane/authz/client';
import { history } from '@opencrane/event-store/event-history';
import { foldPolicy, toolPolicyExpiryMs, toolPolicyFromRows } from './choices.ts';
import { saveToolCommand } from './hosted-tool-command.ts';

const integer = z.int();
const commandFields = { commandId: recordIdSchema, expectedSequence: integer.nonnegative() };

/** Validate the tool, connection and revision shown when the administrator chose a mode. */
export const toolModeCommandSchema = z.strictObject({
  ...commandFields,
  connectionId: recordIdSchema,
  toolName: toolChoiceNameSchema,
  toolRevision: digestSchema,
  mode: toolModeSchema,
});
const reviewFields = mcpServerReviewedDataSchema.omit({ serverId: true, reviewedBy: true });
/** Accept only the choices the administrator can supply for this catalogue. */
export const toolReviewCommandSchema = reviewFields.extend(commandFields);

/** Save the administrator’s review against the definitions they inspected. */
export async function reviewToolPolicy(store: EventStore, binding: Binding, memberId: string,
  serverId: string, raw: z.input<typeof toolReviewCommandSchema>) {
  const command = toolReviewCommandSchema.parse(raw);
  const { commandId, expectedSequence, ...review } = command;
  const payload = { ...review, serverId, reviewedBy: memberId };
  // Read definitions before starting the short access check.
  const deadline = performance.now() + 10_000;
  const rows = await history(store, `mcp-${serverId}`, binding.silo, deadline);
  const state = foldPolicy(rows);
  const tools = reviewedToolChoices(state, payload, Date.now());
  const valid = state.sequence === expectedSequence && tools !== null;
  const reference = { commandId, expectedSequence };
  const expiresAt = toolPolicyExpiryMs(state.expiresAt);
  const change = { serverId, payload, command: reference, rows, valid, expiresAt };
  const result = await saveToolCommand(store, binding, memberId, change, ToolReviewEventType.Reviewed);
  if (result.status !== 'appended' || !('sequence' in result)) {
    return result;
  }
  return savedToolPolicyResult(store, binding.silo, memberId, serverId, reference,
    ToolReviewEventType.Reviewed, payload, rows, result.sequence);
}

/** Require a saved review before Server can request publication of the catalogue. */
export const toolPublicationCommandSchema = z.strictObject({
  ...commandFields,
  reviewRevision: integer.positive(),
});

/** Record the intent to publish a reviewed catalogue. */
export async function publishToolPolicy(store: EventStore, binding: Binding, memberId: string,
  serverId: string, raw: z.input<typeof toolPublicationCommandSchema>) {
  const command = toolPublicationCommandSchema.parse(raw);
  const rows = await history(store, `mcp-${serverId}`, binding.silo, performance.now() + 10_000);
  const state = foldPolicy(rows);
  const entry = publicationEntry(state);
  /** Find a previous attempt with the same command identifier. */
  function matchesCommand(row: StoredEvent) {
    return row.event.commandId === command.commandId;
  }
  const prior = rows.find(matchesCommand);
  const original = mcpPublicationIntentDataSchema.safeParse(prior?.event.data);
  let fragmentDigest = '0'.repeat(64);
  if (original.success) {
    fragmentDigest = original.data.fragmentDigest;
  } else if (entry) {
    fragmentDigest = publicationDigest(entry);
  }
  const payload = { ...command, serverId, publishedBy: memberId, fragmentDigest };
  const valid = entry !== null && command.reviewRevision === state.reviewRevision &&
    command.expectedSequence === state.sequence;
  const expiresAt = toolPolicyExpiryMs(state.expiresAt);
  const change = { serverId, payload, command, rows, valid, expiresAt };
  const result = await saveToolCommand(store, binding, memberId, change, ToolReviewEventType.Published);
  if (result.status !== 'appended' || !('sequence' in result)) {
    return result;
  }
  return savedToolPolicyResult(store, binding.silo, memberId, serverId, command,
    ToolReviewEventType.Published, payload, rows, result.sequence);
}

/** Save a mode change for the reviewed revision, requiring explicit evidence to allow or ask. */
export async function setToolPolicy(store: EventStore, binding: Binding, memberId: string,
  serverId: string, raw: z.input<typeof toolModeCommandSchema>) {
  const command = toolModeCommandSchema.parse(raw);
  const deadline = performance.now() + 10_000;
  const rows = await history(store, `mcp-${serverId}`, binding.silo, deadline);
  const state = foldPolicy(rows);
  const payload = { serverId, connectionId: command.connectionId, toolName: command.toolName,
    toolRevision: command.toolRevision, mode: command.mode, setBy: memberId };
  /** Find the tool whose mode the administrator wants to change. */
  function matchesName(tool: Pick<typeof state.tools[number], 'name'>) {
    return tool.name === command.toolName;
  }
  const tool = state.tools.find(matchesName);
  const declaration = state.catalogue?.tools?.find(matchesName);
  const safeChoice = command.mode === ToolMode.Block || (tool?.costCents === 0 &&
    declaration?.review !== undefined);
  const valid = state.sequence === command.expectedSequence &&
    state.connectionId === command.connectionId && tool?.reviewed === true &&
    tool.revision === command.toolRevision && safeChoice;
  const change = { serverId, payload, command, rows, valid };
  const result = await saveToolCommand(store, binding, memberId, change, ToolReviewEventType.ModeSet);
  if (result.status !== 'appended' || !('sequence' in result)) {
    return result;
  }
  return savedToolPolicyResult(store, binding.silo, memberId, serverId, command,
    ToolReviewEventType.ModeSet, payload, rows, result.sequence);
}

/** Refuse a retry if the saved request, actor or starting position differs. */
async function savedToolPolicyResult(store: EventStore, silo: string, memberId: string,
  serverId: string, command: { commandId: string; expectedSequence: number },
  type: typeof ToolReviewEventType[keyof typeof ToolReviewEventType],
  payload: EventPayload,
  rows: StoredEvent[], sequence: number) {
  // Read the stored event so broker deduplication cannot confirm a different save.
  const saved = await store.readEvent(sequence, performance.now() + 10_000);
  const receipt = toolChangeReceipt(saved, silo, serverId, memberId, command.commandId);
  const prior = referencedToolChanges(rows, command.commandId);
  if (prior.length > 1 || (prior[0] && publicationDigest(prior[0]) !== publicationDigest(saved))) {
    return { status: 'conflict' };
  }
  // Recover the original write position without adding fields to existing events.
  let originalSequence = 0;
  for (const row of rows) {
    if (row.sequence < saved.sequence) {
      originalSequence = row.sequence;
    }
  }
  if (!receipt || saved.event.type !== type || originalSequence !== command.expectedSequence ||
      publicationDigest(saved.event.data) !== publicationDigest(payload)) {
    return { status: 'conflict' };
  }
  return { status: 'appended', sequence, receipt };
}

/** Select the receipt that matches the saved change and the person who made it. */
function toolChangeReceipt(row: StoredEvent, silo: string, serverId: string,
  memberId: string, changeRef: string) {
  const event = row.event;
  if (event.silo !== silo || event.subject !== `mcp-${serverId}` ||
      event.id !== changeRef || event.commandId !== changeRef ||
      event.source !== 'opencrane-server' ||
      event.principal?.kind !== 'human' || event.principal.id !== memberId) {
    return null;
  }
  if (event.type === ToolReviewEventType.Published) {
    return toolPublicationReceipt(row, serverId, memberId, changeRef);
  }
  if (event.type === ToolReviewEventType.Reviewed) {
    return toolReviewReceipt(row, serverId, memberId, changeRef);
  }
  if (event.type !== ToolReviewEventType.ModeSet) {
    return null;
  }
  return toolModeReceipt(row, serverId, memberId, changeRef);
}

/** Confirm the saved choice for one tool and the revision it applied to. */
function toolModeReceipt(row: StoredEvent, serverId: string, memberId: string,
  changeRef: string) {
  const event = row.event;
  const parsed = mcpToolModeSetDataSchema.safeParse(event.data);
  if (!parsed.success || parsed.data.serverId !== serverId || parsed.data.setBy !== memberId ||
      !parsed.data.connectionId || !parsed.data.toolRevision) {
    return null;
  }
  const data = parsed.data;
  return { changeRef, eventId: event.id, recordedAt: event.time, sequence: row.sequence,
    serverId, connectionId: data.connectionId, toolRevision: data.toolRevision,
    mode: data.mode, setBy: data.setBy };
}

/** Confirm the saved review without exposing the tool definitions. */
function toolReviewReceipt(row: StoredEvent, serverId: string, memberId: string,
  changeRef: string) {
  const parsed = mcpServerReviewedDataSchema.safeParse(row.event.data);
  if (!parsed.success || parsed.data.serverId !== serverId || parsed.data.reviewedBy !== memberId) {
    return null;
  }
  const data = parsed.data;
  // Return only saved review facts, without tool definitions or approval descriptions.
  return { changeRef, eventId: row.event.id, recordedAt: row.event.time, sequence: row.sequence,
    serverId, connectionId: data.connectionId, catalogueDigest: data.catalogueDigest,
    policyRevision: data.policyRevision, reviewRevision: row.sequence, reviewedBy: data.reviewedBy };
}

/** Confirm the publication request without promising gateway acceptance. */
function toolPublicationReceipt(row: StoredEvent, serverId: string, memberId: string,
  changeRef: string) {
  const parsed = mcpPublicationIntentDataSchema.safeParse(row.event.data);
  if (!parsed.success || parsed.data.serverId !== serverId ||
      parsed.data.publishedBy !== memberId || parsed.data.commandId !== changeRef) {
    return null;
  }
  const data = parsed.data;
  // Confirm only the saved intent, without claiming gateway acceptance or granting access.
  return { changeRef, eventId: row.event.id, recordedAt: row.event.time, sequence: row.sequence,
    serverId, reviewRevision: data.reviewRevision, fragmentDigest: data.fragmentDigest,
    publishedBy: data.publishedBy };
}

/** Collect every matching change so that duplicate references can be refused. */
function referencedToolChanges(rows: StoredEvent[], changeRef: string) {
  /** Match the recorded request to the supplied change reference. */
  function matchesReference(row: StoredEvent) {
    return row.event.id === changeRef || row.event.commandId === changeRef;
  }
  return rows.filter(matchesReference);
}

/** Check the caller’s access again after loading the saved change. */
export async function readToolModeChange(store: EventStore, binding: Binding, memberId: string,
  serverId: string, changeRef: string) {
  try {
    return await loadToolModeChange(store, binding.silo, memberId, serverId, changeRef);
  } finally {
    // Check access after successful or failed loading, without a write deadline.
    await readActiveMember(store, binding, memberId, 'admin');
  }
}

/** Recover the original choice independently of current tool availability. */
async function loadToolModeChange(store: EventStore, silo: string, memberId: string,
  serverId: string, changeRef: string) {
  const deadline = performance.now() + 10_000;
  const rows: StoredEvent[] = [];
  for await (const row of store.readStream(`mcp-${serverId}`, 1, deadline)) {
    if (row.event.silo !== silo || row.event.subject !== `mcp-${serverId}`) {
      return { status: 'unknown' };
    }
    rows.push(row);
  }
  if (performance.now() > deadline) {
    throw new Error('Tool change unavailable');
  }
  const matching = referencedToolChanges(rows, changeRef);
  if (matching.length !== 1) {
    return { status: 'unknown' };
  }
  const saved = matching[0];
  const receipt = saved && toolChangeReceipt(saved, silo, serverId, memberId, changeRef);
  if (!receipt) {
    return { status: 'unknown' };
  }
  const policy = toolPolicyFromRows(rows);
  const current = isToolReviewCurrent(policy) && isToolPolicyAvailable(policy);
  // Keep the saved choice separate from today's availability and requester permissions.
  const availability = { status: 'unavailable', reason: 'requester_assistant_required',
    policy: current ? 'current' : 'unavailable', sequence: policy.sequence };
  return { status: 'appended', receipt, availability };
}
