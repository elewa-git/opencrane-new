/** @file Describe the rows, page bounds and visible sources used to read saved facts. */

import type { z } from 'zod';

import type { memoryWrittenDataSchema } from '@opencrane/events-memory-records';
import type { MemoryOptions } from '@opencrane/memory/access/types';

/** Keep the exact event format when a reader asks about a fact's sources. */
export type FactSource = z.infer<typeof memoryWrittenDataSchema>['sources'][number];

/** A visible message must identify both the conversation and the original message. */
export type MessageSource = Extract<FactSource, {
  /** Check the requester's membership of this conversation before showing its message. */
  conversationId: string;
}>;

/** Read the saved position before using the rebuilt tables. */
export type SnapshotOptions = {
  /** Read the last event that belongs to the selected scope. */
  store: MemoryOptions['store'];
  /** Check where the projection has reached in that stream. */
  db: MemoryOptions['db'];
};

/** A page query must also name the silo in the cursor and the database lookup. */
export type PageOptions = SnapshotOptions & {
  /** Keep the result in the caller's installation. */
  silo: MemoryOptions['silo'];
};

/** Refuse a page assembled from two different versions of the projection. */
export type Snapshot = {
  /** Last saved event in this scope at the start of the read. */
  position: number;
  /** Identify the rebuild that supplied every row on this page. */
  generation: string;
};

/** Let a caller reserve room for its own reply without increasing the default page size. */
export type MemoryPageSettings = {
  /** Sign the cursor for this reader and its original search. */
  secret: string;
  /** Apply both limits to whole facts, including the space the next cursor needs. */
  bounds?: {
    /** Limit the number of facts returned in one reply. */
    pageFacts: number;
    /** Stop before a page exceeds this many encoded bytes. */
    pageBytes: number;
  };
};

/** PostgreSQL returns bigint revisions as text. Older rows can lack revision, kind or pin. */
export type FactRow = {
  /** Identify the fact within its scope. */
  memory_id: string;
  /** Identify the version the reader may cite. */
  revision: number | string | null;
  /** Retrieve text only when the content is available. */
  search_text: string | null;
  /** Distinguish a saved fact from a preference. */
  kind: string | null;
  /** Keep pinned facts first among equally exact matches. */
  pinned: boolean | null;
  /** Hide the fact after this time when an expiry is set. */
  expires_at: string | null;
  /** Check the stored content before exposing any text. */
  content_status: string;
  /** Show the time this revision was saved. */
  saved_at: string;
};

/** The page query checks for one more match without returning that fact’s text. */
export type PageRow = FactRow & {
  /** Issue another cursor if an extra match exists. */
  has_more: boolean;
};

/** Only a detail query may return the links behind a fact. */
export type DetailRow = FactRow & {
  /** Check each original message before including a link in the reply. */
  sources: FactSource[];
};
