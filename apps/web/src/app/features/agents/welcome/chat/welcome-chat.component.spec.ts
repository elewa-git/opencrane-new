import { TestBed } from '@angular/core/testing';
import type { z } from 'zod';
import { welcomeCommandSchema } from '@opencrane/protocol-agents-welcome/commands';
import type { ChatContext } from '@opencrane/protocol-chat-context/types';
import type { chatListWithWelcomeSchema } from '@opencrane/protocol-chat-directory';
import type { welcomeReceiptSchema } from '@opencrane/protocol-agents-welcome';
import type { SavedWelcome } from '@opencrane/protocol-agents-welcome/types';
import type { unknownSurveyStatusSchema } from '@opencrane/protocol-agents-survey';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { WelcomeChatComponent } from './welcome-chat.component';

const active = { status: 'welcome_active', welcomeId: 'welcome-one',
  scriptVersion: 'welcome-v1', variant: 'assistant', revision: 2,
  revisionId: 'revision-two', generation: 1, position: 8, answered: 0,
  nextStep: 'weekly_help', question: 'What would make this week easier?', answer: null,
  startedAt: '2026-10-14T09:02:00.000Z', completedAt: null,
  assignmentStatus: 'assigned' } as const;

/** Keep the chat readiness read separate from saved welcome and archive data. */
function reply(
  value: ChatContext | SavedWelcome | z.output<typeof chatListWithWelcomeSchema>
    | z.output<typeof welcomeReceiptSchema> | z.output<typeof unknownSurveyStatusSchema>
    | { status: 'conflict' | 'refused' } | undefined,
  status = 200,
): Promise<Response>
{
  return Promise.resolve(new Response(JSON.stringify(value ?? {}), { status }));
}

function readyChat(): Promise<Response> {
  return reply({ memberId: 'me', assistantId: 'agent' });
}

/** Hold a model readiness reply without blocking the saved welcome read. */
function mount(
  read: (url: string, init?: RequestInit) => Promise<Response>, readChat = readyChat,
)
{
  /** Answer a chat check using its own response and route every other request to the test. */
  function serve(url: RequestInfo | URL, init?: RequestInit)
  {
    const address = url instanceof Request ? url.url : url.toString();
    if (address === '/api/chat')
      return readChat();
    return read(address, init);
  }
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
  TestBed.configureTestingModule({ imports: [WelcomeChatComponent] });
  const fixture = TestBed.createComponent(WelcomeChatComponent);
  fixture.detectChanges();
  const root = fixtureElement(fixture);
  return { fixture, root, fetchSpy };
}

/** Check the full answer before issuing a receipt for its command id. */
function commandBody(init?: RequestInit)
{
  if (typeof init?.body !== 'string')
    throw new Error('Missing command body');
  const command = welcomeCommandSchema.parse(JSON.parse(init.body));
  if (command.operation !== 'answer')
    throw new Error('Expected a welcome answer');
  return command;
}

function requestCount(screen: ReturnType<typeof mount>, path: string): number {
  function matches([url]: Parameters<typeof fetch>): boolean {
    return url === path;
  }
  const matching = screen.fetchSpy.mock.calls.filter(matches);
  return matching.length;
}

function expectStandalone(root: HTMLElement): void {
  expect(root.querySelector('nav[aria-label="Sessions"]')).toBeNull();
  expect(root.querySelector('[aria-label="Saved welcome conversation"]')).toBeNull();
  expect(root.querySelector('textarea')).toBeNull();
  expect(root.textContent).not.toContain('Archive welcome');
  expect(root.querySelector('a[href="/workspace?new=1"]')).toBeNull();
}

async function show(screen: ReturnType<typeof mount>, words: string): Promise<void> {
  await vi.waitFor(() => {
    screen.fixture.detectChanges();
    expect(screen.root.textContent).toContain(words);
  });
}

