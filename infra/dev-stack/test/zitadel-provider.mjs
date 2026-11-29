// Replace the sign-in provider in CLI tests so requests cannot reach the network.
import assert from 'node:assert/strict';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import files from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';

const originalReadFile = files.readFile;
const defaultKey = fileURLToPath(new URL('../../../.keys/.zitadel-key', import.meta.url));
// Never read a developer's real default key. Tests supply private temporary files.
files.readFile = async function readFixtureFile(path, ...options) {
  if (path === defaultKey) {
    if (process.env.MOCK_ZITADEL_DEFAULT_KEY_PRESENT === '1') {
      return 'fake-default-credential';
    }
    const error = new Error('Fixture has no default key');
    error.code = 'ENOENT';
    throw error;
  }
  return originalReadFile(path, ...options);
};
syncBuiltinESMExports();

const file = process.env.MOCK_ZITADEL_FILE;
const orgId = '393311211338337681';
const projectId = '393311211539664273';
const appBase = `/management/v1/projects/${projectId}/apps`;

function parseRequest(url, options) {
  assert.equal(options.headers['x-zitadel-orgid'], orgId);
  const path = new URL(url).pathname;
  const body = options.body ? JSON.parse(options.body) : undefined;
  return { path, body };
}

function failRequest(failure) {
  if (failure.bodyError) {
    function interruptBody(controller) {
      controller.error(new Error(failure.bodyError));
    }
    const streamOptions = { start: interruptBody };
    const body = new ReadableStream(streamOptions);
    const responseOptions = { status: failure.status };
    return new Response(body, responseOptions);
  }
  if (failure.networkError) {
    throw new Error(failure.networkError);
  }
  const responseOptions = { status: failure.status };
  if (failure.rawBody) {
    return new Response(failure.rawBody, responseOptions);
  }
  return Response.json(failure.body, responseOptions);
}

function failureResponse(state, path) {
  if (!state.failure || (state.failure.path && state.failure.path !== path)) {
    return undefined;
  }
  return failRequest(state.failure);
}

async function fetchFromFixture(url, options) {
  await appendFile(`${file}.requests`, 'request\n');
  const savedState = await readFile(file, 'utf8');
  const state = JSON.parse(savedState);
  const { path, body } = parseRequest(url, options);
  const failure = failureResponse(state, path);
  if (failure) {
    return failure;
  }
  if (state.responses?.[path]) {
    return Response.json(state.responses[path]);
  }
  const result = applyFixtureRequest(state, path, body, options.method);
  await writeFile(file, JSON.stringify(state));
  return Response.json(result);
}

function applyFixtureRequest(state, path, body, method) {
  if (path === '/management/v1/orgs/me') {
    return { org: state.org ?? { id: orgId, name: 'OpenCrane 2 Dev' } };
  }
  if (path === `/management/v1/projects/${projectId}`) {
    return { project: { id: projectId, name: 'OpenCrane 2 Dev',
      details: { resourceOwner: orgId } } };
  }
  const application = applyApplicationRequest(state, path, body, method);
  if (application) {
    return application;
  }
  const user = applyUserRequest(state, path, body, method);
  if (user) {
    return user;
  }
  throw new Error(`Unexpected provider operation: ${method} ${path}`);
}

function applyApplicationRequest(state, path, body, method) {
  const segments = path.split('/');
  if (path === `${appBase}/_search`) {
    const name = body.queries[0].nameQuery.name;
    function hasName(app) {
      return app.name === name;
    }
    const apps = Object.values(state.apps);
    const matches = apps.filter(hasName);
    return { result: matches };
  }
  if (path === `${appBase}/oidc`) {
    const appId = 'ci-app';
    state.apps[appId] = { id: appId, name: body.name, details: { resourceOwner: orgId },
      oidcConfig: { ...body, clientId: 'ci-client' } };
    return { appId, clientId: 'ci-client', clientSecret: 'fake-ci-secret' };
  }
  if (path.startsWith(`${appBase}/`) && method === 'GET') {
    return { app: state.apps[segments.at(-1)] };
  }
  if (path.endsWith('/oidc_config') && method === 'PUT') {
    assert.equal(state.updates ?? 0, 0, 'An unchanged owner app must not be updated again');
    const app = state.apps[segments.at(-2)];
    const hasProviderFields = 'clientId' in body || 'isCompliance' in body ||
      'complianceProblems' in body || 'allowedOrigins' in body;
    assert.ok(!hasProviderFields);
    app.oidcConfig = { ...app.oidcConfig, ...body };
    state.updates = (state.updates ?? 0) + 1;
    return {};
  }
  return undefined;
}

function applyUserRequest(state, path, body, method) {
  const segments = path.split('/');
  if (path === '/management/v1/users/_search') {
    const userName = body.queries[0].userNameQuery.userName;
    function hasUserName(user) {
      return user.userName === userName;
    }
    const users = Object.values(state.users);
    const matches = users.filter(hasUserName);
    return { result: matches };
  }
  if (path === '/management/v1/orgs/me/members/_search') {
    const userId = body.queries[0].userIdQuery.userId;
    return { result: state.members?.[userId] ?? [] };
  }
  if (path.startsWith('/management/v1/orgs/me/members/') && method === 'DELETE') {
    delete state.members[segments.at(-1)];
    return {};
  }
  const keys = applyKeyRequest(state, path, method);
  if (keys) {
    return keys;
  }
  if (path.startsWith('/management/v1/users/') && method === 'DELETE') {
    delete state.users[segments.at(-1)];
    return {};
  }
  if (path === '/management/v1/users/human/_import') {
    const userId = body.userName;
    assert.match(userId, /^opencrane2-dev-ci-[12]-(owner|member|without-assistant|wrong-account)$/u);
    assert.ok(!state.users[userId], 'Existing users must be reused');
    state.users[userId] = { id: userId, userName: body.userName,
      preferredLoginName: body.userName, details: { resourceOwner: orgId }, password: body.password };
    return { userId };
  }
  if (path.startsWith('/management/v1/users/') && method === 'GET') {
    return { user: state.users[segments.at(-1)] };
  }
  return undefined;
}

function applyKeyRequest(state, path, method) {
  const segments = path.split('/');
  if (path.endsWith('/keys/_search')) {
    const userId = segments.at(-3);
    const keys = state.keys?.[userId] ?? [];
    const totalResult = state.keyCount ?? keys.length;
    const details = totalResult === 0 ? {} : { totalResult };
    return { result: keys, details };
  }
  if (path.includes('/keys/') && method === 'DELETE') {
    const userId = segments.at(-3);
    const keyId = segments.at(-1);
    function keepOtherKey(key) {
      return key.id !== keyId;
    }
    state.keys[userId] = state.keys[userId].filter(keepOtherKey);
    return {};
  }
  return undefined;
}

globalThis.fetch = fetchFromFixture;
