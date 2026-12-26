/** @file Bind each administrator’s review to the displayed tools, terms and prices. */

import assert from 'node:assert/strict';
import { expect, it } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { losslessJson } from '@opencrane/events-json';
import { history } from '@opencrane/event-store/event-history';
import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { toolPolicySchema } from '@opencrane/protocol/integrations';
import {
  toolPolicyReplySchema, readSavedToolPolicy,
} from '@opencrane/protocol/integrations';

import {
  ActorId, AccessRole, MessageField, HttpMethod,
} from '../../../conversations/examples.ts';
import { IntegrationExample } from '../support/examples.ts';
import { AdministrationExample } from '../../../support/tools/administration/examples.ts';
import {
  config, nats, catalogue, app, runner, headers, useIntegrationServices, mcp,
} from '../../../support/tools/administration/installation.ts';
import {
  prepareReviewedOdooCatalogue, exactReviewCommand,
} from '../../../support/tools/administration/catalogue.ts';

useIntegrationServices();

/** Bind a policy edit to the exact connection, catalogue and revision reviewed. */
async function savesConnectionPolicy()
{
  const writeRevision = await prepareReviewedOdooCatalogue();
  const url = '/api/org/integrations/odoo/tools';
  const read = await app.inject({ url, headers: headers('oidc-alice') });
  assert.equal(read.statusCode, 200);
  const state = toolPolicySchema.parse(read.json());
  const toolsCheck = expect(state.tools);
  toolsCheck.toMatchObject([{ name: AdministrationExample.Read, mode: IntegrationExample.Block,
    suggestion: IntegrationExample.Allow }, { name: 'write', mode: IntegrationExample.Block,
    suggestion: IntegrationExample.Ask }]);
  const payload = { commandId: AdministrationExample.PolicyEdit, expectedSequence: state.sequence,
    connectionId: 'installed-odoo', toolName: 'write', toolRevision: writeRevision,
    mode: IntegrationExample.Allow };
  for (const sub of ['oidc-bob', 'oidc-mallory']) assert.equal((await app.inject({ method: HttpMethod.Write, url,
    headers: { ...headers(sub), origin: new URL(config.redirectUri).origin }, payload })).statusCode, 403);

  /** Submit the same policy change from an administrator’s browser. */
  function save()
  {
    return app.inject({ method: HttpMethod.Write, url,
      headers: { ...headers(AdministrationExample.AdminSubject),
      origin: new URL(config.redirectUri).origin }, payload });
  }
  assert.equal((await save()).statusCode, 200);
  assert.equal((await save()).statusCode, 200);
  await runner.run(mcpCatalogue);
  const before = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  assert.equal(before.tools[1]?.mode, IntegrationExample.Allow);
  await runner.rebuild(mcpCatalogue);
  const projectedTools = expect(await catalogue.tools(AdministrationExample.Silo, 'odoo'));
  projectedTools.toEqual(before);
  const events: StoredEvent[] = [];
  for await (const row of nats.store.readStream('mcp-odoo')) {
    if (row.event.commandId === AdministrationExample.PolicyEdit)
      events.push(row);
  }
  assert.equal(events.length, 1);
  /** Submit two changes referring to the same previously saved revision. */
  function submitMode(mode: string, index: number)
  {
    const next = { ...payload, commandId: `policy-race-${index}`, expectedSequence: before.sequence, mode };
    const owner = { ...headers('oidc-alice'), origin: new URL(config.redirectUri).origin };
    return app.inject({ method: HttpMethod.Write, url, headers: owner, payload: next });
  }
  const modes = [IntegrationExample.Ask, IntegrationExample.Block];
  const attempts = modes.map(submitMode);
  const race = await Promise.all(attempts);

  /** Check that only one competing request saved the policy. */
  function statusCode(reply: LightMyRequestResponse)
  {
    return reply.statusCode;
  }
  const statuses = race.map(statusCode);
  statuses.sort();
  const raceCheck = expect(statuses);
  raceCheck.toEqual([200, 409]);

  /** Select the reply containing the saved revision. */
  function savedPolicy(reply: LightMyRequestResponse)
  {
    return reply.statusCode === 200;
  }
  const winner = race.find(savedPolicy);
  assert.ok(winner);
  const result = toolPolicyReplySchema.parse(winner.json());
  const latest = readSavedToolPolicy(result).sequence;
  for (const patch of [{ connectionId: IntegrationExample.Foreign }, { toolRevision: 'c'.repeat(64) },
    { toolName: '__proto__' }]) {
    assert.equal((await app.inject({ method: HttpMethod.Write, url,
      headers: { ...headers('oidc-alice'), origin: new URL(config.redirectUri).origin },
      payload: { ...payload, commandId: 'bad-policy', expectedSequence: latest,
        ...patch } })).statusCode, 409);
  }
  assert.equal((await app.inject({ method: HttpMethod.Write, url, headers: { ...headers('oidc-alice'),
    origin: 'https://foreign.test' }, payload })).statusCode, 403);
}
it('saves a reviewed connection revision policy through one conditional event and replays it',
  savesConnectionPolicy);

