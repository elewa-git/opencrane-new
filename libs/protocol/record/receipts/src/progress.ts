/** @file Describe a recorded change and how far the reader and permissions have caught up. */

import { z } from 'zod';

/** A saved change still needs a separate check for the two updates. */
export const saved = 'appended';
/** Each update can finish while the other is still applying. */
const progress = ['current', 'applying'] as const;

/** Check the state of the directory or permissions for a change already recorded. */
export const projectionState = z.enum(progress);
