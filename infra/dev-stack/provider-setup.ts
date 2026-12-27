import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { ZodType } from 'zod';

import { encodeSession } from '@opencrane/auth-sessions';
import { loadAuthConfig } from '@opencrane/auth/config';
import { modelForTask } from '@opencrane/models-routing';
import { priceTableId } from '@opencrane/models-pricing';
import { memberAccessApplyingSchema } from '@opencrane/protocol-people-members';
import {
  ProviderBindingKind,
  providerDrainPositionsSchema,
  providerSelectionPositionsSchema,
  providerSetupReceiptSchema,
} from '@opencrane/protocol-models-chat-default/setup';
import {
  type ProviderDrainPositions,
  type ProviderSetupReceipt,
} from '@opencrane/protocol-models-chat-default/setup.types';

import { secondary } from './identity.ts';
import { authEnv, directory, readDevelopmentOwnerSubject, root } from './config.ts';
import { waitForSeededDefault } from './provider-default.ts';
import type { ProviderSetupInputs, SetupCommand, SetupOptions } from './provider-setup.types.ts';

const operations: Record<keyof ProviderSetupInputs, string> = {
  create: 'provider.created', save: 'provider.key_saved',
  reachability: 'provider.verification_requested', test: 'provider.verification_requested',
  models: 'provider.models_selected', default: 'provider.model_binding_set',
  drain: 'provider.managed_calls_drain_set', 'switch-on': 'provider.managed_calls_enabled',
};

/** Allow a repeat only after the server confirms that access is still being applied. */
async function accessApplying(response: Response) {
  if (response.status !== 425) {
    return false;
  }
  try {
    const result = memberAccessApplyingSchema.safeParse(await response.json());
    return result.success;
  } catch {
    return false;
  }
}

/**
 * Configure and test the chosen provider through the organisation API. Read saved receipts after
 * a lost reply to avoid repeating a write.
 */
