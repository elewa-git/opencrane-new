import { randomUUID } from 'node:crypto';
import { connectMcpCatalogue } from '@opencrane/projections-database/postgres';
import { addonRequests } from '@opencrane/projections-tools-addons';
import { members } from '@opencrane/projections-people-members';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import type { AddonDecisionInput, AddonRequestRow } from '@opencrane/protocol-tools-addons/types';
import { onTestFinished } from 'vitest';
import { buildServer } from '../../../src/server.ts';
import { personalKeyFixture } from '../connections/personal-key.ts';
import { integrationSessionHeaders } from './integration-session.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

const authOptions = { expectedOrgId: 'org-acme' };
const config = testAuthConfig(authOptions);
export const addonSessionHeaders = integrationSessionHeaders(config);
export function addonRequestHeaders(member: string) {
  return { ...addonSessionHeaders(member), origin: new URL(config.redirectUri).origin };
}

/** Use the real access checks and rebuild the queue from events. */
export async function addonRequestFixture() {
  const setup = await personalKeyFixture();
  if (!setup.databaseUrl) {
    throw new Error('Missing fixture database URL');
  }
  const catalogue = connectMcpCatalogue(setup.databaseUrl);
  onTestFinished(catalogue.close);
  const loggerOptions = { level: 'silent' } as const;
  const logger = createLogger('addon-requests-test', loggerOptions);
  const runner = new ProjectionRunner(setup.db, setup.nats.reader, logger);
  await runner.initialise(members);
  await runner.initialise(addonRequests);
  await runner.run(members);
  function memberId(_silo: string, _issuer: string, subject: string) {
    return Promise.resolve(subject);
  }
  const memberReads = { silo: 'test', store: setup.nats.store, binding: setup.binding,
    db: setup.db, feed: { memberId } };
  const integrations = { ...memberReads, catalogue };
  const serverOptions = { memberReads, integrations };
  const app = buildServer(config, serverOptions);
  async function closeApp() {
    await app.close();
  }
  onTestFinished(closeApp);
  async function project() {
    await runner.initialise(addonRequests);
    await runner.run(addonRequests);
  }
  /** Allow tests to send a forged owner and check that the route refuses it. */
  async function submit(member: string, overrides: Partial<AddonRequestRow> = {})
  {
    const payload = { requestId: randomUUID(), name: 'Calendar', purpose: 'Plan my week',
      link: 'https://example.test/calendar', ...overrides };
    const request = { method: 'POST', url: '/api/my/addon-requests',
      headers: addonRequestHeaders(member), payload } as const;
    const reply = await app.inject(request);
    return { reply, payload };
  }
  /** Post a reviewed tool or a reason for declining the request. */
  async function decide(member: string, requestId: string, payload: AddonDecisionInput)
  {
    const request = { method: 'POST', url: `/api/org/addon-requests/${requestId}/decision`,
      headers: addonRequestHeaders(member), payload } as const;
    return app.inject(request);
  }
  async function list(member: string, admin = false) {
    const url = admin ? '/api/org/addon-requests' : '/api/my/addon-requests';
    const request = { url, headers: addonRequestHeaders(member) };
    return app.inject(request);
  }
  return { setup, app, project, submit, decide, list };
}

