/** @file Describe the rows and totals Web shows when an administrator reviews a tool update. */

import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

type Catalogue = NonNullable<ToolPolicy['catalogue']>;
/** A saved tool with the revision used in the administrator's review. */
export type SavedTool = NonNullable<Catalogue['tools']>[number];

/** Classify each tool by its presence, saved revision and schema in the two catalogues. */
export const ToolChangeKind = {
  /** Both catalogues saved the same revision. */
  Unchanged: 'Unchanged',
  /** An input or output schema changed. */
  SchemaChanged: 'Schema changed',
  /** The revision changed without a schema change. */
  DetailsChanged: 'Details changed',
  /** The current catalogue lists a new tool. */
  Added: 'Added',
  /** The tool is absent from the current catalogue. */
  Removed: 'Removed',
} as const;

/** One tool and the evidence available on each side of the change. */
export interface ToolChangeRow {
  /** Match a tool across the two saved catalogues by name. */
  name: string;
  /** Identify which part of the tool changed, if any. */
  kind: typeof ToolChangeKind[keyof typeof ToolChangeKind];
  /** Summarise the original definition or explain its absence. */
  before: string;
  /** Summarise the proposed definition or explain its absence. */
  after: string;
  /** Show the saved choice and whether permission is paused for review. */
  access: string;
  /** List the changes an administrator needs to inspect. */
  fields: string[];
  /** Include the complete original definition when available. */
  fullBefore: string | null;
  /** Include the complete proposed definition when available. */
  fullAfter: string | null;
}

/** Summarise a pair of catalogues and say whether the member can review the whole change. */
export interface ToolComparison {
  /** Include each named tool once, even when its revision is unchanged. */
  rows: ToolChangeRow[];
  /** Count changes by tool so a single tool never increases two totals. */
  counts: {
    /** Count names found only in the current catalogue. */
    added: number;
    /** Count names found only in the previous catalogue. */
    removed: number;
    /** Count both schema and detail updates to existing tools. */
    changed: number;
  };
  /** Allow review only when the list has entries and all listed definitions are available. */
  reviewable: boolean;
}
