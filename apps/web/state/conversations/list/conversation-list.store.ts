import { computed, signal } from '@angular/core';
import {
  chatListChangedSchema, chatListWithWelcomeSchema, type ChatConversation,
} from '@opencrane/protocol';
import {
  ConversationReadFailure, type ConversationListRow, type ConversationSection, type Fetcher,
} from './conversation-list.types';

/** Keep a page cursor with the search and section that produced it. */
function conversationUrl(
  section: ConversationSection, query: string, limit: number, cursor?: string,
): string {
  const params = new URLSearchParams({ section, q: query, limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  return `/api/conversations?${params.toString()}`;
}

/** Treat a broken error response as an ordinary failure instead of restarting the list. */
function _unreadableStatus(): null
{
  return null;
}

/** Refuse lost access before reading a body and retry only a confirmed change of list. */
async function readPage(url: string, fetcher: Fetcher, signal?: AbortSignal)
{
  const init: RequestInit = signal ? { signal } : {};
  const response = await fetcher(url, init);
  if (response.status === 401 || response.status === 403)
    throw new Error(ConversationReadFailure.AccessChanged);
  if (!response.ok)
  {
    const changed = chatListChangedSchema.safeParse(await response.json().catch(_unreadableStatus));
    if (response.status === 409 && changed.success)
      throw new Error(ConversationReadFailure.ListChanged);
    throw new Error(ConversationReadFailure.Unavailable);
  }
  return chatListWithWelcomeSchema.parse(await response.json());
}

/** Load the visible conversations and discard old results when access or the query changes. */
export class ConversationList {
  readonly section = signal<ConversationSection>('recent');
  readonly query = signal('');
  readonly rows = signal<ConversationListRow[]>([]);
  readonly cursor = signal<string | null | undefined>(undefined);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly denied = signal(false);
  readonly announcement = signal('');
  readonly empty = computed(() => !this.loading() && !this.error() && !this.denied()
    && this.cursor() === null && this.rows().length === 0);
  readonly noMatches = computed(() => this.empty() && Boolean(this.query()));
  private revision = 0;
  private request?: AbortController;
  private readonly fetcher: Fetcher;

  /** Use the browser for real reads or a supplied fetcher in a test. */
  constructor(fetcher: Fetcher = fetch) {
    this.fetcher = fetcher;
  }

  /** Forget the old page when the person changes the section or search. */
  async change(section: ConversationSection, query: string): Promise<void> {
    this.request?.abort();
    this.revision += 1;
    this.section.set(section);
    this.query.set(query.slice(0, 100));
    this.cursor.set(undefined);
    this.error.set('');
    this.denied.set(false);
    await this.read(true, false);
  }

  /** Follow the current cursor once, without starting a second read on repeated clicks. */
  async loadMore(): Promise<void> {
    if (this.loading() || this.denied() || this.cursor() === null) return;
    await this.read(false, false);
  }

  /** Cancel the pending read when the person leaves the list. */
  destroy(): void {
    this.revision += 1;
    this.request?.abort();
  }

  /** Ignore a late page after the person changes the search or leaves. */
  private async read(firstPage: boolean, changedOnce: boolean): Promise<void> {
    const revision = this.revision;
    const cursor = firstPage ? undefined : this.cursor();
    const url = conversationUrl(this.section(), this.query(), 20, cursor ?? undefined);
    const request = new AbortController();
    this.request = request;
    this.loading.set(true);
    this.error.set('');
    if (!changedOnce) {
      this.announcement.set(firstPage ? 'Loading conversations…' : 'Loading more conversations…');
    }
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
      const page = await readPage(url, this.fetcher, signal);
      if (revision !== this.revision) return;
      this.applyPage(page, firstPage);
      if (!changedOnce) this.announcement.set('Conversations loaded.');
    } catch (error) {
      if (revision !== this.revision) return;
      const message = error instanceof Error ? error.message : undefined;
      await this.handleFailure(message, changedOnce);
    } finally {
      if (revision === this.revision) this.loading.set(false);
    }
  }

  /** Add each conversation or earlier welcome once across overlapping pages. */
  private applyPage(page: ReturnType<typeof chatListWithWelcomeSchema.parse>, firstPage: boolean): void {
    const existing = firstPage ? [] : this.rows();
    const seen = new Set(existing.map(listRowId));
    const rows = [...existing];
    for (const row of page.rows) {
      const key = listRowId(row);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(row);
    }
    this.rows.set(rows);
    this.cursor.set(page.nextCursor ?? null);
  }

  /** Clear denied rows and restart at most once when an earlier cursor expires. */
  private async handleFailure(message: string | undefined, changedOnce: boolean): Promise<void>
  {
    if (message === ConversationReadFailure.AccessChanged)
    {
      this.revision += 1;
      this.rows.set([]);
      this.cursor.set(undefined);
      this.denied.set(true);
      this.loading.set(false);
      this.announcement.set('Access to conversations changed.');
      return;
    }
    if (message === ConversationReadFailure.ListChanged && !changedOnce)
    {
      this.rows.set([]);
      this.cursor.set(undefined);
      this.announcement.set('Conversation list changed. Showing the latest results.');
      await this.read(true, true);
      return;
    }
    this.error.set('Conversations are unavailable right now. Try again.');
    this.announcement.set('Conversations are unavailable right now.');
  }
}

/** Keep welcome ids distinct from conversation ids. */
function listRowId(row: ConversationListRow): string {
  if (row.kind === 'welcome') return `welcome:${row.welcomeId}`;
  return `conversation:${row.conversationId}`;
}

/** Look up a saved link across both sections and restart once for a changed list. */
export async function findConversation(
  conversationId: string, fetcher: Fetcher = fetch, signal?: AbortSignal,
): Promise<ChatConversation | null> {
  let changedOnce = false;
  while (true) {
    try {
      return await searchConversationSections(conversationId, fetcher, signal);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== ConversationReadFailure.ListChanged || changedOnce) {
        throw error;
      }
      // Restart at Recent page one because all old cursors may now point at another list.
      changedOnce = true;
    }
  }
}

/** Look through at most five pages each of Recent and Archived for a saved link. */
async function searchConversationSections(
  conversationId: string, fetcher: Fetcher, signal?: AbortSignal,
): Promise<ChatConversation | null> {
  const sections: ConversationSection[] = ['recent', 'archived'];
  for (const section of sections) {
    let cursor: string | undefined;
    for (let pageNumber = 0; pageNumber < 5; pageNumber += 1) {
      const url = conversationUrl(section, '', 50, cursor);
      const requestSignal = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
        : AbortSignal.timeout(15_000);
      const page = await readPage(url, fetcher, requestSignal);
      for (const row of page.rows) {
        if (row.kind !== 'welcome' && row.conversationId === conversationId) return row;
      }
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
  }
  return null;
}
