/** @file Choose the Server route for each setup command and submit the request once. */
import { SetupAction, type Change, type OnboardingCommand } from './onboarding-command.types';

const survey = '/api/onboarding/survey';
const persona = '/api/onboarding/persona';
const welcome = '/api/onboarding/welcome';
const archive = '/api/onboarding/welcome/archive';

// Persona review can restart a survey. The operation determines which route owns the write.
const routes = {
  [SetupAction.Skip]: survey,
  [SetupAction.SaveAnswer]: survey,
  [SetupAction.Restart]: survey,
  [SetupAction.Revise]: persona,
  [SetupAction.Approve]: persona,
  [SetupAction.Start]: welcome,
  [SetupAction.Answer]: welcome,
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
