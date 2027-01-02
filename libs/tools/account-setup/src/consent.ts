/** @file Select the store operations available to the personal OAuth sign-in form. */

import type { PersonalOAuthDependencies } from '@opencrane/tools-accounts/options';

type AttemptStore = PersonalOAuthDependencies['custody'];

/** Preserve the original store as the receiver without exposing renewal or dispatch methods. */
export function consentOperations(store: AttemptStore): AttemptStore
{
  return {
    prepareAttempt: store.prepareAttempt.bind(store),
    readAttempt: store.readAttempt.bind(store),
    recover: store.recover.bind(store),
    claimSend: store.claimSend.bind(store),
    stage: store.stage.bind(store),
  };
}
