/** @file Check and save administrative tool reviews, publications and mode changes. */
import type { EventPayload } from '@opencrane/events-definitions/types';
import { serverEvent } from '@opencrane/event-store/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { readCataloguePolicy, authorityFence } from '@opencrane/authz';
import { publicationEntry, publicationDigest } from './publication.ts';
import { currentMembership } from '@opencrane/people';
import { readActiveMember } from '@opencrane/people';
import { z } from 'zod';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { losslessJson } from '@opencrane/events/lossless-json';
import {
  ToolMode,
  toolChoiceNameSchema,
  toolModeSchema,
} from '@opencrane/events-tools-catalogue/modes';
import { mcpServerReviewedDataSchema, mcpToolModeSetDataSchema } from '@opencrane/events-tools-catalogue/review';
import { mcpPublicationIntentDataSchema } from '@opencrane/events-tools-catalogue/publication';
import { applyToolPolicy, emptyToolPolicy, isToolPolicyAvailable, isToolReviewCurrent,
  reviewedToolChoices } from '@opencrane/projections/tool-policy';
import { memberAuthorisation, type Binding } from '@opencrane/authz';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';

/** Include current publication availability with the saved tool choices. */
export function toolPolicyFromRows(rows: StoredEvent[]) {
  const policy = foldPolicy(rows);
  return { ...policy, published: isToolPolicyAvailable(policy) };
}

/** Apply policy events in stream order so that each choice keeps its revision. */
function foldPolicy(rows: StoredEvent[]) {
  let policy = emptyToolPolicy();
  for (const row of rows) {
    policy = applyToolPolicy(policy, row.event, row.sequence);
  }
  return policy;
}

/** Load the tool policy and its saved position for the next command. */
export async function readToolPolicy(store: EventStore, silo: string, serverId: string,
  deadline = Infinity) {
  return readCataloguePolicy(store, silo, serverId, deadline);
}
const id = recordIdSchema;
const commandFields = { commandId: id, expectedSequence: z.int().nonnegative() };
const input = z.strictObject({
  ...commandFields,
  connectionId: id,
  toolName: toolChoiceNameSchema,
  toolRevision: z.string().regex(/^[a-f0-9]{64}$/u),
  mode: toolModeSchema,
});
const reviewFields = mcpServerReviewedDataSchema.omit({ serverId: true, reviewedBy: true });
const reviewInput = reviewFields.extend(commandFields);

/** Save the administrator’s review against the definitions they inspected. */
export async function reviewToolPolicy(store: EventStore, binding: Binding, memberId: string,
  serverId: string, raw: unknown) {
  const command = reviewInput.parse(raw);
  const { commandId, expectedSequence, ...review } = command;
  const payload = { ...review, serverId, reviewedBy: memberId };
  // Read definitions before starting the short access check.
  const deadline = performance.now() + 10_000;
  const rows = await history(store, `mcp-${serverId}`, binding.silo, deadline);
  const state = foldPolicy(rows);
  const tools = reviewedToolChoices(state, payload, Date.now());
  const valid = state.sequence === expectedSequence && tools !== null;
  const reference = { commandId, expectedSequence };
  const expiresAt = Date.parse(state.expiresAt ?? '');
  const result = await saveToolCommand(store, binding, memberId, serverId, 'mcp.server_reviewed',
    payload, reference, rows, valid, expiresAt);
  if (result.status !== 'appended' || !('sequence' in result)) {
    return result;
  }
  return savedToolPolicyResult(store, binding.silo, memberId, serverId, reference,
    'mcp.server_reviewed', payload, rows, result.sequence);
}

const publicationInput = z.strictObject({ ...commandFields, reviewRevision: z.int().positive() });

/** Record the intent to publish a reviewed catalogue. */
export async function publishToolPolicy(store: EventStore, binding: Binding, memberId: string,
  serverId: string, raw: unknown) {
  const command = publicationInput.parse(raw);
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
  const result = await saveToolCommand(store, binding, memberId, serverId, 'mcp.server_published',
    payload, command, rows, valid, Date.parse(state.expiresAt ?? ''));
  if (result.status !== 'appended' || !('sequence' in result)) {
    return result;
  }
  return savedToolPolicyResult(store, binding.silo, memberId, serverId, command,
    'mcp.server_published', payload, rows, result.sequence);
}

