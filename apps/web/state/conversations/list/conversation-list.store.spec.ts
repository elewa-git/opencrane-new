import { assert } from 'vitest';
import type { WelcomeListRow } from '@opencrane/protocol-chat-directory/types';
import { deferredReply } from '../../../test/support/deferred-reply';
import { ConversationListStore, findConversation } from './conversation-list.store';

const wire = {
  session: 'agent_session',
  group: 'group',
  welcome: 'welcome',
} as const;

function conversationIds(list: ConversationListStore): string[]
{
  const ids: string[] = [];
  for (const item of list.rows()) {
    if (item.kind !== wire.welcome)
      ids.push(item.conversationId);
  }
  return ids;
}

function row(id: string, mode: typeof wire.session | typeof wire.group = wire.session)
{
  const common = { conversationId: id, createdAt: '2026-10-14T00:00:00Z', title: id };
  if (mode === wire.group)
    return { ...common, mode, participantIds: ['me', 'you'] };
  return { ...common, mode, createdBy: 'me', assistantId: 'assistant' };
}

function reply(rows: ReturnType<typeof row>[], nextCursor: string | null = null)
{
  return new Response(JSON.stringify({ rows, nextCursor }));
}

function changedReply(): Response
{
  return new Response('{"status":"list_changed"}', { status: 409 });
}

function restoreMocks(): void
{
  vi.restoreAllMocks();
}

