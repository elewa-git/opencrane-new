/** @file Check tool costs and approval details from discovery through review and replay. */

import assert from 'node:assert/strict';
import { expect, it } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import { catalogueDigest, toolReviewDigest, validateMcpCatalogue } from '@opencrane/events/mcp-catalogue';
import { losslessJson } from '@opencrane/events/lossless-json';
import { envelope } from '@opencrane/event-store/model-event';
import { applyToolPolicy, emptyToolPolicy, isToolPolicyAvailable } from '@opencrane/projections/tool-policy';
import { discoverInventory } from '@opencrane/tools-discovery/inventory';

import { AccessRole, MessageField } from './conversations/examples.ts';
import { Discovery, readReview as review, ToolExample } from './tools/catalogue/review/examples.ts';

type DeclaredCost = number | string | null;
type ReviewFields = typeof review | Omit<typeof review, 'stepUp'> | typeof invalidReviews[number];
type ToolMetadata = {
  'io.opencrane/costCents'?: DeclaredCost;
  'io.opencrane/review'?: ReviewFields;
};
type ToolInput = {
  inputSchema: typeof tool.inputSchema;
  annotations: typeof tool.annotations;
  name: typeof ToolExample.Read | typeof unaffectedTool;
  _meta?: ToolMetadata | undefined;
};

const emptyDescription = '';
const invalidCost = 'invalid_tool_cost';
const invalidReviewDetails = 'invalid_tool_review';
const costField = 'cost';
const reviewField = 'review';
const costProperty = 'costCents';
const matchingCatalogue = 'unchanged';
const unaffectedTool = 'sibling';
const privateCanary = 'credential-canary';
const installation = 'test';
const fixtureConnection = 'installed-fixture';
const reviewRecorded = 'mcp.server_reviewed';
const catalogueChanged = 'mcp.tools_changed';
const catalogueChecked = 'mcp.catalogue_checked';
const modeChanged = 'mcp.tool_mode_set';

const metadata = { resultType: Discovery.Complete, ttlMs: Discovery.LifetimeMs, cacheScope: Discovery.Public };
const discovery = { ...metadata, supportedVersions: [Discovery.Version], capabilities: { tools: {} },
  _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'Fixture', version: '1' } } };
const tool = { name: ToolExample.Read, inputSchema: { type: ToolExample.Object },
  annotations: { readOnlyHint: true },
  _meta: { 'io.opencrane/costCents': 0, 'io.opencrane/review': review } };

/** Pass the supplied declarations through discovery before checking the saved catalogue. */
async function capture(definitions: ToolInput[])
{

  /** Reply to the discovery request or return the tool list for this case. */
  function call(method: string)
  {
    const result = method === Discovery.Discover ? discovery : { ...metadata, tools: definitions };
    return Promise.resolve(JSON.stringify(result));
  }
  const inventory = await discoverInventory(call);
  return mcpServerDiscoveredDataSchema.parse({ serverId: Discovery.Server,
    connectionId: fixtureConnection, accountMode: Discovery.NoAccount, ...inventory });
}

/** Keep the exact wire definition when the server declares a free tool. */
async function savesExactDeclaration()
{
  const saved = await capture([tool]);
  const original = losslessJson(JSON.stringify(tool));
  const toolsCheck = expect(saved.tools);
  toolsCheck.toEqual([{ name: ToolExample.Read, revision: original.digest,
    definition: original.canonical, reviewed: false, readOnly: true, destructive: false,
    costCents: 0, review }]);
  assert.equal(saved.schemaDigest, catalogueDigest(saved.tools!));
  validateMcpCatalogue(saved);
}
it('saves literal zero and approval details without changing the definition or reviewing it',
  savesExactDeclaration);