/** Save a mode change for the reviewed revision, requiring explicit evidence to allow or ask. */
export async function setToolPolicy(store: EventStore, binding: Binding, memberId: string,
  serverId: string, raw: unknown) {
  const command = input.parse(raw);
  const deadline = performance.now() + 10_000;
  const rows = await history(store, `mcp-${serverId}`, binding.silo, deadline);
  const state = foldPolicy(rows);
  const payload = { serverId, connectionId: command.connectionId, toolName: command.toolName,
    toolRevision: command.toolRevision, mode: command.mode, setBy: memberId };
  /** Find the tool whose mode the administrator wants to change. */
  function matchesName(tool: { name: string }) {
    return tool.name === command.toolName;
  }
  const tool = state.tools.find(matchesName);
  const declaration = state.catalogue?.tools?.find(matchesName);
  const safeChoice = command.mode === ToolMode.Block || (tool?.costCents === 0 &&
    declaration?.review !== undefined);
  const valid = state.sequence === command.expectedSequence &&
    state.connectionId === command.connectionId && tool?.reviewed === true &&
    tool.revision === command.toolRevision && safeChoice;
  const result = await saveToolCommand(store, binding, memberId, serverId, 'mcp.tool_mode_set',
    payload, command, rows, valid);
  if (result.status !== 'appended' || !('sequence' in result)) {
    return result;
  }
  return savedToolPolicyResult(store, binding.silo, memberId, serverId, command,
    'mcp.tool_mode_set', payload, rows, result.sequence);
}

/** Refuse a retry if the saved request, actor or starting position differs. */
async function savedToolPolicyResult(store: EventStore, silo: string, memberId: string,
  serverId: string, command: { commandId: string; expectedSequence: number },
  type: 'mcp.tool_mode_set' | 'mcp.server_reviewed' | 'mcp.server_published',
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
  if (event.type === 'mcp.server_published') {
    return toolPublicationReceipt(row, serverId, memberId, changeRef);
  }
  if (event.type === 'mcp.server_reviewed') {
    return toolReviewReceipt(row, serverId, memberId, changeRef);
  }
  if (event.type !== 'mcp.tool_mode_set') {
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

/** Recheck administrator access and save at most one change before expiry. */
export async function saveToolCommand(store: EventStore, binding: Binding, memberId: string,
  serverId: string, type: string, payload: EventPayload,
  command: { commandId: string; expectedSequence: number }, rows: StoredEvent[], valid: boolean,
  expiresAt = Infinity) {
  const auth = memberAuthorisation(binding);
  const permission = await auth.check(memberId, 'admin');
  if (!permission.allowed) {
    throw new Error('Access changed');
  }
  const fresh = await authorityFence(store, performance.now());
  const membership = await currentMembership(store, binding.silo, memberId, fresh);
  if (!['owner', 'admin'].includes(membership.role)) {
    throw new Error('Access changed');
  }
  for (const row of membership.facts) {
    if (!await auth.applied(row.event.id)) {
      throw new Error('IAM projection behind');
    }
  }
  /** Find a previous attempt with the same command identifier. */
  function matchesCommand(row: StoredEvent) {
    return row.event.commandId === command.commandId;
  }
  const prior = rows.find(matchesCommand);
  if (prior) {
    const savedData = JSON.stringify(prior.event.data);
    const payloadData = JSON.stringify(payload);
    const savedDigest = losslessJson(savedData).digest;
    const payloadDigest = losslessJson(payloadData).digest;
    const samePayload = savedDigest === payloadDigest;
    const sameActor = prior.event.principal?.kind === 'human' &&
      prior.event.principal.id === memberId;
    const status = samePayload && sameActor && prior.event.type === type ? 'appended' : 'conflict';
    await fresh();
    return { status, sequence: prior.sequence };
  }
  if (!valid) {
    return { status: 'conflict' };
  }
  const event = serverEvent({ ...envelope(binding.silo, `mcp-${serverId}`, type, payload, command.commandId),
    principal: { kind: 'human' as const, id: memberId } });
  await fresh();
  if (Date.now() >= expiresAt) {
    return { status: 'conflict' };
  }
  const deadline = Math.min(fresh.deadline, performance.now() + expiresAt - Date.now());
  // Reuse the history already read and recheck access immediately before publishing.
  const append = { event, expectedSequence: command.expectedSequence, deadline,
    historyChecked: true as const, checkAccess: fresh };
  return store.append(append);
}
