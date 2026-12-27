/** @file Keep the mounted credential store private while Server prepares personal account settings. */

import { connectionCustodyFromFile } from '@opencrane/secrets/connection-custody-file';
import { personalOAuthRefresh } from '@opencrane/tools-accounts-personal/refresh';

import { consentOperations } from './consent.ts';
import type { AccountSetup, RenewalSettings } from './open.types.ts';

/** Leave account setup disabled for a missing mount. Fail startup for damaged settings. */
export async function openAccountSetup(filename: string): Promise<AccountSetup | undefined>
{
  const mounted = await connectionCustodyFromFile(filename);
  if (!mounted)
    return undefined;
  const custody = mounted;
  const consent = consentOperations(custody);
  const key = { stage: consent.stage };

  /** Let the renewal worker select its private operations without handing them to Server. */
  function renewal(settings: RenewalSettings)
  {
    const options = { ...settings, custody };
    return personalOAuthRefresh(options);
  }

  return { key, consent, renewal };
}
