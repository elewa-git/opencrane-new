/**
 * @file Decide whether an administrator's review still matches the saved tools.
 *
 * Tool policy uses these rules during replay. The review command uses them before saving, so a
 * review that would fail replay is refused first.
 */
import { PrincipalKind } from '@opencrane/events-envelope';
import { isMemoryInstallationReview } from '@opencrane/projections-memory-installation/review';
import { validateMcpCatalogue, toolReviewDigest } from '@opencrane/events-tools-revisions';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { mcpServerReviewedDataSchema } from '@opencrane/events-tools-catalogue/review';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

import type { Review } from './models/tool-review.model.ts';
import { blockTool } from './tool-discovery.logic.ts';
import type { Catalogue } from './models/tool-catalogue.model.ts';

/** Apply only the choices supported by this review and the saved tool definitions. */
export function applyReview(next: ToolPolicy, state: ToolPolicy, event: EventEnvelope): ToolPolicy
{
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
export function keepsPublication(state: ToolPolicy, tools: ToolPolicy['tools']): boolean
{
  const restrictions = {
    [ToolMode.Allow]: 0,
    [ToolMode.Ask]: 1,
    [ToolMode.Block]: 2,
  };
  for (const tool of tools) {
    /** Find the earlier mode for the same tool before keeping publication active. */
    function matchesName(previous: ToolPolicy['tools'][number])
    {
      return previous.name === tool.name;
    }
    const previous = state.tools.find(matchesName);
    if (!previous || restrictions[tool.mode] < restrictions[previous.mode]) {
      return false;
    }
  }
  return state.published;
}

/** Match a review to its account, revision and complete unexpired catalogue. */
export function matchesReview(state: ToolPolicy, review: Review, now: number): boolean
{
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
