/** @file Check caller identity, dispatch and public error replies in an isolated Fastify app. */

import Fastify from 'fastify';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { ChangeUnknown, TargetConflict } from '@opencrane/models/access-change-errors';
import { ProviderConflict, ProviderRefused } from '@opencrane/models/providers';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { BadReadInput, registerPermissionRoutes } from '../src/permission-routes.ts';
import type { PermissionOperation, PermissionOperations } from '../src/permission-routes.types.ts';

const organisation = { expectedOrgId: 'org-acme' };
const config = testAuthConfig(organisation);
const identity = { sub: 'authenticated-user' };
const session = sessionCookie(config, identity);
const origin = 'https://app.example.test';
const headers = { ...session, origin };
const models = '/api/org/models/example/access';
const tools = '/api/org/integrations/demo/access';
const domains = '/api/org/egress/domains';
const post = { method: 'POST' as const, url: domains, headers };
const member = 'joined-member';
const routes = [
  ['GET', models, 'readAccess'],
  ['GET', models + '/candidates', 'readCandidates'],
  ['POST', models, 'writeAccess'],
  ['GET', models + '/changes/command', 'readChange'],
  ['GET', tools, 'readToolAccess'],
  ['GET', tools + '/candidates', 'readToolCandidates'],
  ['POST', tools + '/changes', 'writeToolAccess'],
  ['GET', tools + '/changes/command', 'readToolAccessChange'],
  ['GET', domains, 'getDomains'],
  ['POST', domains, 'saveDomains'],
] as const;

function fixture(bindingSilo = 'customer', joined = true)
{
  const lookups: string[][] = [];
  const calls: string[] = [];
  const options: GroupOptions = {
    silo: 'customer',
    binding: {
      apiUrl: 'https://access.example.test',
      storeId: 'store',
      authorizationModelId: 'model',
      silo: bindingSilo,
    },
    get db(): never
    {
      throw new Error('The route must leave database reads to the operation');
    },
    get store(): never
    {
      throw new Error('The route must leave event reads to the operation');
    },
    feed: { memberId },
  };

  function memberId(silo: string, issuer: string, subject: string)
  {
    lookups.push([silo, issuer, subject]);
    if (joined)
      return Promise.resolve(member);
    return Promise.resolve(undefined);
  }

  function operation(name: keyof PermissionOperations): PermissionOperation
  {
    return async function identify(_request, reply, supplied, caller)
    {
      calls.push(name);
      expect(supplied).toBe(options);
      return reply.send({ caller });
    };
  }

  const actions: PermissionOperations = {
    readAccess: operation('readAccess'),
    readCandidates: operation('readCandidates'),
    writeAccess: operation('writeAccess'),
    readChange: operation('readChange'),
    readToolAccess: operation('readToolAccess'),
    readToolCandidates: operation('readToolCandidates'),
    writeToolAccess: operation('writeToolAccess'),
    readToolAccessChange: operation('readToolAccessChange'),
    getDomains: operation('getDomains'),
    saveDomains: operation('saveDomains'),
  };
  return { options, actions, lookups, calls };
}

type Fixture = ReturnType<typeof fixture>;
type Request = { method: 'GET' | 'POST'; url: string; headers: { cookie: string; origin?: string } };

async function send(test: Fixture, request: Request)
{
  const app = Fastify();
  try
  {
    registerPermissionRoutes(app, config, test.actions, test.options);
    const response = await app.inject(request);
    expect(response.headers['cache-control']).toBe('no-store');
    return response;
  }
  finally
  {
    await app.close();
  }
}

async function checkRoute(method: 'GET' | 'POST', url: string, name: string)
{
  const test = fixture();
  const request = { method, url, headers };
  const response = await send(test, request);
  expect(response.statusCode).toBe(200);
  expect(test.lookups).toEqual([['customer', 'https://idp.example.test', 'authenticated-user']]);
  expect(test.calls).toEqual([name]);
  const result = z.strictObject({ caller: z.string() });
  expect(result.parse(response.json())).toEqual({ caller: member });
}
it.each(routes)('routes %s %s to %s with the current member id', checkRoute);

const publicFailure = z.strictObject({ status: z.string(), reason: z.string().optional() });
async function checkDenied(test: Fixture, request: Request)
{
  const response = await send(test, request);
  expect(response.statusCode).toBe(403);
  expect(publicFailure.parse(response.json())).toEqual({ status: 'refused' });
  expect(test.calls).toEqual([]);
}

it('rejects a different organisation, silo or browser origin before member lookup', async () => {
  const outsider = { orgId: 'outside' };
  const otherSession = sessionCookie(config, outsider);
  const wrongOrganisation = { ...otherSession, origin };
  const wrongOrigin = { ...session, origin: 'https://elsewhere.example.test' };

  for (const invalid of [session, wrongOrigin, wrongOrganisation])
  {
    const test = fixture();
    const request = { ...post, headers: invalid };
    await checkDenied(test, request);
    expect(test.lookups).toEqual([]);
  }

  const differentSilo = fixture('other');
  await checkDenied(differentSilo, post);
  expect(differentSilo.lookups).toEqual([]);
});

it('refuses a signed-in person without one joined member id', async () => {
  const test = fixture('customer', false);
  await checkDenied(test, post);
  expect(test.lookups).toHaveLength(1);
});

const refused = { status: 'refused' };
const failures = [
  [new BadReadInput(), 400, refused],
  [new z.ZodError([]), 400, refused],
  [new ProviderRefused(), 403, refused],
  [new MemberAccessRefused(), 403, refused],
  [new Error('Wrong silo'), 403, refused],
  [new Error('Authority changed'), 403, refused],
  [new ProviderConflict(), 409, refused],
  [new TargetConflict('target_changed'), 409, { ...refused, reason: 'target_changed' }],
  [new ChangeUnknown(), 503, { status: 'unknown' }],
  [new Error('Private service details'), 503, { status: 'unavailable' }],
] as const;

async function checkFailure(error: Error, statusCode: number, expected: z.infer<typeof publicFailure>)
{
  const test = fixture();
  function fail(): Promise<void>
  {
    return Promise.reject(error);
  }
  test.actions.saveDomains = fail;
  const response = await send(test, post);
  expect(response.statusCode).toBe(statusCode);
  expect(publicFailure.parse(response.json())).toEqual(expected);
}
it.each(failures)('limits %s to its public reply', checkFailure);
