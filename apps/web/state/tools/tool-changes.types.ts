import type { ToolPolicy } from '@opencrane/protocol';

type Catalogue = NonNullable<ToolPolicy['catalogue']>;
/** A saved tool with the revision used in the administrator's review. */
export type SavedTool = NonNullable<Catalogue['tools']>[number];

/** Name each comparison once for the rows and their summary. */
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
  name: string;
  kind: typeof ToolChangeKind[keyof typeof ToolChangeKind];
  before: string;
  after: string;
  access: string;
  fields: string[];
  fullBefore: string | null;
  fullAfter: string | null;
}

/** Summarise a pair of catalogues and say whether the member can review the whole change. */
export interface ToolComparison {
  rows: ToolChangeRow[];
  counts: { added: number; removed: number; changed: number };
  reviewable: boolean;
}
