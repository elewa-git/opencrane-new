/** @file Describe the queue rows an operator can inspect or cancel. */
import type { z } from 'zod';

/** Identify the original job in a cancellation receipt. */
export type JobIdentity = {
  /** Identify the queue entry even if another job acts on the same stream. */
  id: string;
  /** Name the queue that delivered the original job. */
  name: string;
};

/** Describe a failed original without disclosing its output in an upgrade report. */
export type FailedJob = JobIdentity & {
  /** Name the stream when the queue used a key to keep related work in order. */
  stream: string | null;
};

/** Include the retry count and saved output when an operator explicitly lists failures. */
export type FailedJobDetails = FailedJob & {
  /** Count the retries already attempted by the queue. */
  retry_count: number;
  /** Keep the database's JSON value, including null if no output was recorded. */
  output: z.core.util.JSONType;
};
