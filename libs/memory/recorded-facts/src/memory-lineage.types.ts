/** @file Describe the saved metadata needed to follow a fact through its revisions. */
import type { MemoryIdentity, memoryValueEventSchema } from '@opencrane/events/memory';

/** Identify exactly one revision of a fact within its scope. */
export type Reference = Pick<MemoryIdentity, 'scopeId' | 'memoryId' | 'revision'>;
/** Describe whether a caller can still rely on this revision. */
export type Status = 'current' | 'erased' | 'superseded' | 'invalid';
/** Keep only a validated write or correction from the event log. */
export type Write = ReturnType<typeof memoryValueEventSchema.parse>;
/** Consult the fact key during delivery or check recorded events alone. */
export type Custody = 'event-only' | {
  /** Read the state of the key for this exact revision. */
  status: (identity: MemoryIdentity) => 'available' | 'destroyed' | 'missing';
};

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
export type Lookup = (memoryId: string) => MemoryReferenceFact | 'erased' | 'superseded' | undefined;
