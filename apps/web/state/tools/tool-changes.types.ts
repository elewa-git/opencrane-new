import type { ToolPolicy } from '@opencrane/protocol';

type Catalogue = NonNullable<ToolPolicy['catalogue']>;
/** A saved tool with the revision used in the administrator's review. */
export type SavedTool = NonNullable<Catalogue['tools']>[number];

/** One tool and the evidence available on each side of the change. */
export interface ToolChangeRow {
  name: string;
  kind: 'Unchanged' | 'Schema changed' | 'Details changed' | 'Added' | 'Removed';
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
