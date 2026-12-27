import { clearTimeout, setTimeout } from 'node:timers';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz-fixture';
import { appendEvent, event, natsFixture } from '@opencrane/nats-broker-fixture';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { budgets } from '@opencrane/budgets-accounting';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { createLogger } from '@opencrane/observability';
import {
  budgetChoicesQuerySchema, budgetChoicesResponseSchema,
} from '@opencrane/protocol-models-budgets';
import { groups } from '@opencrane/projections-people-groups';
import { members } from '@opencrane/projections-people-members';
import { modelAccess } from '@opencrane/projections-models-access';
import { pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { buildServer } from '../../../src/server.ts';
import type { IntegrationOptions } from '../../../src/integrations/routes.ts';

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let options: IntegrationOptions;
let app: ReturnType<typeof buildServer>;
let runner: ProjectionRunner;
let serial = 0;
type Page = {
  rows: { id: string; displayName: string; sequence: number;
    cap: { status: string; ceilingCents?: number } }[];
  next: string | null;
  status: string;
};


async function project() {
  for (const projection of [members, groups, modelAccess, budgets]) {
    await runner.run(projection);
  }
}
function memberId(_silo: string, _issuer: string, sub: string) {
  return Promise.resolve(sub);
}
function noCatalogue(): Promise<never> {
  return Promise.reject(new Error('Spending choices must not load tools'));
}
async function initialise() {
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  const binding = await createStore(fga.apiUrl, 'acme');
  const database = pgDb(dbs.queue);
  runner = new ProjectionRunner(database, nats.reader,
    createLogger('budget-choices-test', { level: 'silent' }));
  for (const projection of [members, groups, modelAccess, budgets]) {
    await runner.initialise(projection);
  }
  options = { silo: 'acme', binding, store: nats.store, modelDb: database,
    feed: { memberId }, catalogue: { rows: noCatalogue, tools: noCatalogue } };
  const auth = memberAuthorisation(binding);
  for (const [id, role] of [['owner', 'owner'], ['admin', 'admin'],
    ['member', 'member'], ['removed', 'admin'], ['denied', 'admin']] as const) {
    const { event: joined } = await appendEvent(nats.store, {
      silo: 'acme', subject: `member-${id}`,
      type: 'member.joined', data: {
        memberId: id, role, email: `${id}@example.test`, displayName: id,
      },
      id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
    });
    if (id !== 'denied') await auth.handler.handle(joined, database);
  }
  await appendEvent(nats.store, {
    silo: 'acme', subject: 'member-removed',
    type: 'member.removed', data: { memberId: 'removed', removedBy: 'owner' },
    id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  for (let index = 0; index < 51; index++) {
    const id = `group-${String(index).padStart(2, '0')}`;
    await appendEvent(nats.store, {
      silo: 'acme', subject: `team-${id}`,
      type: 'team.created', data: {
        teamId: id, name: `Group ${index}`, createdBy: 'owner',
      },
      id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
    });
  }
  await appendEvent(nats.store, {
    silo: 'other', subject: 'team-foreign',
    type: 'team.created', data: {
      teamId: 'foreign', name: 'Foreign protected name', createdBy: 'owner',
    },
    id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  const actor = new BudgetActor(nats.store, 'acme');
  await actor.start(100, 1000, 'installation-default');
  await project();
  app = buildServer(config, { integrations: options });
}
async function close() {
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
}
function request(query = 'kind=paying_group', sub = 'owner', orgId = 'org-acme',
  server = app) {
  const session = { sub, orgId, roles: [], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: sessionCookie(config, session).cookie };
  return server.inject({ method: 'GET', url: `/api/org/models/scope-choices?${query}`, headers });
}
beforeAll(initialise, 120_000);
afterAll(close);

async function pagesRealGroups() {
  const before = await nats.store.head();
  const found = new Set<string>();
  let after = '';
  for (const size of [20, 20, 11]) {
    const response = await request(`kind=paying_group${after}`);
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const page = response.json<Page>();
    expect(page.status).toBe('current');
    expect(page.rows).toHaveLength(size);
    for (const row of page.rows) {
      expect(found.has(row.id)).toBe(false);
      found.add(row.id);
      expect(row.sequence).toBe(await nats.store.head(`team-${row.id}`));
      expect(row.cap).toEqual({ status: 'not_configured' });
    }
    after = `&after=${page.next}`;
    if (size === 11) expect(page.next).toBeNull();
  }
  expect(found.size).toBe(51);
  expect(await nats.store.head()).toBe(before);
  expect(await nats.store.head('team-installation-default')).toBe(0);
}
it('pages 51 real groups as 20/20/11 with resource revisions and no writes', pagesRealGroups);

async function rejectsQuery(query: string) {
  const response = await request(query);
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({ status: 'refused' });
  expect(response.headers['cache-control']).toBe('no-store');
}
const invalidQueries = ['kind=personal', 'kind=paying_group&after=*',
  'kind=paying_group&limit=51', 'kind=paying_group&limit=0',
  'kind=paying_group&limit=1.5', 'kind=paying_group&extra=1'];
it.each(invalidQueries)('refuses invalid choices query %s', rejectsQuery);

async function hidesRows(sub: string, org = 'org-acme', server = app) {
  const response = await request('kind=paying_group', sub, org, server);
  expect(response.statusCode).toBe(403);
  expect(response.json()).toEqual({ status: 'refused' });
  expect(response.headers['cache-control']).toBe('no-store');
}
async function refusesCaller(sub: string) {
  await hidesRows(sub);
}
it.each(['member', 'removed', 'denied'])('hides names and rows from %s', refusesCaller);
async function refusesForeign() {
  await hidesRows('owner', 'org-other');
  const server = buildServer(config, { integrations: { ...options, silo: 'other' } });
  try {
    await hidesRows('owner', 'org-acme', server);
  } finally {
    await server.close();
  }
}
it('refuses a foreign organisation and mismatched silo binding', refusesForeign);

async function iamUnavailable() {
  const binding = { ...options.binding, apiUrl: 'http://127.0.0.1:1' };
  const server = buildServer(config, { integrations: { ...options, binding } });
  try {
    const response = await request('kind=paying_group', 'owner', 'org-acme', server);
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable' });
  } finally {
    await server.close();
  }
}
it('returns unavailable when IAM cannot be reached', iamUnavailable);

async function assistantPages() {
  for (const id of ['a-personal', 'b-inactive', 'c-retired', 'd-shared', 'e-shared']) {
    await appendEvent(nats.store, {
      silo: 'acme', subject: `assistant-${id}`,
      type: 'assistant.created', data: {
        assistantId: id, kind: id === 'a-personal' ? 'personal' : 'team',
        ownerId: 'group-00', name: id,
      },
      id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
    });
  }
  await appendEvent(nats.store, {
    silo: 'acme', subject: 'assistant-b-inactive',
    type: 'assistant.settings_changed', data: {
      assistantId: 'b-inactive', active: false, changedBy: 'owner', changedFields: ['active'],
    },
    id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  await appendEvent(nats.store, {
    silo: 'acme', subject: 'computer-c-retired',
    type: 'computer.retired', data: {
      assistantId: 'c-retired', computerId: 'retired-computer',
    },
    id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  await appendEvent(nats.store, {
    silo: 'acme', subject: 'assistant-d-shared',
    type: 'assistant.settings_changed', data: {
      assistantId: 'd-shared', changedBy: 'owner', changedFields: ['model'],
    },
    id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  await project();
  const ids: string[] = [];
  let after = '';
  do {
    const response = await request(`kind=assistant&limit=2${after}`);
    expect(response.statusCode).toBe(200);
    const page = response.json<Page>();
    for (const row of page.rows) {
      ids.push(row.id);
      expect(row.sequence).toBe(await nats.store.head(`assistant-${row.id}`));
    }
    after = page.next ? `&after=${page.next}` : '';
  } while (after);
  expect(ids).toEqual(['d-shared', 'e-shared']);
}
it('pages only active shared assistants and excludes personal and retired choices', assistantPages);

async function capsAreExplicit() {
  await appendEvent(nats.store, {
    silo: 'acme', subject: 'budget-acme',
    type: 'budget.ceiling_set', data: {
      scope: 'paying_group', scopeId: 'group-00', ceilingCents: 0, setBy: 'owner',
    },
    id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  await project();
  const response = await request();
  const page = budgetChoicesResponseSchema.parse(response.json());
  expect(page.rows[0]?.cap).toEqual({ status: 'set', ceilingCents: 0 });
  expect(page.rows[1]?.cap).toEqual({ status: 'not_configured' });
  const cap = { status: 'set', ceilingCents: Number.MAX_SAFE_INTEGER + 1 };
  const invalid = { ...page, rows: [{ ...page.rows[0], cap }] };
  expect(budgetChoicesResponseSchema.safeParse(invalid).success).toBe(false);
  expect(budgetChoicesResponseSchema.safeParse({ ...page, total: 51 }).success).toBe(false);
  expect(budgetChoicesQuerySchema.safeParse({ kind: 'assistant', extra: true }).success).toBe(false);
  await appendEvent(nats.store, {
    silo: 'acme', subject: 'budget-acme',
    type: 'budget.ceiling_set', data: {
      scope: 'paying_group', scopeId: 'group-00', ceilingCents: 100, setBy: 'owner',
    },
    id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  const lagging = await request();
  expect(lagging.json<Page>().rows[0]?.cap).toEqual({ status: 'unavailable' });
  await project();
}
it('distinguishes absent, zero and lagging caps and rejects unsafe money', capsAreExplicit);

async function failedBudgetRead() {
  const database = options.modelDb!;
  const original = database.query.bind(database);
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[],
    readOptions?: { deadline: number }) {
    if (sql.includes('FROM model_budgets')) throw new Error('Protected upstream reply');
    return original<Row>(sql, values, readOptions);
  }
  database.query = query;
  try {
    const response = await request();
    expect(response.statusCode).toBe(200);
    for (const row of response.json<Page>().rows) {
      expect(row.cap).toEqual({ status: 'unavailable' });
    }
    await hidesRows('member');
  } finally {
    database.query = original;
  }
}
it('never substitutes zero or no cap when the budget read fails', failedBudgetRead);

async function applyingIsNotEmpty() {
  await appendEvent(nats.store, {
    silo: 'acme', subject: 'team-z-new',
    type: 'team.created', data: {
      teamId: 'z-new', name: 'New group', createdBy: 'owner',
    },
    id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  const response = await request('kind=paying_group&after=group-50');
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'applying', rows: [], next: null });
  await project();
  const current = await request('kind=paying_group&after=group-50');
  expect(current.json<Page>().rows[0]?.displayName).toBe('New group');
}
it('reports applying rather than a complete empty list when projections lag', applyingIsNotEmpty);

async function changesDuringLoad(demote: boolean) {
  const database = options.modelDb!;
  const original = database.query.bind(database);
  const loaded = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[],
    readOptions?: { deadline: number }) {
    if (sql.includes('WITH selected_groups')) {
      loaded.resolve();
      await resume.promise;
    }
    return original<Row>(sql, values, readOptions);
  }
  database.query = query;
  const pending = request('kind=paying_group', 'admin');
  try {
    await loaded.promise;
    if (demote) {
      await appendEvent(nats.store, {
        silo: 'acme', subject: 'member-admin',
        type: 'member.role_changed', data: {
          memberId: 'admin', previousRole: 'admin', newRole: 'member', changedBy: 'owner',
        },
        id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
      });
    } else {
      for (const type of ['conversation.created', 'file.uploaded']) {
        await appendEvent(nats.store, {
          silo: 'acme', subject: 'conversation-conv_1',
          type: type, data: getEventDefinition(type)!.example,
          id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
        });
      }
    }
    const beforeReply = await nats.store.head();
    resume.resolve();
    const response = await pending;
    expect(response.statusCode).toBe(demote ? 403 : 200);
    if (demote) expect(response.json()).toEqual({ status: 'refused' });
    expect(await nats.store.head()).toBe(beforeReply);
  } finally {
    resume.resolve();
    database.query = original;
  }
}
it.each([false, true])('checks access after blocked load; demotion=%s', changesDuringLoad);

async function seedBusyAssistant() {
  const assistantId = 'z-busy';
  await appendEvent(nats.store, {
    silo: 'acme', subject: `assistant-${assistantId}`,
    type: 'assistant.created', data: {
      assistantId, kind: 'team', ownerId: 'group-00', name: 'Busy assistant',
    },
    id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  await project();
  const claim = z.record(z.string(), z.unknown()).parse(
    getEventDefinition('computer.claimed')!.example);
  await appendEvent(nats.store, {
    silo: 'acme', subject: `computer-${assistantId}`,
    type: 'computer.claimed', data: { ...claim, assistantId },
    id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  const turns = [];
  for (let index = 0; index < 500; index++) {
    const turnId = `busy-turn-${index}`;
    for (const type of ['computer.turn_started', 'computer.turn_closed']) {
      const example = z.record(z.string(), z.unknown()).parse(getEventDefinition(type)!.example);
      const data = { ...example, assistantId, turnId };
      getEventDefinition(type)!.dataSchema.parse(data);
      const record = { ...event(`choice-${++serial}`, `computer-${assistantId}`, type),
        silo: 'acme', data };
      turns.push(record);
    }
  }
  await nats.seed(turns);
}
async function listsBusyAssistant() {
  const assistantId = 'z-busy';
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await request('kind=assistant&after=z-a');
    expect(response.statusCode).toBe(200);
    expect(response.json<Page>().rows).toEqual([{
      id: assistantId, displayName: 'Busy assistant',
      sequence: await nats.store.head(`assistant-${assistantId}`),
      cap: { status: 'not_configured' },
    }]);
  }
  await appendEvent(nats.store, {
    silo: 'acme', subject: `computer-${assistantId}`,
    type: 'computer.retired', data: {
      assistantId, computerId: 'busy-computer',
    },
    id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  const retired = await request('kind=assistant&after=z-a');
  expect(retired.statusCode).toBe(200);
  expect(retired.json<Page>().rows).toEqual([]);
}
function busyAssistantRegression() {
  beforeAll(seedBusyAssistant, 120_000);
  it('lists an assistant with 1,001 computer events and observes later retirement',
    listsBusyAssistant);
}


async function listsStoredGroupValues() {
  const longName = 'N'.repeat(201);
  for (const [teamId, name] of [['zz-a:group', 'Colon group'], ['zz-b-long', longName]]) {
    await appendEvent(nats.store, {
      silo: 'acme', subject: `team-${teamId}`,
      type: 'team.created', data: { teamId, name, createdBy: 'owner' },
      id: `choice-${++serial}`, principal: { kind: 'human', id: 'owner' }
    });
  }
  await project();
  const first = await request('kind=paying_group&after=zz&limit=1');
  expect(first.statusCode).toBe(200);
  expect(first.json<Page>().rows[0]).toMatchObject({
    id: 'zz-a:group', displayName: 'Colon group',
  });
  expect(first.json<Page>().next).toBe('zz-a:group');
  const after = encodeURIComponent(first.json<Page>().next!);
  const second = await request(`kind=paying_group&after=${after}&limit=1`);
  expect(second.statusCode).toBe(200);
  expect(second.json<Page>().rows[0]).toMatchObject({ id: 'zz-b-long', displayName: longName });
  expect(second.json<Page>().next).toBeNull();
}
it('lists stored colon ids and 201-character names without breaking continuation',
  listsStoredGroupValues);

async function boundsLockedRead(table: string, sub = 'owner') {
  const client = await dbs.queue.connect();
  await client.query('BEGIN');
  await client.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function expire(resolve: (value: undefined) => void) {
    function finish() {
      resolve(undefined);
    }
    timer = setTimeout(finish, 10_500);
  }
  const expired = new Promise<undefined>(expire);
  const pending = request('kind=paying_group', sub);
  const started = performance.now();
  try {
    const response = await Promise.race([pending, expired]);
    expect(response, 'The request must finish while the lock is still held').toBeDefined();
    expect(performance.now() - started).toBeLessThan(10_500);
    expect(response!.statusCode).toBe(sub === 'owner' ? 503 : 403);
    expect(response!.json()).toEqual({ status: sub === 'owner' ? 'unavailable' : 'refused' });
    expect(response!.headers['cache-control']).toBe('no-store');
  } finally {
    clearTimeout(timer);
    await client.query('ROLLBACK');
    client.release();
    await pending;
  }
  const recovered = await request();
  expect(recovered.statusCode).toBe(200);
}
async function lockedRead(table: string) {
  await boundsLockedRead(table);
}
it.each(['groups', 'projection_checkpoints', 'model_budgets'])(
  'bounds a held %s lock and recovers after timeout', lockedRead);
async function checksAccessAfterTimeout() {
  await boundsLockedRead('groups', 'member');
}
it('checks access even when a locked read reaches its deadline', checksAccessAfterTimeout);

async function listsLongGroupName() {
  const response = await request('kind=paying_group&after=zz-b&limit=1');
  expect(response.statusCode).toBe(200);
  expect(response.json<Page>().rows[0]).toMatchObject({
    id: 'zz-b-long', displayName: 'N'.repeat(201),
  });
}
it('lists a saved 201-character group name', listsLongGroupName);

describe('busy assistant choices', busyAssistantRegression);
