/** @file Prove only the matching Server and Gateway certificates complete an personal key check. */
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdtemp, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { connect, createServer, type TLSSocket } from 'node:tls';

import { ensureKeyCheckCredentials } from './key-check-certificates.ts';

type Credentials = Awaited<ReturnType<typeof ensureKeyCheckCredentials>>;
const directoryName = 'gateway-key-check';

/** Make the peers exchange a real authenticated reply using the provisioned files. */
async function handshake(keys: Credentials, peer: Credentials['server'])
{
  function welcome(socket: TLSSocket)
  {
    assert.equal(socket.authorized, true);
    assert.equal(socket.getPeerCertificate().subject.CN, 'opencrane-server');
    socket.end('verified');
  }

  const options = { ...keys.gateway, requestCert: true, rejectUnauthorized: true };
  const listener = createServer(options, welcome);
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  assert(address && typeof address !== 'string');
  const clientOptions = { ...peer, ca: keys.gateway.ca, host: '127.0.0.1', port: address.port };
  const client = connect(clientOptions);
  try
  {
    const reply = Promise.withResolvers<string>();
    function received(bytes: Buffer)
    {
      reply.resolve(bytes.toString());
    }
    function closed()
    {
      reply.reject(new Error('No authenticated reply'));
    }
    client.once('data', received);
    client.once('error', reply.reject);
    client.once('close', closed);
    assert.equal(await reply.promise, 'verified');
  }
  finally
  {
    client.destroy();
    const stopped = Promise.withResolvers<void>();
    listener.once('close', stopped.resolve);
    listener.close();
    await stopped.promise;
  }
}

async function checksRoleCredentials()
{
  const root = await mkdtemp(join(tmpdir(), 'key-check-roles-'));
  try
  {
    const keys = await ensureKeyCheckCredentials(root);
    const retry = await ensureKeyCheckCredentials(root);
    assert.deepEqual(retry, keys);
    const client = new X509Certificate(keys.server.cert);
    const gateway = new X509Certificate(keys.gateway.cert);
    assert.equal(client.subject, 'CN=opencrane-server');
    assert.equal(gateway.subject, 'CN=opencrane-agent-gateway');
    assert.deepEqual(client.keyUsage, ['1.3.6.1.5.5.7.3.2']);
    assert.deepEqual(gateway.keyUsage, ['1.3.6.1.5.5.7.3.1']);
    assert.equal(gateway.checkIP('127.0.0.1'), '127.0.0.1');
    assert.equal(gateway.checkHost('agent-gateway'), 'agent-gateway');
    assert.equal(gateway.checkHost('unrelated'), undefined);
    const path = join(root, directoryName);
    const files = await readdir(path);
    files.sort();
    const expected = ['ca.crt', 'gateway.crt', 'gateway.key', 'server.crt', 'server.key'];
    assert.deepEqual(files, expected);
    for (const file of files)
    {
      const details = await stat(join(path, file));
      assert.equal(details.mode & 0o777, 0o600);
    }
    await handshake(keys, keys.server);
    await assert.rejects(handshake(keys, keys.gateway));
    const other = await ensureKeyCheckCredentials(path);
    await assert.rejects(handshake(keys, other.server));
  }
  finally
  {
    await rm(root, { recursive: true, force: true });
  }
}

test('keeps a role-specific client and server across independent restarts', checksRoleCredentials);

async function rejectsInvalidFiles()
{
  const root = await mkdtemp(join(tmpdir(), 'key-check-invalid-'));
  const path = join(root, directoryName);
  try
  {
    await ensureKeyCheckCredentials(root);
    const server = join(path, 'server.key');
    const gateway = join(path, 'gateway.key');
    const original = await ensureKeyCheckCredentials(root);
    await copyFile(gateway, server);
    await assert.rejects(ensureKeyCheckCredentials(root));
    await writeFile(server, original.server.key);
    await rm(gateway);
    await assert.rejects(ensureKeyCheckCredentials(root));
    const foreign = join(root, 'other-key');
    await writeFile(foreign, original.gateway.key);
    await symlink(foreign, gateway);
    await assert.rejects(ensureKeyCheckCredentials(root));
  }
  finally
  {
    await rm(root, { recursive: true, force: true });
  }
}

test('refuses replaced, missing or linked leaf files without reissuing', rejectsInvalidFiles);
