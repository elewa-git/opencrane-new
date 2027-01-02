/** @file Issue separate TLS identities for personal keys, websites and Budget operations. */
import assert from 'node:assert/strict';
import { createHash, type KeyObject, X509Certificate } from 'node:crypto';
import { chmod, copyFile, lstat, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  BudgetCommandIdentity, budgetServiceName, SettlementIdentity, UsageIdentity,
} from '@opencrane/budgets-commands/transport';
import { WebsiteRole, WebsiteService } from '@opencrane/computers-website-permissions/roles';
import { websiteAddress } from '@opencrane/computers-website-permissions/settings';
import { issueCertificate } from '@opencrane/secrets-certificates/issue';
import {
  permissionMask, readStagedPem, singlePrivateKey, stagedPemMode,
} from '@opencrane/secrets-certificates/peers';
import { ApprovalIdentity, approvalServiceName } from '@opencrane/tools-credentials-approval/channel';

import { privateCertificateIssuer } from '../../apps/ops/src/provisioning/openssl.ts';

const gateway = ApprovalIdentity.Gateway;
const submission = {
  issuer: 'CN=opencrane-key-check',
  directory: 'gateway-key-check',
  client: 'CN=opencrane-server',
  clientName: 'server',
  listener: gateway,
  listenerName: 'gateway',
  host: 'agent-gateway',
  local: true,
};
const approval = {
  issuer: ApprovalIdentity.Authority,
  directory: 'personal-key-approval',
  client: gateway,
  clientName: 'gateway',
  listener: ApprovalIdentity.Approver,
  listenerName: 'approver',
  host: 'approver',
  local: true,
};
const budgetCommand = {
  issuer: BudgetCommandIdentity.Authority,
  directory: 'budget-command',
  client: BudgetCommandIdentity.Gateway,
  clientName: 'gateway',
  listener: BudgetCommandIdentity.Writer,
  listenerName: 'writer',
  host: 'budget',
  local: true,
};
const settlement = {
  issuer: SettlementIdentity.Authority,
  directory: 'budget-settlement',
  client: SettlementIdentity.Dispatcher,
  clientName: 'dispatcher',
  listener: SettlementIdentity.Writer,
  listenerName: 'writer',
  host: 'budget',
  local: true,
};
const usage = {
  issuer: UsageIdentity.Authority,
  directory: 'budget-usage',
  client: UsageIdentity.Gateway,
  clientName: 'gateway',
  listener: UsageIdentity.Writer,
  listenerName: 'writer',
  host: 'budget',
  local: true,
};
const websiteRequest = {
  directory: 'website-request',
  client: WebsiteRole.Admin,
  clientName: 'admin',
  listener: WebsiteRole.Gateway,
  listenerName: 'gateway',
  host: WebsiteService.Gateway,
  local: true,
} as const;
const websiteApproval = {
  directory: 'website-approval',
  client: WebsiteRole.Reviewer,
  clientName: 'gateway',
  listener: WebsiteRole.Approver,
  listenerName: 'approver',
  host: WebsiteService.Approver,
  local: true,
} as const;
const adminWebsiteTest = {
  ...websiteRequest,
  issuer: 'CN=opencrane-test-website-request',
} as const;
const approvalWebsiteTest = {
  ...websiteApproval,
  issuer: 'CN=opencrane-test-website-approval',
} as const;
type WebsiteRoles = typeof websiteRequest | typeof websiteApproval;
type BudgetRoles = typeof budgetCommand | typeof settlement | typeof usage;
type WebsiteTestRoles = typeof adminWebsiteTest | typeof approvalWebsiteTest;
type Roles = typeof submission | typeof approval | BudgetRoles | ReturnType<typeof websiteRoles>;

const clientAuth = '1.3.6.1.5.5.7.3.2';
const serverAuth = '1.3.6.1.5.5.7.3.1';
const issuerDays = 3650;
const leafDays = 365;
const directoryMode = 0o700;
const missing = 'ENOENT';
const localNames = 'IP:127.0.0.1,DNS:';
const serviceName = 'DNS:';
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
  const key = singlePrivateKey(role.key, refused);
  assert(leaf.checkPrivateKey(key), refused);
  return leaf;
}

