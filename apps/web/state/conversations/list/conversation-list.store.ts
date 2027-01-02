/** @file Keep the selected list, search and next page together for the signed-in member. */

import { computed, signal } from '@angular/core';
import {
  chatListChangedSchema,
  chatListWithWelcomeSchema,
} from '@opencrane/protocol-chat-directory';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { ConversationSection } from '@opencrane/protocol-conversations-list/sections';
import {
  ConversationReadFailure, type ConversationListRow, type Fetcher,
} from './conversation-list.types';

const welcomeEntry = 'welcome';
const firstPageNotice = 'Loading conversations…';
const morePagesNotice = 'Loading more conversations…';
const unreadableResponse = 'Unreadable response';
const searchLimit = 100;
const listPageSize = 20;
const lookupPageSize = 50;
const lookupPageLimit = 5;
const lookupTimeoutMs = 15_000;

/** Keep a page cursor with the search and section that produced it. */
function conversationUrl(
  section: ConversationSection, query: string, limit: number, cursor?: string,
): string
{
  const params = new URLSearchParams({ section, q: query, limit: String(limit) });
  if (cursor)
    params.set('cursor', cursor);
  return `/api/conversations?${params.toString()}`;
}

/** Treat a broken error response as an ordinary failure instead of restarting the list. */
async function confirmsListChange(response: Response): Promise<boolean>
{
  try {
    const result = chatListChangedSchema.safeParse(await response.json());
    return result.success;
  } catch (error) {
    const cause = error instanceof Error ? error.name : unreadableResponse;
    console.warn('Could not read the conversation list status', { cause });
    return false;
  }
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
    const changed = await confirmsListChange(response);
    if (response.status === 409 && changed)
      throw new Error(ConversationReadFailure.ListChanged);
    throw new Error(ConversationReadFailure.Unavailable);
  }
  return chatListWithWelcomeSchema.parse(await response.json());
}

/** Load the visible conversations and discard old results when access or the query changes. */
export class ConversationListStore
{
  private readonly sectionValue = signal<ConversationSection>(ConversationSection.Recent);
  /** Select recent or archived conversations. */
  readonly section = this.sectionValue.asReadonly();
  private readonly queryValue = signal('');
  /** Keep the current search term with its list request. */
  readonly query = this.queryValue.asReadonly();
  private readonly rowsValue = signal<ConversationListRow[]>([]);
  /** Show only conversations from the latest authorised read. */
  readonly rows = this.rowsValue.asReadonly();
  private readonly cursorValue = signal<string | null | undefined>(undefined);
  /** Offer the next page only when the server returned a continuation. */
  readonly cursor = this.cursorValue.asReadonly();
  private readonly loadingValue = signal(false);
  /** Prevent duplicate reads while a page is being checked. */
  readonly loading = this.loadingValue.asReadonly();
  private readonly errorValue = signal('');
  /** Describe a failed request without revealing private content. */
  readonly error = this.errorValue.asReadonly();
  private readonly deniedValue = signal(false);
  /** Clear the list and stop paging when access ends. */
  readonly denied = this.deniedValue.asReadonly();
  private readonly announcementValue = signal('');
  /** Announce the result of the latest completed list update. */
  readonly announcement = this.announcementValue.asReadonly();
  /** Confirm there are no conversations after a successful read. */
  readonly empty = computed(this.listIsEmpty.bind(this));
  /** Distinguish an empty search result from an empty conversation list. */
  readonly noMatches = computed(this.searchIsEmpty.bind(this));
  private revision = 0;
  private request?: AbortController;
  private readonly fetcher: Fetcher;

  /** Use the browser for real reads or a supplied fetcher in a test. */
  constructor(fetcher: Fetcher = fetch)
  {
    this.fetcher = fetcher;
  }

  /** Wait for the last page before showing an empty list. */
  private listIsEmpty(): boolean
  {
    return !this.loading() && !this.error() && !this.denied()
      && this.cursor() === null && this.rows().length === 0;
  }

  /** Offer to clear a search only when there was a search term. */
  private searchIsEmpty(): boolean
  {
    return this.empty() && Boolean(this.query());
  }

  /** Forget the old page when the person changes the section or search. */
  async change(section: ConversationSection, query: string): Promise<void>
  {
    this.request?.abort();
    this.revision += 1;
    this.sectionValue.set(section);
    this.queryValue.set(query.slice(0, searchLimit));
    this.cursorValue.set(undefined);
    this.errorValue.set('');
    this.deniedValue.set(false);
    await this.read(true, false);
  }

