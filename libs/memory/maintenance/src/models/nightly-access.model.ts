/** @file Describe the nightly settings, the planned work and the grants it depends on. */
import type { z } from 'zod';
import type {
  memoryMaintenanceBoundDataSchema, memoryMaintenanceRecordedDataSchema,
} from '@opencrane/events-memory-records';
import type { AssistantGrantResource } from '@opencrane/events-agents/kinds';
import type { readFacts, writeFacts } from '@opencrane/events-grants/changes';
import type { GranteeKind } from '@opencrane/events-grants/recipients';

/** Describe the nightly settings a member saved, including the assistant and the paying group. */
export type Binding = z.infer<typeof memoryMaintenanceBoundDataSchema>;
/** Describe the facts chosen for review on one night. */
export type Intent = z.infer<typeof memoryMaintenanceRecordedDataSchema>;
/**
 * Name a grant that nightly work needs: the model, the Memory tools, or reading and writing facts.
 */
export type AccessKind = typeof AssistantGrantResource.Model | typeof AssistantGrantResource.ToolServer |
  typeof readFacts | typeof writeFacts;
/** Name who holds the grant. The member and the assistant each need their own. */
export type Recipient = typeof GranteeKind.Member | typeof GranteeKind.Assistant;
