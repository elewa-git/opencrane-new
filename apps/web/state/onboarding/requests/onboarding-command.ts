/** @file Choose the Server route for each setup command and submit the request once. */
import { OnboardingRoute } from '@opencrane/protocol-agents-onboarding/routes';
import { SetupAction, type Change, type OnboardingCommand } from './onboarding-command.types';

// Persona review can restart a survey. The operation determines which route owns the write.
const routes = {
  [SetupAction.Skip]: OnboardingRoute.Survey,
  [SetupAction.SaveAnswer]: OnboardingRoute.Survey,
  [SetupAction.Restart]: OnboardingRoute.Survey,
  [SetupAction.Revise]: OnboardingRoute.Persona,
  [SetupAction.Approve]: OnboardingRoute.Persona,
  [SetupAction.Start]: OnboardingRoute.Welcome,
  [SetupAction.Answer]: OnboardingRoute.Welcome,
} as const satisfies Record<Change['operation'], string>;

/** Submit once and let the store check the receipt and decide how to handle a lost reply. */
export function postOnboardingCommand(
  command: OnboardingCommand,
  signal: AbortSignal,
  fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<Response>
{
  const path = 'operation' in command ? routes[command.operation] : OnboardingRoute.Archive;
  const request: RequestInit = {
    method: 'POST', cache: 'no-store', signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(command),
  };
  return fetcher(path, request);
}
