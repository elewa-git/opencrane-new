import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { LookupFunction } from 'node:net';
import { afterEach, beforeEach, describe, it } from 'vitest';

import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import { remoteFixture } from '@opencrane/models/testing/remote-mcp';

import { oauthProviderReplySchema, oauthProviderTransport } from '../src/oauth/oauth-exchange.ts';

// Independent examples from the wire keep this fixture separate from the provider implementation.
const Mode = {
  Valid: 'valid',
  Redirect: 'redirect',
  Unfinished: 'unfinished',
  Truncated: 'truncated',
  Malformed: 'malformed',
  Large: 'large',
  Boundary: 'boundary',
  Invalid: 'invalid',
} as const;
const Change = {
  Certificate: 'TLS',
  Address: 'private address',
  Revocation: 'empty success',
} as const;
const Binding = {
  Verifier: 'verifier',
  Client: 'clientId',
  Redirect: 'redirectUri',
} as const;
const post = 'POST';
const tokenPath = '/token';
const revokePath = '/revoke';
const authorisationGrant = 'authorization_code';
const tokenHint = 'refresh_token';
const tokenToRevoke = 'fixture-revoke-canary';
const encodedForm = 'application/x-www-form-urlencoded';
const maximumReplyBytes = 8192;
const absentVerifier = '';
const failure = { message: 'OAuth exchange unavailable' };
const configuration = {
  tokenEndpoint: 'https://mcp.example.test/token',
  clientId: 'fixture-client',
  redirectUri: 'https://app.example.test/callback',
};
const material = { code: 'fixture-code-canary', verifier: 'v'.repeat(43) };
const hash = createHash('sha256');
hash.update(material.verifier);
const challenge = hash.digest('base64url');
const responseText = ' { "access_token": "fixture-access-canary", "token_type": "Bearer",' +
  ' "refresh_token": "fixture-refresh-canary", "expires_in": 300,' +
  ' "id_token": "unsigned-identity-is-not-trusted", "extension": { "code": 42 } }\n';
let fixture: Awaited<ReturnType<typeof remoteFixture>>;
let requests: URLSearchParams[];
let accepted: number;
let mode: typeof Mode[keyof typeof Mode];
let response: ServerResponse | undefined;
let received: Promise<void>;
let notifyReceived: () => void;

function provider(request: IncomingMessage, reply: ServerResponse)
{
  const chunks: Buffer[] = [];
  function collect(chunk: Buffer)
  {
    chunks.push(chunk);
  }
  function finish()
  {
    response = reply;
    const body = Buffer.concat(chunks);
    const parameters = new URLSearchParams(body.toString());
    requests.push(parameters);
    notifyReceived();
    const verifierHash = createHash('sha256');
    verifierHash.update(parameters.get('code_verifier') ?? absentVerifier);
    const valid = request.method === post && request.url === tokenPath &&
      request.headers['content-type'] === encodedForm &&
      parameters.size === 5 && parameters.get('grant_type') === authorisationGrant &&
      parameters.get('code') === material.code &&
      parameters.get('client_id') === configuration.clientId &&
      parameters.get('redirect_uri') === configuration.redirectUri &&
      verifierHash.digest('base64url') === challenge;
    const revocation = request.method === post && request.url === revokePath &&
      parameters.size === 3 && parameters.get('token') === tokenToRevoke &&
      parameters.get('client_id') === configuration.clientId &&
      parameters.get('token_type_hint') === tokenHint;
    if ((!valid && !revocation) || accepted > 0) {
      reply.writeHead(400, { 'content-type': 'application/json' });
      reply.end(JSON.stringify({ error: 'invalid_grant', private: material.code }));
      return;
    }
    accepted++;
    if (mode === Mode.Redirect) {
      reply.writeHead(307, { location: 'https://private.example.test/steal' });
      reply.end();
      return;
    }
    if (revocation && mode === Mode.Valid) {
      reply.writeHead(200);
      reply.end();
      return;
    }
    reply.writeHead(200, { 'content-type': 'application/json' });
    if (mode === Mode.Unfinished || mode === Mode.Truncated) {
      reply.write('{');
      if (mode === Mode.Truncated) {
        reply.destroy();
      }
      return;
    }
    if (mode === Mode.Malformed) {
      reply.end('not JSON: fixture-access-canary');
    } else if (mode === Mode.Large) {
      reply.end(responseText.padEnd(maximumReplyBytes + 1, ' '));
    } else if (mode === Mode.Boundary) {
      reply.end(responseText.padEnd(maximumReplyBytes, ' '));
    } else if (mode === Mode.Invalid) {
      reply.end('{"access_token":"fixture-access-canary","token_type":"MAC"}');
    } else {
      reply.end(responseText);
    }
  }
  request.on('data', collect);
  request.once('end', finish);
}

