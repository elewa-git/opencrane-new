/** @file Describe an administrator's saved choices for every tool on one server. */
import type { mcpServerReviewedDataSchema } from '@opencrane/events-tools-catalogue/review';

/** Give the checked contents of one saved review. */
export type Review = ReturnType<typeof mcpServerReviewedDataSchema.parse>;
