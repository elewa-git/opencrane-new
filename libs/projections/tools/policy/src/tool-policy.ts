/** @file Rebuild tool policy from saved registrations, reviews and publication records. */
import { OAuthEventType } from '@opencrane/events-connections/oauth';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { data as eventFields } from '@opencrane/events-envelope/fields';
import { ToolAdmissionEventType } from '@opencrane/events-tools-calls/dispatch';
import {
  hostedCredentialContractSchema, startupRefusalSchema,
} from '@opencrane/events-tools-credentials/startup';
import { CredentialMode } from '@opencrane/events-tools-credentials/values';
import { HostedImageEventType } from '@opencrane/events-tools-images';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { ToolMode, toolModeSchema } from '@opencrane/events-tools-catalogue/modes';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { mcpPublicationIntentDataSchema } from '@opencrane/events-tools-catalogue/publication';
import { GatewayEventType, mcpConfigurationObservationSchema } from '@opencrane/events-tools-gateway';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import {
  ToolDiscoveryEventType, mcpCatalogueCheckedDataSchema, mcpServerDiscoveredDataSchema,
} from '@opencrane/events-tools-catalogue';
import { toolPolicySchema } from '@opencrane/protocol-tools-policy';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

import {
  applyCheck, applyHostedStart, requireHostedCaptureSource, applyCapture, applyChange,
} from './tool-discovery.logic.ts';
import { applyReview, keepsPublication } from './tool-review.logic.ts';

/** List the events that move the saved position without changing the policy. */
const sequenceOnlyEvents = new Set<string>([
  ToolAdmissionEventType.DispatchAdmitted,
  HostedImageEventType.CheckRequested, HostedImageEventType.Checked,
  OAuthEventType.ConfigurationRecorded,
]);

/** Stop publishing when a review is withdrawn, rejected or invalidated by a tool change. */
const withdrawalEvents = new Set<string>([
  ToolReviewEventType.Unpublished, ToolRegistrationEventType.Rejected,
  ToolDiscoveryEventType.ToolsChanged,
]);

/** Start an unregistered policy with no available tools or current review. */
export function emptyToolPolicy(): ToolPolicy {
  return { silo: null, serverId: null, connectionId: null, accountMode: null,
    published: false, sequence: 0,
    policyRevision: 0, catalogue: null, previousCatalogue: null,
    checkedAt: null, expiresAt: null, tools: [] };
}

/** Apply one recorded change to the tool policy at the supplied stream position. */
export function applyToolPolicy(state: ToolPolicy, event: EventEnvelope, sequence: number): ToolPolicy
{
  if (event.type === ToolDiscoveryEventType.Checked)
  {
    const inspection = mcpCatalogueCheckedDataSchema.parse(event.data);
    checkPolicyIdentity(state, event, inspection);
    return applyCheck(state, inspection, sequence);
  }
  const definition = getEventDefinition(event.type);
  const parsed = definition?.dataSchema.parse(event.data);
  const data = eventFields({ data: parsed });
  const serverId = checkPolicyIdentity(state, event, data);
  const identity = { silo: event.silo, serverId };
  const sequenceChange = applySequenceOnlyEvent(state, event, sequence);
  if (sequenceChange) {
    return sequenceChange;
  }
  if (event.type === ToolDiscoveryEventType.HostedStartObserved) {
    return applyHostedStart(state, event, sequence);
  }
  if (event.type === GatewayEventType.MemberObserved) {
    return applyConfigurationObservation(state, event, sequence);
  }
  requireHostedCaptureSource(event, data);
  // Keep approval bindings stable when only the check date changes.
  let next: ToolPolicy = { ...state, ...identity, sequence, policyRevision: sequence,
    configurationObservation: undefined, publicationRevision: undefined };
  if (event.type === ToolRegistrationEventType.Registered) {
    const startupReviewRequired = requiresStartupReview(data);
    next = { ...emptyToolPolicy(), ...identity, sequence, policyRevision: sequence,
      startupReviewRequired, driftHeld: state.driftHeld === true, rejected: state.rejected === true };
  }
  if (event.type === ToolDiscoveryEventType.Discovered) {
    const catalogue = mcpServerDiscoveredDataSchema.parse(parsed);
    next = applyCapture(next, state.catalogue, catalogue);
    if (catalogue.checkedAt !== undefined) {
      next.rejected = false;
    }
  }
  if (event.type === ToolReviewEventType.Reviewed) {
    next = applyReview(next, state, event);
  }
  if (event.type === ToolReviewEventType.Published) {
    return applyPublication(state, next, data);
  }
  if (event.type === ToolRegistrationEventType.Rejected) {
    next = applyRejection(next, data);
  }
  if (withdrawalEvents.has(event.type)) {
    next.published = false;
  }
  if (event.type === ToolDiscoveryEventType.ToolsChanged) {
    next.driftHeld = true;
    next = applyChange(next, state, data);
  }
  if (event.type === ToolReviewEventType.ModeSet) {
    next.tools = applyMode(state, data);
    next.published = keepsPublication(state, next.tools);
  }
  return toolPolicySchema.parse(next);
}