// Bind only this synthetic provider to loopback. Production still checks every public address.
function operatorNetwork(): RemoteNetwork
{
  function send(...args: Parameters<NonNullable<RemoteNetwork['request']>>)
  {
    const [url, options, callback] = args;
    assert.equal(url.href, configuration.tokenEndpoint);
    assert.equal(options.servername, 'mcp.example.test');
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.agent, false);
    const originalLookup = options.lookup!;
    const boundLookup: LookupFunction = function boundLookup(host, settings, done)
    {
      const checked: Parameters<LookupFunction>[2] = function checked(error, address, family)
      {
        assert.equal(address, '93.184.216.34');
        done(error, address, family);
      };
      originalLookup(host, settings, checked);
    };
    const boundOptions = { ...options, lookup: boundLookup };
    return fixture.network.request!(url, boundOptions, callback);
  }
  return { ...fixture.network, request: send };
}

async function providerFailure(result: Promise<Buffer>)
{
  try
  {
    await result;
  }
  catch (error)
  {
    assert.ok(error instanceof Error);
    return error;
  }
  assert.fail('Expected an OAuth provider refusal');
}

async function waitForClose()
{
  await once(response!, 'close');
}

beforeEach(async function startProvider()
{
  requests = [];
  accepted = 0;
  mode = Mode.Valid;
  response = undefined;
  function ready(resolve: () => void)
  {
    notifyReceived = resolve;
  }
  received = new Promise<void>(ready);
  fixture = await remoteFixture(false, provider);
});

afterEach(async function stopProvider()
{
  await fixture.close();
});

