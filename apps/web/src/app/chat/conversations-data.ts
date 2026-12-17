import { conversationStatus, type Turn } from './chat-state';
import { computed, signal } from '@angular/core';
import { chatListWithWelcomeSchema, sessionSlug, type ChatConversation, type ChatRow,
  type WelcomeListRow } from '@opencrane/protocol';

export type ConversationListRow = ChatConversation | WelcomeListRow;

export interface PendingChatMessage {
  id: string;
  conversationId: string;
  text: string;
  attachmentIds?: string[];
  executionMode?: 'memory_free';
  useChatGptPlan?: true;
  chatGptPlanOfferId?: string;
}

export function createPendingMessage(
  text: string, selectedId: string, creationId: string, memoryFree: boolean,
  attachmentIds: string[] = [],
): { pending: PendingChatMessage; creationId: string } {
  let nextCreationId = creationId;
  if (!selectedId && !nextCreationId) {
    nextCreationId = crypto.randomUUID();
  }
  const conversationId = selectedId || nextCreationId;
  const pending: PendingChatMessage = { id: crypto.randomUUID(), conversationId,
    text: text.trim() };
  if (attachmentIds.length) pending.attachmentIds = [...attachmentIds];
  if (memoryFree) {
    pending.executionMode = 'memory_free';
  }
  return { pending, creationId: nextCreationId };
}

export function workspaceTitle(
  denied: boolean, selected: string,
  turns: { author: string; text: string }[], conversations: ChatConversation[],
): string {
  if (denied) return 'Unavailable';
  if (!selected) return 'New session';
  let savedTitle = '';
  for (const conversation of conversations) {
    if (conversation.conversationId === selected && conversation.title
      && conversation.title !== 'New session') savedTitle = conversation.title;
  }
  // Show a long saved title in full; short session names still follow the first message.
  if (savedTitle.length > 24) return savedTitle;
  for (const turn of turns) {
    if (turn.author === 'you' && turn.text) return sessionSlug(turn.text);
  }
  return savedTitle || 'New session';
}

export function selectedSessionPayingGroupId(
  conversations: ChatConversation[], selectedId: string,
): string {
  const selectedRow = conversations.find(isSelectedConversation.bind(null, selectedId));
  if (!selectedRow || selectedRow.mode !== 'agent_session') return '';
  return selectedRow.payingGroupId ?? '';
}

export type ConversationSection = 'recent' | 'archived';
type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

