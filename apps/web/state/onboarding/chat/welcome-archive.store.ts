/** @file Follow one request to archive or restore a completed welcome conversation. */
import { signal } from '@angular/core';
import { chatListWithWelcomeSchema } from '@opencrane/protocol-chat-directory';
import type { WelcomeListRow } from '@opencrane/protocol-chat-directory/types';
import { welcomeArchiveReceiptSchema } from '@opencrane/protocol-agents-welcome';
import type { WelcomeArchiveCommand } from '@opencrane/protocol-agents-welcome/types';
import { postOnboardingCommand } from '../requests/onboarding-command';
import { ConversationSection } from '@opencrane/protocol-conversations-list/sections';
import { welcomeRowKind } from '../../conversations/list/conversation-list.types';
import { onboardingReceiptPath } from '@opencrane/protocol-agents-onboarding/routes';
import { ArchiveState } from './welcome-chat.types';

const listSections = [ConversationSection.Recent, ConversationSection.Archived];
const listLimit = '50';
const accessChanged = 'access_changed';

/** Confirm the choice against the saved list position before updating the row. */
export class WelcomeArchiveStore
{
  private readonly rowValue = signal<WelcomeListRow | null>(null);
  private readonly stateValue = signal<ArchiveState>(ArchiveState.Loading);

  /** Show the checked list entry for this welcome conversation. */
  readonly row = this.rowValue.asReadonly();
  /** Tell the screen when an archive request is ready, pending or needs checking. */
  readonly state = this.stateValue.asReadonly();

  private pending: WelcomeArchiveCommand | null = null;
  private welcomeId = '';
  private revision = 0;
  private readonly onDenied: (status: number) => void;
  private readonly fetcher: typeof fetch;

  /** Keep the archive request and access refusal tied to the current welcome. */
  constructor(onDenied: (status: number) => void,
    fetcher: typeof fetch = globalThis.fetch.bind(globalThis))
  {
    this.onDenied = onDenied;
    this.fetcher = fetcher;
  }

  /** Forget the saved row and prevent pending replies from restoring it. */
  clear(): void
  {
    this.revision += 1;
    this.pending = null;
    this.welcomeId = '';
    this.rowValue.set(null);
    this.stateValue.set(ArchiveState.Loading);
  }

  /** Read the saved archive choice and reject a row older than its receipt. */
  async load(welcomeId: string, signal: AbortSignal, minimumPosition = 0): Promise<void>
  {
    const revision = ++this.revision;
    this.welcomeId = welcomeId;
    this.stateValue.set(ArchiveState.Loading);
    try {
      const row = await this.findRow(welcomeId, signal);
      if (!this.current(revision, signal))
        return;
      if (!row || row.archivePosition < minimumPosition) {
        this.stateValue.set(ArchiveState.Unavailable);
        return;
      }
      this.rowValue.set(row);
      this.stateValue.set(ArchiveState.Ready);
    } catch (error) {
      if (!this.current(revision, signal))
        return;
      if (error instanceof Error && error.message === accessChanged)
        return;
      this.stateValue.set(ArchiveState.Unavailable);
    }
  }

  /** Remember the requested choice and command ID before changing the archive. */
  async change(signal: AbortSignal): Promise<void>
  {
    const row = this.row();
    if (this.state() !== ArchiveState.Ready || !row || this.pending)
      return;
    this.pending = { commandId: crypto.randomUUID(), welcomeId: row.welcomeId,
      archived: !row.archived, expectedArchivePosition: row.archivePosition };
    this.stateValue.set(ArchiveState.Saving);
    await this.send(signal);
  }

  /** Look up the original archive command when its result is uncertain. */
  async check(signal: AbortSignal): Promise<void>
  {
    const pending = this.pending;
    if (!pending || this.state() !== ArchiveState.Unconfirmed)
      return;
    this.stateValue.set(ArchiveState.Saving);
    try {
      const response = await this.fetcher(
        onboardingReceiptPath(pending.commandId),
        { cache: 'no-store', signal });
      if (this.checkDenied(response.status) || signal.aborted)
        return;
      if (!response.ok) {
        this.stateValue.set(ArchiveState.Unconfirmed);
        return;
      }
      await this.confirm(response, pending, signal);
    } catch {
      if (!signal.aborted)
        this.stateValue.set(ArchiveState.Unconfirmed);
    }
  }

  /** Submit the original archive choice against the reviewed row position. */
  private async send(signal: AbortSignal): Promise<void>
  {
    const pending = this.pending;
    if (!pending)
      return;
    try {
      const response = await postOnboardingCommand(pending, signal, this.fetcher);
      if (this.checkDenied(response.status) || signal.aborted)
        return;
      if (response.status === 409) {
        this.pending = null;
        this.stateValue.set(ArchiveState.Changed);
        return;
      }
      if (!response.ok) {
        this.stateValue.set(ArchiveState.Unconfirmed);
        return;
      }
      await this.confirm(response, pending, signal);
    } catch {
      if (!signal.aborted)
        this.stateValue.set(ArchiveState.Unconfirmed);
    }
  }

  /** Check the command ID and wait for a row that includes the saved position. */
  private async confirm(response: Response, pending: WelcomeArchiveCommand,
    signal: AbortSignal): Promise<void>
  {
    const parsed = welcomeArchiveReceiptSchema.safeParse(await response.json());
    if (signal.aborted || this.pending !== pending)
      return;
    if (!parsed.success || parsed.data.commandId !== pending.commandId) {
      this.stateValue.set(ArchiveState.Unconfirmed);
      return;
    }
    this.pending = null;
    await this.load(pending.welcomeId, signal, parsed.data.position);
  }

  /** Search the recent and archived lists for this person’s saved welcome. */
  private async findRow(welcomeId: string, signal: AbortSignal): Promise<WelcomeListRow | null>
  {
    for (const section of listSections) {
      let cursor: string | null = null;
      do {
        const url = new URL('/api/conversations', location.origin);
        url.searchParams.set('section', section);
        url.searchParams.set('q', welcomeRowKind);
        url.searchParams.set('limit', listLimit);
        if (cursor)
          url.searchParams.set('cursor', cursor);
        const response = await this.fetcher(url.pathname + url.search,
          { cache: 'no-store', signal });
        if (this.checkDenied(response.status))
          throw new Error(accessChanged);
        if (!response.ok)
          throw new Error('list_unavailable');
        const page = chatListWithWelcomeSchema.parse(await response.json());
        for (const row of page.rows) {
          if (row.kind === welcomeRowKind && row.welcomeId === welcomeId)
            return row;
        }
        cursor = page.nextCursor ?? null;
      } while (cursor);
    }
    return null;
  }

  /** Tell the welcome page to discard private details when access ends. */
  private checkDenied(status: number): boolean
  {
    if (status !== 401 && status !== 403)
      return false;
    this.clear();
    this.onDenied(status);
    return true;
  }

  /** Ignore archive results for a closed or superseded read. */
  private current(revision: number, signal: AbortSignal): boolean
  {
    return !signal.aborted && revision === this.revision;
  }
}
