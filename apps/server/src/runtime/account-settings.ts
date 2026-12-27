/** @file Give each personal account route only the store operations it uses. */

import type {
  AccountRouteOptions, GroupOptions, PersonalKeyOptions, PersonalOAuthDependencies,
  PersonalOAuthOptions,
} from '@opencrane/tools-accounts/options';
import { connectionServices, profileLock } from '@opencrane/tools-accounts/personal/setup';
import type { PersonalKeyDependencies } from '@opencrane/tools-credentials-personal/save.types';

/** Keep the store as the receiver of stage without giving the key form a read operation. */
function keySubmission(service: PersonalKeyDependencies): PersonalKeyDependencies
{
  const stage = service.custody.stage.bind(service.custody);
  const verify = service.verify.bind(service);
  const db = profileLock(service.db);
  return { custody: { stage }, db, verify };
}

/** Give the consent flow its own attempt operations, separate from token renewal. */
function providerSignIn(service: PersonalOAuthDependencies): PersonalOAuthDependencies
{
  const store = service.custody;
  const custody = {
    prepareAttempt: store.prepareAttempt.bind(store),
    readAttempt: store.readAttempt.bind(store),
    recover: store.recover.bind(store),
    claimSend: store.claimSend.bind(store),
    stage: store.stage.bind(store),
  };
  const db = profileLock(service.db);
  if (service.network)
    return { custody, db, network: service.network };
  return { custody, db };
}

/** Keep account changes out of the options shared by member and permission readers. */
export function accountMembership(options: GroupOptions)
{
  const { silo, store, binding, db, feed } = options;
  return { silo, store, binding, db, feed };
}

/** Let readers check which forms can be offered without passing either credential store. */
export function accountReaders(options: GroupOptions): GroupOptions
{
  const member = accountMembership(options);
  const services = connectionServices(options);
  return { ...member, ...services };
}

/** Select separate settings for readers and both forms before building Server. */
export function accountRoutes(options: AccountRouteOptions)
{
  const readers = accountReaders(options);
  const keys: PersonalKeyOptions = accountMembership(options);
  const oauth: PersonalOAuthOptions = accountMembership(options);
  if (readers.loadOAuthConfiguration)
  {
    keys.loadOAuthConfiguration = readers.loadOAuthConfiguration;
    oauth.loadOAuthConfiguration = readers.loadOAuthConfiguration;
  }
  if (readers.personalOAuth)
    keys.personalOAuth = readers.personalOAuth;
  if (options.personalKeys)
    keys.personalKeys = keySubmission(options.personalKeys);
  if (options.personalOAuth)
    oauth.personalOAuth = providerSignIn(options.personalOAuth);
  return { memberReads: readers, personalKeySettings: keys, personalOAuthSettings: oauth };
}