export async function setupProvider(options: SetupOptions) {
  const providerId = options.real ? 'dev-openai' : 'dev-stub';
  const name = options.real ? 'OpenAI demo' : 'Local model stub';
  const route = `/api/org/providers/${providerId}`;
  const headers = { origin: options.origin, cookie: options.cookie,
    'content-type': 'application/json' };
  /** Check each reply before a saved position or revision can reach a later write. */
  async function request<T>(
    step: string, path: string, schema: ZodType<T>, input?: SetupCommand,
  ): Promise<T>
  {
    const deadline = Date.now() + 30_000;
    const init = { headers, method: input ? 'POST' : 'GET',
      ...(input ? { body: JSON.stringify(input) } : {}),
      signal: AbortSignal.timeout(30_000), redirect: 'error' as const };
    while (Date.now() < deadline) {
      let response: Response;
      try {
        response = await fetch(`${options.server}${path}`, init);
      } catch {
        throw new Error(`Provider setup ${step}: unavailable`);
      }
      // Repeat the same command only after the server confirms that access is still applying.
      if (await accessApplying(response)) {
        await delay(100);
        continue;
      }
      if (!response.ok) {
        throw new Error(`Provider setup ${step}: ${response.status}`);
      }
      try {
        return schema.parse(await response.json());
      } catch {
        throw new Error(`Provider setup ${step}: invalid`);
      }
    }
    throw new Error(`Provider setup ${step}: timeout`);
  }
  /** Read the original command after a lost reply so a paid test cannot run twice. */
  async function save<Step extends keyof ProviderSetupInputs>(
    step: Step, path: string, input: ProviderSetupInputs[Step], verify = false,
  ): Promise<ProviderSetupReceipt>
  {
    const commandId = randomUUID();
    const command = { ...input, commandId };
    let receipt: ProviderSetupReceipt | undefined;
    try {
      receipt = await request(step, path, providerSetupReceiptSchema, command);
    } catch (error) {
      if (!(error instanceof Error) || !/unavailable|invalid|50[0234]$/u.test(error.message)) {
        throw error;
      }
      // Read the original command after a lost reply. Never submit an unknown write again.
    }
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const change = `${route}/changes/${commandId}`;
      const current = await request(step, change, providerSetupReceiptSchema);
      if (verify && current.outcome && current.outcome !== 'pass') {
        throw new Error(`Provider setup ${step}: refused`);
      }
      if (current.projection?.content === 'current' && current.projection.iam === 'current' &&
          (!verify || current.outcome === 'pass')) {
        if (!receipt && current.operation !== operations[step]) {
          throw new Error(`Provider setup ${step}: unknown`);
        }
        return receipt ?? current;
      }
      await delay(100);
    }
    throw new Error(`Provider setup ${step}: timeout`);
  }
  const created = await save('create', '/api/org/providers', {
    action: 'create', providerId, expectedRevision: 0,
    provider: 'openai', name,
  });
  const saved = await save('save', `${route}/key`, {
    expectedRevision: created.revision, key: options.value,
  });
  await save('reachability', `${route}/verify`, {
    expectedRevision: saved.revision, action: 'reachability',
  }, true);
  const model = modelForTask('chat_turn');
  await save('test', `${route}/verify`, { expectedRevision: saved.revision, action: 'test',
    model, priceTableId, consent: true }, true);
  const enabledModels = [...new Set([model, 'gpt-6-luna'])];
  const selected = await save('models', '/api/org/providers', {
    action: 'models', providerId, expectedRevision: saved.revision, models: enabledModels,
  });
  /** Wait for a busy worker without repeating the model test. */
  async function readBindings() {
    try {
      return await request('bindings', `${route}/bindings`, providerSelectionPositionsSchema);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'Provider setup bindings: 503') {
        throw error;
      }
      return undefined;
    }
  }
  // Wait for the default scheduled by model selection before making the owner's choice.
  const { bindings, previous } = await waitForSeededDefault(readBindings);
  await save('default', `${route}/bindings`, { action: 'select', kind: ProviderBindingKind.silo_default,
    dependantId: options.silo, task: 'chat_turn', model, expectedRevision: selected.revision,
    expectedProviderSequence: bindings.expectedProviderSequence,
    expectedBindingSequence: previous.position });
  /** Use both positions from the same provider check. */
  function positions(status: ProviderDrainPositions) {
    return { expectedRevision: status.revision,
      expectedProviderSequence: status.expectedProviderSequence,
      expectedDrainSequence: status.sequence };
  }
  const before = await request('drain', `${route}/drain`, providerDrainPositionsSchema);
  await save('drain', `${route}/drain`, { ...positions(before), action: 'start' });
  const drained = await request('drain', `${route}/drain`, providerDrainPositionsSchema);
  await save('switch-on', `${route}/switch-on`, positions(drained));
}

/** Use a short-lived owner session and keep credentials out of diagnostics. */
export async function setupDevProvider(settings: Record<string, string>, credentialFile?: string) {
  try {
    let value: string;
    if (credentialFile !== undefined) {
      value = (await readFile(credentialFile, 'utf8')).trim();
      if (!/^[\x21-\x7e]{1,4096}$/u.test(value)) {
        throw new Error('Provider setup preparation: unavailable');
      }
    } else {
      value = randomBytes(32).toString('hex');
      const stubDirectory = secondary ? `${directory}/models` : directory;
      await writeFile(`${stubDirectory}/model-managed-stub`, value, { mode: 0o600, flag: 'wx' });
    }
    const config = loadAuthConfig(await authEnv());
    const subject = await readDevelopmentOwnerSubject(`${root}/infra/dev-stack/zitadel.json`);
    const now = Math.floor(Date.now() / 1000);
    // Use the same short-lived dev session format as the journey, for the bootstrapped Owner.
    const session = { sub: subject, orgId: config.expectedOrgId!,
      roles: [], authTime: now, exp: now + 300 };
    const cookie = `${config.cookieName}=${encodeSession(config, session)}`;
    const options = { server: `http://127.0.0.1:${settings['SERVER_PORT']}`,
      origin: settings['ORIGIN']!, silo: settings['SILO_ID']!, cookie, value,
      real: credentialFile !== undefined };
    await setupProvider(options);
  } catch (error) {
    // Keep file locations, credentials and remote replies out of startup diagnostics.
    if (error instanceof Error && /^Provider setup [a-z-]+: [a-z0-9]+$/u.test(error.message)) {
      throw error;
    }
    throw new Error('Provider setup preparation: unavailable');
  }
}
