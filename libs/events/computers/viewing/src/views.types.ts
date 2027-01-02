/** @file Give callers the exact reasons accepted on desktop stop and refusal records. */
import type { ViewRefusal, ViewStop } from './views.ts';

/** Identify why a session ended after the viewer was admitted. */
export type ViewStopReason = typeof ViewStop[keyof typeof ViewStop];

/** Identify why a desktop request failed before any session started. */
export type ViewRefusalReason = typeof ViewRefusal[keyof typeof ViewRefusal];
