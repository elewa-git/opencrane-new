import Fastify from 'fastify';
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteOptions } from 'fastify';
import { afterEach, expect, it, vi } from 'vitest';
import { MemberRole } from '@opencrane/events-people-membership';
import { encodeSession } from '@opencrane/auth/session';
import { natsFixture } from '@opencrane/event-store/testing';
import { MemberRefusal, MemberReply } from '../wire/membership.ts';
import { registerInvitations } from '../../../src/members/invitations/invitation-routes.ts';
import { registerInvitationEmail } from '../../../src/members/invitations/invitation-email.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { firstInvitation, invitationOptions } from '../../support/people/first-owner.ts';

function routeMockFunctions()
{
  return {
    invitationActor: vi.fn(), invitationCommand: vi.fn(), invitationStatus: vi.fn(),
    readActiveMember: vi.fn(),
    session: { orgId: 'org-acme', sub: 'owner' },
  };
}
const routeMocks = vi.hoisted(routeMockFunctions);

async function accessModule(
  importOriginal: () => Promise<typeof import('@opencrane/people/invitation-access')>,
)
{
  const access = await importOriginal();
  return { ...access, invitationActor: routeMocks.invitationActor };
}
async function invitationsModule(
  importOriginal: () => Promise<typeof import('@opencrane/people/invitations')>,
)
{
  const invitations = await importOriginal();
  return { ...invitations, invitationCommand: routeMocks.invitationCommand,
    invitationStatus: routeMocks.invitationStatus };
}
function sessionFor()
{
  return routeMocks.session;
}
async function routesModule(
  importOriginal: () => Promise<typeof import('@opencrane/auth/request-session')>,
)
{
  const routes = await importOriginal();
  return { ...routes, sessionFor };
}
async function modelsModule(
  importOriginal: () => Promise<typeof import('@opencrane/people/member-authority')>,
)
{
  const models = await importOriginal();
  return { ...models, readActiveMember: routeMocks.readActiveMember };
}
vi.mock('@opencrane/people/invitation-access', accessModule);
vi.mock('@opencrane/people/invitations', invitationsModule);
vi.mock('@opencrane/auth/request-session', routesModule);
vi.mock('@opencrane/people/member-authority', modelsModule);

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
let app: FastifyInstance | undefined;
let nats: Awaited<ReturnType<typeof natsFixture>> | undefined;

function bootstrapMember()
{
  return Promise.resolve('bootstrap-owner');
}
function requestHeaders()
{
  const session = { ...routeMocks.session, roles: [], authTime: 0, exp: 2_000_000_000 };
  return {
    origin: 'https://app.example.test',
    cookie: `${config.cookieName}=${encodeSession(config, session)}`,
  };
}

async function routeFixture()
{
  nats = await natsFixture();
  app = Fastify();
  const finished = Promise.withResolvers<void>();
  function observeHandler(route: RouteOptions)
  {
    const original = route.handler;
    // Both invitation routes send the HTTP response themselves. Observe only when work ends.
    async function handler(
      this: FastifyInstance, request: FastifyRequest, reply: FastifyReply,
    ): Promise<void>
    {
      try {
        await original.call(this, request, reply);
      } finally {
        // Resolve only after the handler has resumed and returned from its late access check.
        finished.resolve();
      }
    }
    route.handler = handler;
  }
  app.addHook('onRoute', observeHandler);
  const input = { store: nats.store, memberId: bootstrapMember };
  const options = invitationOptions(input);
  registerInvitations(app, config, options);
  registerInvitationEmail(app, config, options);
  return { server: app, finished: finished.promise };
}

interface TimeoutCase {
  name: string;
  url: string;
  milliseconds: number;
  payload: typeof firstInvitation | Pick<typeof firstInvitation, 'email'>;
}
const timeoutCases: TimeoutCase[] = [
  { name: 'invitation command', url: '/api/invitations', milliseconds: 15_000,
    payload: firstInvitation },
  { name: 'email permission check', url: '/api/invitations/identity', milliseconds: 10_000,
    payload: { email: firstInvitation.email } },
];

