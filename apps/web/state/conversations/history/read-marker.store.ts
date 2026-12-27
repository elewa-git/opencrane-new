/** @file Mark a conversation as read only after the newest message becomes visible. */

import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { DirectAction } from '@opencrane/protocol-conversations-list/preferences';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { changeRead, checkDirectChange } from '../direct/requests/chat-api';
import {
  DirectResult, type DirectFailure, type ReadCommand as ReadBody,
} from '../direct/requests/chat-api.types';

type PendingRead = { conversationId: string; body: ReadBody; uncertain: boolean };

/** Confirm each saved read position only for the current member and conversation. */
export class ReadMarkerStore
{
  private row: ChatConversation | undefined;
  private pending: PendingRead | undefined;
  private newest: ChatRow | undefined;
  // Keep confirmed positions for earlier selections, but separate each join.
  private readonly confirmed = new Map<string, number>();
  private request: AbortController | undefined;
  private revision = 0;
  private running = false;
  private readonly conversationId: () => string;
  private readonly readAllowed: () => boolean;
  private readonly reload: () => Promise<ChatConversation | undefined>;
  private readonly accessChanged: () => void;
  private readonly fetcher: typeof fetch;

  /** Let each transcript supply its current conversation and access checks. */
  constructor(
    conversationId: () => string,
    readAllowed: () => boolean,
    reload: () => Promise<ChatConversation | undefined>,
    accessChanged: () => void,
    fetcher: typeof fetch = fetch,
  )
  {
    this.conversationId = conversationId;
    this.readAllowed = readAllowed;
    this.reload = reload;
    this.accessChanged = accessChanged;
    this.fetcher = fetcher;
  }

  /** Follow the latest saved join without lowering a position already confirmed for it. */
  setRow(row: ChatConversation | undefined): void
  {
    if (this.row?.conversationId !== row?.conversationId
      || this.row?.joinEventId !== row?.joinEventId) {
      this.cancel();
      this.newest = undefined;
    }
    this.row = row;
    if (row?.joinEventId && row.throughPosition !== undefined) {
      this.confirm(row.conversationId, row.joinEventId, row.throughPosition);
    }
  }

  /** Discard pending work when the person changes conversations. */
  clear(): void
  {
    this.cancel();
    this.row = undefined;
    this.newest = undefined;
  }

  /** Forget confirmed positions as well when the person loses access. */
  purge(): void
  {
    this.clear();
    this.confirmed.clear();
  }

  /** Advance only for a visible, current transcript near the newest saved message. */
  async rendered(rows: ChatRow[], caughtUp: boolean, visible: boolean,
    nearNewest: boolean): Promise<void>
  {
    if (!caughtUp || !visible || !nearNewest || !this.readAllowed())
      return;
    const row = this.row;
    if (!row?.joinEventId || row.throughPosition === undefined
      || row.conversationId !== this.conversationId())
      return;
    for (const candidate of rows) {
      if (candidate.position <= 0)
        continue;
      if (candidate.type !== ConversationEvent.Posted
        && candidate.type !== ConversationEvent.AssistantMessage)
        continue;
      if (!this.newest || candidate.position > this.newest.position)
        this.newest = candidate;
    }
    await this.advance();
  }

  /** Keep one request in flight and recheck the newest visible row before finishing. */
  private async advance(): Promise<void>
  {
    if (this.running)
      return;
    const target = this.target();
    if (!target)
      return;
    this.running = true;
    const revision = this.revision;
    const request = new AbortController();
    this.request = request;
    try {
      await this.saveTarget(target.row, target.key, request.signal, revision);
    } finally {
      if (this.request === request) {
        this.request = undefined;
        this.running = false;
      }
    }
    if (this.hasNewerTarget(target.key, revision)) {
      await this.advance();
    }
  }

  /** Use the current join and saved position only while the transcript is still readable. */
  private target(): { row: ChatConversation; key: string } | undefined
  {
    const row = this.row;
    if (!row?.joinEventId || row.throughPosition === undefined
      || !this.newest || !this.readAllowed())
      return undefined;
    const key = this.key(row.conversationId, row.joinEventId);
    if (!this.pending && this.newest.position <= (this.confirmed.get(key) ?? 0)) {
      return undefined;
    }
    return { row, key };
  }

