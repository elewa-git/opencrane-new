import type { MemoryRevision } from './memory-change.types';

/** Each review remembers its own return target, even for the same revision. */
export interface ForgetReview<Opener> extends MemoryRevision
{
  opener: Opener;
}
export interface MemoryContext
{
  groupId: string | undefined;
  assistantId: string | undefined;
  requesterId: string | undefined;
  accessDenied: boolean;
}

const RequestState = {
  Applying: 'applying',
  Ready: 'ready',
  Unavailable: 'unavailable',
} as const;

export const ScopeState = {
  ...RequestState,
  Loading: 'loading',
  Access: 'access',
} as const;

export const ListState = {
  ...RequestState,
  Loading: 'loading',
  Empty: 'empty',
  Invalid: 'invalid',
  Conflict: 'conflict',
} as const;

export const DetailState = {
  ...RequestState,
  Idle: '',
  Missing: 'missing',
} as const;

export type ScopeState = typeof ScopeState[keyof typeof ScopeState];
export type ListState = typeof ListState[keyof typeof ListState];
export type DetailState = typeof DetailState[keyof typeof DetailState];
