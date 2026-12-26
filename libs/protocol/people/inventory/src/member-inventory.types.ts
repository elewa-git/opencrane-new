/** @file Give Web, People and Tools the checked shapes of access rows and tool reviews. */
import type { z } from 'zod';

import type { memberAccessSchema, toolAccessExplanationSchema } from './member-inventory.ts';

/** Describe one resource, how access arose and which permissions were checked. */
export type MemberAccessRow = z.infer<typeof memberAccessSchema>['rows'][number];

/** Describe the checked tool information a reviewer can see for one grant. */
export type ToolExplanation = NonNullable<MemberAccessRow['eligibility']['toolExplanations']>[number];

/** Describe the safe reply to a request to explain one tool. */
export type ToolAccessExplanation = z.infer<typeof toolAccessExplanationSchema>;