function listChecks()
{
  afterEach(restoreMocks);

  async function keepsWelcome(): Promise<void>
  {
    const welcome: WelcomeListRow = { kind: wire.welcome, welcomeId: 'saved-welcome', route: '/welcome',
      title: 'Welcome', createdAt: '2026-10-14T09:02:00.000Z',
      activityAt: '2026-10-14T09:03:00.000Z', unread: 0,
      archived: false, archivePosition: 0 };
    function page(rows: (typeof welcome | ReturnType<typeof row>)[], nextCursor: string | null = null)
    {
      return new Response(JSON.stringify({ rows, nextCursor }));
    }
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(page([row('ordinary')], 'next'));
    fetcher.mockResolvedValueOnce(page([welcome, welcome]));
    fetcher.mockResolvedValueOnce(page([welcome]));
    fetcher.mockResolvedValueOnce(page([]));
    fetcher.mockResolvedValueOnce(page([{ ...welcome, archived: true, archivePosition: 12 }]));
    const list = new ConversationListStore(fetcher);

    await list.change('recent', '');
    await list.loadMore();
    assert.deepInclude(list.rows(), welcome);
    assert.lengthOf(list.rows(), 2);
    await list.change('recent', wire.welcome);
    assert.deepEqual(list.rows(), [welcome]);
    await list.change('archived', '');
    assert.deepEqual(list.rows(), []);
    await list.change('archived', wire.welcome);
    assert.deepEqual(list.rows(), [{ ...welcome, archived: true, archivePosition: 12 }]);
  }
  it('keeps one saved welcome across recent, search and later pages',
    keepsWelcome);

  async function combinesPages(): Promise<void>
  {
    const pending = deferredReply();
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(reply([row('first')], 'page-2'));
    fetcher.mockReturnValueOnce(pending.promise);
    const list = new ConversationListStore(fetcher);
    await list.change('archived', 'quarterly');
    const loading = list.loadMore();
    await list.loadMore();
    assert.lengthOf(fetcher.mock.calls, 2);
    assert.include(fetcher.mock.calls[1]?.[0], 'section=archived&q=quarterly&limit=20&cursor=page-2');
    assert.lengthOf(list.rows(), 1);
    assert.strictEqual(list.announcement(), 'Loading more conversations…');
    pending.release(reply([row('first'), row('second')]));
    await loading;
    assert.deepEqual(conversationIds(list), ['first', 'second']);
    assert.strictEqual(list.empty(), false);
  }
  it('loads more with the same filters, deduplicates and blocks concurrent clicks',
    combinesPages);

  async function waitsForLastPage(): Promise<void>
  {
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(reply([], 'next'));
    fetcher.mockResolvedValueOnce(reply([]));
    fetcher.mockResolvedValueOnce(reply([]));
    const list = new ConversationListStore(fetcher);
    await list.change('recent', 'missing');
    assert.strictEqual(list.empty(), false);
    await list.loadMore();
    assert.strictEqual(list.empty(), true);
    assert.strictEqual(list.noMatches(), true);
    await list.change('recent', '');
    assert.strictEqual(list.noMatches(), false);
  }
  it('waits for the final page before showing an empty state and clears search',
    waitsForLastPage);

  async function retriesChangedList(): Promise<void>
  {
    const changed = new Response('{"status":"list_changed"}', { status: 409 });
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(reply([row('old')], 'next'));
    fetcher.mockResolvedValueOnce(changed);
    fetcher.mockResolvedValueOnce(reply([row('fresh')], 'next'));
    fetcher.mockResolvedValueOnce(new Response('{}', { status: 503 }));
    fetcher.mockRejectedValueOnce(new TypeError('offline'));
    const list = new ConversationListStore(fetcher);
    await list.change('recent', '');
    await list.loadMore();
    assert.deepEqual(conversationIds(list), ['fresh']);
    assert.strictEqual(list.announcement(), 'Conversation list changed. Showing the latest results.');
    assert.lengthOf(fetcher.mock.calls, 3);
    await list.loadMore();
    assert.lengthOf(list.rows(), 1);
    assert.isOk(list.error());
    await list.loadMore();
    assert.lengthOf(list.rows(), 1);
  }
  it('reloads once after list_changed and keeps rows on temporary failures',
    retriesChangedList);

  async function stopsRepeatedChanges(): Promise<void>
  {
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(reply([row('old')], 'next'));
    fetcher.mockResolvedValueOnce(changedReply());
    fetcher.mockResolvedValueOnce(changedReply());
    const list = new ConversationListStore(fetcher);

    await list.change('recent', '');
    await list.loadMore();

    assert.lengthOf(fetcher.mock.calls, 3);
    assert.notInclude(fetcher.mock.calls[2]?.[0], 'cursor=');
    assert.deepEqual(list.rows(), []);
    assert.include(list.error(), 'Try again');
    assert.strictEqual(list.denied(), false);
  }
  it('stops after a second list change and offers Retry',
    stopsRepeatedChanges);

  async function deniesBeforeBody(status: number): Promise<void>
  {
    const stalled = new Response('{}', { status });
    const held = deferredReply();
    const readBody = vi.spyOn(stalled, 'json');
    readBody.mockReturnValue(held.promise);
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(reply([row('private')], 'next'));
    fetcher.mockResolvedValueOnce(stalled);
    const list = new ConversationListStore(fetcher);
    await list.change('recent', '');

    const loading = list.loadMore();
    function accessEnded()
    {
      assert.isTrue(list.denied());
    }
    await vi.waitFor(accessEnded);
    await loading;

    assert.deepEqual(list.rows(), []);
    assert.isUndefined(list.cursor());
    assert.lengthOf(readBody.mock.calls, 0);
  }
  it.each([401, 403])('clears protected rows before reading a stalled %i body',
    deniesBeforeBody);

  async function ignoresLatePage(): Promise<void>
  {
    const pending = deferredReply();
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockReturnValueOnce(pending.promise);
    fetcher.mockResolvedValueOnce(reply([row('current')]));
    fetcher.mockResolvedValueOnce(new Response('{}', { status: 403 }));
    const list = new ConversationListStore(fetcher);
    const old = list.change('recent', 'old');
    await list.change('archived', 'new');
    pending.release(reply([row('stale')]));
    await old;
    assert.deepEqual(conversationIds(list), ['current']);
    await list.change('recent', '');
    assert.deepEqual(list.rows(), []);
    assert.strictEqual(list.denied(), true);
  }
  it('clears denied rows and ignores late section and query replies',
    ignoresLatePage);

  async function limitsSearch(): Promise<void>
  {
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValue(reply([], 'next'));
    const list = new ConversationListStore(fetcher);
    await list.change('recent', '');
    await list.change('recent', 'x'.repeat(120));
    assert.lengthOf(list.query(), 100);
    assert.notInclude(fetcher.mock.calls[1]?.[0], 'cursor=');
  }
  it('limits search to 100 characters and resets its cursor',
    limitsSearch);
}
describe('server-backed conversations list', listChecks);

