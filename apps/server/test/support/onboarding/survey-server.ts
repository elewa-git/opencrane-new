/** @file Run survey and welcome commands against one member’s temporary Server and services. */

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { LightMyRequestResponse } from 'fastify';

import { encodeSession } from '@opencrane/auth/session';
import type { AuthConfig } from '@opencrane/auth/config';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { conversationKeys } from '@opencrane/projections-conversations-key-custody';
import { pgDb } from '@opencrane/projections-database/postgres';
import { personalSettings } from '@opencrane/projections-people-settings';
import { conversations } from '@opencrane/projections-conversations-feed';
import { computers } from '@opencrane/projections-computers';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import {
  welcomeCompletionHandler,
} from '@opencrane/agents-personal-onboarding-completion/welcome-completion';
import { history } from '@opencrane/event-store/event-history';
import type { WelcomeArchiveCommand } from '@opencrane/protocol-agents-welcome/types';

import { buildServer } from '../../../src/server.ts';
import { loginWithReturnPath } from './onboarding-login.ts';
import { answers, session } from '../../survey/answers.ts';
import type { RevisionReceipt, SurveyRequest, WelcomeRequest } from '../../survey/receipts.types.ts';
import { surveyProgress, welcomeStartReceipt, entryReply } from '../../survey/replies.ts';
import { AccessRole, WorkStatus, HttpMethod } from '../../conversations/examples.ts';
import {
  WelcomeVariant, welcomeScript, SurveyAction, DraftMode, Question, ListSection, personalStream,
    memberStream, noSearch,
} from '../../survey/examples.ts';

/** Use a fresh event store for each survey and its competing writes. */
export let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;

/** Read projections from the test database for this case. */
export let dbs: Awaited<ReturnType<typeof databases>>;

/** Issue requests to the current Server instance, including after a restart. */
export let app: ReturnType<typeof buildServer>;

/** Apply or rebuild the local projection from recorded events. */
export let runner: ProjectionRunner;

/** Locate the temporary key directory so tests can simulate loss of custody. */
export let directory: string;

/** Observe reads and writes of the member’s private text. */
export let keys: ReturnType<typeof conversationKeys>;

/** Check the test member against this organisation’s permissions. */
export let binding: Awaited<ReturnType<typeof createStore>>;

/** Restart with the same history and optional sign-in settings or silo. */
export let restartServer: (auth?: AuthConfig, silo?: string) => Promise<void>;

/** Sign sessions with the test organisation’s settings. */
export const config = testAuthConfig({ expectedOrgId: session.orgId });

/** Supply the signed member session and expected origin. */
export const headers = { origin: 'https://app.example.test',
  cookie: `${config.cookieName}=${encodeSession(config, session)}` };

/** Count calls to the identity reader before and after a rejected request. */
export let identityLookups = 0;

/** Count identity lookups so a refused request cannot read another member’s history. */
function memberId(_silo: string, _issuer: string, sub: string)
{
  identityLookups += 1;
  return Promise.resolve(sub);
}

/** Create an isolated organisation, active membership and encrypted settings for each case. */
export async function start()
{
  headers.cookie = `${config.cookieName}=${encodeSession(config, session)}`;
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  directory = await mkdtemp(`${tmpdir()}/survey-http-`);
  keys = conversationKeys(`${directory}/personal`);
  keys.provision('test', 'personal:alice');
  binding = await createStore(fga.apiUrl, 'test');
  const joined = { ...event('joined', memberStream), data: {
    memberId: 'alice', role: AccessRole.Member, displayName: 'Alice', email: 'alice@example.test',
    personalAssistant: 'provision',
  } };
  assert.equal((await nats.store.append({ event: joined, expectedSequence: 0 })).status,
    WorkStatus.Appended);
  const db = pgDb(dbs.queue);
  const membership = memberAuthorisation(binding);
  await membership.handler.handle(joined, db);
  const chat = { silo: 'test', store: nats.store, db,
    binding, feed: { memberId } };
  const onboarding = { ...chat, keys };
  app = buildServer(config, { chat, onboarding });
  /** Keep the event store and projections when changing sign-in settings. */
  restartServer = async function restartOnboardingServer(auth = config, silo = onboarding.silo)
  {
    await app.close();
    app = buildServer(auth, { chat, onboarding: { ...onboarding, silo } });
  };
  const logger = createLogger('survey-http', { level: 'silent' });
  runner = new ProjectionRunner(db, nats.reader, logger);
  await runner.initialise(personalSettings);
}

/** Close the services and remove the temporary keys after a case. */
export async function close()
{
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
  if (directory)
    await rm(directory, { recursive: true, force: true });
}

/** Send an example command, including deliberately malformed requests. */
export function post(payload: SurveyRequest | Record<string, never>, requestHeaders = headers)
{
  return app.inject({ method: HttpMethod.Write, url: '/api/onboarding/survey',
    headers: requestHeaders, payload });
}

/** Save the example answers against the last confirmed position. */
export function save(step: number, expectedPosition: number, commandId = `step-${step}`, generation = 1)
{
  const answer = answers[step - 1];
  assert.ok(answer);
  return post({ operation: SurveyAction.SaveAnswer, commandId, generation, expectedPosition,
    answers: answer });
}

/** Check that Server returns private progress without allowing a cached response. */
export async function progress()
{
  const response = await app.inject({ url: '/api/onboarding', headers });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  return surveyProgress(response);
}

