/** @file Explain how an approval ended and when the saved actions occurred. */

import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import { utcDateTime } from '../../../../../../../state/presentation';
import { CardState } from '../../../../../../../state/tools/approvals/approval-cards.types';
import { TerminalGlyph, type ApprovalTimeRow } from './approval-terminal.types';

type CancelReason = NonNullable<ApprovalCard['cancelReason']>;

interface ReasonWords {
  words: string;
  glyph: TerminalGlyph;
}

const expiryRecorded = 'Expiry recorded';
const ended = 'Ended';
const cancellationWords: Record<CancelReason, ReasonWords> = {
  turn_ended: { words: 'Cancelled: turn ended', glyph: TerminalGlyph.Dash },
  turn_stopped: { words: 'Cancelled: turn stopped', glyph: TerminalGlyph.Dash },
  new_message: { words: 'Cancelled: new message', glyph: TerminalGlyph.Dash },
  new_turn: { words: 'Cancelled: new turn', glyph: TerminalGlyph.Dash },
  conversation_closed: { words: 'Cancelled: conversation closed', glyph: TerminalGlyph.Dash },
  unpublished: { words: 'No longer valid: tool unpublished', glyph: TerminalGlyph.Failed },
  connection_changed: { words: 'No longer valid: connection changed', glyph: TerminalGlyph.Failed },
  policy_changed: { words: 'No longer valid: policy changed', glyph: TerminalGlyph.Failed },
  grant_revoked: { words: 'No longer valid: a tool grant was revoked', glyph: TerminalGlyph.Closed },
  schema_changed: { words: 'No longer valid: tool schema changed', glyph: TerminalGlyph.Failed },
  profile_changed: { words: 'No longer valid: profile changed', glyph: TerminalGlyph.Failed },
  takeover: { words: 'Cancelled: desktop takeover', glyph: TerminalGlyph.Dash },
};

/** Count recorded uses even when older records omit individual times. */
function useCount(card: ApprovalCard): number
{
  const savedUses = card.uses?.length ?? 0;
  if (savedUses > 0) {
    return savedUses;
  }
  return card.usedAt || card.state === CardState.outcome_unknown ? 1 : 0;
}

/** Distinguish one use from repeated uses. */
function useWords(card: ApprovalCard): string
{
  const count = useCount(card);
  if (count === 1) {
    return 'used once';
  }
  return `used ${count} times`;
}

/** Read the earliest available evidence that the permission was used. */
function firstUseTime(card: ApprovalCard): string | undefined
{
  return card.usedAt ?? card.uses?.[0]?.usedAt;
}

/** Skip dates the server did not provide. */
function addTime(rows: ApprovalTimeRow[], label: string, savedTime: string | undefined): void
{
  if (!savedTime) {
    return;
  }
  const row = { label, time: utcDateTime(savedTime) };
  rows.push(row);
}

/** Present the saved times in the order a request can progress. */
export function approvalTimeRows(card: ApprovalCard): ApprovalTimeRow[]
{
  const rows: ApprovalTimeRow[] = [];
  addTime(rows, 'Requested', card.requestedAt);
  addTime(rows, 'Decided', card.decidedAt);
  if (card.uses?.length) {
    for (const use of card.uses) {
      addTime(rows, 'Used', use.usedAt);
    }
  } else {
    addTime(rows, 'Used', card.usedAt);
  }
  const endLabel = card.state === CardState.expired ? expiryRecorded : ended;
  addTime(rows, endLabel, card.endedAt);
  return rows;
}

/** Explain why the decision controls have disappeared. */
export function terminalWords(card: ApprovalCard): string | undefined
{
  if (card.state !== CardState.cancelled) {
    return undefined;
  }
  if (!card.cancelReason) {
    return 'Cancelled';
  }
  return cancellationWords[card.cancelReason].words;
}

/** Choose the symbol that matches the saved outcome. */
export function terminalGlyph(card: ApprovalCard): TerminalGlyph
{
  if (card.state === CardState.approved || card.state === CardState.outcome_unknown) {
    return TerminalGlyph.Done;
  }
  if (card.state === CardState.expired) {
    return TerminalGlyph.Clock;
  }
  if (card.state === CardState.denied) {
    return TerminalGlyph.Block;
  }
  if (card.cancelReason) {
    return cancellationWords[card.cancelReason].glyph;
  }
  return TerminalGlyph.Dash;
}

/** Describe recorded uses without claiming a tool reply. */
export function terminalUseWords(card: ApprovalCard): string | undefined
{
  if (useCount(card) === 0) {
    return undefined;
  }
  return useWords(card);
}

/** Explain expiry, cancellation and missing results from saved evidence. */
export function terminalDetail(card: ApprovalCard): string
{
  const parts: string[] = [];
  if (card.state === CardState.approved || card.state === CardState.denied) {
    if (card.decidedAt) {
      parts.push(utcDateTime(card.decidedAt));
    }
  } else if (card.state === CardState.outcome_unknown) {
    const usedAt = firstUseTime(card);
    if (usedAt) {
      parts.push(utcDateTime(usedAt));
    }
  } else if (card.state === CardState.expired) {
    parts.push(utcDateTime(card.expiresAt));
  } else if (card.endedAt) {
    parts.push(utcDateTime(card.endedAt));
  }

  if (card.state === CardState.approved && useCount(card) === 0) {
    parts.push('not used yet');
  } else if (card.state === CardState.outcome_unknown) {
    parts.push('can’t be reused');
  } else if (useCount(card) > 0) {
    parts.push(`${useWords(card)} · no confirmed result`);
  } else {
    parts.push('nothing was sent with this approval');
  }
  return parts.join(' · ');
}
