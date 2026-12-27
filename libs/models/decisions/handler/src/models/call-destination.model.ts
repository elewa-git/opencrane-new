/** @file Describe where a permission request asked its call to go. */
import type { decisionRoute } from '@opencrane/models-decisions-turn-claims/token';

/** Name where the request asked to go: a model, a tool or a personal plan. */
export type Destination = NonNullable<ReturnType<typeof decisionRoute>>;
