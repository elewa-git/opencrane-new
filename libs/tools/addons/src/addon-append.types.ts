/** @file Keep each add-on decision tied to the review the administrator accepted. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';

/** Describe the conditional append after the command fields have passed validation. */
export interface AddonAppend {
  /** Record the person making the request or deciding it. */
  event: EventEnvelope;
  /** Require the request stream to remain at this position. */
  expectedSequence: number;
  /** Recheck this tool revision before saving a decision to add it. */
  reviewedTool?: {
    /** Identify the registered service the administrator selected. */
    serverId: string;
    /** Bind acceptance to the last checked policy event. */
    sequence: number
  } | undefined;
}
