import { connectionCustody } from '@opencrane/secrets/connection-custody';
import Fastify from 'fastify';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { z } from 'zod';

const secretSchema = z.object({ metadata: z.object({ name: z.string() }).passthrough() })
  .passthrough();

export async function oauthTestCustody() {
  const app = Fastify();
  const secrets = new Map<string, unknown>();
  app.get('/api/v1/namespaces/custody/secrets/:name', read);
  app.post('/api/v1/namespaces/custody/secrets', create);
  async function read(request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply) {
    const parameters = z.object({ name: z.string() }).parse(request.params);
    const secret = secrets.get(parameters.name);
    return reply.code(secret ? 200 : 404).send(secret ?? {});
  }
  async function create(request: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply) {
    const body = secretSchema.parse(request.body);
    if (secrets.has(body.metadata.name)) return reply.code(409).send({});
    const metadata = { ...body.metadata, uid: body.metadata.name, resourceVersion: '1' };
    const secret = { ...body, metadata };
    secrets.set(metadata.name, secret);
    return reply.code(201).send(secret);
  }
  const origin = await app.listen({ host: '127.0.0.1', port: 0 });
  const directory = await mkdtemp(`${tmpdir()}/oauth-custody-`);
  const keyring = { currentKeyId: 'test', keys: { test: Buffer.alloc(32, 7) } };
  const custody = connectionCustody(origin, 'custody', keyring, directory);
  async function close() {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
  return { custody, close };
}
