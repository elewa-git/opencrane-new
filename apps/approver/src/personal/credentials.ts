/** @file Refuse a stale or misplaced approval certificate before announcing readiness. */

import { X509Certificate } from 'node:crypto';

import type { ApprovalCredentials } from '@opencrane/tools-credentials-approval/approval.types';
import { ApprovalIdentity, approvalUnavailable } from '@opencrane/tools-credentials-approval/channel';
import { approvalCredentials } from '@opencrane/tools-credentials-approval/settings';

import { approvalAddress, type personalSettings } from './settings.ts';

/** Load only this listener's key and its dedicated installation authority. */
export async function personalCredentials(
  settings: ReturnType<typeof personalSettings>,
): Promise<ApprovalCredentials>
{
  const { paths, target } = settings;
  const credentials = await approvalCredentials(paths, ApprovalIdentity.Approver);
  const listener = new X509Certificate(credentials.cert);
  if (target) {
    if (listener.subjectAltName !== 'DNS:' + target.service)
      throw new Error(approvalUnavailable);
  } else if (!listener.checkIP(approvalAddress())) {
    throw new Error(approvalUnavailable);
  }
  return credentials;
}