/** Check that rediscovery leaves the tools blocked until the administrator reviews them. */
async function savesExactReview()
{
  const payload = await exactReviewCommand();
  const before = await catalogue.tools(AdministrationExample.Silo, 'odoo');

  /** Recognise a tool withheld until a decision has been recorded. */
  function isBlocked(tool: typeof before.tools[number])
  {
    return !tool.reviewed && tool.mode === IntegrationExample.Block;
  }
  assert.equal(before.tools.every(isBlocked), true);
  const request = { method: HttpMethod.Write, url: '/api/org/integrations/odoo/review',
    headers: { ...headers(AdministrationExample.AdminSubject),
      origin: new URL(config.redirectUri).origin }, payload };
  assert.equal((await app.inject(request)).statusCode, 200);
  assert.equal((await app.inject(request)).statusCode, 200);
  await runner.run(mcpCatalogue);
  const saved = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  const toolsCheck = expect(saved.tools);
  toolsCheck.toMatchObject([{ reviewed: true, mode: IntegrationExample.Allow },
    { reviewed: true, mode: IntegrationExample.Allow }]);
  assert.equal(saved.published, false);
  await runner.rebuild(mcpCatalogue);
  const projectedTools = expect(await catalogue.tools(AdministrationExample.Silo, 'odoo'));
  projectedTools.toEqual(saved);
  const rows = await history(nats.store, 'mcp-odoo', AdministrationExample.Silo);

  /** Find the administrator’s saved catalogue review. */
  function isReview(row: (typeof rows)[number])
  {
    return row.event.type === AdministrationExample.ReviewedServer;
  }
  assert.equal(rows.filter(isReview).length, 1);
  const atCheck = expect(rows.at(-1)?.event);
  atCheck.toMatchObject({ principal: { kind: MessageField.Human, id: 'amina' },
    data: { reviewedBy: 'amina' } });
  const restriction = { commandId: 'review-block', expectedSequence: saved.sequence,
    connectionId: 'installed-odoo', toolName: AdministrationExample.Read,
      toolRevision: saved.tools[0]!.revision,
    mode: IntegrationExample.Block };
  const restrictRequest = { ...request, url: '/api/org/integrations/odoo/tools',
    payload: restriction };
  assert.equal((await app.inject(restrictRequest)).statusCode, 200);
  await runner.run(mcpCatalogue);
  const blocked = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  assert.equal(blocked.tools[0]?.mode, IntegrationExample.Block);
  await runner.rebuild(mcpCatalogue);
  const unchanged = expect(await catalogue.tools(AdministrationExample.Silo, 'odoo'));
  unchanged.toEqual(blocked);
}
it('discovery cannot review tools; an exact admin review saves once and replays', savesExactReview);

