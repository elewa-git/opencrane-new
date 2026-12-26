/** @file Load one side of the private approval exchange before serving a member request. */

import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute, normalize } from 'node:path';

import { ApprovalIdentity, approvalUnavailable } from './approval.ts';
import type { ApprovalCredentials } from './approval.types.ts';

const maximumPort = 65_535;
const purposes = {
  [ApprovalIdentity.Gateway]: '1.3.6.1.5.5.7.3.2',
  [ApprovalIdentity.Approver]: '1.3.6.1.5.5.7.3.1',
} as const;

/** Report a missing setting by name without including its value. */
export function approvalSetting(env: NodeJS.ProcessEnv, name: string)
{
  const value = env[name];
  if (!value || value.trim() !== value)
    throw new Error('Personal approval requires ' + name);
  return value;
}

/** Prevent relative secret locations from depending on the working directory. */
export function approvalFile(env: NodeJS.ProcessEnv, name: string)
{
  const path = approvalSetting(env, name);
  if (!isAbsolute(path) || normalize(path) !== path)
    throw new Error('Invalid file location for ' + name);
  return path;
}

/** Require a dedicated port and the three files mounted for this service alone. */
export function approvalSettings(env: NodeJS.ProcessEnv)
{
  const value = approvalSetting(env, 'PERSONAL_APPROVAL_PORT');
  const port = Number(value);
  if (!/^[1-9]\d*$/u.test(value) || port > maximumPort)
    throw new Error('Invalid personal approval port');
  const paths = {
    ca: approvalFile(env, 'PERSONAL_APPROVAL_CA_FILE'),
    cert: approvalFile(env, 'PERSONAL_APPROVAL_CERT_FILE'),
    key: approvalFile(env, 'PERSONAL_APPROVAL_KEY_FILE'),
  };
  return { port, paths };
}

/** Enforce the certificate lifetime at startup as well as during each TLS exchange. */
function current(certificate: X509Certificate, now: number)
{
  return certificate.validFromDate.getTime() <= now && now < certificate.validToDate.getTime();
}

/** Check the lifetime, TLS purpose and private key before any attempt to connect. */
export async function approvalCredentials(
  paths: ReturnType<typeof approvalSettings>['paths'], role: keyof typeof purposes,
): Promise<ApprovalCredentials>
{
  const ca = await readFile(paths.ca);
  const cert = await readFile(paths.cert);
  const key = await readFile(paths.key);
  const authority = new X509Certificate(ca);
  const identity = new X509Certificate(cert);
  const now = Date.now();
  if (!current(authority, now) || !current(identity, now) ||
      identity.keyUsage?.length !== 1 || identity.keyUsage[0] !== purposes[role] ||
      !identity.checkPrivateKey(createPrivateKey(key)))
    throw new Error(approvalUnavailable);
  return { ca, cert, key };
}
