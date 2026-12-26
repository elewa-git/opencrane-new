/** @file Connect the assistant draft, checked choices and pending command to the review screen. */

import { z } from 'zod';
import {
  sharedAssistantListSchema, sharedAssistantModelsSchema,
} from '@opencrane/protocol-agents-shared';
import type {
  SharedAssistantCreateCommand, SharedAssistantRow,
} from '@opencrane/protocol-agents-shared/types';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';

/** Keep HTTP failures distinct from checked lists even if a reply contains both fields. */
export const readFailure = z.object({ httpStatus: z.number() });
/** Reject an HTTP failure even if the same body also contains a list. */
const forbiddenStatus = z.never();
const listOnly = { httpStatus: forbiddenStatus.optional() };
/** Accept only an assistant list without an HTTP failure. */
export const assistantReply = sharedAssistantListSchema.extend(listOnly);
/** Accept only a model list without an HTTP failure. */
export const modelReply = sharedAssistantModelsSchema.extend(listOnly);

/** Limit the assistant picker to model identifiers and retirement flags from a checked list. */
export type ModelChoice = z.output<typeof modelReply>['models'][number];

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

/** Name the stages of sending and confirming a creation request. */
export type PendingStage = typeof PendingStage[keyof typeof PendingStage];

/** Preserve the original command when checking a lost reply. */
export type PendingCreate = SharedAssistantCreateCommand & {
  /** Indicate which confirmation action is safe next. */
  stage: PendingStage
};

/** Combine all four reads before replacing the choices for this group. */
export type AdminChoices = {
  /** Supply the owning group if the caller may see it. */
  group: GroupRow | undefined;
  /** List the available groups for the payer choice. */
  groups: GroupRow[];
  /** List shared assistants returned with these choices. */
  assistants: SharedAssistantRow[];
  /** List the models available to the group. */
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

/** Replace protected choices only when all required reads succeeded. */
export type AdminChoicesResult =
  {
    /** Allow a complete set of choices to replace the previous one. */
    kind: typeof ChoiceState.Ready;
    /** Supply all checked options for the form together. */
    value: AdminChoices
  }
  | {
    /** Clear previous choices because one of the reads lost access. */
    kind: typeof ChoiceState.Access
  }
  | {
    /** Preserve the draft while offering another read. */
    kind: typeof ChoiceState.Unavailable
  }
  | {
    /** Ignore the result after the administrator has left. */
    kind: typeof ChoiceState.Aborted
  };

/** Keep focus handling and clearing the name field in the component. */
export type SharedAssistantView = {
  /** Remove the visible draft name after a reset. */
  clearNameField: () => void;
  /** Direct the administrator to an unconfirmed request. */
  focusPendingStatus: () => void;
  /** Return to the page heading when a control disappears. */
  focusHeading: () => void;
  /** Return to the field when editing the assistant name. */
  focusNameField: () => void;
};
