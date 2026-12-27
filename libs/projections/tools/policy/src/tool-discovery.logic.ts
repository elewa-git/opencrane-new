/**
 * @file Decide what a server's newly reported tools do to its policy.
 *
 * Discovered tools start blocked. A changed tool loses its review, and a hosted server is trusted
 * only for the run that was admitted. Tool policy calls these rules while it replays events.
 */
import type { EventPayload } from '@opencrane/events-definitions/types';
import { isModelsWorker } from '@opencrane/events-envelope';
import { validateMcpCatalogue, toolReviewDigest } from '@opencrane/events-tools-revisions';
import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import {
  ToolDiscoveryEventType,
  ToolInspectionOutcome,
  mcpCatalogueCheckedDataSchema,
  mcpServerDiscoveredDataSchema,
  mcpHostedStartObservedSchema,
  sameHostedRun,
} from '@opencrane/events-tools-catalogue';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

import type { Catalogue } from './models/tool-catalogue.model.ts';

/** Reject hosted tool definitions unless the Models worker recorded them. */
export function requireHostedCaptureSource(event: EventEnvelope, data: EventPayload)
{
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
export function applyHostedStart(state: ToolPolicy, event: EventEnvelope, sequence: number): ToolPolicy
{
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

/** Require the admitted workload, reject duplicate tools and block undated discoveries. */
export function applyCapture(next: ToolPolicy, previous: Catalogue | null, catalogue: Catalogue)
{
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

/** Renew only the matching catalogue and end prior approvals when inspection fails. */
export function applyCheck(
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
export function blockTool(tool: ToolPolicy['tools'][number]): ToolPolicy['tools'][number]
{
  return { ...tool, reviewed: false, mode: ToolMode.Block };
}

/** Suspend the changed catalogue and keep only choices that still match. */
export function applyChange(next: ToolPolicy, state: ToolPolicy, data: EventPayload)
{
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
  function retainUnchangedChoice(tool: ToolPolicy['tools'][number])
  {
    /** Find the same named revision in the previous and current declarations. */
    function matchesRevision(previous: Pick<ToolPolicy['tools'][number], 'name' | 'revision'>)
    {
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
