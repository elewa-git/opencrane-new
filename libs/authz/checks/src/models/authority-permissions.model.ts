/** @file Describe the answers and lookups used to confirm access from the permission service. */
import type { memberAuthorisation } from '@opencrane/authz/members';
import type { PermissionStatus } from '@opencrane/authz/models/permission-status';

/** Keep a refusal separate from a permission service that could not answer. */
export type AuthorityPermission = {
  /** Show whether the permission service could answer at all. */
  status: typeof PermissionStatus[keyof typeof PermissionStatus];
  /** Give the answer. Rely on it only when the status is `ok`. */
  allowed: boolean;
};

/** Reuse permission answers across several checks, provided that they are confirmed again. */
export type AuthorityPermissions = Pick<ReturnType<typeof memberAuthorisation>,
  'check' | 'actsFor' | 'conversation' | 'use'> & {
  /** Add streams that can change these answers. */
  include: (...subjects: string[]) => void;
  /** Throw when access changed after the answers were read. */
  confirm: () => Promise<void>;
};
