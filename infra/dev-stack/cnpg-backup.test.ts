import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHmac, X509Certificate } from 'node:crypto';
import { parseAllDocuments } from 'yaml';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test, before, after, mock } from 'node:test';
import tls from 'node:tls';
import { Client } from 'minio';
import { AssumeRoleProvider } from 'minio/dist/esm/AssumeRoleProvider.mjs';
import { certificates, issueCertificate } from '../../libs/event-store/main/test/certificates.ts';

import { attempts, backupHostname, datedLeaf, mapServiceDNS, peer }
  from './cnpg-backup-tls-fixture.ts';

let matching: Awaited<ReturnType<typeof peer>>;
const namespace = 'opencrane-package-1';
const refusal = 'CNPG backup references are incomplete or incompatible';
const cleanupRefusal = 'CNPG backup marker cannot be removed';
const scopeRefusal = 'CNPG backup credential is not confined to its bucket and prefix';
const checkedRequests = ['DELETE', 'PUT', 'GET', 'DELETE'];
const privateValue = 'private-value-/private/path';
const rootAccess = 'fixture-root-access';
const rootSecret = 'fixture-root-secret-long-enough';
let issuedToken = '';
let issuedAccessKey = 'fixture-access';
let directory: string;
let ca: string;
let leaf: string;
let checkCnpgBackupReferences: typeof import('./cnpg-backup.ts').checkCnpgBackupReferences;
let provisionCnpgBackupIdentity: typeof import('./cnpg-backup-identity.ts').provisionCnpgBackupIdentity;
let renewCnpgBackupIdentity: typeof import('./cnpg-backup-identity.ts').renewCnpgBackupIdentity;
async function credentials(this: AssumeRoleProvider) {
  const request = this.getRequestConfig();
  const parameters = new URLSearchParams(request.requestData);
  const policy = parameters.get('Policy')!;
  if (!issuedToken) {
    const header = Buffer.from(JSON.stringify({ alg: 'HS512', typ: 'JWT' }))
      .toString('base64url');
    const sessionPolicy = Buffer.from(policy).toString('base64');
    const claims = { accessKey: issuedAccessKey, exp: Math.floor(Date.now() / 1000) + 900,
      parent: rootAccess, sessionPolicy };
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const signed = `${header}.${payload}`;
    const signature = createHmac('sha512', rootSecret).update(signed).digest('base64url');
    issuedToken = `${signed}.${signature}`;
  }
  return { accessKey: issuedAccessKey, secretKey: privateValue, sessionToken: issuedToken };
}
async function bucketExists(this: Client, _name: string) {
  return true;
}
async function prepare() {
  directory = await mkdtemp(`${tmpdir()}/cnpg-backup-`);
  await certificates(directory);
  ca = await readFile(`${directory}/ca.crt`, 'utf8');
  leaf = await readFile(`${directory}/server.crt`, 'utf8');
  process.env['DEV_STACK_DIR'] = directory;
  await writeFile(`${directory}/stack-owner`, process.cwd());
  await writeFile(`${directory}/minio.env`,
    `MINIO_ROOT_USER=${rootAccess}\nMINIO_ROOT_PASSWORD=${rootSecret}\n`);
  await writeFile(`${directory}/settings.env`, 'MINIO_PORT=9000\nSILO_ID=silo-one\n');
  const provisioner = await import('./cnpg-backup-identity.ts');
  provisionCnpgBackupIdentity = provisioner.provisionCnpgBackupIdentity;
  renewCnpgBackupIdentity = provisioner.renewCnpgBackupIdentity;
  const checker = await import('./cnpg-backup.ts');
  checkCnpgBackupReferences = checker.checkCnpgBackupReferences;
  mock.method(AssumeRoleProvider.prototype, 'getCredentials', credentials);
  mock.method(Client.prototype, 'bucketExists', bucketExists);
  const extensions = `subjectAltName=DNS:${backupHostname}\nextendedKeyUsage=serverAuth\n`;
  await issueCertificate(directory, 'matching', '/CN=fixture', extensions);
  await datedLeaf(directory, 'expired', 2000);
  await datedLeaf(directory, 'future', 2100);
  matching = await peer(directory);
  mapServiceDNS();
  const initialBinding = { silo: 'silo-one', namespace, namespaceUid: 'namespace-uid',
    serviceUid: 'backup-store-uid',
    generation: 'backup-identity-uid:1:backup-identity:ACCESS_KEY_ID|'
      + 'backup-identity-uid:1:backup-identity:ACCESS_SECRET_KEY|'
      + 'backup-identity-uid:1:backup-identity:SESSION_TOKEN',
    endpointURL: `https://backup-store.${namespace}.svc:${matching.port}`, ca };
  await provisionCnpgBackupIdentity(initialBinding);
}
async function cleanup() {
  mock.restoreAll();
  delete process.env['DEV_STACK_DIR'];
  await matching.close();
  await rm(directory, { recursive: true, force: true });
}
before(prepare);
after(cleanup);

