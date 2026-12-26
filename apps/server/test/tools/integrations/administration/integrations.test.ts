/** @file Check who can read the organisation’s register and Computer records. */

import assert from 'node:assert/strict';
import { expect, it } from 'vitest';

import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { integrationsResponseSchema } from '@opencrane/protocol-tools-register';
import { computersResponseSchema } from '@opencrane/protocol-computers-inventory';
import { messageObjectSchema } from '@opencrane/protocol-json';

import {
  ActorId, AccessRole, AssistantKind, SessionFrame, SharedEvent, WorkStatus, HttpMethod,
} from '../../../conversations/examples.ts';
import { IntegrationExample } from '../support/examples.ts';
import { AdministrationExample } from '../../../support/tools/administration/examples.ts';
import {
  config, feed, catalogue, app, runner, authorisation, headers, useIntegrationServices,
  fixture, append,
} from '../../../support/tools/administration/installation.ts';

useIntegrationServices();

/** Compare the incremental register with one rebuilt from all saved events. */
async function rebuildsRegister()
{
  const response = await app.inject({ method: HttpMethod.Read, url: '/api/org/integrations',
    headers: headers('oidc-alice') });
  assert.equal(response.statusCode, 200);
  const body = integrationsResponseSchema.parse(response.json());
  assert.equal(body.loadedAt, '2026-10-01T09:40:00.000Z');
  type RegisterRow = typeof body.rows[number];

  /** Keep display order and current status together. */
  function item(row: RegisterRow)
  {
    return [row.serverId, row.status.kind];
  }

  /** Check the address supplied directly by an administrator. */
  function isPricing(row: RegisterRow)
  {
    return row.serverId === AdministrationExample.PricingServer;
  }

  /** Select the registration still awaiting a review. */
  function needsReview(row: RegisterRow)
  {
    return row.serverId === AdministrationExample.Review;
  }

  /** Detect a server that belongs to another installation. */
  function isForeign(row: RegisterRow)
  {
    return row.serverId === IntegrationExample.Foreign;
  }
  const mapCheck = expect(body.rows.map(item));
  mapCheck.toEqual([
    ['odoo', IntegrationExample.Disabled], ['warehouse', AdministrationExample.Checking], ['broken',
      WorkStatus.Failed], [AdministrationExample.PricingServer, IntegrationExample.Disabled],
      [AdministrationExample.Review, IntegrationExample.Disabled],
    ['retired', IntegrationExample.Disabled],
  ]);
  assert.equal(body.rows[0]?.status.label, 'Unavailable');
  const responseCheck = expect(body.rows[0]);
  responseCheck.toMatchObject({ name: 'Odoo Accounting', version: '1.4.2', toolsAllowed: 0, toolsTotal: 14,
    source: { kind: AdministrationExample.Catalogue, label: 'Catalogue', detail: 'catalogue:odoo' },
      accountModel: 'Not provided' });
  const findCheck = expect(body.rows.find(isPricing));
  findCheck.toMatchObject({
    name: 'Pricing', version: 'Version not provided',
      source: { kind: AdministrationExample.RemoteAddress }, accountModel: 'Not provided',
  });
  assert.equal(body.rows.find(needsReview)?.status.label, 'Unavailable');
  assert.equal(body.rows.some(isForeign), false);
  const incremental = await catalogue.rows(AdministrationExample.Silo);
  await runner.rebuild(mcpCatalogue);
  const rowsCheck = expect(await catalogue.rows(AdministrationExample.Silo));
  rowsCheck.toEqual(incremental);
}
it('returns the event-derived register and rebuilds to the same rows', rebuildsRegister);

/** Check the current projected role for one signed user session. */
async function checksRegisterRole(sub: string, status: number)
{
  const request = { method: HttpMethod.Read, url: '/api/org/integrations', headers: headers(sub) };
  const response = await app.inject(request);
  assert.equal(response.statusCode, status);
}
it.each([['oidc-alice', 200], [AdministrationExample.AdminSubject, 200], ['oidc-bob', 403]] as const)(
  'checks the projected role for %s', checksRegisterRole,
);

/** Check that Computer details are visible only to the administrator and owner. */
async function restrictsComputerRows()
{
  for (const sub of ['oidc-alice', AdministrationExample.AdminSubject]) {
    const response = await app.inject({ method: HttpMethod.Read, url: '/api/org/computers',
      headers: headers(sub) });
    assert.equal(response.statusCode, 200);
    const parseCheck = expect(computersResponseSchema.parse(response.json()).rows);
    parseCheck.toEqual([{
      assistantId: 'personal-alice', ownerId: ActorId.Alice, kind: AssistantKind.Personal,
        computerId: 'computer-alice',
      generation: 1, status: SessionFrame.Ready, changedAt: '2026-10-01T00:27:00Z',
    }]);
  }
  assert.equal((await app.inject({ method: HttpMethod.Read, url: '/api/org/computers',
    headers: headers('oidc-bob') })).statusCode, 403);
  assert.equal((await app.inject({ method: HttpMethod.Read, url: '/api/org/computers' })).statusCode, 401);
}
it('returns computer status only to an owner or admin', restrictsComputerRows);

/** Refuse another organisation and a cookie role without saved membership. */
async function refusesForeignReaders()
{
  const other = await app.inject({ method: HttpMethod.Read, url: '/api/org/integrations',
    headers: headers('oidc-alice', 'org-other') });
  assert.equal(other.statusCode, 403);
  const jsonCheck = expect(messageObjectSchema.parse(other.json()));
  jsonCheck.toMatchObject({ reason: AdministrationExample.WrongSilo });
  const unrecognised = await app.inject({ method: HttpMethod.Read, url: '/api/org/integrations',
    headers: headers('oidc-mallory') });
  assert.equal(unrecognised.statusCode, 403);
  const jsonCheckAgain = expect(messageObjectSchema.parse(unrecognised.json()));
  jsonCheckAgain.toEqual({ status: SessionFrame.Refused, reason: AdministrationExample.AdminRequired,
    requiredRole: AdministrationExample.AdminNotice });
}
it('refuses another organisation and a cookie role without projected membership', refusesForeignReaders);

/** Reject a stale register session even if the same member is invited again. */
async function refusesRemovedComputerAdministrator()
{
  const request = { url: '/api/org/computers', headers: headers(AdministrationExample.AdminSubject) };
  assert.equal((await app.inject(request)).statusCode, 200);
  await append(fixture(IntegrationExample.MemberRemoved, AdministrationExample.AdminStream, {
    memberId: 'amina', removedBy: ActorId.Alice,
  }));
  await append(fixture(SharedEvent.MemberInvited, AdministrationExample.AdminStream, {
    memberId: 'amina', role: AccessRole.Admin, invitationId: 'invite-again',
    invitedIdentity: { issuer: config.issuerUrl, sub: AdministrationExample.AdminSubject },
  }));
  const projectedPermission = expect(await authorisation.check('amina', AccessRole.Admin));
  projectedPermission.toMatchObject({ allowed: true });
  assert.equal(await feed.memberId(AdministrationExample.Silo, config.issuerUrl,
    AdministrationExample.AdminSubject), 'amina');
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await app.inject(request);
    assert.equal(response.statusCode, 403, response.body);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('computer-alice');
  }
}
it('refuses the computer register after removal and a later invitation with old SQL and IAM',
  refusesRemovedComputerAdministrator);
