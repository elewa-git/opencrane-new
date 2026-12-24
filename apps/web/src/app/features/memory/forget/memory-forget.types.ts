/** @file Associate each removal review with the control that opened it. */
import type { ForgetReview } from '../../../../../state/memory/memory-panel.types';

/** Allow the dialog to return keyboard focus to the person’s original button. */
export type ForgetTarget = ForgetReview<HTMLElement>;
