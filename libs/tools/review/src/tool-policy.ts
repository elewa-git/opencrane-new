/** @file Check and save administrative tool reviews, publications and mode changes. */
import { z } from 'zod';

import type { Binding } from '@opencrane/authz/client';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { digestSchema } from '@opencrane/events-fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemberRole } from '@opencrane/events-people-membership';
import {
  ToolMode,
  toolChoiceNameSchema,
  toolModeSchema,
} from '@opencrane/events-tools-catalogue/modes';
import { mcpPublicationIntentDataSchema } from '@opencrane/events-tools-catalogue/publication';
import {
  mcpServerReviewedDataSchema,
  mcpToolModeSetDataSchema,
  ToolReviewEventType,
} from '@opencrane/events-tools-catalogue/review';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { isToolPolicyAvailable, isToolReviewCurrent } from '@opencrane/projections-tools-policy';
import { reviewedToolChoices } from '@opencrane/projections-tools-policy/review';
import { settingsAvailability } from '@opencrane/protocol-tools-register/availability';

import { foldPolicy, toolPolicyExpiryMs, toolPolicyFromRows } from './choices.ts';
import { saveToolCommand } from './hosted-tool-command.ts';
import type { SavedToolChange } from './hosted-tool-command.types.ts';
import { publicationEntry, publicationDigest } from './publication.ts';

/** Limit catalogue reads separately from the short administrator access check. */
const toolHistoryTimeoutMs = 10_000;

/** Supply the fixed digest placeholder only when a publication has no valid entry. */
const missingFragmentDigest = '0'.repeat(64);

/** Hide the result when the history cannot prove one matching change by this administrator. */
const unconfirmedToolChange = 'unknown';

/** Report a failed receipt lookup without returning a partial tool history. */
const toolChangeUnavailable = 'Tool change unavailable';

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
export async function reviewToolPolicy(
  store: EventStore,
  binding: Binding,
  memberId: string,
  serverId: string,
  command: z.output<typeof toolReviewCommandSchema>,
)
{
  const { commandId, expectedSequence, ...review } = command;
  const payload = { ...review, serverId, reviewedBy: memberId };
  // Read definitions before starting the short access check.
  const deadline = performance.now() + toolHistoryTimeoutMs;
  const rows = await history(store, `mcp-${serverId}`, binding.silo, deadline);
  const state = foldPolicy(rows);
  const tools = reviewedToolChoices(state, payload, Date.now());
  const valid = state.sequence === expectedSequence && tools !== null;
  const reference = { commandId, expectedSequence };
  const expiresAt = toolPolicyExpiryMs(state.expiresAt);
  const change = { serverId, payload, command: reference, rows, valid, expiresAt };
  const result = await saveToolCommand(store, binding, memberId, change, ToolReviewEventType.Reviewed);
  if (result.status !== AppendStatus.Appended || !('sequence' in result)) {
    return result;
  }
  const saved = { change, type: ToolReviewEventType.Reviewed, sequence: result.sequence };
  return savedToolPolicyResult(store, binding.silo, memberId, saved);
}

/** Require a saved review before Server can request publication of the catalogue. */
export const toolPublicationCommandSchema = z.strictObject({
  ...commandFields,
  reviewRevision: integer.positive(),
});

/** Record the intent to publish a reviewed catalogue. */
export async function publishToolPolicy(
  store: EventStore,
  binding: Binding,
  memberId: string,
  serverId: string,
  command: z.output<typeof toolPublicationCommandSchema>,
)
{
  const rows = await history(store, `mcp-${serverId}`, binding.silo, performance.now() + 10_000);
  const state = foldPolicy(rows);
  const entry = publicationEntry(state);
  /** Find a previous attempt with the same command identifier. */
  function matchesCommand(row: StoredEvent)
  {
    return row.event.commandId === command.commandId;
  }
  const prior = rows.find(matchesCommand);
  const original = mcpPublicationIntentDataSchema.safeParse(prior?.event.data);
  let fragmentDigest = missingFragmentDigest;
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
  if (result.status !== AppendStatus.Appended || !('sequence' in result)) {
    return result;
  }
  const saved = { change, type: ToolReviewEventType.Published, sequence: result.sequence };
  return savedToolPolicyResult(store, binding.silo, memberId, saved);
}

