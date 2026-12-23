import type { MemoryRevision } from '../../../../state/memory/memory-change.types';

/** Return focus to the control that opened this particular review. */
export interface ForgetTarget extends MemoryRevision
{
  opener: HTMLElement;
}
