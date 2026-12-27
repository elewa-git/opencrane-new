import type { connectionCustody } from './connection-custody.ts';
import type { ConnectionStage } from '@opencrane/secrets-stages/stage';
type Custody = Pick<ReturnType<typeof connectionCustody>, 'stage'>;

/** Return only a confirmed identity and keep storage errors out of the response. */
export async function stageMaterial(custody: Custody, stage: ConnectionStage, material: string)
{
  try {
    const result = await custody.stage(stage, material);
    if ((result.status === 'staged' || result.status === 'recovered') && result.identity) {
      return result.identity;
    }
  } catch (error) {
    // Hide adapter errors because a transport error can contain the supplied material.
    throw new Error('Connection custody unavailable', { cause: error });
  }
  throw new Error('Connection custody unavailable');
}
