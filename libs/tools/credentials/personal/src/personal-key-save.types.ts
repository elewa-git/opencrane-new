/** @file Keep private key material separate from the command that identifies the member's profile. */

import type { z } from 'zod';

import type { Db } from '@opencrane/projections/db';
import type { personalKeyCommandSchema } from '@opencrane/protocol/personal-connections';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { CheckPersonalKey } from '@opencrane/tools-credentials-verification/check.types';

/** Give the save operation only the services it needs to check and store a personal key. */
export interface PersonalKeyDependencies
{
  /** Store a verified key and return its private reference. */
  custody: Pick<ReturnType<typeof connectionCustody>, 'stage'>;
  /** Lock the profile while checking and replacing its key. */
  db: Pick<Db, 'lock'>;
  /** Ask Gateway to verify the candidate before allowing it into storage. */
  verify: CheckPersonalKey;
}

type SubmittedKey = z.infer<typeof personalKeyCommandSchema>;

/** Bind the checked member request to the route and the time allowed to append its event. */
export interface PersonalKeyCommand extends Omit<SubmittedKey, 'material'>
{
  /** Identify the registered MCP whose identity tool may receive this key. */
  serverId: string;
  /** Choose the member's profile on this MCP. */
  profileId: string;
  /** Refuse to record the change after this Unix timestamp in milliseconds. */
  appendUntil: number;
}

/** Keep the candidate out of command metadata while verifying the account. */
export interface PersonalKeySaveInput
{
  /** Describe the requested creation or rotation and the expected profile revision. */
  command: PersonalKeyCommand;
  /** Give the identity check and secret store the unrecorded credential. */
  material: string;
}
