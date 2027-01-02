/** @file Describe what is needed to choose the tools for one turn. */
import type { ToolSubject, TurnToolServerState } from '../turn-tools.types.ts';
import type { consentRequired } from './account-consent.model.ts';

/** Check account and permission facts shared by normal chat and private Memory turns. */
export interface TurnToolAccess {
  /** Member who sent the message. Their grants and accounts are used. */
  requesterId: string;
  /** Assistant that will run the turn. It needs its own grant for each server. */
  assistantId: string;
  /** Size of the message before tools are added, so the total stays within its limit. */
  baseMessageBytes: number;
  /** Load a server's reviewed tools. Return nothing when it cannot be offered. */
  readServer: (serverId: string, requesterId?: string) => Promise<TurnToolServerState | undefined>;
  /** Ask whether this member or assistant has been granted the server. */
  canUse: (serverId: string, kind: ToolSubject, subject: string) =>
    Promise<boolean>;
  /** Report a server left out because the member must connect an account or give consent. */
  missingConnection?: (server: TurnToolServerState, reason?: typeof consentRequired) => void;
  /** Find the personal account chosen for a server. Without this, no such server is offered. */
  readSelection?: (requesterId: string, serverId: string, assistantId: string) => Promise<{
    /** False when the member has not let this assistant use the account. */
    assistantAllowed?: boolean;
    /** Account the member chose. */
    profileId: string;
    /** Position of the account's last change. */
    profileRevision: number;
    /** Position of the member's last choice for this server. */
    selectionRevision: number;
    /** Version of the account's credential. */
    generation: number;
  } | undefined>;
}

/** Include only catalogue candidates and approval handling specific to this turn. */
export interface TurnToolInput extends TurnToolAccess {
  /** Servers to consider, in the order they should be offered. */
  rows: {
    /** Tool server to consider. */
    serverId: string;
  }[];
  /** Allow tools that ask for approval only when the caller can wait for the answer. */
  approvalWaiting?: boolean;
}
