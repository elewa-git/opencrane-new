import { z } from 'zod';
import {
  sharedAssistantListSchema, sharedAssistantModelsSchema,
  type GroupRow, type SharedAssistantCreateCommand, type SharedAssistantRow,
} from '@opencrane/protocol';

/** Keep HTTP failures distinct from checked lists even if a reply contains both fields. */
export const readFailure = z.object({ httpStatus: z.number() });
const listOnly = { httpStatus: z.never().optional() };
export const assistantReply = sharedAssistantListSchema.extend(listOnly);
export const modelReply = sharedAssistantModelsSchema.extend(listOnly);

/** Only the checked lists can supply assistant and model options. */
export type CheckedList = z.output<typeof assistantReply> | z.output<typeof modelReply>;

/** Keep the original create request until the assistant and its access are current. */
export const PendingStage = {
  /** Wait for the current create request before offering a retry. */
  Sending: 'sending',
  /** The assistant was saved. The list may still need an update. */
  Recorded: 'recorded',
  /** Read the result under the original request id. */
  Checking: 'checking',
  /** The list or the group access record is still catching up. */
  Applying: 'applying',
  /** Keep the same ids until a read or safe retry confirms the result. */
  Uncertain: 'unknown',
} as const;

export type PendingStage = typeof PendingStage[keyof typeof PendingStage];

export type PendingCreate = SharedAssistantCreateCommand & { stage: PendingStage };

/** Combine all four reads before replacing the choices for this group. */
export type AdminChoices = {
  group: GroupRow | undefined;
  groups: GroupRow[];
  assistants: SharedAssistantRow[];
  models: string[];
};

/** Decide whether a refresh may replace the previous group details. */
export const ChoiceState = {
  /** Each choice came from a checked list. */
  Ready: 'ok',
  /** Clear earlier group details and stop the remaining reads. */
  Access: 'access',
  /** Keep a draft from the last successful read. */
  Unavailable: 'unavailable',
  /** The person has left this page. */
  Aborted: 'aborted',
} as const;

export type AdminChoicesResult = { kind: typeof ChoiceState.Ready; value: AdminChoices }
  | { kind: typeof ChoiceState.Access }
  | { kind: typeof ChoiceState.Unavailable }
  | { kind: typeof ChoiceState.Aborted };

/** Keep focus handling and clearing the name field in the component. */
export type SharedAssistantView = {
  clearNameField: () => void;
  focusPendingStatus: () => void;
  focusHeading: () => void;
  focusNameField: () => void;
};
