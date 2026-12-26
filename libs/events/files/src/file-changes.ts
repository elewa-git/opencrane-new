/** @file Check a workspace change reported by an assistant during a conversation turn. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';

import { FileChangeType } from './file-event-type.ts';
import { artifactRefusalSchema } from './file-events.ts';

const changes = Object.values(FileChangeType);

/** Match a file change or a refusal to the turn that reported its workspace path. */
export const agentFileChangedDataSchema = z.strictObject({
  conversationId: id,
  turnId: id,
  path: id,
  changeType: z.enum(changes),
  reason: artifactRefusalSchema.optional(),
});