/** Verify the complete pair before reusing it from a stack directory or two role Secrets. */
export function verifyKeyCheckCredentials(server: Material, gateway: Material)
{
  return verifyPair(submission, server, gateway);
}

/** Require the designated roles, authority and endpoint for this operation alone. */
function verifyPair(roles: Roles, client: Material, listener: Material)
{
  const authority = certificate(client.ca);
  checkIdentity(authority, roles.issuer);
  assert(authority.ca && authority.verify(authority.publicKey), refused);
  assert(client.ca.equals(listener.ca), refused);
  const peer = checkLeaf(authority, client, roles.client, clientAuth);
  const endpoint = checkLeaf(authority, listener, roles.listener, serverAuth);
  assert(!peer.publicKey.equals(endpoint.publicKey), refused);
  assert(endpoint.checkHost(roles.host), refused);
  if (roles.local)
    assert(endpoint.checkIP('127.0.0.1'), refused);
  else
    assert(endpoint.subjectAltName === serviceName + roles.host, refused);
  return Math.min(authority.validToDate.getTime(), peer.validToDate.getTime(),
    endpoint.validToDate.getTime());
}

/** Create a dedicated authority in private scratch space, unrelated to the NATS issuer. */
async function issuePair(scratch: string, roles: Roles)
{
  const runOpenSsl = privateCertificateIssuer(scratch);
  await runOpenSsl('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
    '-nodes', '-keyout', join(scratch, 'ca.key'), '-out', join(scratch, 'ca.crt'),
    '-days', String(issuerDays), '-subj', '/' + roles.issuer,
    '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0',
    '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
  const shared = 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n';
  const clientExtensions = shared + 'extendedKeyUsage=clientAuth\n';
  const addresses = roles.local ? localNames : serviceName;
  const serverExtensions = shared + 'extendedKeyUsage=serverAuth\n' +
    'subjectAltName=' + addresses + roles.host + '\n';
  const request = { days: leafDays, extensions: clientExtensions };
  const response = { days: leafDays, extensions: serverExtensions };
  await issueCertificate(runOpenSsl, scratch, roles.clientName, '/' + roles.client, request);
  await issueCertificate(runOpenSsl, scratch, roles.listenerName, '/' + roles.listener, response);
}

/** Publish only the two leaf pairs and public CA together. Never retain the signing key. */
async function createPair(destination: string, roles: Roles)
{
  const scratch = await mkdtemp(destination + '-issuer-');
  try
  {
    await issuePair(scratch, roles);
    const prepared = join(scratch, 'prepared');
    await mkdir(prepared, { mode: directoryMode });
    const { clientName, listenerName } = roles;
    const outputs = [
      'ca.crt', clientName + '.crt', clientName + '.key',
      listenerName + '.crt', listenerName + '.key',
    ];
    for (const file of outputs)
    {
      const target = join(prepared, file);
      await copyFile(join(scratch, file), target);
      await chmod(target, stagedPemMode);
    }
    await rename(prepared, destination);
  }
  finally
  {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Select just one leaf pair and its public authority. */
function files(root: string, role: string)
{
  const ca = join(root, 'ca.crt');
  const cert = join(root, role + '.crt');
  const key = join(root, role + '.key');
  return { ca, cert, key };
}

/** Keep the existing settings exclusive to the candidate handoff. */
function settings(root: string, role: string)
{
  const paths = files(root, role);
  return {
    GATEWAY_KEY_CHECK_CA_FILE: paths.ca,
    GATEWAY_KEY_CHECK_CERT_FILE: paths.cert,
    GATEWAY_KEY_CHECK_KEY_FILE: paths.key,
  };
}

/** Give the two development processes different leaf files with the same trust anchor. */
export function keyCheckFiles(directory: string)
{
  const root = join(directory, submission.directory);
  const server = settings(root, submission.clientName);
  const gateway = settings(root, submission.listenerName);
  return { server, gateway };
}

/** Read one identity through the same paths that the development service receives. */
async function material(paths: ReturnType<typeof files>): Promise<Material>
{
  const ca = await readStagedPem(paths.ca, refused);
  const cert = await readStagedPem(paths.cert, refused);
  const key = await readStagedPem(paths.key, refused);
  return { ca, cert, key };
}

/** Refuse an incomplete installation instead of replacing trust. */
async function provision(directory: string, roles: Roles)
{
  const root = join(directory, roles.directory);
  try
  {
    const details = await lstat(root);
    assert(details.isDirectory() && details.uid === process.getuid!(), refused);
    assert((details.mode & permissionMask) === directoryMode, refused);
  }
  catch (error)
  {
    if (!(error instanceof Error && 'code' in error && error.code === missing))
      throw error;
    await createPair(root, roles);
  }
  const client = await material(files(root, roles.clientName));
  const listener = await material(files(root, roles.listenerName));
  verifyPair(roles, client, listener);
  return { client, listener };
}

/** Give Server a client certificate and Agent Gateway a listener for candidate keys. */
export async function ensureKeyCheckCredentials(directory: string)
{
  const pair = await provision(directory, submission);
  return { server: pair.client, gateway: pair.listener };
}

/** Use only the verified installation namespace in a packaged service certificate. */
function approvalRoles(namespace?: string): Roles
{
  if (namespace === undefined)
    return approval;
  const host = approvalServiceName(namespace);
  return { ...approval, host, local: false };
}

/** Verify the two private role Secrets before selecting a packaged release. */
export function verifyApprovalCredentials(namespace: string, gateway: Material, approver: Material)
{
  return verifyPair(approvalRoles(namespace), gateway, approver);
}

/** Give only Agent Gateway the client identity accepted for a reference check by Approver. */
export async function ensureApprovalCredentials(directory: string, namespace?: string)
{
  const roles = approvalRoles(namespace);
  const pair = await provision(directory, roles);
  return { gateway: pair.client, approver: pair.listener };
}

/** Keep the Budget ports on the same Service while binding each to a distinct issuer. */
function budgetPair(directory: string, roles: BudgetRoles, namespace?: string)
{
  if (namespace === undefined)
    return provision(directory, roles);
  const named = { ...roles, host: budgetServiceName(namespace), local: false };
  return provision(directory, named);
}

/** Issue the Gateway and Budget roles under a new authority dedicated to spending changes. */
export async function ensureBudgetCommandCredentials(directory: string, namespace?: string)
{
  const pair = await budgetPair(directory, budgetCommand, namespace);
  return { gateway: pair.client, writer: pair.listener };
}

/** Issue a separate pair for the dispatcher and Budget listener in isolated settlement tests. */
export async function ensureSettlementCredentials(directory: string, namespace?: string)
{
  const pair = await budgetPair(directory, settlement, namespace);
  return { dispatcher: pair.client, writer: pair.listener };
}

/** Give the isolated usage reporter its own short-lived pair of private identities. */
export async function ensureUsageCredentials(directory: string, namespace?: string)
{
  const pair = await budgetPair(directory, usage, namespace);
  return { gateway: pair.client, writer: pair.listener };
}

/** Give each test listener either its own private Service name or a loopback address. */
function websiteRoles(roles: WebsiteTestRoles, namespace?: string)
{
  if (namespace === undefined)
    return roles;
  return websiteService(roles, namespace, roles.issuer);
}

/** Keep service names and role purposes identical across disposable and offline certificates. */
function websiteService(roles: WebsiteRoles, namespace: string, issuer: string)
{
  const target = { service: roles.host, namespace };
  const host = websiteAddress(target);
  return { ...roles, issuer, host, local: false } as const;
}

/** Require independent keys for both authorities and each of the four private roles. */
function separateWebsiteKeys(certificates: Buffer[])
{
  const checked: KeyObject[] = [];
  for (const bytes of certificates)
  {
    const key = certificate(bytes).publicKey;
    for (const previous of checked)
    {
      assert(!key.equals(previous), refused);
    }
    checked.push(key);
  }
}

/** Scope the website authorities to a verified namespace, including after slot reuse. */
export function websiteInstallation(namespace: string, namespaceUid: string)
{
  assert(typeof namespace === 'string', refused);
  assert(typeof namespaceUid === 'string' && namespaceUid.trim().length > 0, refused);
  const identity = createHash('sha256');
  identity.update(namespace + ':' + namespaceUid);
  const id = identity.digest('hex');
  // Leave room for the role in the certificate's common name.
  const issuerSuffixLength = 32;
  const suffix = id.slice(0, issuerSuffixLength);
  const requestIssuer = 'CN=opencrane-website-request-' + suffix;
  const approvalIssuer = 'CN=opencrane-website-approval-' + suffix;
  const request = websiteService(websiteRequest, namespace, requestIssuer);
  const approval = websiteService(websiteApproval, namespace, approvalIssuer);

  /** Give the two Gateway roles independent keys, signers and permitted peers. */
  async function issue(directory: string)
  {
    const submission = await provision(directory, request);
    const review = await provision(directory, approval);
    return { submission, approval: review };
  }

  /** Check the installed roles together before accepting the earliest expiry. */
  function verify(pairs: Awaited<ReturnType<typeof issue>>)
  {
    const sender = pairs.submission;
    const reviewer = pairs.approval;
    const submitted = verifyPair(request, sender.client, sender.listener);
    const reviewed = verifyPair(approval, reviewer.client, reviewer.listener);
    const certificates = [
      sender.client.ca, sender.client.cert, sender.listener.cert,
      reviewer.client.ca, reviewer.client.cert, reviewer.listener.cert,
    ];
    separateWebsiteKeys(certificates);
    return Math.min(submitted, reviewed);
  }
  return { id, issue, verify };
}

/** Issue two separate test authorities. Delete all files before handing any roles to a test. */
export async function temporaryWebsiteCredentials(namespace?: string)
{
  const prefix = join(tmpdir(), 'website-permissions-');
  const directory = await mkdtemp(prefix);
  try
  {
    const adminPair = websiteRoles(adminWebsiteTest, namespace);
    const approverPair = websiteRoles(approvalWebsiteTest, namespace);
    const submission = await provision(directory, adminPair);
    const approval = await provision(directory, approverPair);
    return { submission, approval };
  }
  finally
  {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }
}

/** Sign additional test leaves with the same disposable authority to isolate each role check. */
export async function alternativeWebsiteLeaves(namespace: string)
{
  const prefix = join(tmpdir(), 'website-leaf-tests-');
  const directory = await mkdtemp(prefix);
  try
  {
    const roles = websiteRoles(adminWebsiteTest, namespace);
    await issuePair(directory, roles);
    const issuer = privateCertificateIssuer(directory);

    /** Protect each file like the installed role before loading the isolated test identity. */
    async function readRole(name: string)
    {
      const paths = files(directory, name);
      await chmod(paths.ca, stagedPemMode);
      await chmod(paths.cert, stagedPemMode);
      await chmod(paths.key, stagedPemMode);
      return material(paths);
    }

    /** Let the tests vary one purpose, caller or address without retaining the signing key. */
    async function issue(name: string, subject: string, extensions: string)
    {
      const constraints = 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n';
      const options = { extensions: constraints + extensions };
      await issueCertificate(issuer, directory, name, '/' + subject, options);
      return readRole(name);
    }

    const client = await readRole(roles.clientName);
    const listener = await readRole(roles.listenerName);
    verifyPair(roles, client, listener);
    const callerUse = 'extendedKeyUsage=clientAuth\n';
    const listenUse = 'extendedKeyUsage=serverAuth\nsubjectAltName=DNS:';
    const address = listenUse + roles.host;
    const dualUse = 'extendedKeyUsage=clientAuth,serverAuth\nsubjectAltName=DNS:' + roles.host;
    const anyHost = listenUse + '*.' + namespace + '.svc';
    const otherHost = address + ',DNS:approver.' + namespace + '.svc';
    const withLoopback = address + ',IP:127.0.0.1';
    const otherClient = await issue('extra-admin', roles.client, callerUse);
    const otherListener = await issue('extra-gateway', roles.listener, address);
    const wrongRole = await issue('wrong-role', WebsiteRole.Reviewer, callerUse);
    const multipleUses = await issue('dual', roles.listener, dualUse);
    const wildcard = await issue('wildcard', roles.listener, anyHost);
    const extraIp = await issue('loopback', roles.listener, withLoopback);
    const otherService = await issue('other-host', roles.listener, otherHost);
    return {
      client, listener, otherClient, otherListener, wrongRole, multipleUses, wildcard,
      extraIp, otherService,
    };
  }
  finally
  {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }
}
