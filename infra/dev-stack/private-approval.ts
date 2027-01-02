/** @file Select one approval path for Agent Gateway before opening the personal key listener. */

import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { ApproveIdentity } from '@opencrane/tools-credentials-approval/approval.types';
import { ApprovalIdentity } from '@opencrane/tools-credentials-approval/channel';
import {
  approvalCredentials, approvalSetting, approvalSettings,
} from '@opencrane/tools-credentials-approval/settings';

import { remoteApproval } from '../../apps/agent-gateway/src/credentials/approval.ts';
import { personalKeyApproval } from '../../apps/approver/src/personal-key.ts';

const reportGatewayExit = '--report-gateway-exit';
const forwardCommands = '--forward-gateway-commands';
const approvalPrefix = 'PERSONAL_APPROVAL_';

/** Keep the packaged launch distinct from Compose, regardless of the selected model provider. */
export function privateLaunch(args: readonly string[])
{
  const packaged = args.includes(reportGatewayExit);
  const forward = args.includes(forwardCommands);
  if (packaged && forward)
    throw new Error('A packaged Gateway cannot forward Compose commands');
  return { packaged, forward };
}

/** Prevent settings intended for the packaged service from silently selecting local checks. */
function approvalVariable(name: string)
{
  return name.startsWith(approvalPrefix);
}

/** Require a dedicated client identity for a packaged Gateway and never retry a refusal locally. */
export async function gatewayApproval(
  env: NodeJS.ProcessEnv, args: readonly string[], store: EventStore, binding: Binding,
): Promise<ApproveIdentity>
{
  const { packaged } = privateLaunch(args);
  if (!packaged) {
    const names = Object.keys(env);
    if (names.some(approvalVariable))
      throw new Error('Remote approval settings require the packaged Gateway');
    return personalKeyApproval(store, binding);
  }
  if (!env['GATEWAY_KEY_CHECK_PORT'] || env['PERSONAL_APPROVAL_POD_IP'] !== undefined)
    throw new Error('A packaged Gateway requires its own personal key port and the Approver Service');
  const namespace = approvalSetting(env, 'PERSONAL_APPROVAL_NAMESPACE');
  const { paths, port } = approvalSettings(env);
  const credentials = await approvalCredentials(paths, ApprovalIdentity.Gateway);
  return remoteApproval(store, binding.silo, port, credentials, namespace);
}