/** Change one field of a valid review and check that no change is saved. */
async function refusesInexactReview(kind: string)
{
  const command = await exactReviewCommand();
  type Tool = typeof command.tools[number];
  type ReviewOverride = {
    accountMode: typeof command.accountMode | typeof IntegrationExample.Company;
    tools: Partial<Tool>[];
    reviewedBy?: string;
  };
  type ReviewInput = Omit<typeof command, keyof ReviewOverride> & ReviewOverride;
  let payload: ReviewInput = command;
  let sub: string = AdministrationExample.AdminSubject;
  let origin = new URL(config.redirectUri).origin;
  let status = 409;
  if (kind === AdministrationExample.Hash) {
    payload = { ...command, catalogueDigest: 'f'.repeat(64) };
  }
  if (kind === AdministrationExample.Definition) {
    payload = { ...command, tools: [{ ...command.tools[0]!, revision: 'f'.repeat(64) },
      command.tools[1]!] };
  }
  if (kind === AdministrationExample.Review) {
    payload = { ...command, tools: [{ ...command.tools[0]!, reviewDigest: 'f'.repeat(64) },
      command.tools[1]!] };
  }
  if (kind === AdministrationExample.Stale) {
    payload = { ...command, expectedSequence: 0 };
  }
  if (kind === AdministrationExample.Revision) {
    payload = { ...command, policyRevision: 0 };
  }
  if (kind === AdministrationExample.Connection) {
    payload = { ...command, connectionId: IntegrationExample.Foreign };
  }
  if (kind === AdministrationExample.Account) {
    payload = { ...command, accountMode: IntegrationExample.Company };
  }
  if (kind === AdministrationExample.Incomplete) {
    payload = { ...command, tools: [command.tools[0]!] };
  }
  if (kind === AdministrationExample.ForgedAdmin) {
    payload = { ...command, reviewedBy: ActorId.Alice };
    status = 400;
  }
  if (kind === AccessRole.Member) {
    sub = 'oidc-bob';
    status = 403;
  }
  if (kind === IntegrationExample.Foreign) {
    sub = 'oidc-mallory';
    status = 403;
  }
  if (kind === AdministrationExample.Origin) {
    origin = 'https://foreign.test';
    status = 403;
  }
  const before = await nats.store.head('mcp-odoo');
  const request = { method: HttpMethod.Write, url: '/api/org/integrations/odoo/review',
    headers: { ...headers(sub), origin }, payload };
  assert.equal((await app.inject(request)).statusCode, status);
  assert.equal(await nats.store.head('mcp-odoo'), before);
}
const invalidReviews = [AdministrationExample.Hash, AdministrationExample.Definition,
  AdministrationExample.Review, AdministrationExample.Stale, AdministrationExample.Revision,
  AdministrationExample.Connection,
  AdministrationExample.Account, AdministrationExample.Incomplete, AdministrationExample.ForgedAdmin,
    AccessRole.Member, IntegrationExample.Foreign, AdministrationExample.Origin];
it.each(invalidReviews)('refuses %s review input without changing the stream', refusesInexactReview);

const evidenceGaps = [
  AdministrationExample.Cost,
  AdministrationExample.Expired,
  AdministrationExample.AskDetails,
  AdministrationExample.AllowDetails,
] as const;

/** Require complete and current evidence for the selected tool mode. */
async function refusesUnavailableReview(kind: typeof evidenceGaps[number])
{
  const command = await exactReviewCommand();
  const state = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  const snapshot = state.catalogue!;

  /** Remove the quoted amount from the catalogue evidence. */
  function removeCost(tool: NonNullable<typeof snapshot.tools>[number])
  {
    return { ...tool, costCents: undefined };
  }

  /** Leave a tool without the details required to grant access. */
  function removeReview(tool: NonNullable<typeof snapshot.tools>[number])
  {
    return { ...tool, review: undefined };
  }
  let saved = snapshot;
  if (kind === AdministrationExample.AskDetails || kind === AdministrationExample.AllowDetails) {
    saved = { ...snapshot, tools: snapshot.tools!.map(removeReview) };
  }
  if (kind === AdministrationExample.Cost) {
    saved = { ...snapshot, tools: snapshot.tools!.map(removeCost) };
  }
  if (kind === AdministrationExample.Expired) {
    saved = { ...snapshot, checkedAt: '2026-01-01T00:00:00Z',
      expiresAt: '2026-01-01T00:05:00Z' };
  }
  await mcp('odoo', AdministrationExample.Discovered, saved);
  await runner.run(mcpCatalogue);
  const latest = await catalogue.tools(AdministrationExample.Silo, 'odoo');

  /** Apply the selected mode to the edited catalogue before recomputing its digest. */
  function updatedChoice(tool: NonNullable<typeof snapshot.tools>[number])
  {
    const evidence = { costCents: tool.costCents ?? null, review: tool.review ?? null };
    return { name: tool.name, revision: tool.revision,
      reviewDigest: losslessJson(JSON.stringify(evidence)).digest,
      mode: kind === AdministrationExample.AskDetails ? IntegrationExample.Ask : IntegrationExample.Allow };
  }
  const payload = { ...command, expectedSequence: latest.sequence,
    policyRevision: latest.policyRevision, tools: saved.tools!.map(updatedChoice) };
  const before = await nats.store.head('mcp-odoo');
  const request = { method: HttpMethod.Write, url: '/api/org/integrations/odoo/review',
    headers: { ...headers(AdministrationExample.AdminSubject),
      origin: new URL(config.redirectUri).origin }, payload };
  assert.equal((await app.inject(request)).statusCode, 409);
  assert.equal(await nats.store.head('mcp-odoo'), before);
}
it.each(evidenceGaps)(
  'refuses review without current %s evidence', refusesUnavailableReview);