/** Finish the remaining steps and return the position needed for a revision. */
export async function completeSurvey(startStep = 1)
{
  for (let step = startStep; step <= 4; step++) {
    const current = await progress();
    assert.equal((await save(step, current.survey.position)).statusCode, 200);
  }
  return (await progress()).survey.position;
}

/** Generate a persona or replace the text at an exact position. */
export function revise(commandId: string, expectedPosition: number,
  replacement?: string, generation = 1)
{
  const payload = { operation: SurveyAction.Revise, commandId, generation, expectedPosition,
    mode: replacement === undefined ? DraftMode.Generate : DraftMode.Replace, replacement };
  return app.inject({ method: HttpMethod.Write, url: '/api/onboarding/persona', headers, payload });
}

/** Approve the selected revision using its saved identifier. */
export function approve(commandId: string, expectedPosition: number, revision: RevisionReceipt,
  generation = 1, requestHeaders = headers)
{
  const payload = { operation: SurveyAction.Approve, commandId, generation, expectedPosition,
    revision: revision.revision, revisionId: revision.revisionId };
  return app.inject({ method: HttpMethod.Write, url: '/api/onboarding/persona',
    headers: requestHeaders, payload });
}

/** Send an example welcome command and leave validation to the route. */
export function welcome(payload: WelcomeRequest)
{
  return app.inject({ method: HttpMethod.Write, url: '/api/onboarding/welcome', headers, payload });
}

/** Finish a welcome and update the projections needed to list and archive it. */
export async function completedWelcomeForArchive(startStep = 1)
{
  const position = await completeSurvey(startStep);
  const started = welcomeStartReceipt(await welcome({ operation: SurveyAction.Start,
    commandId: 'archive-start',
    generation: 1, expectedPosition: position, scriptVersion: welcomeScript,
    variant: WelcomeVariant.MemberOnly }));
  await welcome({ operation: SurveyAction.Answer, commandId: 'archive-answer', generation: 1,
    expectedPosition: started.position, welcomeId: started.welcomeId,
    scriptVersion: welcomeScript, stepId: Question.Continue, stepNumber: 1,
    answer: 'Continue to workspace' });
  const rows = await history(nats.store, personalStream, 'test');
  const completion = welcomeCompletionHandler(nats.store);
  const answer = rows.at(-1);
  assert.ok(answer);
  await completion.handle(answer.event, pgDb(dbs.queue));
  await runner.run(personalSettings);
  await runner.initialise(computers);
  await runner.run(computers);
  await runner.initialise(conversations);
  await runner.run(conversations);
  return started.welcomeId;
}

/** Send an archive choice to the signed-in member’s welcome. */
export function archiveWelcome(payload: WelcomeArchiveCommand)
{
  return app.inject({ method: HttpMethod.Write, url: '/api/onboarding/welcome/archive',
    headers, payload });
}

/** Read an active or archived conversation list and apply an optional search. */
export function listed(section: string = ListSection.Recent, q = noSearch)
{
  return app.inject({ url: `/api/conversations?section=${section}&q=${q}`, headers });
}

/** Return the final saved answer before a worker has confirmed it. */
export async function pendingNoAssistant()
{
  const position = await completeSurvey();
  const started = welcomeStartReceipt(await welcome({ operation: SurveyAction.Start,
    commandId: 'pending-start',
    generation: 1, expectedPosition: position, scriptVersion: welcomeScript,
    variant: WelcomeVariant.MemberOnly }));
  await welcome({ operation: SurveyAction.Answer, commandId: 'pending-answer', generation: 1,
    expectedPosition: started.position, welcomeId: started.welcomeId,
    scriptVersion: welcomeScript, stepId: Question.Continue, stepNumber: 1,
    answer: 'Continue to workspace' });
  const rows = await history(nats.store, personalStream, 'test');
  const answer = rows.at(-1);
  assert.ok(answer);
  return answer;
}

/** Check the next page Server chose for this member. */
export async function readsEntry(next: string)
{
  const response = await app.inject({ url: '/api/onboarding/entry', headers });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(entryReply(response), { next });
}

/** Preserve the full return path once the member may enter the workspace. */
export async function checksWorkspaceReturnPaths(auth: AuthConfig, paths: string[], destination?: string)
{
  for (const path of paths) {
    assert.equal(await loginWithReturnPath(app, auth, path), destination ?? path, path);
  }
}

/** Sign a separate session to test membership and organisation boundaries. */
export function memberHeaders(sub: string, orgId: string = session.orgId)
{
  const cookie = encodeSession(config, { ...session, sub, orgId });
  return { ...headers, cookie: `${config.cookieName}=${cookie}` };
}

/** Read each result independently of the order in which devices finished. */
export function statusCode(response: LightMyRequestResponse)
{
  return response.statusCode;
}

/** Make both devices reach the conditional write before allowing either to finish. */
export function holdBothWrites()
{
  const append = nats.store.append.bind(nats.store);
  const bothReady = Promise.withResolvers<void>();
  let count = 0;
  /** Wait for the other device to reach the same conditional write. */
  nats.store.append = async function waitForBoth(command)
  {
    count += 1;
    if (count === 2)
      bothReady.resolve();
    await bothReady.promise;
    return append(command);
  };
  return append;
}
