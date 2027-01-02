/** @file Describe the rows and saved choices read for the nightly history. */
import type { z } from 'zod';

import type {
  memoryMaintenanceBoundDataSchema, memoryMaintenanceRecordedDataSchema,
} from '@opencrane/events-memory-records';
import type { memorySnapshot } from '@opencrane/memory-history';

import type { SavedRun } from '../history.types.ts';

type StoredBinding = z.input<typeof memoryMaintenanceBoundDataSchema>;

/** Hold the nightly settings saved for a collection, or empty values when there are none. */
export type BindingRow = {
  /** Give the saved settings before they are checked. */
  data: StoredBinding | null;
  /** Record when the settings were saved, to work out the first night they apply. */
  saved_at: string | null;
};

/** Describe a checked record of what was decided for one night. */
export type MaintenanceRun = z.output<typeof memoryMaintenanceRecordedDataSchema>;

/** Hold a saved nightly decision before it is checked. */
export type RunRecord = {
  /** Give the decision as stored in the read table. */
  data: z.input<typeof memoryMaintenanceRecordedDataSchema>;
};

/** Tie one reply to a single position and version of the read tables. */
export type Snapshot = Awaited<ReturnType<typeof memorySnapshot>>;

/** Tell a saved run from the empty row returned when the tables are current but hold no run. */
export type RunResult = SavedRun | {
  /** Mark that no run was found. */
  data: null;
};

/** Hold the details of a fact that decide whether it needs review. Its text stays encrypted. */
export type FactRow = {
  /** Identify the fact within its collection. */
  memory_id: string;
  /** Give the current revision as decimal text from PostgreSQL. */
  revision: string;
  /** Give the time after which the fact must no longer be used. */
  expires_at: string | null;
  /** Show whether the member chose to keep the fact at hand. */
  pinned: boolean;
  /** Give the event position of this revision as decimal text from PostgreSQL. */
  position: string;
  /** Show whether the text can still be read. */
  content_status: string;
  /** Measure the size of the encrypted text without opening it. */
  ciphertext: string;
};