/** Drop only the tool whose cost is not supported. */
async function rejectsCost(cost: DeclaredCost)
{
  const invalid = { ...tool, _meta: { ...tool._meta, 'io.opencrane/costCents': cost } };
  const sibling: ToolInput = { ...tool, name: unaffectedTool };
  const saved = await capture([invalid, sibling]);
  assert.ok(saved.tools);
  assert.equal(saved.tools.length, 1);
  const responseCheck = expect(saved.tools[0]);
  responseCheck.toMatchObject({ name: unaffectedTool, costCents: 0, review });
  const rejectedToolsCheck = expect(saved.rejectedTools);
  rejectedToolsCheck.toEqual([{ name: ToolExample.Read,
    revision: losslessJson(JSON.stringify(invalid)).digest, reason: invalidCost }]);
  const stringifyCheck = expect(JSON.stringify(saved));
  stringifyCheck.not.toContain(privateCanary);
}
it.each([1, -1, 0.5, '0', null, privateCanary])(
  'excludes only the tool with malformed cost %j', rejectsCost);

/** Reject invalid approval fields without exposing their contents. */
async function rejectsReview(details: typeof invalidReviews[number])
{
  const invalid = { ...tool, _meta: { ...tool._meta, 'io.opencrane/review': details } };
  const saved = await capture([invalid, { ...tool, name: unaffectedTool }]);
  assert.ok(saved.tools);
  assert.equal(saved.tools.length, 1);
  assert.equal(saved.tools[0]?.name, unaffectedTool);
  const rejectedToolsCheck = expect(saved.rejectedTools);
  rejectedToolsCheck.toEqual([{ name: ToolExample.Read,
    revision: losslessJson(JSON.stringify(invalid)).digest, reason: invalidReviewDetails }]);
  const stringifyCheck = expect(JSON.stringify(saved));
  stringifyCheck.not.toContain(privateCanary);
}
const invalidReviews = [null, {}, { ...review, action: emptyDescription }, { ...review, action: 1 },
  { ...review, consequence: ' ' }, { ...review, consequence: null },
  { ...review, targetArgument: emptyDescription }, { ...review, targetArgument: 1 },
  { ...review, fields: [] }, { ...review, fields: ['bad field'] },
  { ...review, fields: [1] }, { ...review, stepUp: 'false' },
  { ...review, extra: privateCanary }];
it.each(invalidReviews)('excludes only the tool with malformed approval details %j', rejectsReview);

/** Attach a reviewer to a saved catalogue event. */
function event(type: string, data: EventPayload)
{
  return { ...envelope(installation, Discovery.Stream, type, data),
    principal: { kind: MessageField.Human, id: AccessRole.Admin } as const };
}

/** Review the exact revisions that discovery accepted. */
function reviewPolicy(saved: Awaited<ReturnType<typeof capture>>, mode: typeof ToolExample.Allow | typeof ToolExample.Ask)
{
  const discovered = applyToolPolicy(emptyToolPolicy(), event(Discovery.Discovered, saved), 1);
  const responseCheck = expect(discovered.tools[0]);
  responseCheck.toMatchObject({ reviewed: false, mode: ToolExample.Block });

  /** Bind a mode to one saved tool definition and its review details. */
  function choice(declaration: NonNullable<typeof saved.tools>[number])
  {
    return { name: declaration.name, revision: declaration.revision,
      reviewDigest: toolReviewDigest(declaration), mode };
  }
  const command = { serverId: Discovery.Server, connectionId: fixtureConnection, accountMode: Discovery.NoAccount,
    catalogueDigest: saved.schemaDigest, policyRevision: 1, reviewedBy: AccessRole.Admin,
    tools: saved.tools!.map(choice) };
  return applyToolPolicy(discovered, event(reviewRecorded, command), 2);
}

