import { mock } from 'node:test';
import { EventStore } from '@opencrane/event-store/jetstream';
import * as eventStore from '@opencrane/event-store-nats-connection';
import { writeFileSync } from 'node:fs';
import { HandlerRuntime } from '@opencrane/handlers-queue';
import { SandboxClient } from '@opencrane/isolation-workloads-kubernetes';
import * as auth from '@opencrane/auth-tokens';
import * as projections from '@opencrane/projections-memory-key-custody';
import * as postgres from '@opencrane/projections-database/postgres';
let effects = 0;
let injected = 0;
function forbidden() { effects++; throw new Error('Forbidden recovery effect'); }
mock.method(EventStore.prototype, 'append', forbidden);
mock.method(HandlerRuntime.prototype, 'start', forbidden);
mock.method(SandboxClient.prototype, 'mode', forbidden);
mock.method(SandboxClient.prototype, 'credentials', forbidden);
mock.method(globalThis, 'fetch', forbidden);
mock.module('@opencrane/auth-tokens', { namedExports: { ...auth, tokenIssuer: forbidden } });
function guardedKeys(path) {
  const keys = projections.memoryKeys(path);
  function status(identity) {
    const result = keys.status(identity);
    const changedDirectory = process.env.CHANGE_INVENTORY;
    if (changedDirectory) {
      writeFileSync(changedDirectory + '/' + 'f'.repeat(64), Buffer.alloc(0), { mode: 0o600 });
      injected++;
    }
    return result;
  }
  const guarded = { ...keys, status, provision: forbidden, delete: forbidden,
    discardUnpublished: forbidden, encrypt: forbidden };
  if (process.env.EXPECT_NO_DECRYPT) guarded.decrypt = forbidden;
  return guarded;
}
async function guardedConnection(settings) {
  const connection = await eventStore.connectNats(settings);
  const request = connection.request.bind(connection);
  let infoReads = 0;
  async function checkedRequest(subject, ...args) {
    const reply = await request(subject, ...args);
    if (process.env.CHANGE_IDENTITY && subject === '$JS.API.STREAM.MSG.GET.EVENTS') {
      const saved = reply.json();
      if (saved.message.seq === 3) {
        const event = JSON.parse(Buffer.from(saved.message.data, 'base64').toString('utf8'));
        event.data.keyId = 'key:' + 'f'.repeat(64);
        saved.message.data = Buffer.from(JSON.stringify(event)).toString('base64');
        injected++;
        function json() { return saved; }
        return { data: reply.data, json };
      }
    }
    if (subject !== '$JS.API.STREAM.INFO.EVENTS') return reply;
    infoReads++;
    const side = settings ? 'source' : 'target';
    if (process.env.CHANGE_HISTORY !== side || infoReads !== 2) return reply;
    const changed = { ...reply.json(), created: '2000-01-01T00:00:00.000Z' };
    injected++;
    function json() { return changed; }
    return { data: reply.data, json };
  }
  mock.method(connection, 'request', checkedRequest);
  return connection;
}
const eventStoreExports = { ...eventStore, connectNats: guardedConnection };
mock.module('@opencrane/event-store-nats-connection', { namedExports: eventStoreExports });
const namedExports = { ...projections, memoryKeys: guardedKeys };
mock.module('@opencrane/projections-memory-key-custody', { namedExports });
if (process.env.EXPECT_REFUSAL) {
  const postgresExports = { ...postgres, connectProjectionDb: forbidden };
  mock.module('@opencrane/projections-database/postgres', { namedExports: postgresExports });
}
process.on('exit', function report() {
  if ((process.env.CHANGE_HISTORY || process.env.CHANGE_INVENTORY || process.env.CHANGE_IDENTITY)
      && injected === 0) effects++;
  if (process.env.CHANGE_IDENTITY && injected !== 2) effects++;
  process.stdout.write('effects:' + effects + '\n');
});
