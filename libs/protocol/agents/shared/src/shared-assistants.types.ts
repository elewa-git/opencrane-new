/** @file Describe the assistant choice available to a member starting a session. */
import type { z } from 'zod';

import type { sessionAssistantListSchema } from './shared-assistants.ts';

/** Keep only the checked fields available to someone starting a private session. */
export type SessionAssistant = z.infer<typeof sessionAssistantListSchema>['rows'][number];
