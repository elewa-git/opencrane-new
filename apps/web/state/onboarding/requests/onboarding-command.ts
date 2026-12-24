/** @file Choose the Server route for each setup command and submit the request once. */
import type {
  PersonaCommand, SurveyCommand, WelcomeArchiveCommand, WelcomeCommand,
} from '@opencrane/protocol';

type Change = SurveyCommand | PersonaCommand | WelcomeCommand;
/** Accept survey, persona, welcome chat and archive commands from their stores. */
export type OnboardingCommand = Change | WelcomeArchiveCommand;

const survey = '/api/onboarding/survey';
const persona = '/api/onboarding/persona';
const welcome = '/api/onboarding/welcome';
const archive = '/api/onboarding/welcome/archive';

// Persona review can restart a survey. The operation determines which route owns the write.
const routes = {
  skip: survey,
  save_step: survey,
  restart: survey,
  revise: persona,
  approve: persona,
  start: welcome,
  answer: welcome,
} as const satisfies Record<Change['operation'], string>;

/** Submit once and let the store check the receipt and decide how to handle a lost reply. */
export function postOnboardingCommand(
  command: OnboardingCommand,
  signal: AbortSignal,
  fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<Response>
{
  const path = 'operation' in command ? routes[command.operation] : archive;
  const request: RequestInit = {
    method: 'POST', cache: 'no-store', signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(command),
  };
  return fetcher(path, request);
}
