/** @file Validate the personal approval process without loading any Gateway or Budget settings. */

import { BlockList, isIP } from 'node:net';
import { basename, isAbsolute, normalize } from 'node:path';

import type { Binding } from '@opencrane/authz/client';
import { approvalServiceName } from '@opencrane/tools-credentials-approval/channel';
import { keyCheckReference } from '@opencrane/tools-credentials-verification/check';

const loopback = '127.0.0.1';
const maximumPort = 65_535;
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

/** Report a missing setting by name without including its value. */
function required(env: NodeJS.ProcessEnv, name: string)
{
  const value = env[name];
  if (!value || value.trim() !== value)
    throw new Error('Personal approval requires ' + name);
  return value;
}

/** Prevent relative secret locations from depending on the working directory. */
function file(env: NodeJS.ProcessEnv, name: string)
{
  const path = required(env, name);
  if (!isAbsolute(path) || normalize(path) !== path)
    throw new Error('Invalid file location for ' + name);
  return path;
}

/** Require the read-only projection identity supplied by the installation. */
function projection(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv
{
  const ca = file(env, 'NATS_CA_FILE');
  const certificate = file(env, 'NATS_CERT_FILE');
  const key = file(env, 'NATS_KEY_FILE');
  const seed = file(env, 'NATS_NKEY_SEED_FILE');
  if (basename(ca) !== projectionFiles.ca || basename(certificate) !== projectionFiles.certificate ||
      basename(key) !== projectionFiles.key || basename(seed) !== projectionFiles.seed ||
      env['NATS_INBOX_PREFIX'] !== projectionInbox)
    throw new Error('Personal approval requires the projection identity');

  return {
    NATS_URL: required(env, 'NATS_URL'),
    NATS_CA_FILE: ca,
    NATS_CERT_FILE: certificate,
    NATS_KEY_FILE: key,
    NATS_NKEY_SEED_FILE: seed,
    NATS_INBOX_PREFIX: projectionInbox,
  };
}

/** Require one silo and an existing OpenFGA store and model at the configured origin. */
function permissions(env: NodeJS.ProcessEnv): Binding
{
  const apiUrl = required(env, 'OPENFGA_API_URL');
  const address = new URL(apiUrl);
  const storeId = required(env, 'OPENFGA_STORE_ID');
  const authorizationModelId = required(env, 'OPENFGA_MODEL_ID');
  if (!openFgaProtocols.has(address.protocol) || address.username || address.password ||
      address.pathname !== rootPath || address.search || address.hash ||
      !openFgaId.test(storeId) || !openFgaId.test(authorizationModelId))
    throw new Error(invalidBinding);
  const silo = keyCheckReference.shape.silo.parse(required(env, 'SILO_ID'));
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
  const value = required(env, 'PERSONAL_APPROVAL_PORT');
  const port = Number(value);
  if (!/^[1-9]\d*$/u.test(value) || port > maximumPort)
    throw new Error('Invalid personal approval port');
  const paths = {
    ca: file(env, 'PERSONAL_APPROVAL_CA_FILE'),
    cert: file(env, 'PERSONAL_APPROVAL_CERT_FILE'),
    key: file(env, 'PERSONAL_APPROVAL_KEY_FILE'),
  };
  return { port, paths, target: destination(env), binding: permissions(env), nats: projection(env) };
}
