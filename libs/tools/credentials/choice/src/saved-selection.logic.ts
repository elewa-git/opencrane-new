/** @file Compare a requested account choice with what was already saved. */
import { z } from 'zod';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import {
  connectionSelectionCommandSchema as inputSchema,
} from '@opencrane/protocol-tools-personal';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  connectionSelectedDataSchema, ProfileAction,
} from '@opencrane/events-connections/profiles';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import {
  foldConnectionSelection, validSelectionIdentity,
} from '@opencrane/tools-credentials-history/selection';
import type { Selection } from '@opencrane/tools-credentials-history/types';
import { savedAssistantConsent } from '@opencrane/tools-credentials-consent';
import { ConnectionOwner } from '@opencrane/events-connections/identifiers';
import { profileStatus } from './selection-status.logic.ts';
import { SelectionConflict } from './selection-refusals.logic.ts';

/** Require the saved account to match every part of the selection. */
export function profileMatchesSelection(profile: ReturnType<typeof foldConnection>,
  selection: Extract<Selection, { action: typeof ProfileAction.Select }>)
{
  const saved = profile.data;
  return profile.status === profileStatus.saved_unverified && profile.sequence === selection.profileRevision &&
    saved?.userId === selection.userId && saved.serverId === selection.serverId &&
    saved.profile === selection.profileId &&
    saved.activation.connectionId === selection.connectionId;
}

/** Name what a saved choice did to the member's account for a tool server. */
const SelectionReceiptStatus = {
  /** The member chose an account. */
  Selected: 'selected',
  /** The member removed the earlier choice. */
  Cleared: 'cleared',
} as const;

/** Report a saved choice without the account's details. */
function receipt(row: StoredEvent)
{
  const selected = connectionSelectedDataSchema.parse(row.event.data);
  const status = selected.action === ProfileAction.Select
    ? SelectionReceiptStatus.Selected : SelectionReceiptStatus.Cleared;
  return { status, sequence: row.sequence, changeRef: row.event.commandId };
}

/** Return the first receipt for a repeated request. Refuse the reference for a new choice. */
export function sameReceipt(row: StoredEvent, attempted: EventEnvelope)
{
  const parsed = connectionSelectedDataSchema.safeParse(row.event.data);
  if (!parsed.success || !validSelectionIdentity(row, parsed.data) ||
      row.event.id !== attempted.id || row.event.silo !== attempted.silo ||
      row.event.subject !== attempted.subject || row.event.commandId !== attempted.commandId ||
      digest(parsed.data) !== digest(attempted.data)) {
    throw new SelectionConflict('Selection conflict');
  }
  return receipt(row);
}

/** Hold what was found about the account when the choice was checked. */
type CheckedAccount = {
  connectionId: string | null;
  available: boolean;
  oauth: { profileRevision: number } | null;
};

/** Refuse a choice based on an old page, a replaced connection or an unusable account. */
export function requireCurrentSelection(selection: Selection, rows: StoredEvent[],
  checked: CheckedAccount)
{
  let connectionId = checked.connectionId;
  if (selection.action === ProfileAction.Clear) {
    // Clear the saved binding even while a replacement installation has no discovery result.
    const state = foldConnectionSelection(rows);
    connectionId = state.selected?.connectionId ?? connectionId;
  }
  if (selection.expectedSequence !== (rows.at(-1)?.sequence ?? 0) ||
      selection.connectionId !== connectionId ||
      (selection.action === ProfileAction.Select && (!checked.available ||
        (checked.oauth !== null && checked.oauth.profileRevision !== selection.profileRevision)))) {
    throw new SelectionConflict('Selection conflict');
  }
}

/** Keep the member's list of allowed assistants when they switch keys without changing it. */
export function preservedConsent(command: z.infer<typeof inputSchema>, rows: StoredEvent[],
  original: StoredEvent | undefined)
{
  if (command.action !== ProfileAction.Select || command.ownerKind === ConnectionOwner.Company)
    return {};
  if (command.allowedAssistantIds !== undefined) {
    return { allowedAssistantIds: command.allowedAssistantIds };
  }
  // Keep consent when choosing another key. A retry keeps its original event's fields.
  let choice: Selection | null = foldConnectionSelection(rows).selected;
  if (original)
    choice = connectionSelectedDataSchema.parse(original.event.data);
  return savedAssistantConsent(choice);
}
