import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { DemoCredentials } from '../../../tests/fixtures/demo-mcp/src/credential-tools.ts';
import { credentialPatterns, containsCredentialText }
  from '@opencrane/secrets/credential-patterns';
import { writeFile } from 'node:fs/promises';
import { localOAuthProvider, localOAuthSubject } from '../../../apps/server/test/support/connections/oauth-provider.ts';

export interface LocalOAuthDemo {
  redirectUri: string;
  directory: string;
  accessToken: string;
}

export function localOAuthCredentials(): DemoCredentials {
  const allowed = { account: localOAuthSubject, key: randomUUID(), permitted: true };
  const denied = { account: 'denied-account', key: randomUUID(), permitted: false };
  return { accounts: [allowed, denied] };
}

export async function addLocalOAuthProvider(demo: FastifyInstance, settings: LocalOAuthDemo) {
  const patterns = credentialPatterns(settings.accessToken);
  // Refuse fixture keys that the product would find copied into its public account label.
  if (containsCredentialText(localOAuthSubject, patterns)) {
    throw new Error('Local OAuth test credential overlaps the public account label');
  }
  const provider = await localOAuthProvider(settings.redirectUri, settings.accessToken);
  const origin = await provider.app.listen({ host: '127.0.0.1', port: 0 });
  const publicSettings = { origin, issuer: provider.issuer, clientId: provider.clientId,
    publicKey: provider.publicKey };
  await writeFile(`${settings.directory}/oauth-provider.json`, JSON.stringify(publicSettings),
    { mode: 0o600 });
  demo.post('/token', token);
  demo.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, parseForm);
  function parseForm(_request: unknown, body: string | Buffer,
    done: (error: Error | null, result?: unknown) => void) { done(null, body.toString()); }
  async function token(request: FastifyRequest, reply: FastifyReply) {
    const response = await provider.app.inject({ method: 'POST', url: '/token',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: String(request.body) });
    return reply.code(response.statusCode).type('application/json').send(response.body);
  }
  async function close() { await provider.app.close(); }
  return close;
}