describe('saved welcome chat', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('checks the model before an approved welcome can start', async () => {
    const held = deferredReply();
    const recovered = deferredReply();
    let chatReads = 0;
    function read(): Promise<Response> {
      return reply({ status: 'not_started', nextStep: null, answered: 0,
        assistantAssigned: true, requiredStep: null });
    }
    function readChat(): Promise<Response> {
      chatReads += 1;
      return chatReads === 1 ? held.promise : recovered.promise;
    }
    const screen = mount(read, readChat);
    await show(screen, 'Checking personal chat');
    expectStandalone(screen.root);
    expect(screen.root.textContent).not.toContain('Continue with your assistant');
    held.release(await reply({ memberId: 'me', assistantId: 'agent', role: 'member',
      personalChatIssue: 'provider' }));
    await show(screen, 'Personal chat needs a model');
    expectStandalone(screen.root);
    expect(screen.root.querySelector('a[href^="/org/models"]')).toBeNull();
    expect(screen.root.querySelector('a[href="/welcome"]')).toBeNull();
    expect(screen.root.querySelector('a[href="/workspace/direct"]')?.textContent)
      .toContain('Message a colleague');
    expect(screen.root.textContent).not.toContain('Continue with your assistant');
    const retry = screen.root.querySelector('button');
    if (!(retry instanceof HTMLButtonElement)) throw new Error('Missing chat check button');
    expect(retry.textContent).toContain('Check again');
    retry.click();
    await show(screen, 'Checking personal chat');
    recovered.release(await reply({ memberId: 'me', assistantId: 'agent', role: 'member',
      personalChatIssue: 'welcome' }));
    await show(screen, 'Continue with your assistant');
    expect(chatReads).toBe(2);
  });

  it('checks a pending answer automatically and shows the completed next step', async () => {
    vi.useFakeTimers();
    let reads = 0;
    function read(url: string): Promise<Response> {
      if (url !== '/api/onboarding/welcome') return reply({ rows: [], nextCursor: null });
      reads += 1;
      const status = reads === 1 ? 'completion_pending' : 'completed';
      return reply({ ...active, status, answered: 1, nextStep: null,
        question: null, answer: 'Help with planning',
        completedAt: status === 'completed' ? '2026-10-14T09:03:00.000Z' : null });
    }
    const screen = mount(read);
    await vi.advanceTimersByTimeAsync(0);
    screen.fixture.detectChanges();
    expect(screen.root.textContent).toContain('Checking completion');
    await vi.advanceTimersByTimeAsync(2499);
    expect(reads).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    screen.fixture.detectChanges();
    expect(screen.root.textContent).toContain('Preferences saved');
    expect(screen.root.textContent).toContain('Your first chat starts with a new message.');
    expect(screen.root.textContent).toContain('Start a new chat');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(reads).toBe(2);
  });

  it.each([
    { role: 'owner', status: 'completed' },
    { role: 'admin', status: 'welcome_active' },
  ] as const)('hides $status assistant welcome until $role model setup is ready', async ({ role,
    status }) => {
    const held = deferredReply();
    let checks = 0;
    const saved = status === 'completed' ? { ...active, status, answered: 1, nextStep: null,
      question: null, answer: 'Saved private answer', completedAt: '2026-10-14T09:03:00.000Z' }
      : active;
    function read(url: string): Promise<Response> {
      if (url.startsWith('/api/conversations')) return reply({ rows: [], nextCursor: null });
      return reply(saved);
    }
    function readChat(): Promise<Response> {
      checks += 1;
      return checks === 1 ? held.promise : reply({ memberId: 'me', assistantId: 'agent', role });
    }
    const screen = mount(read, readChat);
    await show(screen, 'Checking personal chat');
    expectStandalone(screen.root);
    held.release(await reply({ memberId: 'me', assistantId: 'agent', role,
      personalChatIssue: 'provider' }));
    await show(screen, 'Set up a model');
    expectStandalone(screen.root);
    const setup = screen.root.querySelector('a[href="/org/models?from=welcome"]');
    expect(setup?.textContent).toBe('Set up a model');
    expect(screen.root.textContent).not.toContain('Saved private answer');
    expect(screen.root.textContent).not.toContain(active.question);
    const archiveReads = screen.fetchSpy.mock.calls.filter(([url]) =>
      typeof url === 'string' && url.startsWith('/api/conversations'));
    expect(archiveReads).toHaveLength(0);
    const retry = screen.root.querySelector('oc-chat-setup button');
    if (!(retry instanceof HTMLButtonElement)) throw new Error('Missing chat check button');
    retry.click();
    if (status === 'welcome_active') {
      await show(screen, active.question);
      expect(screen.root.querySelector('textarea')).not.toBeNull();
    } else {
      await show(screen, 'Saved private answer');
      const newChat = screen.root.querySelector('a[href="/workspace?new=1"]');
      expect(newChat?.textContent?.trim()).toBe('Start a new chat');
    }
    expect(checks).toBe(2);
  });

  it.each([
    { stage: 'enrolment', status: 401 },
    { stage: 'chat context', status: 403 },
  ])('clears the setup actions when $stage is refused on recheck', async ({ stage, status }) => {
    let revoked = false;
    function read(): Promise<Response> {
      if (revoked && stage === 'enrolment') return reply(undefined, status);
      return reply(active);
    }
    function readChat(): Promise<Response> {
      if (revoked) return reply(undefined, status);
      return reply({ memberId: 'me', assistantId: 'agent', role: 'admin',
        personalChatIssue: 'provider' });
    }
    const screen = mount(read, readChat);
    await show(screen, 'Set up a model');
    revoked = true;
    const retry = screen.root.querySelector('oc-chat-setup button');
    if (!(retry instanceof HTMLButtonElement)) throw new Error('Missing chat check button');
    retry.click();
    await show(screen, 'Your access has changed');
    expectStandalone(screen.root);
    expect(screen.root.querySelector('a[href^="/org/models"]')).toBeNull();
    expect(screen.root.textContent).not.toContain('Message a colleague');
    expect(screen.root.textContent).not.toContain(active.question);
    expect(requestCount(screen, '/api/chat')).toBe(stage === 'enrolment' ? 1 : 2);
  });

  it('offers a recheck when a completed welcome still has an outstanding welcome check', async () => {
    const complete = { ...active, status: 'completed' as const, answered: 1, nextStep: null, question: null,
      answer: 'Saved private answer', completedAt: '2026-10-14T09:03:00.000Z' };
    function read(url: string): Promise<Response> {
      if (url.startsWith('/api/conversations')) return reply({ rows: [], nextCursor: null });
      return reply(complete);
    }
    function readChat(): Promise<Response> {
      return reply({ memberId: 'me', assistantId: 'agent', personalChatIssue: 'welcome' });
    }
    const screen = mount(read, readChat);
    await show(screen, 'Saved private answer');
    expect(screen.root.textContent).toContain('Check again');
    expect(screen.root.textContent).not.toContain('Finish welcome');
    expect(screen.root.textContent).not.toContain('Your first chat starts with a new message.');
    expect(screen.root.querySelector('a[href="/workspace?new=1"]')).toBeNull();
  });

  it('stops after six checks and keeps a manual check with plain saving text', async () => {
    vi.useFakeTimers();
    function read(): Promise<Response> {
      return reply({ ...active, status: 'completion_pending', answered: 1 });
    }
    const screen = mount(read);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(15_000);
    screen.fixture.detectChanges();
    expect(requestCount(screen, '/api/onboarding/welcome')).toBe(7);
    expect(requestCount(screen, '/api/chat')).toBe(1);
    expect(screen.root.textContent).toContain('Your answer is still saving.');
    expect(screen.root.textContent).toContain('Check completion');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(requestCount(screen, '/api/onboarding/welcome')).toBe(7);
    const button = screen.root.querySelector('.dock button');
    if (!(button instanceof HTMLButtonElement)) throw new Error('Missing completion button');
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(requestCount(screen, '/api/onboarding/welcome')).toBe(8);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(requestCount(screen, '/api/onboarding/welcome')).toBe(8);
  });

  it('replaces the scheduled check when the member checks sooner', async () => {
    vi.useFakeTimers();
    function read(): Promise<Response> {
      return reply({ ...active, status: 'completion_pending', answered: 1 });
    }
    const screen = mount(read);
    await vi.advanceTimersByTimeAsync(0);
    screen.fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(1000);
    const button = screen.root.querySelector('.dock button');
    if (!(button instanceof HTMLButtonElement)) throw new Error('Missing completion button');
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(requestCount(screen, '/api/onboarding/welcome')).toBe(2);
    await vi.advanceTimersByTimeAsync(1500);
    expect(requestCount(screen, '/api/onboarding/welcome')).toBe(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(requestCount(screen, '/api/onboarding/welcome')).toBe(3);
  });

  it('clears the scheduled check when the page is destroyed', async () => {
    vi.useFakeTimers();
    function read(): Promise<Response> {
      return reply({ ...active, status: 'completion_pending', answered: 1 });
    }
    const screen = mount(read);
    await vi.advanceTimersByTimeAsync(0);
    screen.fixture.destroy();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(requestCount(screen, '/api/onboarding/welcome')).toBe(1);
  });

  it.each([401, 403, 503])('stops automatic checks after HTTP %s', async (status) => {
    vi.useFakeTimers();
    let reads = 0;
    function read(): Promise<Response> {
      reads += 1;
      if (reads > 1) return reply(undefined, status);
      return reply({ ...active, status: 'completion_pending', answered: 1 });
    }
    const screen = mount(read);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2500);
    screen.fixture.detectChanges();
    expect(screen.root.textContent).not.toContain('Check completion');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(reads).toBe(2);
  });

  it('shows the saved script question and sends one ordered answer on duplicate clicks', async () => {
    let posts = 0;
    let submitted: ReturnType<typeof commandBody> | undefined;
    /** Resolve only the initial answer and leave its completion check pending. */
    function read(url: string, init?: RequestInit)
    {
      if (url === '/api/onboarding/welcome' && init?.method === 'POST')
      {
        posts += 1;
        submitted = commandBody(init);
        return reply({ status: 'completion_pending', operation: 'onboarding.welcome_answer_recorded',
          commandId: submitted.commandId });
      }
      if (posts > 0)
        return reply({ ...active, status: 'completion_pending', answered: 1,
          nextStep: null, question: null, answer: 'A concise comparison of our two suppliers.' });
      return reply(active);
    }
    const screen = mount(read);
    await show(screen, active.question);
    const answer = screen.root.querySelector('textarea')!;
    answer.value = 'A concise comparison of our two suppliers.';
    answer.dispatchEvent(new Event('input'));
    screen.fixture.detectChanges();
    const send = screen.root.querySelector('button[type="submit"]');
    if (!(send instanceof HTMLButtonElement)) throw new Error('Missing send button');
    send.click();
    send.click();
    await show(screen, 'Checking completion');
    expect(posts).toBe(1);
    expect(submitted).toMatchObject({
      operation: 'answer', welcomeId: 'welcome-one', scriptVersion: 'welcome-v1',
      stepId: 'weekly_help', stepNumber: 1, generation: 1, expectedPosition: 8,
      answer: 'A concise comparison of our two suppliers.',
    });
  });

  it('keeps the assigned welcome closed if chat does not confirm the assignment', async () => {
    function read(): Promise<Response> {
      return reply({ status: 'not_started', nextStep: null, answered: 0,
        assistantAssigned: true, requiredStep: null });
    }
    function missingChat(): Promise<Response> {
      return reply({ memberId: 'me', assistantId: null, personalChatIssue: 'welcome' });
    }
    const screen = mount(read, missingChat);
    await show(screen, 'We couldn’t check personal chat');
    expectStandalone(screen.root);
    expect(screen.root.textContent).not.toContain('Continue with your assistant');
    expect(screen.root.textContent).not.toContain('Continue without an assistant');
    expect(screen.root.querySelector('a[href="/welcome"]')).toBeNull();
  });

  it.each([
    { requiredStep: 'survey', assistantAssigned: false, link: '/welcome/survey',
      words: 'Finish your survey' },
    { requiredStep: 'survey', assistantAssigned: true, link: '/welcome/survey',
      words: 'Finish your survey' },
    { requiredStep: 'persona', assistantAssigned: true, link: '/welcome/persona',
      words: 'Approve your persona' },
  ] as const)('shows the $requiredStep step before offering a start', async (caseUnderTest) => {
    const screen = mount(() => reply({ status: 'not_started', nextStep: null, answered: 0,
      assistantAssigned: caseUnderTest.assistantAssigned,
      requiredStep: caseUnderTest.requiredStep }));
    await show(screen, caseUnderTest.words);
    expect(screen.root.querySelector(`a[href="${caseUnderTest.link}"]`)).not.toBeNull();
    expect(screen.root.querySelector('.notice button')).toBeNull();
    expect(requestCount(screen, '/api/chat')).toBe(0);
  });

  async function focusOnEntry() {
    function read() {
      return reply(active);
    }
    const screen = mount(read);
    await show(screen, active.question);
    expect(document.activeElement).toBe(screen.root.querySelector('#welcome-answer'));
    const opener = screen.root.querySelector<HTMLButtonElement>('.menu-toggle');
    if (!opener) throw new Error('Missing navigation button');
    opener.focus();
    screen.fixture.changeDetectorRef.markForCheck();
    await screen.fixture.whenStable();
    expect(document.activeElement).toBe(opener);
    const tools = screen.root.querySelector('oc-navigation-menu a[href="/account/tools"]');
    expect(tools?.textContent).toBe('Browse apps');
  }
  it('focuses the answer on entry and then leaves navigation in control', focusOnEntry);

  it('marks a saved active question as resumed after a fresh page load', async () => {
    const screen = mount(() => reply(active));
    await show(screen, active.question);
    expect(screen.root.textContent).toContain('Welcome back');
    const notice = screen.root.querySelector('.resume-notice');
    const question = screen.root.querySelector('.assistant-row');
    expect(notice).not.toBeNull();
    expect(question).not.toBeNull();
    expect(notice!.compareDocumentPosition(question!) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
  });

  it('checks an unknown outcome by its original command without sending again', async () => {
    let posts = 0;
    let checked = '';
    const screen = mount((url, init) => {
      if (init?.method === 'POST') { posts += 1; return reply({ status: 'unknown' }, 503); }
      if (url.startsWith('/api/personal/changes/')) {
        checked = url;
        return reply({ status: 'unknown' }, 503);
      }
      return reply(active);
    });
    await show(screen, active.question);
    const answer = screen.root.querySelector('textarea')!;
    answer.value = 'Help with planning';
    answer.dispatchEvent(new Event('input'));
    screen.fixture.detectChanges();
    const send = screen.root.querySelector('button[type="submit"]');
    if (!(send instanceof HTMLButtonElement)) throw new Error('Missing send button');
    send.click();
    await show(screen, 'Check status');
    expect(screen.root.querySelector('textarea')).toBeNull();
    (Array.from(screen.root.querySelectorAll('button'))
      .find(button => button.textContent?.includes('Check status'))!).click();
    await vi.waitFor(() => expect(checked).toMatch(/^\/api\/personal\/changes\//));
    expect(posts).toBe(1);
  });

  it('keeps a completed welcome read-only after reload, even when archived', async () => {
    const complete = { ...active, status: 'completed' as const, answered: 1, nextStep: null,
      question: null, answer: 'Saved private answer',
      completedAt: '2026-10-14T09:03:00.000Z' };
    const screen = mount(url => {
      if (url.startsWith('/api/conversations?')) return reply({ rows: [{
        kind: 'welcome', welcomeId: complete.welcomeId, route: '/welcome',
        title: 'Welcome', createdAt: complete.startedAt,
        activityAt: complete.completedAt, unread: 0, archived: true,
        archivePosition: 12 }], nextCursor: null });
      return reply(complete);
    });
    await show(screen, 'Saved private answer');
    expect(screen.root.textContent).toContain('Preferences saved');
    const confirmationTime = screen.root.querySelectorAll('.assistant-row')[1]
      ?.querySelector('time');
    const creaseTime = screen.root.querySelector('.crease time');
    expect(confirmationTime?.getAttribute('datetime')).toBe(complete.completedAt);
    expect(confirmationTime?.textContent?.trim()).toBe('09:03');
    expect(creaseTime?.getAttribute('datetime')).toBe(complete.completedAt);
    expect(creaseTime?.textContent?.trim()).toBe('14 Oct 2026, 09:03');
    expect(screen.root.querySelector('textarea')).toBeNull();
    expect(screen.root.textContent).toContain('Read-only');
    await show(screen, 'Restore to list');
    expect(screen.root.querySelector('a[href="/workspace/direct?conversation="]')).toBeNull();
  });

  it('clears private words when access is denied after an earlier read', async () => {
    let reads = 0;
    const screen = mount((url, init) => {
      if (init?.method === 'POST') return reply({ status: 'conflict' }, 409);
      if (url === '/api/onboarding/welcome') {
        reads += 1;
        return reads === 1 ? reply(active) : reply({ status: 'refused' }, 403);
      }
      return reply(undefined, 404);
    });
    await show(screen, active.question);
    const answer = screen.root.querySelector('textarea')!;
    answer.value = 'Private words';
    answer.dispatchEvent(new Event('input'));
    screen.fixture.detectChanges();
    const send = screen.root.querySelector('button[type="submit"]');
    if (!(send instanceof HTMLButtonElement)) throw new Error('Missing send button');
    send.click();
    await show(screen, 'access has changed');
    expect(screen.root.textContent).not.toContain('Private words');
    expect(screen.root.textContent).not.toContain(active.question);
  });

  it('requires fresh review after a competing answer changes saved progress', async () => {
    let reads = 0;
    const screen = mount((url, init) => {
      if (init?.method === 'POST') return reply({ status: 'conflict' }, 409);
      if (url === '/api/onboarding/welcome') {
        reads += 1;
        return reply(reads === 1 ? active : { ...active, status: 'completed',
          answered: 1, answer: 'A newer saved answer', nextStep: null,
          question: null, completedAt: '2026-10-14T09:03:00.000Z' });
      }
      return reply(undefined, 404);
    });
    await show(screen, active.question);
    const answer = screen.root.querySelector('textarea')!;
    answer.value = 'Old draft';
    answer.dispatchEvent(new Event('input'));
    screen.fixture.detectChanges();
    const send = screen.root.querySelector('button[type="submit"]');
    if (!(send instanceof HTMLButtonElement)) throw new Error('Missing send button');
    send.click();
    await show(screen, 'Review saved welcome');
    expect(screen.root.textContent).not.toContain('Old draft');
    expect(screen.root.querySelector('textarea')).toBeNull();
  });

  it('offers direct and group drafts after no-assistant completion', async () => {
    const noAssistant = { ...active, status: 'completed' as const, variant: 'no_assistant' as const,
      assignmentStatus: 'assigned', answered: 1, nextStep: null,
      question: null, answer: 'Continue to workspace',
      completedAt: '2026-10-14T09:03:00.000Z' };
    const screen = mount(url => {
      if (url.startsWith('/api/conversations?')) return reply({ rows: [{
        kind: 'welcome', welcomeId: noAssistant.welcomeId, route: '/welcome',
        title: 'Welcome', createdAt: noAssistant.startedAt,
        activityAt: noAssistant.completedAt, unread: 0, archived: false,
        archivePosition: 0 }], nextCursor: null });
      return reply(noAssistant);
    });
    await show(screen, 'Message a colleague');
    await show(screen, 'Message a group');
    expect(screen.root.querySelector('.no-assistant-notice')?.textContent)
      .toContain('You finished welcome without a personal assistant');
    expect(screen.root.querySelector('.no-assistant-notice')?.textContent)
      .toContain('Welcome saved');
    expect(screen.root.querySelector('.transcript')).toBeNull();
    expect(screen.root.textContent).not.toContain('Continue to workspace');
    expect(screen.root.querySelector('a[href="/workspace/direct"]')).not.toBeNull();
    expect(screen.root.querySelector('.completed-dock a[href="/workspace"]')).toBeNull();
    expect(screen.root.querySelector('textarea')).toBeNull();
    expect(requestCount(screen, '/api/chat')).toBe(0);
  });
});