/** Save a mode change for the reviewed revision, requiring explicit evidence to allow or ask. */
export async function setToolPolicy(
  store: EventStore,
  binding: Binding,
  memberId: string,
  serverId: string,
  command: z.output<typeof toolModeCommandSchema>,
)
{
  const deadline = performance.now() + toolHistoryTimeoutMs;
  const rows = await history(store, `mcp-${serverId}`, binding.silo, deadline);
  const state = foldPolicy(rows);
  const payload = { serverId, connectionId: command.connectionId, toolName: command.toolName,
    toolRevision: command.toolRevision, mode: command.mode, setBy: memberId };
  /** Find the tool whose mode the administrator wants to change. */
  function matchesName(tool: Pick<typeof state.tools[number], 'name'>)
  {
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
  if (result.status !== AppendStatus.Appended || !('sequence' in result)) {
    return result;
  }
  const saved = { change, type: ToolReviewEventType.ModeSet, sequence: result.sequence };
  return savedToolPolicyResult(store, binding.silo, memberId, saved);
}

/** Refuse a retry if the saved request, actor or starting position differs. */
async function savedToolPolicyResult(
  store: EventStore,
  silo: string,
  memberId: string,
  confirmation: SavedToolChange,
)
{
  const { change, type, sequence } = confirmation;
  const { serverId, command, payload, rows } = change;
  // Read the stored event so broker deduplication cannot confirm a different save.
  const saved = await store.readEvent(sequence, performance.now() + toolHistoryTimeoutMs);
  const receipt = toolChangeReceipt(saved, silo, serverId, memberId, command.commandId);
  const prior = referencedToolChanges(rows, command.commandId);
  if (prior.length > 1 || (prior[0] && publicationDigest(prior[0]) !== publicationDigest(saved))) {
    return { status: AppendStatus.Conflict };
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
    return { status: AppendStatus.Conflict };
  }
  return { status: AppendStatus.Appended, sequence, receipt };
}

/** Select the receipt that matches the saved change and the person who made it. */
function toolChangeReceipt(row: StoredEvent, silo: string, serverId: string,
  memberId: string, changeRef: string)
{
  const event = row.event;
  if (event.silo !== silo || event.subject !== `mcp-${serverId}` ||
      event.id !== changeRef || event.commandId !== changeRef ||
      event.source !== EventSource.Server ||
      event.principal?.kind !== PrincipalKind.Human || event.principal.id !== memberId) {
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
  changeRef: string)
{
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
  changeRef: string)
{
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
  changeRef: string)
{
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
function referencedToolChanges(rows: StoredEvent[], changeRef: string)
{
  /** Match the recorded request to the supplied change reference. */
  function matchesReference(row: StoredEvent)
  {
    return row.event.id === changeRef || row.event.commandId === changeRef;
  }
  return rows.filter(matchesReference);
}

/** Check the caller’s access again after loading the saved change. */
export async function readToolModeChange(store: EventStore, binding: Binding, memberId: string,
  serverId: string, changeRef: string)
{
  try {
    return await loadToolModeChange(store, binding.silo, memberId, serverId, changeRef);
  } finally {
    // Check access after successful or failed loading, without a write deadline.
    await readActiveMember(store, binding, memberId, MemberRole.Admin);
  }
}

/** Recover the original choice independently of current tool availability. */
async function loadToolModeChange(store: EventStore, silo: string, memberId: string,
  serverId: string, changeRef: string)
{
  const deadline = performance.now() + toolHistoryTimeoutMs;
  const rows: StoredEvent[] = [];
  for await (const row of store.readStream(`mcp-${serverId}`, 1, deadline)) {
    if (row.event.silo !== silo || row.event.subject !== `mcp-${serverId}`) {
      return { status: unconfirmedToolChange };
    }
    rows.push(row);
  }
  if (performance.now() > deadline) {
    throw new Error(toolChangeUnavailable);
  }
  const matching = referencedToolChanges(rows, changeRef);
  if (matching.length !== 1) {
    return { status: unconfirmedToolChange };
  }
  const saved = matching[0];
  const receipt = saved && toolChangeReceipt(saved, silo, serverId, memberId, changeRef);
  if (!receipt) {
    return { status: unconfirmedToolChange };
  }
  const policy = toolPolicyFromRows(rows);
  const current = isToolReviewCurrent(policy) && isToolPolicyAvailable(policy);
  // Keep the saved choice separate from today's availability and requester permissions.
  const availability = settingsAvailability(current, policy.sequence);
  return { status: AppendStatus.Appended, receipt, availability };
}
