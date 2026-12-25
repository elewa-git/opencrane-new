/** @file Suggest sign-in or consent for a tool server after the chat reader checks eligibility. */
import { PersonalConnectionReason } from '@opencrane/protocol/personal-connections';
import type { PersonalConnectionNeed as Hint } from '@opencrane/protocol/personal-connections/types';

import type { Candidate } from './options.types.ts';
import { personalConnectionMethod, type ConnectionSetup } from './personal-connection-setup.ts';

/** Only offer connection or consent when the app has a working sign-in method. */
export async function personalConnectionHint(setup: ConnectionSetup, server: Candidate,
  reason?: Hint['reason']): Promise<Hint>
{
  const { serverId, connectionId } = server;
  const hint = { serverId, name: server.serverInfo?.name ?? serverId };
  const unavailable = { ...hint, reason: PersonalConnectionReason.setup_required };
  if (reason === PersonalConnectionReason.setup_required || !connectionId)
    return unavailable;

  // The consent editor needs the same settings as a new connection.
  const target = { serverId, connectionId };
  const method = await personalConnectionMethod(setup, target);
  if (!method)
    return unavailable;
  if (reason)
    return { ...hint, reason };
  return hint;
}
