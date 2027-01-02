import { TestBed } from '@angular/core/testing';
import type { z } from 'zod';
import { surveyCommandSchema } from '@opencrane/protocol-agents-survey/commands';
import type { chatGroupsSchema } from '@opencrane/protocol-chat-participants';
import type { surveyReceiptSchema } from '@opencrane/protocol-agents-survey';
import type { Progress } from '@opencrane/protocol-agents-progress/types';
import type { sessionIdentitySchema } from '@opencrane/protocol-identity-sessions';
import { fixtureElement } from '../../../../../../../test/support/fixture-element';
import { NAVIGATE, type Navigate } from '../../../../../core/navigate';
import { SurveyComponent } from '../survey.component';

const emptyProgress: Progress = {
  state: 'not_started',
  survey: { generation: 1, position: 0, nextStep: 1, steps: [] },
};
const savedName = {
  status: 'confirmed', commandId: 'saved', eventId: 'event', position: 1,
  operation: 'onboarding.survey_step_saved', time: '2026-10-14T09:30:00.000Z',
  answers: { step: 1, preferredName: 'Alex', pronouns: null },
};
const savedProgress: Progress = {
  state: 'survey',
  survey: { generation: 1, position: 1, nextStep: 2, steps: [savedName] },
};
const threeSavedSteps = {
  state: 'survey' as const,
  survey: { generation: 1, position: 3, nextStep: 4, steps: [
    savedName,
    { time: '2026-10-14T09:31:00.000Z', answers: { step: 2, work: 'Teaching' } },
    { time: '2026-10-14T09:32:00.000Z', answers: { step: 3, style: 'Brief' } },
  ] },
};

/** Return saved progress, identity, groups or the outcome of one survey command. */
function json(
  value: Progress | z.output<typeof sessionIdentitySchema> | z.output<typeof chatGroupsSchema>
    | z.output<typeof surveyReceiptSchema>,
  status = 200,
): Promise<Response>
{
  const response = new Response(JSON.stringify(value), {
    status, headers: { 'content-type': 'application/json' },
  });
  return Promise.resolve(response);
}

function buttonNamed(element: HTMLElement, label: string): HTMLButtonElement {
  const buttons = Array.from(element.querySelectorAll('button'));
  const button = buttons.find(candidate => candidate.textContent?.includes(label));
  if (!button) throw new Error(`Missing button: ${label}`);
  return button;
}