describe('private OAuth provider transport', function transportTests()
{
  it('sends one fixed form and retains the exact private reply bytes', async function exchange()
  {
    const configured = { ...configuration };
    const transport = oauthProviderTransport(configured, operatorNetwork());
    configured.tokenEndpoint = 'https://attacker.example.test/token';
    configured.clientId = 'changed';
    const reply = await transport(material, new AbortController().signal);
    assert.deepEqual(reply, Buffer.from(responseText));
    const privateText = reply.toString('utf8');
    const account = oauthProviderReplySchema.parse(JSON.parse(privateText));
    assert.equal('extension' in account, false);
    assert.equal(accepted, 1);
    assert.equal(requests.length, 1);
    assert.deepEqual(fixture.pinned, ['93.184.216.34']);
    assert.equal(fixture.dnsCalls(), 1);
  });

  it('accepts valid JSON at the exact byte limit', async function boundary()
  {
    mode = Mode.Boundary;
    const transport = oauthProviderTransport(configuration, operatorNetwork());
    const reply = await transport(material, new AbortController().signal);
    assert.deepEqual(reply, Buffer.from(responseText.padEnd(maximumReplyBytes, ' ')));
  });

  const bindingCase = it.each(Object.values(Binding));
  bindingCase(
    'lets the provider refuse a wrong %s without exposing its body',
    async function wrongBinding(field)
    {
      const configured = { ...configuration };
      const supplied = { ...material };
      if (field === Binding.Verifier) {
        supplied.verifier = 'x'.repeat(43);
      } else if (field === Binding.Client) {
        configured.clientId = 'wrong';
      } else {
        configured.redirectUri = 'https://app.example.test/wrong';
      }
      const transport = oauthProviderTransport(configured, operatorNetwork());
      await assert.rejects(transport(supplied, new AbortController().signal), failure);
      assert.equal(accepted, 0);
      assert.equal(requests.length, 1);
    });

  const failedModes = [
    Mode.Redirect, Mode.Malformed, Mode.Large, Mode.Invalid, Mode.Truncated,
  ];
  const refusalCase = it.each(failedModes);
  refusalCase(
    'refuses %s responses without retrying', async function refusedReply(value)
    {
      mode = value;
      const transport = oauthProviderTransport(configuration, operatorNetwork());
      const result = transport(material, new AbortController().signal);
      const error = await providerFailure(result);
      assert.deepEqual(error, new Error(failure.message));
      assert.equal('cause' in error, false);
      assert.doesNotMatch(JSON.stringify(error), /canary/u);
      assert.equal(requests.length, 1);
      assert.equal(fixture.dnsCalls(), 1);
    });

  it('closes an unfinished response on cancellation', async function cancelReply()
  {
    mode = Mode.Unfinished;
    const controller = new AbortController();
    const transport = oauthProviderTransport(configuration, operatorNetwork());
    const pending = transport(material, controller.signal);
    const refused = assert.rejects(pending, failure);
    await received;
    const closed = waitForClose();
    controller.abort(new Error('fixture-secret-cancellation-canary'));
    await refused;
    await closed;
    assert.equal(requests.length, 1);
  });

  it('closes an unfinished response at its fixed deadline', async function timeoutReply()
  {
    mode = Mode.Unfinished;
    const transport = oauthProviderTransport(configuration, operatorNetwork());
    const pending = transport(material, new AbortController().signal);
    const refused = assert.rejects(pending, failure);
    await received;
    const closed = waitForClose();
    await refused;
    await closed;
    assert.equal(requests.length, 1);
  });

  it('sends nothing when already cancelled', async function cancelled()
  {
    const transport = oauthProviderTransport(configuration, operatorNetwork());
    const signal = AbortSignal.abort(new Error(material.code));
    await assert.rejects(transport(material, signal), failure);
    assert.equal(requests.length, 0);
  });

  it('pins the checked address when the DNS answer changes', async function rebinding()
  {
    fixture.rebind();
    const transport = oauthProviderTransport(configuration, operatorNetwork());
    await transport(material, new AbortController().signal);
    assert.deepEqual(fixture.pinned, ['93.184.216.34']);
    await assert.rejects(transport(material, new AbortController().signal), failure);
    assert.equal(requests.length, 1);
  });

  const addressesCase = it.each([['127.0.0.1'], ['93.184.216.34', '10.0.0.1'], []]);
  addressesCase(
    'refuses unsafe or absent DNS answers %j', async function unsafe(...addresses)
    {
      fixture.setAnswers(addresses);
      const transport = oauthProviderTransport(configuration, operatorNetwork());
      await assert.rejects(transport(material, new AbortController().signal), failure);
      assert.equal(fixture.connections(), 0);
    });

  const endpointCase = it.each([
    'http://mcp.example.test/token', 'https://user:password@mcp.example.test/token',
    'https://mcp.example.test/token?extra=1', 'https://127.0.0.1/token',
  ]);
  endpointCase('refuses configured endpoint %s', function badEndpoint(tokenEndpoint)
  {
    const configured = { ...configuration, tokenEndpoint };
    function construct()
    {
      oauthProviderTransport(configured, operatorNetwork());
    }
    assert.throws(construct, failure);
    assert.equal(fixture.connections(), 0);
  });

  const materialCase = it.each([
    { ...material, code: 'x'.repeat(4097) }, { ...material, verifier: 'short' },
    { ...material, tokenEndpoint: 'https://attacker.example.test/token' },
  ]);
  materialCase('refuses invalid material before connecting', async function badMaterial(supplied)
  {
    const transport = oauthProviderTransport(configuration, operatorNetwork());
    await assert.rejects(transport(supplied, new AbortController().signal), failure);
    assert.equal(fixture.connections(), 0);
  });

  it('keeps certificate verification enabled', async function wrongCertificate()
  {
    fixture.untrust();
    const transport = oauthProviderTransport(configuration, operatorNetwork());
    await assert.rejects(transport(material, new AbortController().signal), failure);
    assert.equal(requests.length, 0);
  });
});

async function checksRevocationTransport(change: string)
{
  const settings = { revocationEndpoint: 'https://mcp.example.test/revoke',
    clientId: configuration.clientId };
  const material = { revokeToken: tokenToRevoke, tokenTypeHint: tokenHint } as const;
  if (change === Change.Certificate) {
    fixture.untrust();
  } else if (change === Change.Address) {
    fixture.setAnswers(['93.184.216.34', '127.0.0.1']);
  } else if (change === Mode.Redirect || change === Mode.Large || change === Mode.Truncated ||
      change === Mode.Unfinished) {
    mode = change;
  }
  const transport = oauthProviderTransport(settings, fixture.network);
  const result = transport(material, new AbortController().signal);
  if (change === Change.Revocation) {
    assert.deepEqual(await result, Buffer.alloc(0));
    const expected = {
      client_id: configuration.clientId,
      token: tokenToRevoke,
      token_type_hint: tokenHint,
    };
    assert.deepEqual(Object.fromEntries(requests[0]!), expected);
  } else {
    await assert.rejects(result, new Error(failure.message));
  }
  const prevented = change === Change.Certificate || change === Change.Address;
  assert.equal(requests.length, prevented ? 0 : 1);
}
const revocationCase = it.each([
  Change.Revocation, Change.Certificate, Change.Address, Mode.Redirect,
  Mode.Large, Mode.Truncated, Mode.Unfinished,
]);
revocationCase(
  'bounds the private provider revocation transport with %s', checksRevocationTransport);
