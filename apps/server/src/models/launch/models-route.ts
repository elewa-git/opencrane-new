/** @file Select the organisation’s provider route and configure personal sign-in separately. */
import { resolve } from 'node:path';

import { createChatGptGrantsFromFile } from '@opencrane/models-chatgpt-link';
import type { ChatGptResponses } from '@opencrane/models-chatgpt-link/responses.types';
import type { PersonalPlanOptions } from '@opencrane/models-chatgpt-account-routes/types';

import { usesPackagedProvider } from '../../runtime/provider-mode.ts';

const packageKeyDirectory = '/var/lib/opencrane/chatgpt-secrets/keys';

/** Require dedicated storage in packaged mode. Only an injected provider enables replies. */
export async function personalPlanOptions(
  environment: NodeJS.ProcessEnv,
  responses?: ChatGptResponses,
): Promise<PersonalPlanOptions>
{
  const file = environment['CHATGPT_LINK_CONFIG_FILE'];
  if (!file)
    return {};
  const directory = usesPackagedProvider(environment)
    ? packageKeyDirectory : undefined;
  const grants = await createChatGptGrantsFromFile(file, directory, responses);
  if (!responses)
    return { chatGptLink: grants.link };
  return { chatGptGrants: grants };
}

/** Keep the organisation's configured route independent of personal account linking. */
export function modelGatewayRoute(
  managedCalls: boolean,
  providerSecretDirectory: string | undefined,
  keyFile: string | undefined,
): { managedCalls: true } | { keyFile: string }
{
  // Prepare the managed route before setup. Admission still needs recorded switch-on.
  const providerOnly = providerSecretDirectory !== undefined && keyFile === undefined;
  if (managedCalls || providerOnly) {
    if (keyFile !== undefined) {
      throw new Error('A fallback key file is still configured after switch-on');
    }
    if (!providerSecretDirectory) {
      throw new Error('Provider custody is required after switch-on');
    }
    return { managedCalls: true };
  }
  const legacyKeyFile = keyFile ?? resolve(import.meta.dirname, '../../../../../.keys/.openai-key');
  return { keyFile: legacyKeyFile };
}
