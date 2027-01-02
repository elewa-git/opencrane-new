/** @file Prepare one server for review with the exact tool revisions saved during discovery. */

import assert from 'node:assert/strict';

import { catalogueDigest } from '@opencrane/events-tools-revisions';
import { losslessJson } from '@opencrane/events-json';
import { mcpCatalogue } from '@opencrane/projections-tools-register';

import { HttpMethod } from '../../../conversations/examples.ts';
import { IntegrationExample } from '../../../tools/integrations/support/examples.ts';
import { AdministrationExample } from './examples.ts';
import { config, catalogue, app, runner, headers, mcp } from './installation.ts';

/** Save the discovered tools and optionally approve their exact revisions. */
export async function prepareReviewedOdooCatalogue(reviewed = true)
{
  const readDefinition = losslessJson(
    '{"name":"read","inputSchema":{"type":"object"},"annotations":{"readOnlyHint":true}}');
  const writeDefinition = losslessJson('{"name":"write","inputSchema":{"type":"object"}}');
  const review = { action: AdministrationExample.UseRecord, consequence: 'Return the saved record',
    targetArgument: 'id', fields: ['id'], stepUp: false };
  const tools = [
    { name: AdministrationExample.Read, revision: readDefinition.digest,
      definition: readDefinition.canonical,
      reviewed: true, readOnly: true, costCents: 0, review },
    { name: 'write', revision: writeDefinition.digest, definition: writeDefinition.canonical,
      reviewed: true, readOnly: false, costCents: 0, review },
  ];
  const checkedAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(checkedAt) + 300_000).toISOString();
  await mcp('odoo', AdministrationExample.Discovered, { toolCount: 2, schemaDigest: catalogueDigest(tools),
    checkedAt, expiresAt, connectionId: 'installed-odoo', accountMode: IntegrationExample.NoAccount,
      tools });
  await runner.run(mcpCatalogue);
  if (reviewed) {
    const state = await catalogue.tools(AdministrationExample.Silo, 'odoo');

    /** Keep the decision and digest together for the tool under review. */
    function choice(tool: typeof tools[number])
    {
      const evidence = { costCents: tool.costCents, review: tool.review };
      return { name: tool.name, revision: tool.revision,
        reviewDigest: losslessJson(JSON.stringify(evidence)).digest, mode: IntegrationExample.Block };
    }
    const payload = { commandId: 'prepare-review', expectedSequence: state.sequence,
      policyRevision: state.policyRevision, catalogueDigest: state.catalogue!.schemaDigest,
      connectionId: 'installed-odoo', accountMode: IntegrationExample.NoAccount, tools: tools.map(choice) };
    const request = { method: HttpMethod.Write, url: '/api/org/integrations/odoo/review',
      headers: { ...headers('oidc-alice'), origin: new URL(config.redirectUri).origin }, payload };
    assert.equal((await app.inject(request)).statusCode, 200);
    await runner.run(mcpCatalogue);
  }
  return writeDefinition.digest;
}

/** Prepare a review that refers to the current registration, catalogue and prices. */
export async function exactReviewCommand()
{
  await prepareReviewedOdooCatalogue(false);
  const state = await catalogue.tools(AdministrationExample.Silo, 'odoo');

  /** Keep the decision and digest together for the tool under review. */
  function choice(tool: NonNullable<NonNullable<typeof state.catalogue>['tools']>[number])
  {
    const evidence = { costCents: tool.costCents ?? null, review: tool.review ?? null };
    const reviewDigest = losslessJson(JSON.stringify(evidence)).digest;
    return { name: tool.name, revision: tool.revision, reviewDigest, mode: IntegrationExample.Allow };
  }
  return { commandId: 'exact-review', expectedSequence: state.sequence,
    policyRevision: state.policyRevision, catalogueDigest: state.catalogue!.schemaDigest,
    connectionId: 'installed-odoo', accountMode: IntegrationExample.NoAccount,
    tools: state.catalogue!.tools!.map(choice) };
}
