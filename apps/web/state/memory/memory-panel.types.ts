/** @file Describe the active Memory visit and the independent results shown in the panel. */
import type { MemoryRevision } from './requests/memory-change.types';

/** Each review remembers its own return target, even for the same revision. */
export interface ForgetReview<Opener> extends MemoryRevision
{
  /** Return focus to this control if the review closes without removing the fact. */
  opener: Opener;
}
/** Identify the session whose permissions govern the visit. */
export interface MemoryContext
{
  /** Limit discovery to the current group when one is selected. */
  groupId: string | undefined;
  /** Include collections for this assistant when permitted. */
  assistantId: string | undefined;
  /** Discard the previous visit when the person requesting access changes. */
  requesterId: string | undefined;
  /** Clear protected state and do not request data while access is refused. */
  accessDenied: boolean;
}

/** Use the same outcomes when a collection, page or detail is being read. */
const RequestState = {
  /** Wait briefly while Server applies a permission change. */
  Applying: 'applying',
  /** The current request produced a usable reply. */
  Ready: 'ready',
  /** The request failed without confirming that access was refused. */
  Unavailable: 'unavailable',
} as const;

/** Represent discovery of the collections this person may read. */
export const ScopeState = {
  ...RequestState,
  /** Wait for a list of permitted collections. */
  Loading: 'loading',
  /** Show the access refusal after clearing private content. */
  Access: 'access',
} as const;

/** Choose the message or results shown beside the search field. */
export const ListState = {
  ...RequestState,
  /** Wait for the current page of facts. */
  Loading: 'loading',
  /** The current search has no matching facts. */
  Empty: 'empty',
  /** Ask the person to change a rejected search. */
  Invalid: 'invalid',
  /** Discard a stale cursor and reload the first page. */
  Conflict: 'conflict',
} as const;

/** Decide whether a detail dialog has a fact to show. */
export const DetailState = {
  ...RequestState,
  /** No detail result is being displayed. */
  Idle: '',
  /** The requested fact is no longer available. */
  Missing: 'missing',
} as const;

/** Restrict scope discovery to its defined states. */
export type ScopeState = typeof ScopeState[keyof typeof ScopeState];
/** Restrict page reads to their defined states. */
export type ListState = typeof ListState[keyof typeof ListState];
/** Restrict detail reads to their defined states. */
export type DetailState = typeof DetailState[keyof typeof DetailState];
