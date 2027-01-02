/** @file Describe the assistants and grants compared during a member access review. */
import type { assistantCreatedDataSchema } from '@opencrane/events-agents';
import type { grantGivenDataSchema } from '@opencrane/events-grants';
import type { StoredEvent } from '@opencrane/event-store/contract';

/** Give the details recorded when an assistant was created. */
export type Assistant = ReturnType<typeof assistantCreatedDataSchema.parse>;
/** Give the details recorded when access to a resource was granted. */
export type Grant = ReturnType<typeof grantGivenDataSchema.parse>;
/** Keep the latest grant or revocation together with the event that proves it. */
export type GrantFact = {
  /** Give the saved event, which also shows whether access was granted or revoked. */
  record: StoredEvent;
  /** Name the resource and its recipient. */
  grant: Pick<Grant, 'resourceType' | 'resourceId' | 'granteeId' | 'granteeKind'>;
};