function resumeChecks()
{
  afterEach(restoreMocks);

  async function findsArchivedChat(): Promise<void>
  {
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(reply([row('other')], 'next'));
    fetcher.mockResolvedValueOnce(reply([row('team')]));
    fetcher.mockResolvedValueOnce(reply([]));
    fetcher.mockResolvedValueOnce(reply([row(wire.group, wire.group)]));
    const team = await findConversation('team', fetcher);
    const group = await findConversation(wire.group, fetcher);
    assert.strictEqual(team?.conversationId, 'team');
    assert.strictEqual(group?.mode, wire.group);
    assert.include(fetcher.mock.calls[1]?.[0], 'cursor=next');
    assert.include(fetcher.mock.calls[3]?.[0], 'section=archived');
  }
  it('finds a team session on page two and a group in archived',
    findsArchivedChat);

  async function limitsPages(): Promise<void>
  {
    function neverFinal()
    {
      return Promise.resolve(reply([row('other')], 'next'));
    }
    const fetcher = vi.fn(neverFinal);
    assert.isNull(await findConversation('missing', fetcher));
    assert.lengthOf(fetcher.mock.calls, 10);
    fetcher.mockReset();
    fetcher.mockResolvedValue(new Response('{}', { status: 503 }));
    const lookup = expect(findConversation('missing', fetcher)).rejects;
    await lookup.toThrow();
  }
  it('stops after five pages in each section and treats outages as retryable',
    limitsPages);

  async function restartsLookup(): Promise<void>
  {
    const changed = new Response('{"status":"list_changed"}', { status: 409 });
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(reply([row('other')], 'old-cursor'));
    fetcher.mockResolvedValueOnce(changed);
    fetcher.mockResolvedValueOnce(reply([row('saved')]));

    const found = await findConversation('saved', fetcher);

    assert.strictEqual(found?.conversationId, 'saved');
    assert.lengthOf(fetcher.mock.calls, 3);
    assert.include(fetcher.mock.calls[2]?.[0], 'section=recent');
    assert.notInclude(fetcher.mock.calls[2]?.[0], 'cursor=');
  }
  it('restarts at Recent page one after one list change and finds the saved chat',
    restartsLookup);

  async function allowsManualRetry(): Promise<void>
  {
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(changedReply());
    fetcher.mockResolvedValueOnce(changedReply());

    const lookup = expect(findConversation('saved', fetcher)).rejects;
    await lookup.toThrow('list_changed');
    assert.lengthOf(fetcher.mock.calls, 2);
  }
  it('stops after a second lookup list change and keeps the failure retryable',
    allowsManualRetry);
}
describe('resume lookup', resumeChecks);

async function refusesUnreadablePages()
{
  const examples = [
    { status: 200, body: '{' },
    { status: 200, body: '{"rows":[{"mode":"group","participantIds":42}]}' },
    { status: 409, body: '{"status":7}' },
    { status: 409, body: '{' },
    { status: 503, body: '{"status":"list_changed"}' },
  ];
  for (const example of examples)
  {
    function _unreadablePage(): Promise<Response>
    {
      const response = new Response(example.body, { status: example.status });
      return Promise.resolve(response);
    }
    const fetcher = vi.fn(_unreadablePage);
    const list = new ConversationListStore(fetcher);
    await list.change('recent', '');
    assert.lengthOf(fetcher.mock.calls, 1);
    assert.include(list.error(), 'Try again');
    assert.deepEqual(list.rows(), []);
    assert.strictEqual(list.denied(), false);
  }
}

it('never restarts the list for bad data or an unrelated failure', refusesUnreadablePages);

async function acceptsExtraStatusFields()
{
  const changed = new Response('{"status":"list_changed","more":true}', { status: 409 });
  const fetcher = vi.fn<typeof fetch>();
  fetcher.mockResolvedValueOnce(changed);
  fetcher.mockResolvedValueOnce(reply([row('fresh')]));
  const list = new ConversationListStore(fetcher);
  await list.change('recent', '');
  assert.deepEqual(conversationIds(list), ['fresh']);
  assert.lengthOf(fetcher.mock.calls, 2);
}

it('still restarts once for the saved list change even with extra response details',
  acceptsExtraStatusFields);
