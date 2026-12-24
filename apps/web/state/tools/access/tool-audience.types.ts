/** @file Describe a grant under review and the page actions that follow a decision. */

import { toolGrantMembershipSchema } from '@opencrane/protocol-tools-access/membership';
import type { ToolAudienceReference } from '@opencrane/protocol-tools-access/types';
import type { GranteeKind } from '../../access/grant.types';

/** Recognise a former member even when older grants still appear in the audience. */
export const Membership = toolGrantMembershipSchema.unwrap().enum;

/** Limit direct edits to people and assistants. Existing group grants remain visible. */
export type AudienceRecipient = typeof GranteeKind.member | typeof GranteeKind.assistant;

/** Keep the selected recipient and change together until the admin submits it. */
export type Edit = {
  /** Choose a grant or removal from the same actions as the saved reference. */
  action: ToolAudienceReference['action'];
  /** Distinguish a person from an assistant with the same identifier. */
  granteeKind: AudienceRecipient;
  /** Identify the recipient within the selected category. */
  granteeId: string;
  /** Show the name that the administrator reviewed before saving. */
  displayName: string;
};

/** Offer only assistants checked for this person and server. */
export type ExplanationAssistant = {
  /** Pass this identifier to the tool access explanation. */
  id: string;
  /** Show the grant name when available or the returned identifier. */
  displayName: string;
};

/** Keep the page informed of focus changes, pending commands and refusals. */
export type ToolAudienceEvents = {
  /** Return focus to the audience controls after a change. */
  focus: () => void;
  /** Pause dependent actions while a grant or removal remains unconfirmed. */
  pendingChange: (pending: boolean) => void;
  /** Ask the containing page to remove protected details after a refusal. */
  accessEnded: (response: Response) => void;
};
