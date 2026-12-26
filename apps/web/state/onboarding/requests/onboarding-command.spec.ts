import { expect, it, vi } from 'vitest';
import { surveyCommandSchema } from '@opencrane/protocol-agents-survey/commands';
import { welcomeCommandSchema } from '@opencrane/protocol-agents-welcome/commands';
import { welcomeArchiveCommandSchema } from '@opencrane/protocol-agents-welcome';
import { postOnboardingCommand } from './onboarding-command';
import type { OnboardingCommand } from './onboarding-command.types';

const reference = { commandId: 'command-one', generation: 1, expectedPosition: 2 };
const start = { ...reference, scriptVersion: 'welcome-v1' as const };
const survey = '/api/onboarding/survey';
const persona = '/api/onboarding/persona';
const welcome = '/api/onboarding/welcome';

type Example = {
  path: string;
  command: OnboardingCommand;
};

const examples: Example[] = [
  { path: survey, command: { ...reference, operation: 'skip' } },
  { path: survey, command: { ...reference, operation: 'save_step',
    answers: { step: 1, preferredName: 'Jo', pronouns: null } } },
  { path: survey, command: { ...reference, operation: 'restart' } },
  { path: persona, command: { ...reference, operation: 'revise', mode: 'generate' } },
  { path: persona, command: { ...reference, operation: 'approve',
    revision: 1, revisionId: 'revision-one' } },
  { path: welcome, command: { ...start, operation: 'start', variant: 'assistant',
    revision: 1, revisionId: 'revision-one' } },
  { path: welcome, command: { ...start, operation: 'answer', welcomeId: 'welcome-one',
    stepId: 'weekly_help', stepNumber: 1, answer: 'Plan my week' } },
  { path: '/api/onboarding/welcome/archive', command: { commandId: 'archive-one',
    welcomeId: 'welcome-one', archived: true, expectedArchivePosition: 4 } },
];

/** Verify the public request body independently of the URL chosen by the sender. */
function submittedBody(path: string, body?: BodyInit | null)
{
  if (typeof body !== 'string')
    throw new Error('Expected a command');
  if (path === survey || path === persona)
    return surveyCommandSchema.parse(JSON.parse(body));
  if (path === welcome)
    return welcomeCommandSchema.parse(JSON.parse(body));
  return welcomeArchiveCommandSchema.parse(JSON.parse(body));
}

/** Each store decides what a conflict means. The sender must never repeat the write. */
async function sendsOnce(example: Example): Promise<void>
{
  const fetcher = vi.fn<typeof fetch>();
  const response = new Response(null, { status: 409 });
  fetcher.mockResolvedValueOnce(response);
  const signal = new AbortController().signal;
  const reply = await postOnboardingCommand(example.command, signal, fetcher);
  expect(reply).toBe(response);
  expect(fetcher).toHaveBeenCalledOnce();
  const call = fetcher.mock.calls[0];
  if (!call)
    throw new Error('Expected the command to reach the server');
  const [path, options] = call;
  expect(path).toBe(example.path);
  expect(options?.signal).toBe(signal);
  expect(options?.method).toBe('POST');
  expect(options?.cache).toBe('no-store');
  expect(options?.headers).toEqual({ 'content-type': 'application/json' });
  expect(submittedBody(example.path, options?.body)).toStrictEqual(example.command);
}

it.each(examples)('sends command $# once to $path and returns its conflict', sendsOnce);
