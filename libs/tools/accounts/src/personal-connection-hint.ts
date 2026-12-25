/** @file Suggest sign-in or consent for a tool server after the chat reader checks eligibility. */
import type { PersonalConnectionNeed as Hint } from '@opencrane/protocol/personal-connections/types';

import type { Candidate } from './options.types.ts';
import { personalConnectionMethod, type ConnectionSetup } from './personal-connection-setup.ts';

/** Only offer connection or consent when the app has a working sign-in method. */
export async function personalConnectionHint(setup: ConnectionSetup, server: Candidate,
  reason?: Hint['reason']): Promise<Hint> {
  const { serverId, connectionId } = server;
  const hint = { serverId, name: server.serverInfo?.name ?? serverId };
  // The consent editor needs the same settings as a new connection.
  if (reason === 'setup_required' || !connectionId ||
      !await personalConnectionMethod(setup, { serverId, connectionId })) {
    return { ...hint, reason: 'setup_required' };
  }
  return reason ? { ...hint, reason } : hint;
}
