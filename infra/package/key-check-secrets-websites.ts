/** @file Prepare four private website roles offline, before any Service receives a mount. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import type { WebsiteIdentity } from '@opencrane/computers-website-permissions/transport.types';

import { websiteInstallation } from '../dev-stack/key-check-certificates.ts';
import { packageRecord } from '../dev-stack/package-record.validator.ts';
import { immutableSecret } from './immutable-secret.ts';
import { pendingPair, requireRollbackWindow, stagedFingerprint } from './key-check-secrets.ts';

const admin = 'website-request-admin-api';
const gateway = 'website-request-agent-gateway';
const reviewer = 'website-approval-agent-gateway';
const approver = 'website-approval-approver';
const names = [admin, gateway, reviewer, approver];
const issuer = 'ca.crt';
const certificate = 'tls.crt';
const privateKey = 'tls.key';
const pinnedPeer = 'peer.crt';
const encoding = 'base64';
const absent = '';
const refused = 'Invalid website permission Secret';
const stagingMode = 0o700;
const receiptOptions = { mode: 0o600, flag: 'wx' };
const stored = z.object({
  immutable: z.literal(true),
  metadata: z.object({ name: z.string(), namespace: z.string() }),
  data: z.strictObject({
    [issuer]: z.base64(),
    [certificate]: z.base64(),
    [privateKey]: z.base64(),
    [pinnedPeer]: z.base64(),
  }),
});

type ReadSecret = (name: string) => Promise<string>;
type CreateSecret = (secret: ReturnType<typeof immutableSecret>) => Promise<void>;
type Roles = Map<string, WebsiteIdentity>;
type Installation = ReturnType<typeof websiteInstallation>;
type Pairs = Awaited<ReturnType<Installation['issue']>>;
type Receipt = { websitePermissionFingerprint: string };

/** Inspect all existing roles before deciding whether a missing one may be created. */
async function readRoles(namespace: string, read: ReadSecret)
{
  const roles = new Map<string, WebsiteIdentity>();
  for (const name of names)
  {
    const source = await read(name);
    if (source === absent)
      continue;
    const record = packageRecord(source, stored);
    assert(record.metadata.name === name && record.metadata.namespace === namespace, refused);
    const files = record.data;
    const ca = Buffer.from(files[issuer], encoding);
    const cert = Buffer.from(files[certificate], encoding);
    const key = Buffer.from(files[privateKey], encoding);
    const peer = Buffer.from(files[pinnedPeer], encoding);
    roles.set(name, { local: { ca, cert, key }, peer });
  }
  return roles;
}

/** Give each role its own key and only the opposite role's public certificate. */
function roleFiles(pairs: Pairs)
{
  const roles = new Map<string, WebsiteIdentity>();
  const { submission, approval } = pairs;
  roles.set(admin, { local: submission.client, peer: submission.listener.cert });
  roles.set(gateway, { local: submission.listener, peer: submission.client.cert });
  roles.set(reviewer, { local: approval.client, peer: approval.listener.cert });
  roles.set(approver, { local: approval.listener, peer: approval.client.cert });
  return roles;
}

/** Require each role's pinned peer to be the other role on this exact connection. */
function readPair(roles: Roles, sender: string, receiver: string)
{
  const client = roles.get(sender);
  const listener = roles.get(receiver);
  assert(client && listener, refused);
  assert(client.peer.equals(listener.local.cert), refused);
  assert(listener.peer.equals(client.local.cert), refused);
  return { client: client.local, listener: listener.local };
}

/** Bind the two verified connections to one installation using only public certificates. */
function checkRoles(installation: Installation, roles: Roles)
{
  const submission = readPair(roles, admin, gateway);
  const approval = readPair(roles, reviewer, approver);
  const pairs = { submission, approval };
  const expiresAt = installation.verify(pairs);
  requireRollbackWindow(expiresAt);
  const hash = createHash('sha256');
  hash.update(installation.id);
  for (const pair of [submission, approval])
  {
    hash.update(pair.client.ca);
    hash.update(pair.client.cert);
    hash.update(pair.listener.cert);
  }
  return { expiresAt, fingerprint: hash.digest('hex') };
}

/** Never continue an interrupted write if any existing immutable role differs. */
async function createMissing(namespace: string, roles: Roles, current: Roles, create: CreateSecret)
{
  for (const [name, found] of current)
  {
    assert(isDeepStrictEqual(found, roles.get(name)), refused);
  }
  for (const [name, identity] of roles)
  {
    if (current.has(name))
      continue;
    const data = {
      [issuer]: identity.local.ca.toString(encoding),
      [certificate]: identity.local.cert.toString(encoding),
      [privateKey]: identity.local.key.toString(encoding),
      [pinnedPeer]: identity.peer.toString(encoding),
    };
    const role = immutableSecret(name, data);
    const secret = { ...role, metadata: { name, namespace } };
    await create(secret);
  }
}

/** Prepare a verified namespace's roles through offline callbacks. Never open a listener. */
export function websitePermissionSecrets(namespace: string, namespaceUid: string)
{
  const installation = websiteInstallation(namespace, namespaceUid);

  /** Read all four roles against the selected public receipt without issuing replacements. */
  async function readPinned(read: ReadSecret, receipt: Receipt)
  {
    const roles = await readRoles(namespace, read);
    const checked = checkRoles(installation, roles);
    assert(checked.fingerprint === receipt.websitePermissionFingerprint, refused);
    return checked.expiresAt;
  }

  /** Keep a private staged copy until all four immutable roles have been read back. */
  async function install(directory: string, read: ReadSecret, create: CreateSecret): Promise<Receipt>
  {
    const path = join(directory, 'package-website-' + installation.id);
    const receipt = path + '.fingerprint';
    const current = await readRoles(namespace, read);
    const pending = await pendingPair(path);
    const recorded = await stagedFingerprint(receipt);
    if (current.size > 0 && !pending)
    {
      const existing = checkRoles(installation, current);
      assert(existing.fingerprint === recorded, refused);
      return { websitePermissionFingerprint: existing.fingerprint };
    }
    if (!pending)
    {
      assert(recorded === undefined, refused);
      await mkdir(path, { mode: stagingMode });
    }
    const pairs = await installation.issue(path);
    const roles = roleFiles(pairs);
    const expected = checkRoles(installation, roles);
    if (recorded === undefined)
    {
      assert(current.size === 0, refused);
      await writeFile(receipt, expected.fingerprint, receiptOptions);
    }
    else
    {
      assert(expected.fingerprint === recorded, refused);
    }
    await createMissing(namespace, roles, current, create);
    const saved = await readRoles(namespace, read);
    assert(isDeepStrictEqual(saved, roles), refused);
    await rm(path, { recursive: true });
    return { websitePermissionFingerprint: expected.fingerprint };
  }

  return { install, readPinned };
}