async function keepsTheTimeoutReplyWhenAccessFinishesLate(testCase: TimeoutCase)
{
  const fixture = await routeFixture();
  await fixture.server.ready();
  const actor = Promise.withResolvers<string>();
  const started = Promise.withResolvers<void>();
  function pendingActor()
  {
    started.resolve();
    return actor.promise;
  }
  routeMocks.invitationActor.mockImplementation(pendingActor);
  const timers: Parameters<typeof vi.useFakeTimers>[0] = {
    toFake: ['setTimeout', 'clearTimeout'],
  };
  vi.useFakeTimers(timers);
  const request = {
    method: 'POST' as const, url: testCase.url,
    headers: requestHeaders(), payload: testCase.payload,
  };
  function responseCode(response: Awaited<typeof injection>)
  {
    return response.statusCode;
  }
  const injection = fixture.server.inject(request);
  const pending = injection.then(responseCode);
  await started.promise;
  await vi.advanceTimersByTimeAsync(testCase.milliseconds);
  const timeoutStatus = expect(await pending);
  timeoutStatus.toBe(503);
  actor.resolve('owner');
  await fixture.finished;
  const savedCommand = expect(routeMocks.invitationCommand);
  savedCommand.not.toHaveBeenCalled();
  const memberRead = expect(routeMocks.readActiveMember);
  memberRead.not.toHaveBeenCalled();
}

async function readsStatusWithoutWaitingOnAValidBody()
{
  const fixture = await routeFixture();
  function parsedBody(request: FastifyRequest)
  {
    // Supply parsed input on the GET route to distinguish the method check from body validation.
    request.body = firstInvitation;
    return Promise.resolve();
  }
  fixture.server.addHook('preValidation', parsedBody);
  const unavailable = new Error('First-owner access is pending');
  routeMocks.invitationActor.mockRejectedValue(unavailable);
  const notFound = { status: MemberReply.NotFound };
  routeMocks.invitationStatus.mockResolvedValue(notFound);
  const request = {
    method: 'GET' as const,
    url: `/api/invitations/${firstInvitation.memberId}/changes/${firstInvitation.commandId}`,
    headers: requestHeaders(),
  };
  const response = await fixture.server.inject(request);
  const statusCode = expect(response.statusCode);
  statusCode.toBe(404);
  const statusRead = expect(routeMocks.invitationStatus);
  statusRead.toHaveBeenCalledTimes(1);
  const actorRead = expect(routeMocks.invitationActor);
  actorRead.not.toHaveBeenCalled();
  const savedCommand = expect(routeMocks.invitationCommand);
  savedCommand.not.toHaveBeenCalled();
}

async function rejectsAnInvalidBodyWithoutWaitingOnFirstOwner()
{
  const fixture = await routeFixture();
  const unavailable = new Error('First-owner access is pending');
  routeMocks.invitationActor.mockRejectedValue(unavailable);
  const payload = { ...firstInvitation, role: MemberRole.Owner };
  const request = {
    method: 'POST' as const, url: '/api/invitations', headers: requestHeaders(), payload,
  };
  const response = await fixture.server.inject(request);
  const statusCode = expect(response.statusCode);
  statusCode.toBe(400);
  const refusal = expect(response.json());
  refusal.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.InvalidRequest });
  const actorRead = expect(routeMocks.invitationActor);
  actorRead.not.toHaveBeenCalled();
  const savedCommand = expect(routeMocks.invitationCommand);
  savedCommand.not.toHaveBeenCalled();
}

async function closeFixture()
{
  vi.useRealTimers();
  await app?.close();
  app = undefined;
  vi.resetAllMocks();
  await nats?.close();
  nats = undefined;
}
afterEach(closeFixture);
it.each(timeoutCases)('does not start $name after the timeout reply was sent',
  keepsTheTimeoutReplyWhenAccessFinishesLate);
it('reads invitation status without waiting even with a valid parsed body',
  readsStatusWithoutWaitingOnAValidBody);
it('rejects an invalid invitation body while first-owner access is pending',
  rejectsAnInvalidBodyWithoutWaitingOnFirstOwner);
