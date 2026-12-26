/** @file Refuse a stale or misplaced approval certificate before announcing readiness. */

import { X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import type { ApprovalCredentials } from '@opencrane/tools-credentials-approval/approval.types';
import { approvalUnavailable } from '@opencrane/tools-credentials-approval/channel';

import { approvalAddress, type personalSettings } from './settings.ts';

const listenerPurpose = '1.3.6.1.5.5.7.3.1';

/** Enforce the certificate lifetime at startup as well as during each TLS exchange. */
function current(certificate: X509Certificate, now: number)
{
  return certificate.validFromDate.getTime() <= now && now < certificate.validToDate.getTime();
}

/** Load only this listener's key and its dedicated installation authority. */
export async function personalCredentials(
  settings: ReturnType<typeof personalSettings>,
): Promise<ApprovalCredentials>
{
  const { paths, target } = settings;
  const ca = await readFile(paths.ca);
  const cert = await readFile(paths.cert);
  const key = await readFile(paths.key);
  const authority = new X509Certificate(ca);
  const listener = new X509Certificate(cert);
  const now = Date.now();
  if (!current(authority, now) || !current(listener, now) ||
      listener.keyUsage?.length !== 1 || listener.keyUsage[0] !== listenerPurpose)
    throw new Error(approvalUnavailable);
  if (target) {
    if (listener.subjectAltName !== 'DNS:' + target.service)
      throw new Error(approvalUnavailable);
  } else if (!listener.checkIP(approvalAddress())) {
    throw new Error(approvalUnavailable);
  }
  return { ca, cert, key };
}
