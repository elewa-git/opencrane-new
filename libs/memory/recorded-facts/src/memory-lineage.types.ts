/** @file Describe the saved metadata needed to follow a fact through its revisions. */
import type { MemoryIdentity, memoryValueEventSchema } from '@opencrane/events-memory-records';
import type { memoryKeys } from '@opencrane/projections-memory-key-custody';
import type { Reference } from './memory-context-fold.types.ts';

/** Distinguish the supplied revision from a changed, forgotten or unsupported fact. */
export const RevisionStatus = {
  /** This revision and every supporting fact are current. */
  Current: 'current',
  /** A deletion or destroyed key hides this fact. */
  Erased: 'erased',
  /** The supplied revision has been replaced. */
  Superseded: 'superseded',
  /** The revision, its scope or its supporting facts cannot be confirmed. */
  Invalid: 'invalid',
} as const;

/** Rebuild recorded history without consulting live revision keys. */
export const eventOnly = 'event-only';

/** Describe whether a caller can still rely on this revision. */
export type Status = typeof RevisionStatus[keyof typeof RevisionStatus];

/** Keep an earlier write hidden once a deletion or replacement has been recorded. */
export type HiddenStatus = typeof RevisionStatus.Erased | typeof RevisionStatus.Superseded;

/** Keep only a validated write or correction from the event log. */
export type Write = ReturnType<typeof memoryValueEventSchema.parse>;

/** Consult the fact key during delivery or check recorded events alone. */
export type Custody = typeof eventOnly | Pick<ReturnType<typeof memoryKeys>, 'status'>;

/** Keep only the metadata needed to decide whether a revision may be used. */
export type MemoryReferenceFact = {
  /** Identify the revision and the key used for this write. */
  identity: MemoryIdentity;
  /** Expire at this time, or keep the fact until it changes when null. */
  expiresAt: string | null;
  /** Check every supporting revision before using this one. */
  dependencies: Reference[];
};

/** Look up a fact or the reason it was hidden, without returning its text. */
export type Lookup = (memoryId: string) => MemoryReferenceFact | HiddenStatus | undefined;
