/** @file Describe a fact considered for a preview and the turn that would receive it. */
import type { z } from 'zod';
import type { Scope } from '@opencrane/memory/access/types';
import type { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import type { memoryRights } from '@opencrane/models-decisions-memory/context';

import type { candidateSchema } from '../preview-schemas.ts';

/** Identify the turn, its people and its computer, as established from saved events. */
export type Claims = Parameters<typeof memoryRights>[2];

/** Reuse permission answers already obtained while preparing the same turn. */
export type Permissions = Parameters<typeof memoryRights>[7];

/** Hold a fact that may be shown to the turn. Its text is still encrypted at this point. */
export type Candidate = {
  /** Name the collection that holds the fact. */
  scope: Scope;
  /** Keep the checked row, including the encrypted text and its key. */
  saved: z.infer<typeof candidateSchema>;
  /** Check that this revision and the facts behind it are still current. */
  references: ReturnType<typeof memoryReferences>;
};

/** Hold one fact as the assistant would read it. This contains private text. */
export type PreviewRecord = {
  /** Name the collection that holds the fact. */
  scopeId: string;
  /** Identify the fact within its collection. */
  memoryId: string;
  /** Name the revision shown, so a later change can withdraw it. */
  revision: number;
  /** Tell the assistant whether this is a preference or a fact. */
  kind: Candidate['saved']['kind'];
  /** Give the decrypted text. Never log or save it. */
  text: string;
};
