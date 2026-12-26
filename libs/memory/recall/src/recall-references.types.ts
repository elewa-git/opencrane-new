import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import type { memorySnapshot } from '@opencrane/memory-history';
import type { MemoryReferenceFact } from '@opencrane/memory-recorded-facts/memory-lineage.types';

export type Options = Pick<MemoryOptions, 'db' | 'silo' | 'store' | 'keyDirectory'>;
export type Snapshot = Awaited<ReturnType<typeof memorySnapshot>>;
export type Selected = { memoryId: string; revision: number; reason?: string };
export type Batch = { options: Options; scope: Scope; snapshot: Snapshot; deadline: number };
export type Fact = MemoryReferenceFact & { count: number; erased: boolean; forgotten: boolean };

/** PostgreSQL can return revision and stream positions as decimal text. */
type Position = string | number;

/** A reference check needs the status and owner but no fact text. */
export type FactRow = {
  memory_id: string;
  revision: Position;
  owner_id: string;
  scope_kind: Scope['scopeKind'];
  expires_at: string | null;
  content_status: string;
  dependency_count: number;
  forgotten: boolean;
  position: Position;
};

/** Keep the dependency revision separate from the revision that used it. */
export type LinkRow = {
  memory_id: string;
  revision: Position;
  dependency_id: string;
  dependency_revision: Position;
};

/** Bind a page of ids, the page size and the last link seen by the reader. */
export type LinkParameter = string | number | string[];
