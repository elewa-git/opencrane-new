/** @file Run the installed bootstrap command against disposable services inside the test image. */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { realpathSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { rootCertificates } from 'node:tls';
import * as files from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { systemClock } from '@opencrane/event-store-nats-connection/clock';
import { parseEventByType } from '@opencrane/events/parse';
import { readToolPolicy } from '@opencrane/tools-review/choices';

assert.equal(process.getuid(), 1000);
assert.equal(process.cwd(), '/app');
assert.equal(userInfo().username, 'node');
assert.equal(homedir(), userInfo().homedir);
assert.ok(rootCertificates.length > 0);
for (const name of ['event-store', 'authz', 'handlers']) {
  assert.equal(realpathSync(`/app/node_modules/@opencrane/${name}`), `/app/libs/${name}/main`);
}

// Load the real service packages before replacing calls to disposable services.
// Keep their own imports and workspace links subject to Node's normal resolution.
for (const name of ['pg', '@opencrane/authz/client', '@opencrane/authz/members',
  '@opencrane/handlers/dispatcher', '@opencrane/events/registry', '@opencrane/tools-review/choices',
  '@nats-io/jetstream']) {
  await import(name);
}

const owner = process.argv[1]?.endsWith('/owner-bootstrap.ts');
let ownerWrites = 0;
const ownerEvents = [];
const appliedReads = new Set();
const defaults = {
  NATS_REPLICAS: '1', COMMAND_NATS_REPLICAS: '1', DEV_STACK_ID: 'owner',
  POSTGRES_ADMIN_URL: 'postgres://fixture', PROJECTION_DATABASE_URL: 'postgres://fixture',
  SILO_ID: 'fixture', OPENFGA_STORE_ID: 'pending', OPENFGA_MODEL_ID: 'pending',
  KUBE_NAMESPACE: 'fixture', RUNTIME_SECRET: 'fixture', DEV_OWNER_EMAIL: 'owner@example.invalid',
  PACKAGE_OWNER_SUBJECT: 'fixture-owner', NATS_URL: 'tls://fixture:4222',
  NATS_CA_FILE: '/fixture/ca', NATS_CERT_FILE: '/fixture/cert', NATS_KEY_FILE: '/fixture/key',
  NATS_NKEY_SEED_FILE: '/fixture/seed', NATS_INBOX_PREFIX: '_INBOX.fixture',
};
for (const name of ['PROJECTION_PASSWORD', 'SERVER_PASSWORD', 'DISPATCHER_PASSWORD',
  'OPENFGA_PASSWORD']) {
  defaults[name] = 'a'.repeat(64);
}
Object.assign(process.env, defaults);

class Pool {
  /** Return the joined owner that bootstrap expects to find in the read tables. */
  async query() {
    return { rows: [{ members: 'members', identities: 'identities',
      member_id: 'fixture-owner', status: 'joined', role: 'owner' }] };
  }
  /** Let bootstrap release the pool without opening a database connection. */
  async end() {}
}

const policyEvents = [];
const policyStore = {
  clock: systemClock,
  /** Keep the policy stream in memory for this process. */
  async ensureStream() {},
  /** Replay matching policy events from the requested position. */
  async *readStream(subject, from = 1) {
    for (const row of policyEvents) {
      if (row.event.subject === subject && row.sequence >= from) {
        yield row;
      }
    }
  },
  /** Return the saved event at its one-based stream position. */
  async readEvent(sequence) {
    return policyEvents[sequence - 1];
  },
  /** Reject stale or malformed policy writes before recording an event. */
  async append(command) {
    const last = policyEvents.at(-1)?.sequence ?? 0;
    assert.equal(command.expectedSequence, last);
    assert.equal(parseEventByType(command.event).success, true);
    const sequence = last + 1;
    policyEvents.push({ event: command.event, sequence });
    return { status: 'appended', sequence };
  },
};
const patched = [];
/** Record changes to the Kubernetes Secret without contacting a cluster. */
function request(options, callback) {
  assert.equal(options.hostname, 'kubernetes.default.svc');
  const call = new EventEmitter();
  /** Save the request body and signal a successful HTTP response. */
  function end(body) {
    patched.push(JSON.parse(body));
    const response = new EventEmitter();
    response.statusCode = 200;
    /** Accept the normal drain call for a response with no body. */
    response.resume = function resume() {};
    callback(response);
    response.emit('end');
  }
  call.end = end;
  return call;
}
/** Supply synthetic credentials and identity settings while reading application files normally. */
async function readFile(path, ...args) {
  if (path.startsWith('/var/run/secrets/kubernetes.io/serviceaccount/')) {
    if (args[0] === 'utf8') {
      return 'fixture';
    }
    return Buffer.from('fixture');
  }
  if (path === '/app/infra/dev-stack/zitadel.json') {
    return JSON.stringify({ extraIdentities: [
      { issuer: 'https://identity.example.invalid', subject: 'fixture-owner' },
    ] });
  }
  return files.readFile(path, ...args);
}
/** Report that the disposable services are ready for setup. */
async function healthy() {
  return { ok: true };
}
globalThis.fetch = healthy;

const services = {
  pg: { Pool },
  'node:https': { request },
  'node:fs/promises': { ...files, readFile },
  '@opencrane/authz/client': {
    /** Supply a silo binding without creating an OpenFGA store. */
    async createStore() {
      return { silo: 'fixture', apiUrl: 'http://openfga:8080',
        storeId: 'fixture-store', authorizationModelId: 'fixture-model' };
    },
  },
  '@opencrane/authz/members': {
    /** Check that bootstrap waits for the owner permission to take effect. */
    memberAuthorisation() {
      /** Allow the synthetic owner to pass the access check. */
      async function check() {
        return { allowed: true };
      }
      /** Record which saved events bootstrap checked before reporting success. */
      async function applied(eventId) {
        for (const row of ownerEvents) {
          if (row.event.id === eventId) {
            appliedReads.add(eventId);
            return true;
          }
        }
        return false;
      }
      return { check, applied };
    },
  },
  '@opencrane/event-store-nats-connection': {
    /** Supply the NATS management operations needed during bootstrap. */
    async connectNats() {
      /** Answer a management request locally. */
      async function request() {
        /** Provide the server identity expected by the readiness check. */
        function json() {
          return { server: { name: 'fixture' }, data: {} };
        }
        return { json };
      }
      /** Let the command release the simulated management connection. */
      async function close() {}
      return { request, close };
    },
    /** Treat failures in this fixture as errors in the setup procedure. */
    isEventStoreUnavailable() {
      return false;
    },
  },
  '@opencrane/event-store/jetstream': {
    /** Use the same policy history for the write and its verification. */
    async createEventStore() {
      return policyStore;
    },
    /** Provide a separate event history for first owner setup. */
    async connectEventStore() {
      let sequence = 0;
      /** Find the last position used for a conditional owner write. */
      async function head(subject) {
        for (const row of ownerEvents.toReversed()) {
          if (subject === undefined || row.event.subject === subject) {
            return row.sequence;
          }
        }
        return 0;
      }
      /** Replay owner events matching an exact subject or a prefix. */
      async function* readStream(subject) {
        for (const row of ownerEvents) {
          const prefix = subject.slice(0, -1);
          const wildcard = subject.endsWith('*') && row.event.subject.startsWith(prefix);
          if (row.event.subject === subject || wildcard) {
            yield row;
          }
        }
      }
      /** Verify the stream and global positions before saving an owner event. */
      async function append(command) {
        assert.equal(command.expectedSequence, await head(command.event.subject));
        if (command.expectedGlobalSequence !== undefined) {
          assert.equal(command.expectedGlobalSequence, sequence);
        }
        sequence += 1;
        ownerWrites += 1;
        ownerEvents.push({ event: command.event, sequence });
        return { status: 'appended', sequence };
      }
      /** Let owner setup release its local store. */
      async function close() {}
      // Bootstrap approval reads the real store clock in this fixture too.
      return { store: { clock: systemClock, head, readStream, append }, close };
    },
  },
  '@opencrane/handlers/dispatcher': {
    /** Exercise the dispatcher import without provisioning a live consumer. */
    async provisionDispatcher() {},
  },
};
globalThis.bootstrapServices = services;

/** Verify that each installed module resolves before substituting a local service. */
function resolve(specifier, context, nextResolve) {
  // Resolve the real module first; a replacement must never hide a missing import.
  const resolved = nextResolve(specifier, context);
  if (Object.hasOwn(services, specifier)) {
    return { url: `fixture:${specifier}`, shortCircuit: true };
  }
  return resolved;
}
/** Expose the named exports used by the real bootstrap command. */
function load(url, context, nextLoad) {
  if (!url.startsWith('fixture:')) {
    return nextLoad(url, context);
  }
  const name = url.slice('fixture:'.length);
  const exports = [];
  for (const key of Object.keys(services[name])) {
    if (key === 'default') {
      continue;
    }
    exports.push(`export const ${key} = globalThis.bootstrapServices[${JSON.stringify(name)}]`
      + `[${JSON.stringify(key)}];`);
  }
  return { format: 'module', source: exports.join('\n'), shortCircuit: true };
}
registerHooks({ resolve, load });

/** Check the owner, Memory policy and ready flag before the process exits. */
async function verifyCompletion() {
  if (process.exitCode) {
    return;
  }
  if (owner) {
    assert.equal(ownerWrites, 3, 'Synthetic owner setup did not finish');
    const types = [];
    for (const row of ownerEvents) {
      types.push(row.event.type);
    }
    assert.deepEqual(types, ['member.invited', 'member.joined', 'ownership.seeded']);
    const seeded = ownerEvents[2].event;
    assert.equal(appliedReads.has(seeded.id), true, 'Ownership permission receipt was not checked');
    await files.writeFile('/tmp/owner-fixture-complete', 'complete', { mode: 0o600 });
    return;
  }
  const memoryPolicy = await readToolPolicy(policyStore, 'fixture', 'memory');
  assert.equal(memoryPolicy.published, true);
  assert.equal(memoryPolicy.tools[0]?.mode, 'allow');
  if (process.env.DEV_OWNER_BOOTSTRAP === '0') {
    assert.equal(ownerWrites, 0, 'Token bootstrap created a development owner');
    await assert.rejects(files.stat('/tmp/owner-fixture-complete'), { code: 'ENOENT' });
  } else {
    const completion = await files.readFile('/tmp/owner-fixture-complete', 'utf8');
    assert.equal(completion, 'complete', 'Owner subprocess did not finish');
  }
  const ready = patched.at(-2)?.data?.OWNER_BOOTSTRAP_READY;
  assert.equal(ready, Buffer.from('ready').toString('base64'), 'Bootstrap did not finish');
  if (process.env.DEV_OWNER_BOOTSTRAP === '0') {
    console.log('PASS synthetic token bootstrap completed without owner setup');
  } else {
    console.log('PASS synthetic bootstrap completed through owner setup');
  }
}
/** Run the completion checks after all bootstrap work has finished. */
function finish() {
  /** Fail the image test without printing setup data. */
  function failed() {
    console.error('FAIL synthetic bootstrap completion');
    process.exitCode = 1;
  }
  void verifyCompletion().catch(failed);
}
process.once('beforeExit', finish);