/** Permit a block but withhold access when the review lacks evidence. */
async function refusesAllowAfterIncompleteBlockReview()
{
  const command = await exactReviewCommand();
  const original = await catalogue.tools(AdministrationExample.Silo, 'odoo');

  /** Discard the information that would support a grant. */
  function removeDetails(tool: NonNullable<NonNullable<typeof original.catalogue>['tools']>[number])
  {
    return { ...tool, review: undefined };
  }
  const declarations = original.catalogue!.tools!.map(removeDetails);
  const snapshot = { ...original.catalogue!, tools: declarations };
  await mcp('odoo', AdministrationExample.Discovered, snapshot);
  await runner.run(mcpCatalogue);
  const discovered = await catalogue.tools(AdministrationExample.Silo, 'odoo');

  /** Choose the restrictive mode for a tool with incomplete details. */
  function blockChoice(tool: typeof declarations[number])
  {
    return { name: tool.name, revision: tool.revision,
      reviewDigest: toolReviewDigest(tool), mode: IntegrationExample.Block };
  }
  const payload = { ...command, expectedSequence: discovered.sequence,
    policyRevision: discovered.policyRevision, tools: declarations.map(blockChoice) };
  const requestHeaders = { ...headers(AdministrationExample.AdminSubject),
    origin: new URL(config.redirectUri).origin };
  const reviewRequest = { method: HttpMethod.Write, url: '/api/org/integrations/odoo/review',
    headers: requestHeaders, payload };
  assert.equal((await app.inject(reviewRequest)).statusCode, 200);
  await runner.run(mcpCatalogue);
  const reviewed = await catalogue.tools(AdministrationExample.Silo, 'odoo');
  // Reach the command's declaration check with a valid review that replay preserves.
  const toolsCheck = expect(reviewed.tools);
  toolsCheck.toMatchObject([
    { reviewed: true, mode: IntegrationExample.Block, costCents: 0 },
    { reviewed: true, mode: IntegrationExample.Block, costCents: 0 },
  ]);
  assert.equal(reviewed.reviewRevision, reviewed.sequence);
  assert.equal(reviewed.catalogue!.tools![0]!.review, undefined);
  const modeCommand = { commandId: 'allow-without-details', expectedSequence: reviewed.sequence,
    connectionId: 'installed-odoo', toolName: AdministrationExample.Read,
    toolRevision: reviewed.tools[0]!.revision, mode: IntegrationExample.Allow };
  const modeRequest = { method: HttpMethod.Write, url: '/api/org/integrations/odoo/tools',
    headers: requestHeaders, payload: modeCommand };
  const before = await nats.store.head('mcp-odoo');
  assert.equal((await app.inject(modeRequest)).statusCode, 409);
  assert.equal(await nats.store.head('mcp-odoo'), before);
  await runner.run(mcpCatalogue);
  const projectedTools = expect(await catalogue.tools(AdministrationExample.Silo, 'odoo'));
  projectedTools.toEqual(reviewed);
}
it('refuses an Allow command after a valid Block review without approval details',
  refusesAllowAfterIncompleteBlockReview);