  /** Follow the current cursor once, without starting a second read on repeated clicks. */
  async loadMore(): Promise<void>
  {
    if (this.loading() || this.denied() || this.cursor() === null)
      return;
    await this.read(false, false);
  }

  /** Cancel the pending read when the person leaves the list. */
  destroy(): void
  {
    this.revision += 1;
    this.request?.abort();
  }

  /** Ignore a late page after the person changes the search or leaves. */
  private async read(firstPage: boolean, changedOnce: boolean): Promise<void>
  {
    const revision = this.revision;
    const cursor = firstPage ? undefined : this.cursor();
    const url = conversationUrl(this.section(), this.query(), listPageSize, cursor ?? undefined);
    const request = new AbortController();
    this.request = request;
    this.loadingValue.set(true);
    this.errorValue.set('');
    if (!changedOnce) {
      this.announcementValue.set(firstPage ? firstPageNotice : morePagesNotice);
    }
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(lookupTimeoutMs)]);
      const page = await readPage(url, this.fetcher, signal);
      if (revision !== this.revision)
        return;
      this.applyPage(page, firstPage);
      if (!changedOnce)
        this.announcementValue.set('Conversations loaded.');
    } catch (error) {
      if (revision !== this.revision)
        return;
      const message = error instanceof Error ? error.message : undefined;
      await this.handleFailure(message, changedOnce);
    } finally {
      if (revision === this.revision)
        this.loadingValue.set(false);
    }
  }

  /** Add each conversation or earlier welcome once across overlapping pages. */
  private applyPage(page: ReturnType<typeof chatListWithWelcomeSchema.parse>, firstPage: boolean): void
  {
    const existing = firstPage ? [] : this.rows();
    const seen = new Set(existing.map(listRowId));
    const rows = [...existing];
    for (const row of page.rows) {
      const key = listRowId(row);
      if (seen.has(key))
        continue;
      seen.add(key);
      rows.push(row);
    }
    this.rowsValue.set(rows);
    this.cursorValue.set(page.nextCursor ?? null);
  }

  /** Clear denied rows and restart at most once when an earlier cursor expires. */
  private async handleFailure(message: string | undefined, changedOnce: boolean): Promise<void>
  {
    if (message === ConversationReadFailure.AccessChanged)
    {
      this.revision += 1;
      this.rowsValue.set([]);
      this.cursorValue.set(undefined);
      this.deniedValue.set(true);
      this.loadingValue.set(false);
      this.announcementValue.set('Access to conversations changed.');
      return;
    }
    if (message === ConversationReadFailure.ListChanged && !changedOnce)
    {
      this.rowsValue.set([]);
      this.cursorValue.set(undefined);
      this.announcementValue.set('Conversation list changed. Showing the latest results.');
      await this.read(true, true);
      return;
    }
    this.errorValue.set('Conversations are unavailable right now. Try again.');
    this.announcementValue.set('Conversations are unavailable right now.');
  }
}

/** Keep welcome ids distinct from conversation ids. */
function listRowId(row: ConversationListRow): string
{
  if (row.kind === welcomeEntry)
    return `welcome:${row.welcomeId}`;
  return `conversation:${row.conversationId}`;
}

/** Look up a saved link across both sections and restart once for a changed list. */
export async function findConversation(
  conversationId: string, fetcher: Fetcher = fetch, signal?: AbortSignal,
): Promise<ChatConversation | null>
{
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
): Promise<ChatConversation | null>
{
  const sections: ConversationSection[] = [ConversationSection.Recent, ConversationSection.Archived];
  for (const section of sections) {
    let cursor: string | undefined;
    for (let pageNumber = 0; pageNumber < lookupPageLimit; pageNumber += 1) {
      const url = conversationUrl(section, '', lookupPageSize, cursor);
      const requestSignal = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(lookupTimeoutMs)])
        : AbortSignal.timeout(lookupTimeoutMs);
      const page = await readPage(url, fetcher, requestSignal);
      for (const row of page.rows) {
        if (row.kind !== welcomeEntry && row.conversationId === conversationId)
          return row;
      }
      if (!page.nextCursor)
        break;
      cursor = page.nextCursor;
    }
  }
  return null;
}
