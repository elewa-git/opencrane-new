/** @file Name the saved records that link an approval to the routine run it stopped. */
import type { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';

/** Point to the saved approval event that a routine stop gives as its cause. */
export type Cause = {
  /** Require this exact event at the position below. */
  eventId: string;
  /** Read the event at this position in the event log. */
  position: number;
};
/** Describe the routine run that was waiting for the approval. */
export type Run = NonNullable<RoutineState['activeRun']>;
/** Describe the tool request that the routine's owner was asked to approve. */
export type Request = ReturnType<typeof toolApprovalRequestedDataSchema.parse>;
