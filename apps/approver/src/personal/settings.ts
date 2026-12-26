/** @file Validate the personal approval process without loading any Gateway or Budget settings. */

import { BlockList, isIP } from 'node:net';
import { basename } from 'node:path';

import type { Binding } from '@opencrane/authz/client';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { approvalServiceName } from '@opencrane/tools-credentials-approval/channel';
import {
  approvalFile, approvalSetting, approvalSettings,
} from '@opencrane/tools-credentials-approval/settings';

const loopback = '127.0.0.1';
const ipv4 = 'ipv4';
const ipv6 = 'ipv6';
const unspecified = new BlockList();
unspecified.addAddress('0.0.0.0', ipv4);
unspecified.addAddress('::', ipv6);
const projectionFiles = {
  ca: 'ca.crt',
  certificate: 'projection.crt',
  key: 'projection.key',
  seed: 'projection.seed',
} as const;
const projectionInbox = '_INBOX.projection';
const openFgaProtocols = new Set(['http:', 'https:']);
const rootPath = '/';
const openFgaId = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/u;
const invalidBinding = 'Invalid permission store binding';

/** Require the read-only projection identity supplied by the installation. */
function projection(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv
{
  const ca = approvalFile(env, 'NATS_CA_FILE');
  const certificate = approvalFile(env, 'NATS_CERT_FILE');
  const key = approvalFile(env, 'NATS_KEY_FILE');
  const seed = approvalFile(env, 'NATS_NKEY_SEED_FILE');
  if (basename(ca) !== projectionFiles.ca || basename(certificate) !== projectionFiles.certificate ||
      basename(key) !== projectionFiles.key || basename(seed) !== projectionFiles.seed ||
      env['NATS_INBOX_PREFIX'] !== projectionInbox)
    throw new Error('Personal approval requires the projection identity');

  return {
    NATS_URL: approvalSetting(env, 'NATS_URL'),
    NATS_CA_FILE: ca,
    NATS_CERT_FILE: certificate,
    NATS_KEY_FILE: key,
    NATS_NKEY_SEED_FILE: seed,
    NATS_INBOX_PREFIX: projectionInbox,
  };
}

/** Require one silo and an existing OpenFGA store and model at the configured origin. */
function permissions(
  env: NodeJS.ProcessEnv, setting: (env: NodeJS.ProcessEnv, name: string) => string,
): Binding
{
  const apiUrl = setting(env, 'OPENFGA_API_URL');
  const address = new URL(apiUrl);
  const storeId = setting(env, 'OPENFGA_STORE_ID');
  const authorizationModelId = setting(env, 'OPENFGA_MODEL_ID');
  if (!openFgaProtocols.has(address.protocol) || address.username || address.password ||
      address.pathname !== rootPath || address.search || address.hash ||
      !openFgaId.test(storeId) || !openFgaId.test(authorizationModelId))
    throw new Error(invalidBinding);
  const silo = recordIdSchema.parse(setting(env, 'SILO_ID'));
  return { silo, apiUrl, storeId, authorizationModelId };
}

/** Bind the private listener to one IP, never a wildcard or a DNS result. */
export function approvalAddress(address = loopback)
{
  const family = isIP(address);
  const protocol = family === 6 ? ipv6 : ipv4;
  if (!family || address.includes('%') || unspecified.check(address, protocol))
    throw new Error('Personal approval requires a single Pod address');
  return address;
}

/** Default to loopback only when neither of the two Kubernetes fields is present. */
function destination(env: NodeJS.ProcessEnv)
{
  const address = env['PERSONAL_APPROVAL_POD_IP'];
  const namespace = env['PERSONAL_APPROVAL_NAMESPACE'];
  if (address === undefined && namespace === undefined)
    return;
  if (!address || !namespace)
    throw new Error('Personal approval requires the Pod IP and namespace together');
  const service = approvalServiceName(namespace);
  return { address: approvalAddress(address), service };
}

/** Check all configuration before contacting the event log or opening a socket. */
export function personalSettings(env: NodeJS.ProcessEnv)
{
  const { port, paths } = approvalSettings(env);
  const target = destination(env);
  const binding = permissions(env, approvalSetting);
  return { port, paths, target, binding, nats: projection(env) };
}
