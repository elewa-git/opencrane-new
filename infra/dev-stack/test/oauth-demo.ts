import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { writeFile } from 'node:fs/promises';
import { localOAuthProvider } from '../../../apps/server/test/support/oauth-provider.ts';

export interface LocalOAuthDemo {
  redirectUri: string;
  directory: string;
  accessToken: string;
}

export async function addLocalOAuthProvider(demo: FastifyInstance, settings: LocalOAuthDemo) {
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