/** Leave incomplete declarations blocked after an attempted review. */
async function requiresDeclarations(missing: typeof costField | typeof reviewField, mode: typeof ToolExample.Allow | typeof ToolExample.Ask)
{
  const declared: ToolMetadata = { ...tool._meta };
  if (missing === costField)
    delete declared['io.opencrane/costCents'];
  else
    delete declared['io.opencrane/review'];
  const saved = await capture([{ ...tool, _meta: declared }]);
  assert.ok(saved.tools);
  assert.equal(saved.tools.length, 1);
  if (missing === costField) {
    const responseCheck = expect(saved.tools[0]);
    responseCheck.not.toHaveProperty(costProperty);
  }

  /** Apply the selected mode to the incomplete catalogue. */
  function attemptReview()
  {
    return reviewPolicy(saved, mode);
  }
  if (missing === reviewField && mode === ToolExample.Allow) {
    const attemptReviewCheck = expect(attemptReview().tools[0]);
    attemptReviewCheck.toMatchObject({ reviewed: false, mode: ToolExample.Block });
  } else {
    const invalidReview = expect(attemptReview);
    invalidReview.toThrow('Tool review does not match the saved catalogue');
  }
}
it.each([[costField, ToolExample.Allow], [costField, ToolExample.Ask], [reviewField, ToolExample.Allow], [reviewField, ToolExample.Ask]] as const)(
  'keeps missing %s blocked even after exact %s review', requiresDeclarations);

/** Enable only tools with complete and matching review details. */
async function enablesExactReview(mode: typeof ToolExample.Allow | typeof ToolExample.Ask)
{
  const saved = await capture([tool]);
  const reviewPolicyCheck = expect(reviewPolicy(saved, mode).tools[0]);
  reviewPolicyCheck.toMatchObject({ reviewed: true, mode });
}
it.each([ToolExample.Allow, ToolExample.Ask] as const)('enables declared tools only after exact %s review',
  enablesExactReview);

/** Keep tools that omit the extra confirmation setting out of the review. */
async function rejectsOmittedStepUp()
{
  const incompleteReview = { action: review.action, consequence: review.consequence,
    targetArgument: review.targetArgument, fields: review.fields };
  const invalid = { ...tool,
    _meta: { ...tool._meta, 'io.opencrane/review': incompleteReview } };
  const sibling: ToolInput = { ...tool, name: unaffectedTool };
  const saved = await capture([invalid, sibling]);
  const reviewed = reviewPolicy(saved, ToolExample.Ask);

  /** Find a tool that discovery should have excluded. */
  function matchesOmittedTool(candidate: typeof reviewed.tools[number])
  {
    return candidate.name === ToolExample.Read;
  }
  const omittedTool = reviewed.tools.find(matchesOmittedTool);
  // Keep excluded tools blocked: there is no reviewed policy that can enable them.
  const effectiveMode = expect.soft(omittedTool?.mode ?? ToolExample.Block);
  effectiveMode.toBe(ToolExample.Block);
  const excluded = expect.soft(omittedTool);
  excluded.toBeUndefined();
  const permitted = expect.soft(reviewed.tools);
  permitted.toMatchObject([
    { name: unaffectedTool, reviewed: true, mode: ToolExample.Ask },
  ]);
  const stored = expect.soft(saved.tools);
  stored.toHaveLength(1);
  const rejectedToolsCheck = expect(saved.rejectedTools);
  rejectedToolsCheck.toEqual([{ name: ToolExample.Read,
    revision: losslessJson(JSON.stringify(invalid)).digest, reason: invalidReviewDetails }]);
}
it('keeps an omitted stepUp blocked through discovery and exact Ask review with a valid sibling',
  rejectsOmittedStepUp);

/** Suspend publication if the reviewed cost or consequence changes. */
async function holdsMetadataChanges(field: typeof costField | typeof reviewField)
{
  const sibling: ToolInput = { ...tool, name: unaffectedTool };
  const before = await capture([tool, sibling]);
  const reviewed = reviewPolicy(before, ToolExample.Allow);
  const changedMeta: ToolMetadata = { ...tool._meta };
  if (field === costField) {
    delete changedMeta['io.opencrane/costCents'];
  } else {
    changedMeta['io.opencrane/review'] = { ...review, consequence: 'Show another record' };
  }
  const after = await capture([{ ...tool, _meta: changedMeta }, sibling]);
  assert.notEqual(after.schemaDigest, before.schemaDigest);
  const changed = event(catalogueChanged, { serverId: Discovery.Server,
    previousSchemaDigest: before.schemaDigest, newSchemaDigest: after.schemaDigest,
    catalogue: after });
  const state = applyToolPolicy({ ...reviewed, published: true }, changed, 3);
  const stateCheck = expect(state);
  stateCheck.toMatchObject({ driftHeld: true, published: false,
    tools: [{ reviewed: false, mode: ToolExample.Block }, { reviewed: true, mode: ToolExample.Allow }] });
  assert.equal(isToolPolicyAvailable(state), false);
}
it.each([costField, reviewField] as const)('holds the whole server after only %s metadata changes',
  holdsMetadataChanges);

