import type { FactSource } from './detail-sources.ts';

/** PostgreSQL returns bigint revisions as text. Older rows can lack revision, kind or pin. */
export type FactRow = {
  memory_id: string;
  revision: number | string | null;
  search_text: string | null;
  kind: string | null;
  pinned: boolean | null;
  expires_at: string | null;
  content_status: string;
  saved_at: string;
};

/** The page query checks for one more match without returning that fact’s text. */
export type PageRow = FactRow & { has_more: boolean };

/** Only a detail query may return the links behind a fact. */
export type DetailRow = FactRow & { sources: FactSource[] };
