/** @file Check a workspace change reported by an assistant during a conversation turn. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';

import { artifactRefusalSchema } from './file-events.ts';

/** Match a file change or a refusal to the turn that reported its workspace path. */
export const agentFileChangedDataSchema = z
  .object({
    conversationId: id,
    turnId: id,
    path: id,
    changeType: z.enum(['created', 'modified', 'deleted']),
    reason: artifactRefusalSchema.optional(),
  })
  .strict();
