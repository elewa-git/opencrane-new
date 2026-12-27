/** @file Rebuild tool policy from saved registrations, reviews and publication records. */
import { OAuthEventType } from '@opencrane/events-connections/oauth';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { isModelsWorker, PrincipalKind } from '@opencrane/events-envelope';
import { data as eventFields } from '@opencrane/events-envelope/fields';
import { ToolAdmissionEventType } from '@opencrane/events-tools-calls/dispatch';
import { isMemoryInstallationReview } from '@opencrane/projections-memory-installation/review';
import { validateMcpCatalogue, toolReviewDigest } from '@opencrane/events-tools-revisions';
import {
  hostedCredentialContractSchema, startupRefusalSchema,
} from '@opencrane/events-tools-credentials/startup';
import { CredentialMode } from '@opencrane/events-tools-credentials/values';
import { HostedImageEventType } from '@opencrane/events-tools-images';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import {
  ToolAccountMode,
  ToolMode,
  toolModeSchema,
} from '@opencrane/events-tools-catalogue/modes';
import { mcpServerReviewedDataSchema, ToolReviewEventType }
  from '@opencrane/events-tools-catalogue/review';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { mcpPublicationIntentDataSchema } from '@opencrane/events-tools-catalogue/publication';
import { GatewayEventType, mcpConfigurationObservationSchema } from '@opencrane/events-tools-gateway';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import {
  ToolDiscoveryEventType,
  ToolInspectionOutcome,
  mcpCatalogueCheckedDataSchema,
  mcpServerDiscoveredDataSchema,
  mcpHostedStartObservedSchema,
  sameHostedRun,
} from '@opencrane/events-tools-catalogue';
import { toolPolicySchema } from '@opencrane/protocol-tools-policy';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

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

type Catalogue = ReturnType<typeof mcpServerDiscoveredDataSchema.parse>;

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

/** Reject hosted tool definitions unless the Models worker recorded them. */
function requireHostedCaptureSource(event: EventEnvelope, data: EventPayload) {
  if (event.type !== ToolDiscoveryEventType.Discovered &&
      event.type !== ToolDiscoveryEventType.ToolsChanged) {
    return;
  }
  const raw = event.type === ToolDiscoveryEventType.ToolsChanged ? data['catalogue'] : data;
  if (!raw) {
    return;
  }
  const catalogue = mcpServerDiscoveredDataSchema.parse(raw);
  if (catalogue.hostedRun && !isModelsWorker(event)) {
    throw new Error('Hosted capture requires the models worker');
  }
}

