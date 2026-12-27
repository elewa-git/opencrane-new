import type { computerCredentials } from '@opencrane/auth-computers/credentials';

/** Use the computer, turn and sequence verified together by the credential check. */
export type CheckedDecisionCredentials =
  Awaited<ReturnType<ReturnType<typeof computerCredentials>['check']>>;