function encoded(value: string) {
  const bytes = Buffer.from(value);
  return bytes.toString('base64');
}
function fixture() {
  const backup = {
    enabled: true, renderOnly: true, method: 'barmanObjectStore',
    destinationPath: 's3://ocn-backup-silo-one/cnpg',
    endpointURL: `https://backup-store.${namespace}.svc:${matching.port}`,
    endpointCA: { name: 'backup-trust', key: 'ca.crt' },
    s3Credentials: {
      accessKeyId: { name: 'backup-identity', key: 'ACCESS_KEY_ID' },
      secretAccessKey: { name: 'backup-identity', key: 'ACCESS_SECRET_KEY' },
      sessionToken: { name: 'backup-identity', key: 'SESSION_TOKEN' },
    },
  };
  function object(kind: string, name: string, ownerKind: string, ownerName: string, uid: string) {
    return { apiVersion: 'v1', kind, metadata: {
      name, namespace, uid: `${name}-uid`, resourceVersion: '1',
      labels: { 'opencrane.dev/owned': 'true', app: 'backup-fixture' },
      ownerReferences: [{ apiVersion: 'v1', kind: ownerKind, name: ownerName, uid }],
    } };
  }
  const service = object('Service', 'backup-store', 'Namespace', namespace, 'namespace-uid');
  const trust = object('Secret', 'backup-trust', 'Service', 'backup-store', 'backup-store-uid');
  const identity = object('Secret', 'backup-identity', 'Service', 'backup-store', 'backup-store-uid');
  const annotations: Record<string, string | undefined> = {
    'opencrane.dev/backup-destination': backup.destinationPath,
  };
  const identityMetadata = { ...identity.metadata, annotations };
  const objects = {
    namespace: { apiVersion: 'v1', kind: 'Namespace',
      metadata: { name: namespace, uid: 'namespace-uid', resourceVersion: '1' } },
    'backup-store': { ...service, spec: { type: 'ClusterIP', clusterIP: '10.43.0.8',
      ports: [{ port: matching.port, protocol: 'TCP' }], selector: { app: 'fixture' } } },
    'backup-trust': { ...trust, type: 'Opaque', data: { 'ca.crt': encoded(ca) } },
    'backup-identity': { ...identity, metadata: identityMetadata, type: 'Opaque', data: {
      ACCESS_KEY_ID: encoded('fixture-access'), ACCESS_SECRET_KEY: encoded(privateValue),
      SESSION_TOKEN: encoded(issuedToken),
    } },
  };
  // Keep precise shapes for fixed fixtures and expose only common fields to dynamic lookups.
  const resources: Record<string, { metadata: { uid: string; resourceVersion: string } }> = objects;
  const reads: string[] = [];
  async function kubectl(args: string[]) {
    const kind = args[args.indexOf('get') + 1];
    const name = args[args.indexOf('get') + 2]!;
    assert.equal(args[args.indexOf('-n') + 1], namespace);
    const key = kind === 'namespace' ? 'namespace' : name;
    reads.push(key);
    return JSON.stringify(resources[key]);
  }
  return { backup, objects, resources, reads, kubectl };
}
function bindingFor(input: ReturnType<typeof fixture>) {
  const candidate = input.backup.endpointURL;
  const endpointURL = /^https:\/\/backup-store\.opencrane-package-1\.svc:[0-9]{1,5}$/u
    .test(candidate) ? candidate : `https://backup-store.${namespace}.svc:${matching.port}`;
  const references = [input.backup.s3Credentials.accessKeyId,
    input.backup.s3Credentials.secretAccessKey, input.backup.s3Credentials.sessionToken];
  function identity(reference: { name: string; key: string }) {
    const object = input.resources[reference.name] ?? input.objects['backup-identity'];
    const metadata = object.metadata;
    return `${metadata.uid}:${metadata.resourceVersion}:${reference.name}:${reference.key}`;
  }
  const generation = references.map(identity).join('|');
  const binding = { silo: 'silo-one', namespace, namespaceUid: 'namespace-uid',
    serviceUid: 'backup-store-uid', generation,
    endpointURL, ca };
  return binding;
}
async function issueFor(input: ReturnType<typeof fixture>) {
  return provisionCnpgBackupIdentity(bindingFor(input));
}
async function checkWithIdentity(input: ReturnType<typeof fixture>, kubectl = input.kubectl,
  options: { signal?: AbortSignal; timeoutMs?: number } = {}) {
  const issued = await issueFor(input);
  const checkedOptions = { ...options, evidence: issued.evidence };
  return checkCnpgBackupReferences(input.backup, namespace, kubectl, checkedOptions);
}
async function refused(run: Promise<unknown>, reason = refusal) {
  function safeError(error: Error) {
    assert.equal(error.message, reason);
    assert.equal(error.cause, undefined);
    assert(!String(error.stack).includes(privateValue));
    assert(!String(error.stack).includes(directory));
    return true;
  }
  await assert.rejects(run, safeError);
}
async function acceptsVerifiedRecord() {
  const input = fixture();
  const images: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  for (const name of ['server', 'web', 'postgres', 'nats', 'openfga', 'computer', 'objects', 'scanner']) {
    images[name] = `example.invalid/${name}:17.6@sha256:${'a'.repeat(64)}`;
  }
  for (const name of ['runtime', 'runtimeFiles', 'postgres', 'nats', 'openfga', 'bootstrap', 'objects', 'scanner']) {
    secrets[name] = name.toLowerCase();
  }
  const values = { chartVersion: '0.1.0', images, secrets,
    scanner: { approvedSha: 'c'.repeat(64) },
    postgres: { mode: 'cnpg', operatorContract: '1.30', superuserSecret: 'superuser',
      applicationSecret: 'application', backup: input.backup } };
  const args = ['template', 'backup-check', 'infra/package/chart',
    '--namespace', namespace, '--values', '-'];
  const result = spawnSync('helm', args, { input: JSON.stringify(values), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const documents = parseAllDocuments(result.stdout);
  for (const document of documents) {
    const resource = document.toJS();
    if (resource.kind === 'Cluster') {
      const rendered = resource.spec.backup.barmanObjectStore;
      assert.deepEqual(rendered.endpointCA, input.backup.endpointCA);
      assert.deepEqual(rendered.s3Credentials, input.backup.s3Credentials);
      assert.equal(rendered.endpointURL, input.backup.endpointURL);
      input.backup = { ...input.backup, ...rendered };
    }
  }
  const before = attempts.length;
  await checkWithIdentity(input, input.kubectl);
  assert.equal(attempts.length, before + 5);
  assert.equal(attempts.at(-1)!.destroyed, true);
  assert.deepEqual(matching.storage.requests, checkedRequests);
  assert.equal(matching.storage.objects.size, 0);
  for (const name of Object.keys(input.objects)) {
    function matches(value: string) {
      return value === name;
    }
    const matchingReads = input.reads.filter(matches);
    assert.equal(matchingReads.length, 2);
  }
}
test('valid backup references pass with a provisioner-verified record', acceptsVerifiedRecord);

const objectFaults = [
  ['metadata.name', 'foreign'], ['metadata.namespace', 'foreign'],
  ['metadata.uid', ''], ['metadata.resourceVersion', ''], ['kind', 'ConfigMap'],
  ['apiVersion', 'foreign/v1'], ['metadata.ownerReferences', []],
  ['metadata.ownerReferences.0.uid', 'foreign'],
  ['metadata.ownerReferences.0.name', 'foreign'],
  ['metadata.ownerReferences.0.kind', 'ConfigMap'],
  ['metadata.ownerReferences.0.apiVersion', 'foreign/v1'],
] as const;
/** Faults can target a named metadata field or an array element such as a service port. */
function _requireContainer(value: unknown): asserts value is Record<string, unknown>
{
  assert.ok(value !== null && typeof value === 'object', 'Expected a fixture object or array');
}

/** Require the parent to exist. A fault may add a field such as an external service address. */
function replace(object: unknown, path: string, value: unknown)
{
  const parts = path.split('.');
  const last = parts.pop();
  assert.ok(last);
  let parent = object;
  for (const part of parts)
  {
    _requireContainer(parent);
    assert.ok(Object.hasOwn(parent, part));
    parent = parent[part];
  }
  _requireContainer(parent);
  parent[last] = value;
}
for (const name of ['backup-store', 'backup-trust', 'backup-identity'] as const) {
  for (const [path, value] of objectFaults) {
    async function refusesObject() {
      const input = fixture();
      replace(input.objects[name], path, value);
      await refused(checkWithIdentity(input, input.kubectl));
    }
    test(`${name} refuses ${path} mismatch`, refusesObject);
  }
  for (const field of ['uid', 'resourceVersion'] as const) {
    async function refusesReplacement() {
      const input = fixture();
      async function changed(args: string[]) {
        if (input.reads.includes(name)) input.objects[name].metadata[field] = 'changed';
        return input.kubectl(args);
      }
      await refused(checkWithIdentity(input, changed));
    }
    test(`${name} refuses changed ${field} after a read waits`, refusesReplacement);
  }
}
for (const [name, key] of [
  ['backup-trust', 'ca.crt'], ['backup-identity', 'ACCESS_KEY_ID'],
  ['backup-identity', 'ACCESS_SECRET_KEY'],
  ['backup-identity', 'SESSION_TOKEN'],
] as const) {
  for (const value of [undefined, '', 7, '%%%=', 'Zg', '/w==', encoded('\u0000'),
    encoded('has space'), encoded('x'.repeat(65_537))]) {
    async function refusesEntry() {
      const input = fixture();
      const data: Record<string, unknown> = input.objects[name].data;
      data[key] = value;
      await refused(checkWithIdentity(input, input.kubectl));
    }
    test(`${key} refuses missing, empty or invalid entry ${typeof value}:${String(value).length}`,
      refusesEntry);
  }
}
for (const value of ['not a certificate', 'leaf', 'trailing', 'two',
  '-----BEGIN CERTIFICATE-----\nZm9v\n-----END CERTIFICATE-----\n']) {
  async function refusesCA() {
    const input = fixture();
    let contents = value;
    if (value === 'leaf') contents = leaf;
    if (value === 'trailing') contents = ca + privateValue;
    if (value === 'two') contents = ca + ca;
    input.objects['backup-trust'].data['ca.crt'] = encoded(contents);
    await refused(checkWithIdentity(input, input.kubectl));
  }
  test(`CA refuses ${value}`, refusesCA);
}
for (const [path, value] of [
  ['spec.type', 'ExternalName'], ['spec.clusterIP', 'None'], ['spec.ports', []],
  ['spec.ports.0.protocol', 'UDP'], ['spec.selector', {}],
  ['spec.externalName', 'foreign.example'], ['spec.externalIPs', ['203.0.113.1']],
] as const) {
  async function refusesService() {
    const input = fixture();
    replace(input.objects['backup-store'], path, value);
    await refused(checkWithIdentity(input, input.kubectl));
  }
  test(`Service refuses ${path}`, refusesService);
}
for (const name of ['namespace', 'backup-store', 'backup-trust', 'backup-identity']) {
  async function deniesRead() {
    const input = fixture();
    async function denied(args: string[]) {
      if (args.includes(name)) {
        throw new AggregateError([new Error(privateValue), new Error(directory)], privateValue);
      }
      return input.kubectl(args);
    }
    await refused(checkWithIdentity(input, denied));
  }
  test(`${name} denied read with simultaneous dependency/cleanup errors stays private`, deniesRead);
}
for (const output of ['malformed-' + privateValue, ' '.repeat(1_048_577)]) {
  async function refusesOutput() {
    const input = fixture();
    async function unreadable() {
      return output;
    }
    await refused(checkWithIdentity(input, unreadable));
  }
  test(`bounded JSON read refuses ${output.length} bytes`, refusesOutput);
}
async function cancels() {
  const input = fixture();
  const controller = new AbortController();
  async function cancelled(args: string[]) {
    const output = await input.kubectl(args);
    controller.abort(new Error(privateValue));
    return output;
  }
  await refused(checkWithIdentity(input, cancelled,
    { signal: controller.signal }));
  assert.equal(input.reads.length, 1);
}
test('cancellation after a wait refuses without exposing its reason', cancels);
async function deadline() {
  const input = fixture();
  function never() {}
  async function stalled() {
    await new Promise(never);
    return '';
  }
  function hold() {}
  const keepAlive = setTimeout(hold, 1000);
  try {
    await refused(checkWithIdentity(input, stalled, { timeoutMs: 10 }));
  } finally {
    clearTimeout(keepAlive);
  }
}
test('one bounded deadline stops a dependency that never replies', deadline);

for (const endpoint of [
  'https://backup-store.foreign.svc:9000', `https://backup-store.${namespace}.svc:9001`,
  `https://user:password@backup-store.${namespace}.svc:9000`,
  `https://backup-store.${namespace}.svc:9000/?private=value`,
]) {
  async function refusesEndpoint() {
    const input = fixture();
    input.backup.endpointURL = endpoint;
    await refused(checkWithIdentity(input, input.kubectl));
  }
  test(`endpoint reference refuses case ${endpoint.length}`, refusesEndpoint);
}
for (const name of ['endpointCA', 'accessKeyId', 'secretAccessKey']) {
  for (const field of ['name', 'key']) {
    async function refusesReference() {
      const input = fixture();
      let reference = input.backup.endpointCA;
      if (name === 'accessKeyId') reference = input.backup.s3Credentials.accessKeyId;
      if (name === 'secretAccessKey') reference = input.backup.s3Credentials.secretAccessKey;
      reference[field as 'name' | 'key'] = 'missing';
      await refused(checkWithIdentity(input, input.kubectl));
    }
    test(`${name} refuses an absent named ${field}`, refusesReference);
  }
}

for (const date of ['2000-01-01', '2100-01-01']) {
  async function refusesValidity(context: import('node:test').TestContext) {
    const input = fixture();
    const issued = await issueFor(input);
    function fixedTime() {
      return Date.parse(date);
    }
    context.mock.method(Date, 'now', fixedTime);
    await refused(checkCnpgBackupReferences(input.backup, namespace, input.kubectl,
      { evidence: issued.evidence }));
  }
  test(`CA refuses outside its validity at ${date}`, refusesValidity);
}
async function refusesSignature() {
  const input = fixture();
  const certificate = new X509Certificate(ca);
  const bytes = certificate.raw;
  bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1;
  const pem = `-----BEGIN CERTIFICATE-----\n${bytes.toString('base64')}\n` +
    '-----END CERTIFICATE-----\n';
  input.objects['backup-trust'].data['ca.crt'] = encoded(pem);
  await refused(checkWithIdentity(input, input.kubectl));
}
test('CA refuses a validly encoded certificate with a wrong signature', refusesSignature);

for (const field of ['uid', 'resourceVersion'] as const) {
  async function refusesNamespaceChange() {
    const input = fixture();
    async function changed(args: string[]) {
      if (input.reads.includes('namespace')) input.objects['namespace'].metadata[field] = 'changed';
      return input.kubectl(args);
    }
    await refused(checkWithIdentity(input, changed));
  }
  test(`Namespace refuses changed ${field}`, refusesNamespaceChange);
}

function atPeer(input: ReturnType<typeof fixture>, port: number) {
  input.backup.endpointURL = `https://${backupHostname}:${port}`;
  const [servicePort] = input.objects['backup-store'].spec.ports;
  assert.ok(servicePort);
  servicePort.port = port;
}
for (const name of ['wrong hostname', 'expired', 'future', 'plaintext', 'stalled', 'unavailable']) {
  async function refusesPeer() {
    const input = fixture();
    let certificateName = name;
    if (name === 'unavailable') {
      certificateName = 'matching';
    }
    if (name === 'wrong hostname') {
      certificateName = 'server';
    }
    const listener = await peer(directory, certificateName);
    atPeer(input, listener.port);
    if (name === 'unavailable') {
      await listener.close();
    }
    try {
      let timeoutMs = 1000;
      if (name === 'stalled') {
        timeoutMs = 200;
      }
      const options = { timeoutMs };
      await refused(checkWithIdentity(input, input.kubectl, options));
      assert.equal(input.reads.length, 4);
      const socket = attempts.at(-1)!;
      assert.equal(socket.destroyed, true);
      const errors: Record<string, string> = { 'wrong hostname': 'ERR_TLS_CERT_ALTNAME_INVALID',
        expired: 'CERT_HAS_EXPIRED', future: 'CERT_NOT_YET_VALID' };
      if (errors[name]) {
        assert.equal(socket.authorizationError, errors[name]);
      }
    } finally {
      if (name !== 'unavailable') {
        await listener.close();
      }
    }
  }
  test(`TLS refuses ${name} peer without later reads`, refusesPeer);
}
async function foreignCA() {
  const input = fixture();
  const foreignDirectory = await mkdtemp(`${tmpdir()}/cnpg-foreign-`);
  try {
    await certificates(foreignDirectory);
    const foreign = await readFile(`${foreignDirectory}/ca.crt`, 'utf8');
    input.objects['backup-trust'].data['ca.crt'] = encoded(foreign);
    await refused(checkWithIdentity(input, input.kubectl));
    assert.equal(input.reads.length, 4);
  } finally {
    await rm(foreignDirectory, { recursive: true, force: true });
  }
}
test('TLS refuses a foreign CA even with the matching SAN', foreignCA);

for (const name of ['namespace', 'backup-store', 'backup-trust'] as const) {
  for (const field of ['uid', 'resourceVersion'] as const) {
    async function changesDuringHandshake() {
      const input = fixture();
      let handshakes = 0;
      function change() {
        handshakes += 1;
        input.objects[name].metadata[field] = 'replacement';
      }
      const listener = await peer(directory, 'matching', change);
      atPeer(input, listener.port);
      try {
        await refused(checkWithIdentity(input, input.kubectl));
        assert.equal(handshakes, 5);
        assert(input.reads.length > 4);
      } finally {
        await listener.close();
      }
    }
    test(`TLS rechecks ${name} ${field} after the handshake`, changesDuringHandshake);
  }
}
for (const stage of ['before reads', 'before connection', 'during handshake', 'after handshake']) {
  async function abortWork() {
    const input = fixture();
    const controller = new AbortController();
    const before = attempts.length;
    function abort() {
      controller.abort(new Error(privateValue));
    }
    async function read(args: string[]) {
      const output = await input.kubectl(args);
      if (stage === 'before connection' && input.reads.length === 4) {
        abort();
      }
      if (stage === 'after handshake' && input.reads.length === 5) {
        abort();
      }
      return output;
    }
    const listener = await peer(directory, 'stalled', abort);
    if (stage === 'during handshake') {
      atPeer(input, listener.port);
    }
    if (stage === 'before reads') {
      abort();
    }
    try {
      const options = { signal: controller.signal };
      await refused(checkWithIdentity(input, read, options));
      let expected = 0;
      if (stage === 'during handshake') {
        expected = 1;
      }
      if (stage === 'after handshake') {
        expected = 5;
      }
      assert.equal(attempts.length - before, expected);
      const expectedReads = { 'before reads': 0, 'before connection': 4,
        'during handshake': 4, 'after handshake': 5 };
      assert.equal(input.reads.length, expectedReads[stage as keyof typeof expectedReads]);
      if (expected) assert.equal(attempts.at(-1)!.destroyed, true);
    } finally {
      await listener.close();
    }
  }
  test(`TLS cancellation ${stage} stops later work`, abortWork);
}
for (const stage of ['initial read', 'before connection', 'after handshake', 'final read']) {
  async function expiredWork(context: import('node:test').TestContext) {
    const input = fixture();
    const before = attempts.length;
    let now = Date.now();
    function clock() {
      return now;
    }
    context.mock.method(Date, 'now', clock);
    function expire() {
      now += 30_001;
    }
    async function read(args: string[]) {
      const output = await input.kubectl(args);
      if (stage === 'initial read' && input.reads.length === 1) expire();
      if (stage === 'before connection' && input.reads.length === 4) expire();
      if (stage === 'final read' && input.reads.length === 8) expire();
      return output;
    }
    const listener = await peer(directory, 'matching', expire);
    if (stage === 'after handshake') atPeer(input, listener.port);
    try {
      await refused(checkWithIdentity(input, read));
      let expected = 0;
      if (stage === 'after handshake') {
        expected = 1;
      }
      if (stage === 'final read') {
        expected = 5;
      }
      assert.equal(attempts.length - before, expected);
      if (expected) assert.equal(attempts.at(-1)!.destroyed, true);
      const expectedReads = { 'initial read': 1, 'before connection': 4,
        'after handshake': 4, 'final read': 8 };
      assert.equal(input.reads.length, expectedReads[stage as keyof typeof expectedReads]);
    } finally {
      await listener.close();
    }
  }
  test(`TLS absolute deadline at ${stage} stops work before timer delivery`, expiredWork);
}
async function sharedDeadline(context: import('node:test').TestContext) {
  const input = fixture();
  const now = Date.now();
  function clock() {
    return now;
  }
  context.mock.method(Date, 'now', clock);
  const controller = new AbortController();
  let limitsSignal: AbortSignal | undefined;
  const mapped = tls.connect;
  function checked(options: tls.ConnectionOptions & { signal?: AbortSignal }) {
    assert.equal(options.signal, limitsSignal);
    assert.equal(options.ca, ca);
    const [servicePort] = input.objects['backup-store'].spec.ports;
    assert.ok(servicePort);
    assert.equal(options.port, servicePort.port);
    return mapped(options);
  }
  context.mock.method(tls, 'connect', checked);
  async function read(args: string[], timeout?: number, signal?: AbortSignal, deadline?: number) {
    assert.equal(deadline, now + 1000);
    assert.equal(timeout, 1000);
    if (limitsSignal) assert.equal(signal, limitsSignal);
    limitsSignal = signal;
    return input.kubectl(args);
  }
  function connected() {
    controller.abort();
  }
  const listener = await peer(directory, 'stalled', connected);
  atPeer(input, listener.port);
  try {
    const options = { timeoutMs: 1000, signal: controller.signal };
    await refused(checkWithIdentity(input, read, options));
    assert.equal(limitsSignal?.aborted, true);
    assert.equal(attempts.at(-1)!.destroyed, true);
  } finally {
    await listener.close();
  }
}
test('TLS and object reads share cancellation and the original deadline', sharedDeadline);

for (const option of [
  { tlsVerified: true }, { probe: async function supplied() {} },
  { endpointURL: 'https://foreign.example' }, { rejectUnauthorized: false },
]) {
  async function refusesOverride() {
    const input = fixture();
    const before = attempts.length;
    const options = { timeoutMs: 1000, ...option };
    await refused(checkWithIdentity(input, input.kubectl, options));
    assert.equal(attempts.length, before);
    assert.equal(input.reads.length, 0);
  }
  test(`TLS refuses supplied option ${Object.keys(option)[0]}`, refusesOverride);
}
async function privateNetworkFailure(context: import('node:test').TestContext) {
  const input = fixture();
  function fails() {
    throw new AggregateError([new Error(directory), new Error(ca)], privateValue);
  }
  context.mock.method(tls, 'connect', fails);
  await refused(checkWithIdentity(input, input.kubectl));
  assert.equal(input.reads.length, 4);
}
test('TLS discards nested network diagnostics and CA data', privateNetworkFailure);

async function expiringLeaseRefusesBeforePut(context: import('node:test').TestContext) {
  const input = fixture();
  const listener = await peer(directory);
  atPeer(input, listener.port);
  const issued = await issueFor(input);
  const tokenParts = issuedToken.split('.');
  const claims = JSON.parse(Buffer.from(tokenParts[1]!, 'base64url').toString('utf8'));
  let now = claims.exp * 1000 - 31_000;
  function clock() {
    return now;
  }
  function advanceDuringDelete(method: string) {
    if (method === 'DELETE') {
      now += 2_000;
    }
  }
  listener.storage.state.onRequest = advanceDuringDelete;
  context.mock.method(Date, 'now', clock);
  try {
    await refused(checkCnpgBackupReferences(input.backup, namespace, input.kubectl,
      { evidence: issued.evidence }), scopeRefusal);
    assert.deepEqual(listener.storage.requests, ['DELETE']);
    assert.equal(listener.storage.objects.size, 0);
    assert.equal(input.reads.length, 4);
  } finally {
    await listener.close();
  }
}
test('a lease entering its final 30 seconds during DELETE refuses before PUT',
  expiringLeaseRefusesBeforePut);

async function revokedLeaseRefusesAfterPut() {
  const input = fixture();
  const listener = await peer(directory);
  atPeer(input, listener.port);
  const issued = await issueFor(input);
  let namespaceReads = 0;
  async function renewDuringFinalNamespaceRead(args: string[]) {
    const kind = args[args.indexOf('get') + 1];
    if (kind === 'namespace') {
      namespaceReads += 1;
      if (namespaceReads === 2) {
        const changed = { ...bindingFor(input), silo: 'other-silo' };
        await assert.rejects(renewCnpgBackupIdentity(issued.evidence, changed));
      }
    }
    return input.kubectl(args);
  }
  try {
    await refused(checkCnpgBackupReferences(input.backup, namespace,
      renewDuringFinalNamespaceRead, { evidence: issued.evidence }), scopeRefusal);
    assert.deepEqual(listener.storage.requests, checkedRequests);
    assert.equal(listener.storage.objects.size, 0);
    assert.equal(namespaceReads, 2);
  } finally {
    await listener.close();
  }
}
test('a lease revoked during the final Namespace read refuses after marker cleanup',
  revokedLeaseRefusesAfterPut);

async function expiringLeaseRefusesAfterPut(context: import('node:test').TestContext) {
  const input = fixture();
  const listener = await peer(directory);
  atPeer(input, listener.port);
  const issued = await issueFor(input);
  const tokenParts = issuedToken.split('.');
  const claims = JSON.parse(Buffer.from(tokenParts[1]!, 'base64url').toString('utf8'));
  let now = claims.exp * 1000 - 31_000;
  function clock() {
    return now;
  }
  let namespaceReads = 0;
  async function advanceDuringFinalNamespaceRead(args: string[]) {
    const kind = args[args.indexOf('get') + 1];
    if (kind === 'namespace') {
      namespaceReads += 1;
      if (namespaceReads === 2) {
        now += 2_000;
      }
    }
    return input.kubectl(args);
  }
  context.mock.method(Date, 'now', clock);
  try {
    await refused(checkCnpgBackupReferences(input.backup, namespace,
      advanceDuringFinalNamespaceRead, { evidence: issued.evidence }), scopeRefusal);
    assert.deepEqual(listener.storage.requests, checkedRequests);
    assert.equal(listener.storage.objects.size, 0);
    assert.equal(namespaceReads, 2);
  } finally {
    await listener.close();
  }
}
test('a lease entering its final 30 seconds during the last read refuses after cleanup',
  expiringLeaseRefusesAfterPut);

async function renewedLeasePassesLocalMarker() {
  const input = fixture();
  const listener = await peer(directory);
  atPeer(input, listener.port);
  const first = await issueFor(input);
  const firstToken = issuedToken;
  const identity = input.objects['backup-identity'];
  identity.metadata.resourceVersion = '2';
  issuedAccessKey = 'fixture-renewed';
  issuedToken = '';
  try {
    const renewed = await renewCnpgBackupIdentity(first.evidence, bindingFor(input));
    identity.data.ACCESS_KEY_ID = encoded(renewed.credentials.accessKey);
    identity.data.SESSION_TOKEN = encoded(renewed.credentials.sessionToken);
    await refused(checkCnpgBackupReferences(input.backup, namespace, input.kubectl,
      { evidence: first.evidence }), scopeRefusal);
    assert.deepEqual(listener.storage.requests, []);
    await checkCnpgBackupReferences(input.backup, namespace, input.kubectl,
      { evidence: renewed.evidence });
    assert.deepEqual(listener.storage.requests, checkedRequests);
    assert.equal(listener.storage.objects.size, 0);
  } finally {
    issuedAccessKey = 'fixture-access';
    issuedToken = firstToken;
    await listener.close();
  }
}
test('a newly signed generation passes the local marker while its prior record stays closed',
  renewedLeasePassesLocalMarker);

async function changedDestinationRefusesBeforeStorage() {
  const input = fixture();
  const listener = await peer(directory);
  atPeer(input, listener.port);
  const destinationPath = 's3://ocn-backup-silo-one/cnpg/elsewhere';
  input.backup.destinationPath = destinationPath;
  input.objects['backup-identity'].metadata.annotations['opencrane.dev/backup-destination'] =
    destinationPath;
  const before = attempts.length;
  try {
    await refused(checkWithIdentity(input, input.kubectl), scopeRefusal);
    assert.equal(attempts.length, before + 1);
    assert.equal(input.reads.length, 4);
    assert.deepEqual(listener.storage.requests, []);
  } finally {
    await listener.close();
  }
}
test('a changed prefix with matching annotation refuses before storage',
  changedDestinationRefusesBeforeStorage);

for (const fault of ['wrong bucket', 'wrong prefix', 'wrong access', 'wrong secret',
  'deny PUT', 'deny GET', 'deny DELETE', 'missing', 'collision', 'changed',
  'changed before delete', 'bad body', 'large body', 'server error']) {
  async function refusesStorage(context: import('node:test').TestContext) {
    let outputCalls = 0;
    function output() {
      outputCalls++;
    }
    for (const method of ['log', 'warn', 'error'] as const) {
      context.mock.method(console, method, output);
    }
    const input = fixture();
    const listener = await peer(directory);
    atPeer(input, listener.port);
    const storage = listener.storage;
    storage.state.fault = fault;
    storage.objects.set('/ocn-backup-silo-one/cnpg/existing', Buffer.from('untouched'));
    if (fault === 'wrong bucket') {
      input.backup.destinationPath = 's3://foreign-backups/local-check';
    }
    if (fault === 'wrong prefix') {
      input.backup.destinationPath = 's3://database-backups/foreign';
    }
    if (fault === 'wrong access' || fault === 'wrong secret') {
      const key = fault === 'wrong access' ? 'ACCESS_KEY_ID' : 'ACCESS_SECRET_KEY';
      input.objects['backup-identity'].data[key] = encoded('foreign-identity');
    }
    try {
      let reason = refusal;
      const cleanupFaults = [
        'deny DELETE', 'changed', 'changed before delete', 'server error'];
      if (cleanupFaults.includes(fault)) {
        reason = cleanupRefusal;
      }
      if (fault === 'wrong bucket' || fault === 'wrong prefix' ||
        fault === 'wrong access' || fault === 'wrong secret') {
        reason = scopeRefusal;
      }
      await refused(checkWithIdentity(input, input.kubectl), reason);
      assert.equal(input.reads.length, 4);
      assert.equal(outputCalls, 0);
      assert.equal(storage.objects.get('/ocn-backup-silo-one/cnpg/existing')!.toString(),
        'untouched');
      storage.objects.delete('/ocn-backup-silo-one/cnpg/existing');
      const retained = ['collision', 'changed', 'changed before delete'];
      assert.equal(storage.objects.size, Number(retained.includes(fault)));
      if (fault === 'collision' || fault.startsWith('changed')) {
        assert.equal([...storage.objects.values()][0]!.toString(), 'foreign');
      }
      if (fault === 'deny GET' || fault.endsWith('body')) {
        assert.deepEqual(storage.requests, ['DELETE', 'PUT', 'GET', 'DELETE']);
      }
    } finally {
      storage.objects.clear();
      await listener.close();
    }
  }
  test(`storage refuses ${fault} and preserves unrelated objects`, refusesStorage);
}

for (const method of ['PUT', 'GET', 'DELETE']) {
  for (const failure of ['stall', 'body stall', 'cancel', 'late']) {
    if (failure === 'body stall' && method === 'DELETE') {
      continue;
    }
    async function stopsStorage(context: import('node:test').TestContext) {
      const input = fixture();
      const listener = await peer(directory);
      atPeer(input, listener.port);
      const storage = listener.storage;
      const controller = new AbortController();
      let now = Date.now();
      function clock() {
        return now;
      }
      function interrupt(current: string) {
        if (current !== method) {
          return;
        }
        if (failure === 'cancel') {
          controller.abort(new Error(privateValue));
        }
        if (failure === 'late') {
          now += 30_001;
        }
      }
      storage.state.onRequest = interrupt;
      if (failure === 'late') {
        context.mock.method(Date, 'now', clock);
      }
      if (failure === 'stall' || failure === 'body stall') {
        storage.state.fault = `${failure} ${method}`;
      }
      const started = performance.now();
      try {
        const options = { signal: controller.signal, timeoutMs: 200 };
        const reason = method === 'DELETE' ? cleanupRefusal : refusal;
        await refused(checkWithIdentity(input, input.kubectl, options),
          reason);
        assert(performance.now() - started < 1000);
        let expected = ['DELETE'];
        if (method === 'GET') {
          expected = ['DELETE', 'PUT', 'GET', 'DELETE'];
        } else if (method === 'PUT') {
          expected = ['DELETE', 'PUT', 'HEAD'];
          if (failure === 'cancel' || failure === 'late') {
            expected.push('DELETE');
          }
        }
        assert.deepEqual(storage.requests, expected);
        assert.equal(storage.objects.size, 0);
        assert.equal(input.reads.length, 4);
        assert.equal(attempts.at(-1)!.destroyed, true);
      } finally {
        await listener.close();
        storage.objects.clear();
      }
    }
    test(`storage ${failure} at ${method} stops later operations`, stopsStorage);
  }
}

for (const destination of ['s3://user:private@database-backups/local-check',
  'https://database-backups/local-check', 's3://database-backups/../foreign',
  's3://database-backups/local-check?private=value', 's3://database-backups/%2fprivate',
  's3://database-backups/' + 'x'.repeat(1000)]) {
  async function refusesDestination() {
    const input = fixture();
    input.backup.destinationPath = destination;
    const before = matching.storage.requests.length;
    await refused(checkWithIdentity(input, input.kubectl));
    assert.equal(matching.storage.requests.length, before);
  }
  test(`storage refuses an invalid destination of length ${destination.length}`, refusesDestination);
}

for (const name of ['backup-store', 'backup-trust', 'backup-identity'] as const) {
  for (const field of ['uid', 'resourceVersion'] as const) {
    async function replacesAfterProbe() {
      const input = fixture();
      const listener = await peer(directory);
      atPeer(input, listener.port);
      let deletes = 0;
      function replace(method: string) {
        if (method === 'DELETE') {
          deletes += 1;
          if (deletes === 2) {
            input.objects[name].metadata[field] = 'replaced';
          }
        }
      }
      listener.storage.state.onRequest = replace;
      try {
        await refused(checkWithIdentity(input, input.kubectl));
        assert.deepEqual(listener.storage.requests, checkedRequests);
        assert.equal(listener.storage.objects.size, 0);
        assert(input.reads.length > 4);
      } finally {
        await listener.close();
      }
    }
    test(`storage rechecks ${name} ${field} after removing its marker`, replacesAfterProbe);
  }
}

for (const field of ['endpointURL', 'destinationPath']) {
  async function usesCheckedDestination() {
    const input = fixture();
    const listener = await peer(directory);
    const alternate = await peer(directory);
    atPeer(input, listener.port);
    async function change(args: string[]) {
      const output = await input.kubectl(args);
      if (input.reads.length === 4) {
        if (field === 'endpointURL') {
          input.backup.endpointURL = `https://${backupHostname}:${alternate.port}`;
        } else {
          input.backup.destinationPath = 's3://database-backups/foreign';
        }
      }
      return output;
    }
    try {
      await checkWithIdentity(input, change);
      assert.deepEqual(listener.storage.requests, checkedRequests);
      assert.deepEqual(alternate.storage.requests, []);
      assert.equal(listener.storage.objects.size, 0);
    } finally {
      await listener.close();
      await alternate.close();
    }
  }
  test(`storage keeps the checked ${field} when caller input changes`, usesCheckedDestination);
}

async function removesStoredVersion() {
  const input = fixture();
  const listener = await peer(directory);
  atPeer(input, listener.port);
  listener.storage.state.fault = 'versioned';
  try {
    await checkWithIdentity(input, input.kubectl);
    assert.deepEqual(listener.storage.requests, checkedRequests);
    assert.equal(listener.storage.objects.size, 0);
  } finally {
    listener.storage.objects.clear();
    await listener.close();
  }
}
test('storage removes its exact stored version without leaving its bytes', removesStoredVersion);

for (const fault of ['lost PUT', 'lost versioned PUT', 'stall GET', 'deny DELETE']) {
  async function cleansInterruptedMarker() {
    const input = fixture();
    const listener = await peer(directory);
    atPeer(input, listener.port);
    listener.storage.state.fault = fault;
    try {
      const options = { timeoutMs: 200 };
      const run = checkWithIdentity(input, input.kubectl, options);
      if (fault === 'deny DELETE') {
        await assert.rejects(run, { message: 'CNPG backup marker cannot be removed' });
      } else {
        await refused(run);
      }
      assert.equal(listener.storage.objects.size, 0);
      if (fault === 'deny DELETE') {
        assert(!listener.storage.requests.includes('PUT'));
      } else {
        assert(listener.storage.requests.includes('PUT'));
        assert.equal(listener.storage.requests.at(-1), 'DELETE');
      }
    } finally {
      await listener.close();
    }
  }
  test(`storage leaves no marker after ${fault}`, cleansInterruptedMarker);
}

for (const grant of ['root', 'prefix-read', 'prefix-list', 'prefix-write',
  'bucket-read', 'bucket-list', 'bucket-write', 'root-list']) {
  async function refusesExcessAccess() {
    const input = fixture();
    input.objects['backup-identity'].data.ACCESS_KEY_ID = encoded(`fixture-${grant}`);
    const listener = await peer(directory);
    atPeer(input, listener.port);
    try {
      const run = checkWithIdentity(input, input.kubectl);
      await refused(run, 'CNPG backup credential is not confined to its bucket and prefix');
      assert.equal(listener.storage.objects.size, 0);
    } finally {
      await listener.close();
    }
  }
  test(`storage refuses excessive ${grant} access on the supplied identity`, refusesExcessAccess);
}

for (const binding of [undefined, 's3://database-backups/other-silo']) {
  async function refusesUnboundDestination() {
    const input = fixture();
    input.objects['backup-identity'].metadata.annotations['opencrane.dev/backup-destination'] = binding;
    const before = matching.storage.requests.length;
    const run = checkWithIdentity(input, input.kubectl);
    await refused(run, 'CNPG backup credential is not confined to its bucket and prefix');
    assert.equal(matching.storage.requests.length, before);
  }
  test(`storage refuses a destination binding of ${binding}`, refusesUnboundDestination);
}

async function refusesConfiguredSiloAccess() {
  const input = fixture();
  input.objects['backup-identity'].data.ACCESS_KEY_ID = encoded('fixture-configured-silos');
  const listener = await peer(directory);
  atPeer(input, listener.port);
  try {
    const run = checkWithIdentity(input, input.kubectl);
    await refused(run, scopeRefusal);
    assert.deepEqual(listener.storage.requests, []);
    assert.equal(listener.storage.objects.size, 0);
  } finally {
    await listener.close();
  }
}
test('storage refuses configured-silo grants before writing a marker',
  refusesConfiguredSiloAccess);

async function callerMadeRecordRefusesBeforeWrite() {
  const input = fixture();
  const before = matching.storage.requests.length;
  const evidence = Object.freeze({ success: true });
  const run = checkCnpgBackupReferences(input.backup, namespace, input.kubectl, { evidence });
  await refused(run, scopeRefusal);
  assert.equal(matching.storage.requests.length, before);
}
test('a caller-made success record refuses before marker writes', callerMadeRecordRefusesBeforeWrite);

/** Move the session token into its own Secret so that a test can change it independently. */
function separateToken(input: ReturnType<typeof fixture>)
{
  const identity = input.objects['backup-identity'];
  const copy = structuredClone(identity);
  copy.metadata.name = 'backup-session';
  copy.metadata.uid = 'backup-session-uid';
  const token = { ...copy, data: { SESSION_TOKEN: encoded(issuedToken) } };
  input.resources[token.metadata.name] = token;
  const data: Partial<typeof identity.data> = identity.data;
  delete data.SESSION_TOKEN;
  input.backup.s3Credentials.sessionToken = { name: token.metadata.name, key: 'SESSION_TOKEN' };
  return token;
}

async function separateTokenPasses() {
  const input = fixture();
  separateToken(input);
  const listener = await peer(directory);
  atPeer(input, listener.port);
  try {
    await checkWithIdentity(input);
    assert.deepEqual(listener.storage.requests, checkedRequests);
    assert.equal(listener.storage.objects.size, 0);
    function isToken(name: string) {
      return name === 'backup-session';
    }
    const tokenReads = input.reads.filter(isToken);
    assert.equal(tokenReads.length, 2);
  } finally {
    await listener.close();
  }
}
test('an independently owned token Secret passes and is rechecked', separateTokenPasses);

async function separateTokenChangeRefuses() {
  const input = fixture();
  const token = separateToken(input);
  const listener = await peer(directory);
  atPeer(input, listener.port);
  let deletes = 0;
  function change(method: string) {
    if (method !== 'DELETE') return;
    deletes += 1;
    if (deletes === 2) {
      token.metadata.resourceVersion = '2';
    }
  }
  listener.storage.state.onRequest = change;
  try {
    await refused(checkWithIdentity(input));
    assert.deepEqual(listener.storage.requests, checkedRequests);
  } finally {
    await listener.close();
  }
}
test('a changed separate token Secret refuses after marker cleanup', separateTokenChangeRefuses);

for (const field of ['annotation', 'owner'] as const) {
  async function separateTokenBoundaryRefuses() {
    const input = fixture();
    const token = separateToken(input);
    if (field === 'annotation') {
      token.metadata.annotations['opencrane.dev/backup-destination'] =
        's3://other-bucket/cnpg';
    } else {
      const [owner] = token.metadata.ownerReferences;
      assert.ok(owner);
      owner.uid = 'foreign-service';
    }
    const before = matching.storage.requests.length;
    await refused(checkWithIdentity(input), field === 'annotation' ? scopeRefusal : refusal);
    assert.equal(matching.storage.requests.length, before);
  }
  test(`a separate token Secret with a changed ${field} refuses`, separateTokenBoundaryRefuses);
}

for (const field of ['accessKeyId', 'secretAccessKey'] as const) {
  async function tokenAliasRefuses() {
    const input = fixture();
    input.backup.s3Credentials.sessionToken = input.backup.s3Credentials[field];
    const before = matching.storage.requests.length;
    await refused(checkWithIdentity(input));
    assert.equal(matching.storage.requests.length, before);
  }
  test(`a token reference cannot reuse the ${field} entry`, tokenAliasRefuses);
}

async function changedGenerationRefuses() {
  const input = fixture();
  const issued = await issueFor(input);
  input.objects['backup-identity'].metadata.resourceVersion = '2';
  const before = matching.storage.requests.length;
  const run = checkCnpgBackupReferences(input.backup, namespace, input.kubectl,
    { evidence: issued.evidence });
  await refused(run, scopeRefusal);
  assert.equal(matching.storage.requests.length, before);
}
test('a changed credential generation refuses before marker writes', changedGenerationRefuses);

async function changedTokenRefuses() {
  const input = fixture();
  input.objects['backup-identity'].data.SESSION_TOKEN = encoded('changed-token');
  const before = matching.storage.requests.length;
  await refused(checkWithIdentity(input), scopeRefusal);
  assert.equal(matching.storage.requests.length, before);
}
test('a changed session token refuses before marker writes', changedTokenRefuses);
