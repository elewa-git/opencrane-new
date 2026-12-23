import type { z } from 'zod';
import { memberAccessApplyingSchema, type memberDirectorySchema } from '@opencrane/protocol';
import { GroupReply, type FailureKind } from './groups.types';

/** Keep only the checked rows, permission and counts returned for one page. */
export type MemberDirectory = z.output<typeof memberDirectorySchema>;
/** A new account can still be waiting for read access to apply. */
export const accessApplying = memberAccessApplyingSchema.shape.status.value;
/** Keep the original HTTP status when a request loses access. */
export type DirectoryResult = { kind: typeof GroupReply.Ok; value: MemberDirectory }
  | { kind: FailureKind; status: number }
  | { kind: typeof GroupReply.Unavailable | typeof accessApplying };