describe('welcome survey', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  /** Use null for a failed progress read so a draft remains local. */
  function open(progress: Progress | null = emptyProgress)
  {
    const navigate = vi.fn<Navigate>();
    /** Keep the identity response independent from survey progress and group reads. */
    function read(url: RequestInfo | URL)
    {
      if (url === '/auth/me')
        return json({ authenticated: true, user: { name: 'Alex' } });
      if (url === '/api/onboarding')
      {
        if (progress === null)
          return json({ status: 'unavailable' }, 503);
        return json(progress);
      }
      if (url === '/api/chat/groups?limit=16')
        return json({ rows: [], next: null });
      return json({ status: 'unknown' }, 503);
    }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(read);
    TestBed.configureTestingModule({
      imports: [SurveyComponent], providers: [{ provide: NAVIGATE, useValue: navigate }],
    });
    const fixture = TestBed.createComponent(SurveyComponent);
    fixture.detectChanges();
    const element = fixtureElement(fixture);
    return { fixture, element, fetchSpy, navigate };
  }

  async function ready(fixture: ReturnType<typeof open>['fixture'], element: HTMLElement) {
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.querySelector('h1')?.textContent).toContain('Welcome survey');
      expect(element.textContent).not.toContain('Checking your progress');
    });
    if (element.querySelector('#survey-name')) {
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(element.querySelector<HTMLInputElement>('#survey-name')?.value).toBe('Alex');
      });
    }
  }

  it('resumes the first unsaved step, focuses its heading and shows the saved time', async () => {
    const { fixture, element } = open(savedProgress);
    await ready(fixture, element);
    expect(element.textContent).toContain('Step 2 of 4');
    await vi.waitFor(() => expect(element.querySelector('h2')).toBe(document.activeElement));
    expect(element.querySelector('time')?.dateTime).toBe('2026-10-14T09:30:00.000Z');
  });

  it('cancels the survey requests when the screen closes', async () => {
    const { fixture, element, fetchSpy } = open();
    await ready(fixture, element);
    const progressRequest = fetchSpy.mock.calls[0]?.[1]?.signal;
    const identityRequest = fetchSpy.mock.calls[1]?.[1]?.signal;
    expect(progressRequest?.aborted).toBe(false);
    expect(identityRequest?.aborted).toBe(false);
    fixture.destroy();
    expect(progressRequest?.aborted).toBe(true);
    expect(identityRequest?.aborted).toBe(true);
  });

  async function readsAnswersAfterWelcome(state: Progress['state'])
  {
    const time = '2026-10-14T09:30:00.000Z';
    const steps = [
      { time, answers: { step: 1, preferredName: 'Alex', pronouns: null } },
      { time, answers: { step: 2, workDescription: 'Teach maths', groupIds: [] } },
      { time, answers: { step: 3, tone: 'warm', length: 'brief', citations: true } },
      { time, answers: { step: 4, tasks: ['draft_documents'], ownTask: null } },
    ];
    const progress = { state,
      survey: { generation: 1, position: 8, nextStep: null, steps } };
    const { fixture, element, fetchSpy } = open(progress);
    function showsSavedTasks() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Step 4 of 4');
      expect(element.textContent).toContain('Step 4 saved');
    }
    await vi.waitFor(showsSavedTasks);
    const draftDocuments = buttonNamed(element, 'Draft documents');
    expect(draftDocuments.getAttribute('aria-pressed')).toBe('true');
    const tasksBack = buttonNamed(element, 'Back');
    tasksBack.click();
    fixture.detectChanges();
    const warm = buttonNamed(element, 'Warm');
    expect(warm.getAttribute('aria-checked')).toBe('true');
    const styleBack = buttonNamed(element, 'Back');
    styleBack.click();
    fixture.detectChanges();
    const work = element.querySelector<HTMLTextAreaElement>('#survey-work');
    expect(work?.value).toBe('Teach maths');
    const workBack = buttonNamed(element, 'Back');
    workBack.click();
    fixture.detectChanges();
    const name = element.querySelector<HTMLInputElement>('#survey-name');
    expect(name?.value).toBe('Alex');
    for (const [, options] of fetchSpy.mock.calls) {
      expect(options?.method).not.toBe('POST');
    }
  }
  it.each(['welcome_active', 'completion_pending', 'completed'] as const)(
    'reads all saved survey answers when welcome is %s', readsAnswersAfterWelcome);

  it('opens step one for a new person and rejects invalid names without posting', async () => {
    const { fixture, element, fetchSpy } = open();
    await ready(fixture, element);
    const name = element.querySelector<HTMLInputElement>('#survey-name');
    const continueButton = element.querySelector<HTMLButtonElement>('button[type=submit]');
    expect(name).not.toBeNull();
    expect(continueButton).not.toBeNull();
    for (const value of ['', 'x'.repeat(201), 'Bad\u0001name']) {
      name!.value = value;
      name!.dispatchEvent(new Event('input'));
      continueButton!.click();
      fixture.detectChanges();
      expect(name?.getAttribute('aria-describedby')).toContain('name-error');
    }
    expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey')).toHaveLength(0);
  });

  it('keeps one uncertain save and checks its original id without posting again', async () => {
    const { fixture, element, fetchSpy } = open();
    await ready(fixture, element);
    const name = element.querySelector<HTMLInputElement>('#survey-name')!;
    name.value = 'Alex';
    name.dispatchEvent(new Event('input'));
    element.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Check status');
    });
    const posts = fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey');
    expect(posts).toHaveLength(1);
    const rawBody = posts[0]?.[1]?.body;
    if (typeof rawBody !== 'string') throw new Error('Missing save body');
    const command = surveyCommandSchema.parse(JSON.parse(rawBody));
    expect(command.operation).toBe('save_step');
    const commandId = command.commandId;
    element.querySelector<HTMLButtonElement>('oc-shared-state button')!.click();
    await vi.waitFor(() => {
      const statusUrl = `/api/personal/changes/${commandId}`;
      expect(fetchSpy.mock.calls.some(([url]) => url === statusUrl)).toBe(true);
    });
    expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey')).toHaveLength(1);
  });

  async function checksAnIncompleteSkip() {
    const progress = { ...emptyProgress, allowedActions: ['skip'] };
    const { fixture, element, fetchSpy, navigate } = open(progress);
    await ready(fixture, element);
    const truncated = new Response('{"status":"conf');
    fetchSpy.mockResolvedValueOnce(truncated);
    buttonNamed(element, 'Skip welcome setup').click();
    function showsUncertainOutcome() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Check status');
    }
    await vi.waitFor(showsUncertainOutcome);
    expect(navigate).not.toHaveBeenCalled();
    expect(truncated.bodyUsed).toBe(true);
  }
  it('keeps the survey open after HTTP 200 with an incomplete skip receipt',
    checksAnIncompleteSkip);

  async function remembersAnUncertainSkip() {
    const progress = { ...emptyProgress, allowedActions: ['skip'] };
    const { fixture, element, fetchSpy, navigate } = open(progress);
    await ready(fixture, element);
    fetchSpy.mockResolvedValueOnce(Response.json({ status: 'unknown' }, { status: 503 }));
    buttonNamed(element, 'Skip welcome setup').click();
    function offersStatus() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Check status');
    }
    await vi.waitFor(offersStatus);
    expect(navigate).not.toHaveBeenCalled();
    function wasSurveyCommand([url]: Parameters<typeof fetch>) {
      return url === '/api/onboarding/survey';
    }
    const sent = fetchSpy.mock.calls.find(wasSurveyCommand);
    const body = sent?.[1]?.body;
    if (typeof body !== 'string') throw new Error('Missing skip command');
    const parsed = surveyCommandSchema.parse(JSON.parse(body));
    expect(parsed).toMatchObject({ operation: 'skip', generation: 1, expectedPosition: 0 });
    fetchSpy.mockResolvedValueOnce(Response.json({ status: 'confirmed' }));
    buttonNamed(element, 'Check status').click();
    function opensWorkspace() {
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/workspace');
    }
    await vi.waitFor(opensWorkspace);
    const check = fetchSpy.mock.calls.at(-1);
    expect(check?.[0]).toBe(`/api/personal/changes/${parsed.commandId}`);
    expect(check?.[1]?.cache).toBe('no-store');
    expect(check?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(fetchSpy.mock.calls.filter(wasSurveyCommand)).toHaveLength(1);
  }
  it('opens the workspace after checking an uncertain skip without resending it',
    remembersAnUncertainSkip);

  it('treats a lost network reply as unknown and does not resend', async () => {
    const { fixture, element, fetchSpy } = open();
    await ready(fixture, element);
    fetchSpy.mockImplementation((url) => {
      if (url === '/api/onboarding/survey') return Promise.reject(new Error('offline'));
      return json({ status: 'unknown' });
    });
    element.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Check status');
    });
    expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey')).toHaveLength(1);
  });

  it('does not send a saved answer again when moving forward', async () => {
    const { fixture, element, fetchSpy } = open(savedProgress);
    await ready(fixture, element);
    buttonNamed(element, 'Back').click();
    fixture.detectChanges();
    element.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    fixture.detectChanges();
    expect(element.textContent).toContain('Step 2 of 4');
    expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey')).toHaveLength(0);
  });

  it('locks Continue while its one request is pending', async () => {
    const { fixture, element, fetchSpy } = open();
    await ready(fixture, element);
    fetchSpy.mockImplementation((url) => {
      if (url === '/api/onboarding/survey') return new Promise<Response>(() => {});
      return json({ authenticated: true, user: { name: 'Alex' } });
    });
    const continueButton = element.querySelector<HTMLButtonElement>('button[type=submit]')!;
    continueButton.click();
    continueButton.click();
    fixture.detectChanges();
    expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey')).toHaveLength(1);
  });

  for (const [status, body, expected] of [
    [422, 'invalid', 'Try again'],
    [503, 'unavailable', 'Try again'],
    [425, 'access_applying', 'Access is still being set up'],
  ] as const) {
    it(`keeps the answer after a ${status} refusal`, async () => {
      const { fixture, element, fetchSpy } = open();
      await ready(fixture, element);
      fetchSpy.mockImplementation((url) => {
        if (url === '/api/onboarding/survey') return json({ status: body }, status);
        return json({ authenticated: true, user: { name: 'Alex' } });
      });
      element.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(element.textContent).toContain(expected);
      });
      expect(element.querySelector<HTMLInputElement>('#survey-name')?.value).toBe('Alex');
    });
  }

  it('rereads progress after a conflict and keeps the typed answer for review', async () => {
    const { fixture, element, fetchSpy } = open();
    await ready(fixture, element);
    fetchSpy.mockImplementation((url) => {
      if (url === '/api/onboarding/survey') return json({ status: 'conflict' }, 409);
      if (url === '/api/onboarding') return json(savedProgress);
      return json({ authenticated: true, user: { name: 'Alex' } });
    });
    const name = element.querySelector<HTMLInputElement>('#survey-name')!;
    name.value = 'Taylor';
    name.dispatchEvent(new Event('input'));
    element.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Review answer');
    });
    expect(element.querySelector<HTMLInputElement>('#survey-name')?.value).toBe('Taylor');
    expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding')).toHaveLength(2);
  });

  for (const [status, heading, link] of [
    [401, 'Your session has expired', 'Sign in again'],
    [403, 'Your access has changed', 'Reload'],
  ] as const) {
    it(`clears private details after ${status}`, async () => {
      const { fixture, element, fetchSpy } = open();
      await ready(fixture, element);
      fetchSpy.mockImplementation((url) => {
        if (url === '/api/onboarding/survey') return json({ status: 'refused' }, status);
        return json({ authenticated: true, user: { name: 'Alex' } });
      });
      element.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(element.textContent).toContain(heading);
      });
      expect(element.querySelector('#survey-name')).toBeNull();
      expect(element.querySelector('.button-link')?.textContent).toContain(link);
    });
  }

  it('ignores an identity reply that arrives after access refusal', async () => {
    let finishIdentity: ((response: Response) => void) | undefined;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (url === '/api/onboarding') return json(emptyProgress);
      if (url === '/auth/me') {
        return new Promise<Response>((resolve) => { finishIdentity = resolve; });
      }
      return json({ status: 'refused' }, 403);
    });
    TestBed.configureTestingModule({ imports: [SurveyComponent] });
    const fixture = TestBed.createComponent(SurveyComponent);
    fixture.detectChanges();
    const element = fixtureElement(fixture);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.querySelector('#survey-name')).not.toBeNull();
    });
    const name = element.querySelector<HTMLInputElement>('#survey-name')!;
    name.value = 'Taylor';
    name.dispatchEvent(new Event('input'));
    element.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Your access has changed');
    });
    finishIdentity?.(new Response(JSON.stringify({ authenticated: true,
      user: { name: 'Old private name' } })));
    await Promise.resolve();
    fixture.detectChanges();
    expect(element.textContent).not.toContain('Old private name');
    expect(element.querySelector('#survey-name')).toBeNull();
    expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey')).toHaveLength(1);
  });

  it('shows a failed progress read and lets a RAM draft start without a blind save', async () => {
    const { fixture, element, fetchSpy } = open(null);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Start again');
    });
    expect(element.textContent).toContain('Try loading again');
    buttonNamed(element, 'Try loading again').click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding')).toHaveLength(2);
      expect(element.textContent).toContain('Start again');
    });
    buttonNamed(element, 'Start again').click();
    fixture.detectChanges();
    expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey')).toHaveLength(0);
  });

  for (const choice of ['Keep saved progress', 'Edit step 1 and review later steps']) {
    it(`shows recovered saved steps before ${choice}`, async () => {
      let progressReads = 0;
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
        if (url === '/api/onboarding') {
          progressReads += 1;
          if (progressReads === 1) return json({ status: 'unavailable' }, 503);
          return json(threeSavedSteps);
        }
        if (url === '/auth/me') return json({ authenticated: true, user: { name: 'Alex' } });
        return json({ status: 'unexpected' }, 503);
      });
      TestBed.configureTestingModule({ imports: [SurveyComponent] });
      const fixture = TestBed.createComponent(SurveyComponent);
      fixture.detectChanges();
      const element = fixtureElement(fixture);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(element.textContent).toContain('Start again');
      });
      buttonNamed(element, 'Start again').click();
      fixture.detectChanges();
      const name = element.querySelector<HTMLInputElement>('#survey-name')!;
      name.value = 'Taylor';
      name.dispatchEvent(new Event('input'));
      element.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(element.textContent).toContain('Keep saved progress');
      });
      expect(element.textContent).toContain('Alex');
      expect(element.textContent).toContain('Step 2');
      expect(element.textContent).toContain('Step 3');
      expect(element.textContent).toContain('later steps need review');
      expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey')).toHaveLength(0);
      buttonNamed(element, choice).click();
      fixture.detectChanges();
      if (choice === 'Keep saved progress') {
        expect(element.textContent).toContain('Step 4 of 4');
        expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey')).toHaveLength(0);
      } else {
        expect(element.querySelector<HTMLInputElement>('#survey-name')?.value).toBe('Taylor');
        element.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
        await vi.waitFor(() => {
          expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey'))
            .toHaveLength(1);
        });
      }
    });
  }

  it('restores every saved answer after keeping progress found during a draft', async () => {
    const confirmedProgress: Progress = {
      state: 'review',
      survey: { generation: 1, position: 4, nextStep: null, steps: [
        savedName,
        { time: '2026-10-14T09:31:00.000Z', answers: {
          step: 2, workDescription: 'Teaching colleagues', groupIds: [],
        } },
        { time: '2026-10-14T09:32:00.000Z', answers: {
          step: 3, tone: 'warm', length: 'detailed', citations: false,
        } },
        { time: '2026-10-14T09:33:00.000Z', answers: {
          step: 4, tasks: ['draft_documents', 'summarise_meetings'], ownTask: 'Plan lessons',
        } },
      ] },
    };
    let progressReads = 0;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (url === '/api/onboarding') {
        progressReads += 1;
        if (progressReads === 1) return json({ status: 'unavailable' }, 503);
        return json(confirmedProgress);
      }
      if (url === '/auth/me') return json({ authenticated: true, user: { name: 'Alex' } });
      if (url === '/api/chat/groups?limit=16') return json({ rows: [], next: null });
      return json({ status: 'unexpected' }, 503);
    });
    TestBed.configureTestingModule({ imports: [SurveyComponent] });
    const fixture = TestBed.createComponent(SurveyComponent);
    fixture.detectChanges();
    const element = fixtureElement(fixture);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Start again');
    });
    buttonNamed(element, 'Start again').click();
    fixture.detectChanges();
    const name = element.querySelector<HTMLInputElement>('#survey-name');
    if (!name) throw new Error('Missing name field');
    name.value = 'Taylor';
    name.dispatchEvent(new Event('input'));
    buttonNamed(element, 'Continue').click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Keep saved progress');
    });
    buttonNamed(element, 'Keep saved progress').click();
    fixture.detectChanges();
    expect(element.textContent).toContain('Your survey is saved');
    expect(element.textContent).not.toContain('Your assistant is assigned');
    buttonNamed(element, 'Edit tasks').click();
    fixture.detectChanges();
    expect(buttonNamed(element, 'Draft documents').getAttribute('aria-pressed')).toBe('true');
    expect(buttonNamed(element, 'Summarise meetings').getAttribute('aria-pressed')).toBe('true');
    expect(buttonNamed(element, 'Compare supplier proposals').getAttribute('aria-pressed'))
      .toBe('false');
    expect(element.querySelector<HTMLTextAreaElement>('#survey-own-task')?.value).toBe('Plan lessons');
    buttonNamed(element, 'Review persona').click();
    fixture.detectChanges();
    expect(element.textContent).toContain('Your survey is saved');
    buttonNamed(element, 'Back').click();
    fixture.detectChanges();
    expect(element.querySelector('[data-value="warm"]')?.getAttribute('aria-checked')).toBe('true');
    expect(element.querySelector('[data-value="detailed"]')?.getAttribute('aria-checked'))
      .toBe('true');
    expect(element.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(false);
    buttonNamed(element, 'Continue').click();
    fixture.detectChanges();
    buttonNamed(element, 'Back').click();
    fixture.detectChanges();
    buttonNamed(element, 'Back').click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.querySelector<HTMLTextAreaElement>('#survey-work')?.value)
        .toBe('Teaching colleagues');
      expect(buttonNamed(element, 'Continue').disabled).toBe(false);
    });
    buttonNamed(element, 'Continue').click();
    fixture.detectChanges();
    buttonNamed(element, 'Back').click();
    fixture.detectChanges();
    buttonNamed(element, 'Back').click();
    fixture.detectChanges();
    expect(element.querySelector<HTMLInputElement>('#survey-name')?.value).toBe('Alex');
    buttonNamed(element, 'Continue').click();
    fixture.detectChanges();
    const posts = fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey');
    expect(posts).toHaveLength(0);
  });

  for (const [identityStatus, identityBody, expectedMessage] of [
    [200, { authenticated: false, user: null }, 'Your session has expired'],
    [401, { status: 'signed_out' }, 'Your session has expired'],
    [403, { status: 'refused' }, 'Your access has changed'],
  ] as const) {
    it(`clears saved answers after a late ${identityStatus} identity refusal`, async () => {
      let finishIdentity: ((response: Response) => void) | undefined;
      let finishSave: ((response: Response) => void) | undefined;
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
        if (url === '/api/onboarding') return json(savedProgress);
        if (url === '/api/chat/groups?limit=16') return json({ rows: [], next: null });
        if (url === '/auth/me') {
          return new Promise<Response>((resolve) => { finishIdentity = resolve; });
        }
        if (url === '/api/onboarding/survey') {
          return new Promise<Response>((resolve) => { finishSave = resolve; });
        }
        return json({ status: 'unexpected' }, 503);
      });
      TestBed.configureTestingModule({ imports: [SurveyComponent] });
      const fixture = TestBed.createComponent(SurveyComponent);
      fixture.detectChanges();
      const element = fixtureElement(fixture);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(element.textContent).toContain('Step 2 of 4');
        expect(element.textContent).toContain('Step 1 saved');
      });
      buttonNamed(element, 'Back').click();
      fixture.detectChanges();
      const name = element.querySelector<HTMLInputElement>('#survey-name')!;
      expect(name.value).toBe('Alex');
      name.value = 'Taylor';
      name.dispatchEvent(new Event('input'));
      element.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
      await vi.waitFor(() => expect(finishSave).toBeDefined());
      expect(finishIdentity).toBeDefined();
      finishIdentity!(await json(identityBody, identityStatus));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(element.textContent).toContain(expectedMessage);
      });
      expect(element.textContent).not.toContain('Alex');
      expect(element.textContent).not.toContain('Taylor');
      expect(element.querySelector('#survey-name')).toBeNull();
      finishSave!(await json({ status: 'confirmed' }));
      await Promise.resolve();
      fixture.detectChanges();
      expect(element.textContent).toContain(expectedMessage);
      expect(element.querySelector('#survey-name')).toBeNull();
      expect(fetchSpy.mock.calls.filter(([url]) => url === '/api/onboarding/survey')).toHaveLength(1);
    });
  }
});