/** Bind a fresh workload to the policy and close publication until a new review. */
function applyHostedStart(state: ToolPolicy, event: EventEnvelope, sequence: number): ToolPolicy {
  if (!isModelsWorker(event)) {
    throw new Error('Hosted start requires the models worker');
  }
  const start = mcpHostedStartObservedSchema.parse(event.data);
  const { serverId: _serverId, admissionExpiresAt, ...hostedRun } = start;
  if (state.hostedRun && hostedRun.runGeneration <= state.hostedRun.runGeneration) {
    throw new Error('Hosted run generation must advance');
  }
  // Close old publication before the new process can answer discovery requests.
  return { ...state, sequence, policyRevision: sequence, hostedRun, admissionExpiresAt,
    published: false, driftHeld: true, expiresAt: null, reviewRevision: undefined,
    publicationRevision: undefined, configurationObservation: undefined,
    tools: state.tools.map(blockTool) };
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

/** Apply only the choices supported by this review and the saved tool definitions. */
function applyReview(next: ToolPolicy, state: ToolPolicy, event: EventEnvelope): ToolPolicy {
  const review = mcpServerReviewedDataSchema.parse(event.data);
  const tools = reviewedToolChoices(state, review, Date.parse(event.time));
  const principalMatchesReviewer = event.principal?.kind === PrincipalKind.Human &&
    event.principal.id === review.reviewedBy;
  if (!tools && principalMatchesReviewer) {
    const blocked = blockedLegacyReview(state, review, Date.parse(event.time));
    if (blocked) {
      return { ...next, tools: blocked, reviewRevision: undefined, published: false };
    }
  }
  // Let installation approve only the bundled personal recall definition.
  const installationReview = isMemoryInstallationReview(state, event, review);
  if (!tools || (!principalMatchesReviewer && !installationReview)) {
    throw new Error('Tool review does not match the saved catalogue');
  }
  const sameAccount = state.accountMode === review.accountMode &&
    state.identityTool === review.identityTool;
  return { ...next, tools, accountMode: review.accountMode, identityTool: review.identityTool,
    reviewRevision: next.sequence, published: sameAccount && keepsPublication(state, tools) };
}

/** Replay an incomplete review without enabling any of its tools. */
function blockedLegacyReview(state: ToolPolicy, review: Review, now: number) {
  /** Treat earlier automatic choices without review evidence as blocked. */
  function blockIncompleteChoice(choice: Review['tools'][number]): Review['tools'][number]
  {
    /** Find the earlier tool before replaying an incomplete review. */
    function matchesName(tool: { name: string }) {
      return tool.name === choice.name;
    }
    const declaration = state.catalogue?.tools?.find(matchesName);
    if (choice.mode === ToolMode.Allow && declaration?.costCents === 0 && !declaration.review) {
      return { ...choice, mode: ToolMode.Block };
    }
    return choice;
  }
  // Keep older Allow reviews readable and their tools blocked.
  const choices = review.tools.map(blockIncompleteChoice);
  const blockedReview = { ...review, tools: choices };
  const tools = reviewedToolChoices(state, blockedReview, now);
  return tools?.map(blockTool) ?? null;
}

/** Ask for review when a hosted server has installation settings or uses credentials at startup. */
function requiresStartupReview(data: EventPayload) {
  const contract = hostedCredentialContractSchema.safeParse(data['credentialContract']);
  return data['kind'] === ToolServerSource.Hosted && (data['installation'] !== undefined ||
    (contract.success && contract.data.credentialMode !== CredentialMode.PerCall));
}

/** Require the admitted workload, reject duplicate tools and block undated discoveries. */
function applyCapture(next: ToolPolicy, previous: Catalogue | null, catalogue: Catalogue) {
  if (catalogue.hostedRun && !next.hostedRun) {
    throw new Error('Hosted catalogue has no saved start');
  }
  if (next.hostedRun && !sameHostedRun(catalogue.hostedRun, next.hostedRun)) {
    throw new Error('Captured catalogue does not match the hosted run');
  }
  if (catalogue.checkedAt !== undefined) {
    validateMcpCatalogue(catalogue);
  }
  const declarations = catalogue.tools ?? [];
  const names = new Set<string>();
  for (const tool of declarations) {
    if (names.has(tool.name)) {
      throw new Error('Duplicate tool names');
    }
    names.add(tool.name);
  }
  const discovered = declarations.map(discoveredTool);
  let tools = discovered;
  if (catalogue.checkedAt === undefined) {
    tools = discovered.map(blockTool);
  }
  return { ...next, catalogue, previousCatalogue: previous,
    checkedAt: catalogue.checkedAt ?? null, expiresAt: catalogue.expiresAt ?? null,
    published: false, connectionId: catalogue.connectionId ?? null,
    accountMode: catalogue.accountMode ?? null, tools,
    startupReviewRequired: catalogue.hostedRun ? false : next.startupReviewRequired };
}

/** Suggest a mode for review and keep the discovered tool blocked. */
function discoveredTool(tool: NonNullable<Catalogue['tools']>[number]): ToolPolicy['tools'][number] {
  const readOnly = tool.readOnly === true && tool.destructive !== true;
  const suggestion = readOnly ? ToolMode.Allow : ToolMode.Ask;
  const result: ToolPolicy['tools'][number] = { name: tool.name, revision: tool.revision,
    reviewed: false, readOnly, mode: ToolMode.Block, suggestion };
  if (tool.costCents === 0) {
    result.costCents = 0;
  }
  return result;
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

/** Renew only the matching catalogue and end prior approvals when inspection fails. */
function applyCheck(
  state: ToolPolicy,
  data: ReturnType<typeof mcpCatalogueCheckedDataSchema.parse>,
  sequence: number,
): ToolPolicy
{
  if (data.outcome === ToolInspectionOutcome.Failed) {
    // End old approvals even if a successful check arrives before anyone reads them.
    // Keep the reviewed publication: missing freshness pauses calls without changing tools.
    return { ...state, sequence, policyRevision: sequence, expiresAt: null };
  }
  if (!state.catalogue || data.schemaDigest !== state.catalogue.schemaDigest) {
    throw new Error('Catalogue check does not match the saved snapshot');
  }
  if (state.hostedRun && !sameHostedRun(state.catalogue.hostedRun, state.hostedRun)) {
    throw new Error('Catalogue check belongs to an earlier hosted run');
  }
  validateMcpCatalogue(state.catalogue);
  return { ...state, sequence, checkedAt: data.checkedAt, expiresAt: data.expiresAt };
}

/** Clear a tool’s reviewed status when the review no longer applies. */
function blockTool(tool: ToolPolicy['tools'][number]): ToolPolicy['tools'][number] {
  return { ...tool, reviewed: false, mode: ToolMode.Block };
}

/** Suspend the changed catalogue and keep only choices that still match. */
function applyChange(next: ToolPolicy, state: ToolPolicy, data: EventPayload) {
  if (data['catalogue'] === undefined) {
    const tools = state.tools.map(blockTool);
    return { ...next, previousCatalogue: state.catalogue, catalogue: null,
      checkedAt: null, expiresAt: null, tools };
  }
  const catalogue = mcpServerDiscoveredDataSchema.parse(data['catalogue']);
  if (catalogue.serverId !== data['serverId'] ||
      catalogue.schemaDigest !== data['newSchemaDigest'] ||
      state.catalogue?.schemaDigest !== data['previousSchemaDigest']) {
    throw new Error('Changed catalogue does not match the saved snapshot');
  }
  const changed = applyCapture(next, state.catalogue, catalogue);
  if (catalogue.checkedAt === undefined) {
    return changed;
  }
  /** Block the tool if the account, declaration or review digest changed. */
  function retainUnchangedChoice(tool: ToolPolicy['tools'][number]) {
    /** Find the same named revision in the previous and current declarations. */
    function matchesRevision(previous: { name: string; revision: string }) {
      return previous.name === tool.name && previous.revision === tool.revision;
    }
    const previous = state.tools.find(matchesRevision);
    const previousDeclaration = state.catalogue?.tools?.find(matchesRevision);
    const currentDeclaration = catalogue.tools?.find(matchesRevision);
    // Keep a review only for the connection and account it named.
    if (state.connectionId !== changed.connectionId || state.accountMode !== changed.accountMode ||
        !previousDeclaration || !currentDeclaration ||
        toolReviewDigest(previousDeclaration) !== toolReviewDigest(currentDeclaration)) {
      return blockTool(tool);
    }
    return previous ?? blockTool(tool);
  }
  const tools = changed.tools.map(retainUnchangedChoice);
  return { ...changed, tools };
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

/** Return all reviewed modes together or refuse a partial or outdated selection. */
export function reviewedToolChoices(state: ToolPolicy,
  review: ReturnType<typeof mcpServerReviewedDataSchema.parse>, now: number) {
  const catalogue = state.catalogue;
  if (!catalogue || !matchesReview(state, review, now)) {
    return null;
  }
  validateMcpCatalogue(catalogue);
  const choices = new Map<string, typeof review.tools[number]>();
  for (const choice of review.tools) {
    if (choices.has(choice.name)) {
      return null;
    }
    choices.set(choice.name, choice);
  }
  const tools: ToolPolicy['tools'] = [];
  for (const tool of state.tools) {
    const choice = choices.get(tool.name);
    /** Match each choice to the declaration that was available for review. */
    function matchesName(declaration: NonNullable<Catalogue['tools']>[number]) {
      return declaration.name === tool.name;
    }
    const declaration = catalogue.tools?.find(matchesName);
    if (!choice || !declaration || !matchesChoice(tool, declaration, choice)) {
      return null;
    }
    const reviewed = { ...tool, reviewed: true, mode: choice.mode };
    tools.push(reviewed);
  }
  return tools;
}

/** Retain publication only if every saved choice is at least as restrictive. */
function keepsPublication(state: ToolPolicy, tools: ToolPolicy['tools']): boolean {
  const restrictions = {
    [ToolMode.Allow]: 0,
    [ToolMode.Ask]: 1,
    [ToolMode.Block]: 2,
  };
  for (const tool of tools) {
    /** Find the earlier mode for the same tool before keeping publication active. */
    function matchesName(previous: ToolPolicy['tools'][number]) {
      return previous.name === tool.name;
    }
    const previous = state.tools.find(matchesName);
    if (!previous || restrictions[tool.mode] < restrictions[previous.mode]) {
      return false;
    }
  }
  return state.published;
}

type Review = ReturnType<typeof mcpServerReviewedDataSchema.parse>;

/** Match a review to its account, revision and complete unexpired catalogue. */
function matchesReview(state: ToolPolicy, review: Review, now: number): boolean {
  return state.checkedAt !== null && state.expiresAt !== null &&
    Date.parse(state.checkedAt) <= now && Date.parse(state.expiresAt) > now &&
    review.catalogueDigest === state.catalogue?.schemaDigest &&
    review.connectionId === state.connectionId && matchesAccountReview(state, review) &&
    review.policyRevision === state.policyRevision && review.tools.length === state.tools.length;
}

/** Check whether the chosen account matches the discovered connection. */
function matchesAccountReview(state: ToolPolicy, review: Review): boolean {
  if (review.accountMode === ToolAccountMode.Company) {
    return state.accountMode === ToolAccountMode.Company;
  }
  if (state.accountMode !== ToolAccountMode.None && state.accountMode !== ToolAccountMode.Personal) {
    return false;
  }
  if (review.accountMode === ToolAccountMode.None) {
    return review.identityTool === undefined;
  }
  if (!review.identityTool) {
    // Keep existing installations readable; only newly marked servers require an identity tool.
    return state.accountMode === ToolAccountMode.Personal && state.identityTool === undefined;
  }
  /** Require a free, read-only tool to verify a personal account. */
  function isIdentityTool(tool: ToolPolicy['tools'][number]) {
    return tool.name === review.identityTool && tool.readOnly && tool.costCents === 0;
  }
  return state.tools.some(isIdentityTool);
}

/** Require a matching revision, digest and evidence before a review can permit calls. */
function matchesChoice(tool: ToolPolicy['tools'][number],
  declaration: NonNullable<Catalogue['tools']>[number], choice: Review['tools'][number]): boolean {
  if (choice.revision !== tool.revision || choice.reviewDigest !== toolReviewDigest(declaration)) {
    return false;
  }
  if (choice.mode !== ToolMode.Block && declaration.costCents !== 0) {
    return false;
  }
  if (choice.mode !== ToolMode.Block && !declaration.review) {
    return false;
  }
  return true;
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
