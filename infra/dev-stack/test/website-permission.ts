/** @file Connect the website permission operations only for tests on a disposable silo. */
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { onTestFinished } from 'vitest';

import type { Binding } from '@opencrane/authz/client';
import { configuredWebsiteClient } from '@opencrane/computers-website-permissions/configuration';
import { WebsiteRole, WebsiteService } from '@opencrane/computers-website-permissions/roles';
import { mountedWebsiteIdentity, websiteAddress } from '@opencrane/computers-website-permissions/settings';
import { websiteHandler } from '@opencrane/computers-website-permissions/transport';
import type {
  WebsiteEndpoint, WebsiteIdentity,
} from '@opencrane/computers-website-permissions/transport.types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type {
  CheckWebsitePermission,
} from '@opencrane/protocol-computers-destinations/approval.types';

import { startWebsiteGateway } from '../../../apps/agent-gateway/src/permissions/website-listener.ts';
import { websitePermission } from '../../../apps/agent-gateway/src/permissions/websites.ts';
import { startPrivateHttps } from '../../../apps/agent-gateway/src/private-http.ts';
import { startWebsiteApprover } from '../../../apps/approver/src/permissions/website-listener.ts';
import { websiteApproval } from '../../../apps/approver/src/permissions/websites.ts';
import { temporaryWebsiteCredentials } from '../key-check-certificates.ts';

/** Give each test listener its own Gateway and Approver with access to the shared policy history. */
export function testWebsitePermission(store: EventStore, binding: Binding)
{
  const approve = websiteApproval(store, binding);
  return websitePermission(binding.silo, approve);
}

/** Use the private HTTPS listener with one disposable identity and exactly one operation. */
export async function websiteEndpoint(
  identity: WebsiteIdentity, check: CheckWebsitePermission, target: WebsiteEndpoint,
)
{
  const { handle, tls } = websiteHandler(identity, check, target);
  const listener = await startPrivateHttps(0, handle, tls);
  onTestFinished(listener.close);
  const address = new URL(listener.url);
  address.hostname = websiteAddress(target);
  return { url: address.origin, close: listener.close };
}

/** Clear the disposable Secret as soon as this participant has checked both certificates. */
async function checkedRole(
  identity: WebsiteIdentity, target: WebsiteEndpoint, role: (typeof WebsiteRole)[keyof typeof WebsiteRole],
)
{
  const mounted = await websiteRoleVolume(identity);
  try
  {
    return await mountedWebsiteIdentity(mounted.root, target, role);
  }
  finally
  {
    await mounted.close();
  }
}

/** Supply only the expected public peer to each participant and keep every key with its owner. */
async function websiteRoles(namespace?: string)
{
  const { submission, approval } = await temporaryWebsiteCredentials(namespace);
  const admin = { local: submission.client, peer: submission.listener.cert };
  const receive = { local: submission.listener, peer: submission.client.cert };
  const refer = { local: approval.client, peer: approval.listener.cert };
  const review = { local: approval.listener, peer: approval.client.cert };

  const location = namespace === undefined ? {} : { namespace };
  const pod = namespace === undefined ? {} : { namespace, address: '127.0.0.1' };
  const gateway = { ...location, service: WebsiteService.Gateway };
  const approver = { ...location, service: WebsiteService.Approver };
  const gatewayListener = await checkedRole(receive, gateway, WebsiteRole.Gateway);
  const approverListener = await checkedRole(review, approver, WebsiteRole.Approver);
  const adminClient = await checkedRole(admin, gateway, WebsiteRole.Admin);
  const gatewayClient = await checkedRole(refer, approver, WebsiteRole.Reviewer);
  const listener = { ...pod, identity: gatewayListener, port: 0 };
  const terminal = { ...pod, identity: approverListener, port: 0 };
  const entry = { ...location, identity: adminClient };
  const referral = { ...location, identity: gatewayClient };
  return { listener, terminal, entry, referral };
}

/** Register each test socket for independent shutdown, even when a later startup fails. */
async function connectGateway(
  silo: string, roles: Awaited<ReturnType<typeof websiteRoles>>, port: number,
)
{
  const referral = { ...roles.referral, port };
  const gateway = await startWebsiteGateway(silo, roles.listener, referral);
  onTestFinished(gateway.close);
  const admin = { ...roles.entry, port: gateway.port };
  return { admin, gateway };
}

/** Exercise both app listeners with the silo's actual policy and permission checks. */
export async function testWebsiteServices(store: EventStore, binding: Binding, namespace?: string)
{
  const roles = await websiteRoles(namespace);
  const approver = await startWebsiteApprover(store, binding, roles.terminal);
  onTestFinished(approver.close);
  const services = await connectGateway(binding.silo, roles, approver.port);
  return { ...services, approver };
}

/** Delay or substitute the final decision while keeping Gateway's actual listener and client. */
export async function websiteChannels(
  silo: string, approve: CheckWebsitePermission, namespace?: string,
)
{
  const roles = await websiteRoles(namespace);
  const location = namespace === undefined ? {} : { namespace };
  const destination = { service: WebsiteService.Approver, ...location };
  const approver = await websiteEndpoint(roles.terminal.identity, approve, destination);
  const port = Number(new URL(approver.url).port);
  const { admin } = await connectGateway(silo, roles, port);
  const check = configuredWebsiteClient(admin, WebsiteService.Gateway);
  return { check };
}

/** Model one immutable Kubernetes Secret. Only this role's private key belongs in its directory. */
export async function websiteRoleVolume(identity: WebsiteIdentity)
{
  const base = await realpath(tmpdir());
  const root = await mkdtemp(join(base, 'website-role-'));
  const generation = '..2026_10_01_00_00_00.123456789';
  const revision = join(root, generation);
  const active = '..data';
  const files = {
    'ca.crt': identity.local.ca,
    'tls.crt': identity.local.cert,
    'tls.key': identity.local.key,
    'peer.crt': identity.peer,
  };

  /** Erase the whole role, including the private key, even if preparation fails. */
  async function close()
  {
    const options = { force: true, recursive: true };
    await rm(root, options);
  }

  try
  {
    await mkdir(revision);
    for (const [name, bytes] of Object.entries(files))
    {
      const file = join(revision, name);
      const permissions = { mode: 0o440 };
      await writeFile(file, bytes, permissions);
      await chmod(file, permissions.mode);
      await symlink(join(active, name), join(root, name));
    }
    await symlink(generation, join(root, active));
    return { root, revision, close };
  }
  catch (error)
  {
    await close();
    throw error;
  }
}
