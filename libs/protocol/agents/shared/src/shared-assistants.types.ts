/** @file Describe shared assistant rows, session choices and the request to create an assistant. */
import type { z } from 'zod';

import type {
  sessionAssistantListSchema, sharedAssistantListSchema,
} from './shared-assistants.ts';

/** Keep only the checked fields available to someone starting a private session. */
export type SessionAssistant = z.infer<typeof sessionAssistantListSchema>['rows'][number];

/** Describe one checked assistant with its current availability. */
export type SharedAssistantRow = z.infer<typeof sharedAssistantListSchema>['rows'][number];

/** Identify a model or tool server as shown in a checked assistant's grants. */
export type SharedAssistantGrant = NonNullable<SharedAssistantRow['grants']>[number];

/** Identify the new assistant, its owner and the group that will pay. */
export type SharedAssistantCreateCommand = {
  /** Retain the original request identifier if its reply is lost. */
  commandId: string;
  /** Identify the proposed assistant on later status checks. */
  assistantId: string;
  /** Identify the group that will own the assistant. */
  groupId: string;
  /** Identify the group that will pay for its sessions. */
  payingGroupId: string;
  /** Show the member which assistant they can choose. */
  name: string;
  /** Request access only to the resources selected by the admin. */
  grants: SharedAssistantGrant[]
};