  /** Resolve an earlier uncertain change before posting another read position. */
  private async saveTarget(row: ChatConversation, key: string, signal: AbortSignal,
    revision: number): Promise<void>
  {
    // Check an uncertain save before making any later read command.
    if (this.pending?.uncertain)
      await this.checkPending(signal, revision);
    if (!this.current(revision) || this.pending?.uncertain)
      return;
    if (!this.pending)
      this.makePending(row, key);
    if (this.pending)
      await this.postPending(signal, revision);
  }

  /** Check whether rendering advanced again during the last request. */
  private hasNewerTarget(key: string, revision: number): boolean
  {
    return this.current(revision) && !this.pending && Boolean(this.newest
      && this.newest.position > (this.confirmed.get(key) ?? 0));
  }

  /** Keep a stable id for the newest row that still needs confirmation. */
  private makePending(row: ChatConversation, key: string): void
  {
    const newest = this.newest;
    if (!newest || !row.joinEventId
      || newest.position <= (this.confirmed.get(key) ?? 0))
      return;
    this.pending = { conversationId: row.conversationId, uncertain: false,
      body: { id: crypto.randomUUID(), action: DirectAction.Read, joinEventId: row.joinEventId,
        throughPosition: newest.position, throughEventId: newest.id } };
  }

  /** Look up the original read before deciding whether the same command can be retried. */
  private async checkPending(signal: AbortSignal, revision: number): Promise<void>
  {
    const pending = this.pending;
    if (!pending)
      return;
    const result = await checkDirectChange(pending.conversationId, pending.body.id,
      signal, this.fetcher);
    if (!this.current(revision) || this.pending !== pending)
      return;
    if (result.kind === DirectResult.Ok) {
      if (result.value.commandId !== pending.body.id
        || result.value.conversationId !== pending.conversationId
        || result.value.type !== ConversationEvent.Read)
        return;
      this.confirm(pending.conversationId, pending.body.joinEventId,
        pending.body.throughPosition);
      this.pending = undefined;
    } else if (result.kind === DirectResult.NotFound) {
      pending.uncertain = false;
    } else {
      await this.handleFailure(result.kind, revision);
    }
  }

  /** Save the visible position and ignore a response for an earlier selection. */
  private async postPending(signal: AbortSignal, revision: number): Promise<void>
  {
    const pending = this.pending;
    if (!pending)
      return;
    const result = await changeRead(pending.conversationId, pending.body, signal, this.fetcher);
    if (!this.current(revision) || this.pending !== pending)
      return;
    if (result.kind === DirectResult.Ok) {
      this.confirm(pending.conversationId, pending.body.joinEventId,
        pending.body.throughPosition);
      this.pending = undefined;
    } else if (result.kind === DirectResult.Unavailable || result.kind === DirectResult.Applying) {
      pending.uncertain = true;
    } else {
      await this.handleFailure(result.kind, revision);
    }
  }

  /** Clear access on denial and reload the saved row after a conflict. */
  private async handleFailure(kind: DirectFailure, revision: number): Promise<void>
  {
    if (kind === DirectResult.AccessChanged) {
      this.accessChanged();
    } else if (kind === DirectResult.Conflict) {
      this.pending = undefined;
      this.newest = undefined;
      const row = await this.reload();
      if (this.current(revision))
        this.setRow(row);
    } else if (kind === DirectResult.Invalid) {
      this.pending = undefined;
      this.newest = undefined;
    }
  }

  /** Keep the furthest confirmed read position for this join. */
  private confirm(conversationId: string, joinEventId: string, position: number): void
  {
    const key = this.key(conversationId, joinEventId);
    this.confirmed.set(key, Math.max(this.confirmed.get(key) ?? 0, position));
  }

  /** Distinguish separate joins to the same conversation. */
  private key(conversationId: string, joinEventId: string): string
  {
    return `${conversationId}:${joinEventId}`;
  }

  /** Reject stale work after cancellation or a change of access. */
  private current(revision: number): boolean
  {
    return revision === this.revision && this.readAllowed()
      && this.row?.conversationId === this.conversationId();
  }

  /** Stop a request before changing the conversation it belongs to. */
  private cancel(): void
  {
    this.revision += 1;
    this.request?.abort();
    this.request = undefined;
    this.pending = undefined;
    this.running = false;
  }
}