/** Advance the stream position and invalidate admission if a hosted image needs checking. */
function applySequenceOnlyEvent(state: ToolPolicy, event: EventEnvelope, sequence: number) {
  if (invalidatesHostedAdmission(state, event)) {
    // A new image check cannot renew the review of a process that already started.
    return { ...state, sequence, policyRevision: sequence, published: false,
      driftHeld: true, admissionExpiresAt: undefined, reviewRevision: undefined,
      configurationObservation: undefined, publicationRevision: undefined };
  }
  // Advance the write position without changing approvals or catalogue evidence.
  if (sequenceOnlyEvents.has(event.type)) {
    return { ...state, sequence };
  }
  return undefined;
}

/** Require a new admission when an image check starts or finishes for a hosted tool. */
function invalidatesHostedAdmission(state: ToolPolicy, event: EventEnvelope) {
  return state.hostedRun !== undefined &&
    (event.type === HostedImageEventType.CheckRequested || event.type === HostedImageEventType.Checked);
}

/** Record a publication request and wait for its receipt before enabling the tools. */
function applyPublication(state: ToolPolicy, next: ToolPolicy, data: EventPayload) {
  const intent = mcpPublicationIntentDataSchema.safeParse(data);
  if (intent.success) {
    const matchesReview = intent.data.expectedSequence === state.sequence &&
      intent.data.reviewRevision === state.reviewRevision && isToolReviewCurrent(state);
    const publicationRevision = matchesReview ? next.sequence : undefined;
    // End old approvals at the saved request, before any gateway replacement can start.
    // Keep the reviewed tool choices available for this exact publication only.
    return { ...state, sequence: next.sequence, policyRevision: next.sequence,
      publicationRevision, published: false, publication: intent.data,
      driftHeld: state.driftHeld === true || state.published,
      configurationObservation: undefined };
  }
  // Keep drift held until publication can confirm the exact applied revision.
  next.published = state.startupReviewRequired !== true && state.driftHeld !== true;
  return toolPolicySchema.parse(next);
}

/** Enable a matching publication only while its review is current at both timestamps. */
function applyConfigurationObservation(state: ToolPolicy, event: EventEnvelope,
  sequence: number): ToolPolicy {
  const receipt = mcpConfigurationObservationSchema.parse(event.data);
  const intent = state.publication;
  const next = { ...state, sequence };
  // Refresh the receipt after a new live observation of the same reviewed publication.
  if (!intent || receipt.changeRef !== intent.commandId ||
      receipt.fragmentDigest !== intent.fragmentDigest ||
      receipt.reviewRevision !== intent.reviewRevision ||
      receipt.reviewRevision !== state.reviewRevision ||
      !isToolReviewCurrent(state) ||
      receipt.sourceSequence <= intent.expectedSequence || receipt.sourceSequence > state.sequence) {
    return next;
  }
  const observed = { ...next, configurationObservation: receipt };
  const candidate = { ...observed, driftHeld: false, published: true };
  // Enable the first publication and later replacements from the same checked receipt.
  // Require fresh evidence both when the gateway observed it and when it was saved.
  if (isToolPolicyAvailable(candidate, Date.parse(event.time)) &&
      isToolPolicyAvailable(candidate, Date.parse(receipt.observedAt))) {
    return candidate;
  }
  return observed;
}

