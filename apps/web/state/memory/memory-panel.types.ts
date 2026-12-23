import type { MemoryRevision } from './memory-change.types';

/** Each review remembers its own return target, even for the same revision. */
export interface ForgetReview<Opener> extends MemoryRevision
{
  opener: Opener;
}
