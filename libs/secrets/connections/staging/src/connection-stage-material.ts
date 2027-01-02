/** @file Hand a verified storage identity back to the command that saved the credential. */

import { CustodyStatus } from '@opencrane/secrets-stages/values';
import type { ConnectionStage } from '@opencrane/secrets-stages/types';

import type { connectionCustody } from '@opencrane/secrets/connection-custody';

type Custody = Pick<ReturnType<typeof connectionCustody>, 'stage'>;

/** Return only a confirmed identity and keep storage errors out of the response. */
export async function stageMaterial(custody: Custody, stage: ConnectionStage, material: string)
{
  try {
    const result = await custody.stage(stage, material);
    const saved = result.status === CustodyStatus.Staged || result.status === CustodyStatus.Recovered;
    if (saved && result.identity) {
      return result.identity;
    }
  } catch (error) {
    // Hide adapter errors because a transport error can contain the supplied material.
    throw new Error('Connection custody unavailable', { cause: error });
  }
  throw new Error('Connection custody unavailable');
}
