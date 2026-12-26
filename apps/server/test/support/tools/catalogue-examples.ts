/** @file Populate the settings page with independent examples of tool review and publication. */
import type { EventPayload } from '@opencrane/events-definitions/types';

type RecordToolEvent = (
  serverId: string, type: string, fields: EventPayload, silo?: string,
) => Promise<void>;

const remote = 'remote';
const hosted = 'hosted';
const noAccount = 'none';
const allow = 'allow';
const ask = 'ask';
const block = 'block';
const refusedAddress = 'ssrf_guard_failed';
const registered = 'mcp.server_registered';
const discovered = 'mcp.server_discovered';
const modeSet = 'mcp.tool_mode_set';
const published = 'mcp.server_published';

/** Give a published service three different review outcomes and one new tool. */
async function accountingService(mcp: RecordToolEvent): Promise<void>
{
  const registration = {
    kind: remote,
    locator: 'https://odoo.example.test/mcp',
    catalogueRef: 'catalogue:odoo',
  };
  await mcp('odoo', registered, registration);
  const discovery = {
    toolCount: 14,
    schemaDigest: 'a'.repeat(64),
    serverInfo: { name: 'Odoo Accounting', version: '1.4.2' },
    connectionId: 'installed-odoo',
    accountMode: noAccount,
    tools: [
      { name: 'read', revision: 'a'.repeat(64), reviewed: true, readOnly: true, costCents: 0 },
      { name: 'write', revision: 'b'.repeat(64), reviewed: true, costCents: 0 },
      { name: 'new', revision: 'c'.repeat(64), reviewed: false },
    ],
  };
  await mcp('odoo', discovered, discovery);
  await mcp('odoo', modeSet, { toolName: 'read', mode: allow, setBy: 'alice' });
  await mcp('odoo', modeSet, { toolName: 'write', mode: ask, setBy: 'alice' });
  await mcp('odoo', modeSet, { toolName: 'delete', mode: block, setBy: 'alice' });
  await mcp('odoo', published, { publishedBy: 'alice' });
}

/** Include a changed tool list, an unreviewed service and a service in another silo. */
async function remainingServices(mcp: RecordToolEvent): Promise<void>
{
  await mcp('warehouse', registered, { kind: hosted,
    locator: `ghcr.io/kijani/warehouse@sha256:${'b'.repeat(64)}` });
  await mcp('broken', registered, { kind: remote, locator: 'https://broken.example.test/mcp' });
  await mcp('broken', 'mcp.server_rejected', { reason: refusedAddress });
  await mcp('pricing', registered, { kind: remote, locator: 'https://pricing.example.test/mcp' });
  await mcp('pricing', discovered, { toolCount: 3, schemaDigest: 'c'.repeat(64) });
  const change = { previousSchemaDigest: 'c'.repeat(64), newSchemaDigest: 'd'.repeat(64) };
  await mcp('pricing', 'mcp.tools_changed', change);
  await mcp('review', registered, { kind: remote, locator: 'https://review.example.test/mcp' });
  await mcp('review', discovered, { toolCount: 4, schemaDigest: 'e'.repeat(64) });
  await mcp('retired', registered, { kind: remote, locator: 'https://retired.example.test/mcp' });
  await mcp('retired', published, { publishedBy: 'alice' });
  await mcp('retired', 'mcp.server_unpublished', { unpublishedBy: 'alice' });
  const foreign = { kind: remote, locator: 'https://foreign.example.test/mcp' };
  await mcp('foreign', registered, foreign, 'other');
}

/** Keep insertion order stable so replay can be compared with the original catalogue. */
export async function catalogueExamples(mcp: RecordToolEvent): Promise<void>
{
  await accountingService(mcp);
  await remainingServices(mcp);
}
