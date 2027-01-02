/**
 * @file Keep the old access token when a renewal is about to delete the credential that held it.
 * A later revocation needs that token, because the provider may accept it until it expires.
 */
import { z } from 'zod';
import { retainedAccessStage } from './oauth-access-expiry.ts';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { ConnectionStage } from '@opencrane/secrets-stages/types';

type Custody = Pick<ReturnType<typeof connectionCustody>,
  'readRevocationMaterial' | 'stage' | 'recover' | 'readAttempt'>;
type Identity = Parameters<Custody['readRevocationMaterial']>[1];
const accessSchema = z.object({ access_token: z.string().regex(/^[\x21-\x7e]{1,4096}$/u) });

/** Require the exact private copy for this generation and expiry. */
export async function readRetainedAccess(custody: Pick<Custody, 'recover' | 'readAttempt'>,
  generation: ConnectionStage, expiresAt: number) {
  const stage = retainedAccessStage(generation, expiresAt);
  const recovered = await custody.recover(stage);
  if (recovered.status !== 'recovered' || !recovered.identity) {
    throw new Error('OAuth retained access unavailable');
  }
  const contents = await custody.readAttempt(stage, recovered.identity);
  if (contents === undefined) {
    throw new Error('OAuth retained access unavailable');
  }
  return accessSchema.parse(JSON.parse(contents)).access_token;
}

/** Save the still-live access token before deleting either old refresh-token copy. */
export async function retainAccessToken(custody: Custody, generation: ConnectionStage,
  identity: Identity, expiresAt: number) {
  const contents = await custody.readRevocationMaterial(generation, identity);
  if (contents === undefined) {
    // Require the earlier retained copy when deletion already removed the original.
    await readRetainedAccess(custody, generation, expiresAt);
    return;
  }
  const access = accessSchema.parse(JSON.parse(contents));
  const stage = retainedAccessStage(generation, expiresAt);
  const saved = await custody.stage(stage, JSON.stringify(access));
  if (!saved.identity || !['staged', 'recovered'].includes(saved.status)) {
    throw new Error('OAuth access retention unconfirmed');
  }
}