/** Keep a failed start blocked until a new discovery confirms the server is safe to use. */
function applyRejection(state: ToolPolicy, data: EventPayload): ToolPolicy {
  const refusal = startupRefusalSchema.safeParse(data['reason']);
  if (refusal.success) {
    return { ...state, rejected: true, startupReviewRequired: true };
  }
  return { ...state, rejected: true };
}

/** Ask for review when a hosted server has installation settings or uses credentials at startup. */
function requiresStartupReview(data: EventPayload) {
  const contract = hostedCredentialContractSchema.safeParse(data['credentialContract']);
  return data['kind'] === ToolServerSource.Hosted && (data['installation'] !== undefined ||
    (contract.success && contract.data.credentialMode !== CredentialMode.PerCall));
}

/** Apply a saved mode only to the matching reviewed tool revision. */
function applyMode(state: ToolPolicy, data: EventPayload): ToolPolicy['tools'] {
  if (data['connectionId'] !== state.connectionId) {
    return state.tools;
  }
  /** Select the named tool and its declaration before considering a mode change. */
  function matchesName(tool: { name: string }) {
    return tool.name === data['toolName'];
  }
  const selected = state.tools.find(matchesName);
  if (!selected?.reviewed || selected.revision !== data['toolRevision']) {
    return state.tools;
  }
  const mode = toolModeSchema.parse(data['mode']);
  const declaration = state.catalogue?.tools?.find(matchesName);
  if (mode !== ToolMode.Block && (selected.costCents !== 0 ||
      !declaration?.review)) {
    return state.tools;
  }
  /** Change only the reviewed tool selected by this event. */
  function setMode(tool: ToolPolicy['tools'][number]) {
    if (tool === selected) {
      return { ...tool, mode };
    }
    return tool;
  }
  return state.tools.map(setMode);
}

/** Check publication, admission and discovery expiry before offering the server. */
export function isToolPolicyAvailable(policy: ToolPolicy, now = Date.now()) {
  if (policy.rejected === true || policy.startupReviewRequired === true ||
      policy.driftHeld === true) {
    return false;
  }
  if (policy.hostedRun && (!policy.admissionExpiresAt ||
      Date.parse(policy.admissionExpiresAt) <= now)) {
    return false;
  }
  return policy.published && policy.catalogue !== null && policy.checkedAt !== null &&
    policy.expiresAt !== null && Date.parse(policy.checkedAt) <= now &&
    Date.parse(policy.expiresAt) > now;
}

/** Refuse an event belonging to a different stream, server or silo. */
function checkPolicyIdentity(state: ToolPolicy, event: EventEnvelope, data: EventPayload): string
{
  const serverId = data['serverId'];
  if (typeof serverId !== 'string' || event.subject !== `mcp-${serverId}` ||
      (state.serverId !== null && serverId !== state.serverId) ||
      (state.silo !== null && event.silo !== state.silo) ||
      (state.catalogue !== null && serverId !== state.catalogue.serverId)) {
    throw new Error('MCP policy identity mismatch');
  }
  return serverId;
}

/** Recognise the current review through publication and its matching receipt. */
export function isToolReviewCurrent(state: ToolPolicy): boolean {
  if (state.reviewRevision === undefined) {
    return false;
  }
  if (state.reviewRevision === state.policyRevision) {
    return true;
  }
  if (state.publication?.reviewRevision !== state.reviewRevision) {
    return false;
  }
  if (state.publicationRevision === state.policyRevision) {
    return true;
  }
  // Keep the review through failed checks only after its publication was acknowledged.
  // Every policy change clears this receipt before a later check can renew freshness.
  const receipt = state.configurationObservation;
  return receipt !== undefined && receipt.changeRef === state.publication.commandId &&
    receipt.fragmentDigest === state.publication.fragmentDigest &&
    receipt.reviewRevision === state.reviewRevision;
}
