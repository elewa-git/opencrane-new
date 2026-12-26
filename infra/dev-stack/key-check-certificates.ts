/** @file Issue the private TLS identities for Server to submit a personal key to Agent Gateway. */
import assert from 'node:assert/strict';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, mkdtemp, open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { privateCertificateIssuer } from '../../apps/ops/src/provisioning/openssl.ts';
import { issueCertificate } from '@opencrane/secrets-certificates/issue';

const issuer = 'CN=opencrane-key-check';
const client = 'CN=opencrane-server';
const listener = 'CN=opencrane-agent-gateway';
const clientAuth = '1.3.6.1.5.5.7.3.2';
const serverAuth = '1.3.6.1.5.5.7.3.1';
const keyEncoding = 'pkcs8';
const privateKeyFormat = { format: 'pem', type: keyEncoding } as const;
const issuerDays = 3650;
const leafDays = 365;
const directoryName = 'gateway-key-check';
const clientName = 'server';
const listenerName = 'gateway';
const privateMode = 0o600;
const directoryMode = 0o700;
const permissions = 0o777;
const maxPemBytes = 16 * 1024;
const missing = 'ENOENT';
const refused = 'Invalid private key check credentials';

type Material = { ca: Buffer; cert: Buffer; key: Buffer };

/** Reject a wrong, expired or not yet valid identity before giving either process a key. */
function checkIdentity(cert: X509Certificate, subject: string)
{
  const now = Date.now();
  assert(cert.subject === subject, refused);
  assert(cert.validFromDate.getTime() <= now && now < cert.validToDate.getTime(), refused);
}

/** Reject a second trust root or key appended to the one certificate expected in a role file. */
function certificate(pem: Buffer)
{
  const parsed = new X509Certificate(pem);
  assert(parsed.toString() === pem.toString(), refused);
  return parsed;
}

/** Require the pinned issuer, a matching private key and exactly one permitted TLS use. */
function checkLeaf(
  authority: X509Certificate,
  role: Material,
  subject: string,
  purpose: string,
)
{
  const leaf = certificate(role.cert);
  checkIdentity(leaf, subject);
  assert(!leaf.ca && leaf.checkIssued(authority) && leaf.verify(authority.publicKey), refused);
  assert(leaf.keyUsage?.length === 1 && leaf.keyUsage[0] === purpose, refused);
  const key = createPrivateKey(role.key);
  assert(key.export(privateKeyFormat) === role.key.toString(), refused);
  assert(leaf.checkPrivateKey(key), refused);
  return leaf;
}

/** Verify the complete pair before reusing it from a stack directory or two role Secrets. */
export function verifyKeyCheckCredentials(server: Material, gateway: Material)
{
  const authority = certificate(server.ca);
  checkIdentity(authority, issuer);
  assert(authority.ca && authority.verify(authority.publicKey), refused);
  assert(server.ca.equals(gateway.ca), refused);
  const peer = checkLeaf(authority, server, client, clientAuth);
  const endpoint = checkLeaf(authority, gateway, listener, serverAuth);
  assert(!peer.publicKey.equals(endpoint.publicKey), refused);
  assert(endpoint.checkIP('127.0.0.1') && endpoint.checkHost('agent-gateway'), refused);
  return Math.min(authority.validToDate.getTime(), peer.validToDate.getTime(),
    endpoint.validToDate.getTime());
}

/** Create a dedicated authority in private scratch space, unrelated to the NATS issuer. */
async function issuePair(scratch: string)
{
  const runOpenSsl = privateCertificateIssuer(scratch);
  await runOpenSsl('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
    '-nodes', '-keyout', join(scratch, 'ca.key'), '-out', join(scratch, 'ca.crt'),
    '-days', String(issuerDays), '-subj', '/' + issuer,
    '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0',
    '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
  const shared = 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n';
  const clientExtensions = shared + 'extendedKeyUsage=clientAuth\n';
  const serverExtensions = shared + 'extendedKeyUsage=serverAuth\n' +
    'subjectAltName=IP:127.0.0.1,DNS:agent-gateway\n';
  const request = { days: leafDays, extensions: clientExtensions };
  const response = { days: leafDays, extensions: serverExtensions };
  await issueCertificate(runOpenSsl, scratch, clientName, '/' + client, request);
  await issueCertificate(runOpenSsl, scratch, listenerName, '/' + listener, response);
}

/** Publish only the two leaf pairs and public CA together. Never retain the signing key. */
async function createPair(destination: string)
{
  const scratch = await mkdtemp(destination + '-issuer-');
  try
  {
    await issuePair(scratch);
    const prepared = join(scratch, 'prepared');
    await mkdir(prepared, { mode: directoryMode });
    const outputs = ['ca.crt', 'server.crt', 'server.key', 'gateway.crt', 'gateway.key'];
    for (const file of outputs)
    {
      const target = join(prepared, file);
      await copyFile(join(scratch, file), target);
      await chmod(target, privateMode);
    }
    await rename(prepared, destination);
  }
  finally
  {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Refuse a symlink, shared key or oversized substitute before reading any credential bytes. */
async function privateFile(path: string)
{
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try
  {
    const details = await file.stat();
    assert(details.isFile() && details.nlink === 1 && details.uid === process.getuid!(), refused);
    assert((details.mode & permissions) === privateMode && details.size <= maxPemBytes, refused);
    return await file.readFile();
  }
  finally
  {
    await file.close();
  }
}

/** Return the files for one process without giving it the other role's credentials. */
function settings(root: string, role: string)
{
  return {
    GATEWAY_KEY_CHECK_CA_FILE: join(root, 'ca.crt'),
    GATEWAY_KEY_CHECK_CERT_FILE: join(root, role + '.crt'),
    GATEWAY_KEY_CHECK_KEY_FILE: join(root, role + '.key'),
  };
}

/** Give the two development processes different leaf files with the same trust anchor. */
export function keyCheckFiles(directory: string)
{
  const root = join(directory, directoryName);
  return { server: settings(root, clientName), gateway: settings(root, listenerName) };
}

/** Read one identity through the same paths that the development service receives. */
async function material(paths: ReturnType<typeof settings>): Promise<Material>
{
  const ca = await privateFile(paths.GATEWAY_KEY_CHECK_CA_FILE);
  const cert = await privateFile(paths.GATEWAY_KEY_CHECK_CERT_FILE);
  const key = await privateFile(paths.GATEWAY_KEY_CHECK_KEY_FILE);
  return { ca, cert, key };
}

/** On first start issue both roles. Refuse an incomplete installation instead of replacing trust. */
export async function ensureKeyCheckCredentials(directory: string)
{
  const root = join(directory, directoryName);
  try
  {
    const details = await lstat(root);
    assert(details.isDirectory() && details.uid === process.getuid!(), refused);
    assert((details.mode & permissions) === directoryMode, refused);
  }
  catch (error)
  {
    if (!(error instanceof Error && 'code' in error && error.code === missing))
      throw error;
    await createPair(root);
  }
  const paths = keyCheckFiles(directory);
  const server = await material(paths.server);
  const gateway = await material(paths.gateway);
  verifyKeyCheckCredentials(server, gateway);
  return { server, gateway };
}