/** Keep a matching review while blocking older incomplete declarations. */
async function preservesUnchangedReview()
{
  const before = await capture([tool]);
  const state = reviewPolicy(before, ToolExample.Allow);
  const after = await capture([tool]);
  const check = event(catalogueChecked, { serverId: Discovery.Server, outcome: matchingCatalogue,
    schemaDigest: after.schemaDigest, checkedAt: after.checkedAt, expiresAt: after.expiresAt });
  const checked = applyToolPolicy(state, check, 3);
  const toolsCheck = expect(checked.tools);
  toolsCheck.toEqual(state.tools);
  assert.equal(checked.policyRevision, state.policyRevision);
  const legacy = { ...before, checkedAt: undefined, expiresAt: undefined };
  const blocked = applyToolPolicy(emptyToolPolicy(), event(Discovery.Discovered, legacy), 1);
  const responseCheck = expect(blocked.tools[0]);
  responseCheck.toMatchObject({ reviewed: false, mode: ToolExample.Block });
}
it('preserves review on an unchanged check and blocks incomplete legacy records',
  preservesUnchangedReview);

/** Check the original number before JSON conversion could round it to zero. */
async function rejectsRoundedCost(lexeme: string)
{
  const encoded = JSON.stringify({ ...metadata, tools: [tool] });
  const raw = encoded.replace('"io.opencrane/costCents":0', `"io.opencrane/costCents":${lexeme}`);

  /** Reply to the discovery request or return the tool list for this case. */
  function call(method: string)
  {
    return Promise.resolve(method === Discovery.Discover ? JSON.stringify(discovery) : raw);
  }
  const saved = await discoverInventory(call);
  const toolsCheck = expect(saved.tools);
  toolsCheck.toEqual([]);
  const rejectedToolsCheck = expect(saved.rejectedTools);
  rejectedToolsCheck.toMatchObject([{ name: ToolExample.Read, reason: invalidCost }]);
}
it.each(['1e-400', '-1e-400'])(
  'does not turn the nonzero cost %s into zero through JSON number rounding', rejectsRoundedCost);

/** Block a saved Allow command when the original review is missing. */
async function refusesModeWithoutDetails()
{
  const saved = await capture([tool]);
  const reviewed = reviewPolicy(saved, ToolExample.Allow);
  const incomplete = { ...saved, tools: [{ ...saved.tools![0]!, review: undefined }] };
  const blocked = { ...reviewed.tools[0]!, mode: ToolExample.Block } as const;
  const state = { ...reviewed, catalogue: incomplete, tools: [blocked] };
  const mode = event(modeChanged, { serverId: Discovery.Server, connectionId: state.connectionId,
    toolName: ToolExample.Read, toolRevision: state.tools[0]!.revision, mode: ToolExample.Allow, setBy: AccessRole.Admin });
  assert.equal(applyToolPolicy(state, mode, 3).tools[0]?.mode, ToolExample.Block);
}
it('keeps an incomplete older review blocked when Allow is requested', refusesModeWithoutDetails);

/** Keep an older review blocked when replay cannot verify its terms. */
async function replaysIncompleteAllowReview()
{
  const complete = await capture([{ ...tool, _meta: undefined }]);
  const declaration = { ...complete.tools![0]!, costCents: 0, review: undefined };
  const older = { ...complete, tools: [declaration] };
  const blocked = reviewPolicy(older, ToolExample.Allow);
  const responseCheck = expect(blocked.tools[0]);
  responseCheck.toMatchObject({ reviewed: false, mode: ToolExample.Block });
  assert.equal(blocked.reviewRevision, undefined);
  assert.equal(blocked.published, false);
}
it('replays an older Allow review without approval details as blocked', replaysIncompleteAllowReview);
