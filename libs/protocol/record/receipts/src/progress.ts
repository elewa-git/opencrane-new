/** @file Describe a recorded change and how far the reader and permissions have caught up. */

import { z } from 'zod';

/** A saved change still needs a separate check for the two updates. */
const saved = 'appended';
/** Each update can finish while the other is still applying. */
const progress = ['current', 'applying'] as const;

/** Check the state of the directory or permissions for a change already recorded. */
export const projectionState = z.enum(progress);

/** Confirm that the writer recorded a change, even if a reader still shows older data. */
export const appendStatusSchema = z.literal(saved);

/** Require separate progress for the visible content and the permissions used to read it. */
export const projectionProgressSchema = z.object({
  content: projectionState,
  iam: projectionState,
});