function conversationUrl(
  section: ConversationSection, query: string, limit: number, cursor?: string,
): string {
  const params = new URLSearchParams({ section, q: query, limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  return `/api/conversations?${params.toString()}`;
}

async function readPage(url: string, fetcher: Fetcher, signal?: AbortSignal) {
  const init: RequestInit = signal ? { signal } : {};
  const response = await fetcher(url, init);
  // Clear protected conversations as soon as the server refuses access.
  if (response.status === 401 || response.status === 403) throw new Error('access_changed');
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    if (response.status === 409 && hasStatus(body, 'list_changed')) {
      throw new Error('list_changed');
    }
    throw new Error('unavailable');
  }
  const body: unknown = await response.json();
  return chatListWithWelcomeSchema.parse(body);
}

function hasStatus(value: unknown, status: string): boolean {
  return typeof value === 'object' && value !== null && 'status' in value
    && value.status === status;
}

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

  constructor(fetcher: Fetcher = fetch) {
    this.fetcher = fetcher;
  }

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

  async loadMore(): Promise<void> {
    if (this.loading() || this.denied() || this.cursor() === null) return;
    await this.read(false, false);
  }

  destroy(): void {
    this.revision += 1;
    this.request?.abort();
  }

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
      await this.handleFailure(error, changedOnce);
    } finally {
      if (revision === this.revision) this.loading.set(false);
    }
  }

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

  private async handleFailure(error: unknown, changedOnce: boolean): Promise<void> {
    if (error instanceof Error && error.message === 'access_changed') {
      this.revision += 1;
      this.rows.set([]);
      this.cursor.set(undefined);
      this.denied.set(true);
      this.loading.set(false);
      this.announcement.set('Access to conversations changed.');
      return;
    }
    if (error instanceof Error && error.message === 'list_changed' && !changedOnce) {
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

function listRowId(row: ConversationListRow): string {
  if (row.kind === 'welcome') return `welcome:${row.welcomeId}`;
  return `conversation:${row.conversationId}`;
}

export async function findConversation(
  conversationId: string, fetcher: Fetcher = fetch, signal?: AbortSignal,
): Promise<ChatConversation | null> {
  let changedOnce = false;
  while (true) {
    try {
      return await searchConversationSections(conversationId, fetcher, signal);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'list_changed' || changedOnce) {
        throw error;
      }
      // Restart at Recent page one because all old cursors may now point at another list.
      changedOnce = true;
    }
  }
}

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

export function isTeamConversation(row: ChatConversation | undefined): boolean {
  return row?.mode === 'agent_session' && row.assistantKind === 'team';
}

export function includeRequestedConversation(
  rows: ChatConversation[], requested: ChatConversation,
): ChatConversation[] {
  for (const row of rows) {
    if (row.conversationId === requested.conversationId) return rows;
  }
  return [...rows, requested];
}

function isSelectedConversation(conversationId: string, row: ChatConversation): boolean {
  return row.conversationId === conversationId;
}

export function displayAgentSessions(rows: ChatConversation[]): ChatConversation[] {
  const sessions: ChatConversation[] = [];
  for (const row of rows) {
    if (row.mode !== 'agent_session') continue;
    const title = row.title?.trim() || 'New session';
    sessions.push({ ...row, title });
  }
  return sessions;
}

type AgentResume = { kind: 'found'; row: ChatConversation }
  | { kind: 'missing' } | { kind: 'denied' } | { kind: 'unavailable' }
  | { kind: 'changed' };

export async function resumeAgentSession(
  conversationId: string, known: ChatConversation[],
): Promise<AgentResume> {
  let row = known.find(candidate => candidate.conversationId === conversationId);
  if (!row) {
    try {
      row = await findConversation(conversationId) ?? undefined;
    } catch (error) {
      if (error instanceof Error && error.message === 'access_changed') {
        return { kind: 'denied' };
      }
      if (error instanceof Error && error.message === 'list_changed') {
        return { kind: 'changed' };
      }
      return { kind: 'unavailable' };
    }
  }
  if (row?.mode !== 'agent_session') return { kind: 'missing' };
  const displayed = displayAgentSessions([row]);
  return { kind: 'found', row: displayed[0]! };
}

export function selectedSessionAssistant(
  selected: () => ChatConversation | undefined, ownAssistant: () => string | null,
): string | null {
  const conversation = selected();
  if (conversation?.mode === 'agent_session') return conversation.assistantId;
  return ownAssistant();
}

export function updateSessionSummaries(
  conversations: ChatConversation[], selected: string, rows: ChatRow[], turns: Turn[],
): ChatConversation[] {
  let title: string | undefined;
  let latest: Turn | undefined;
  for (const turn of turns) {
    if (turn.author === 'agent') latest = turn;
    if (!title && (turn.author === 'you' || turn.author === 'person') && turn.text) {
      title = sessionSlug(turn.text);
    }
  }
  let status = conversationStatus(latest?.state);
  for (const row of rows) {
    if (row.type === 'conversation.closed') status = 'closed';
  }
  function updateConversation(row: ChatConversation): ChatConversation {
    if (row.conversationId !== selected) return row;
    if (title && (!row.title || row.title === 'New session')) {
      return { ...row, title, status };
    }
    return { ...row, status };
  }
  return conversations.map(updateConversation);
}
