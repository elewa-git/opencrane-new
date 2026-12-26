/** @file Prepare shared model settings and reject private service credentials or destinations. */

import type { PackageModels } from './model-settings.types.ts';

/** Choose which upstream receives model traffic for this installation. */
export const PackageMode = {
  /** Keep development calls local to the bundled stand-in. */
  Stub: 'stub',
  /** Use the configured provider, or the separate stand-in during qualification. */
  Provider: 'provider',
} as const;

const enabled = '1';
const affirmative = 'true';
const localUpstream = '127.0.0.1:43003';
const runtimeSettings = 'runtime';
const runtimeFiles = 'runtimeFiles';
const upstreamSetting = 'MODEL_UPSTREAM';
const keyFileSetting = 'MODEL_KEY_FILE';
const standInKey = 'model-stub-key';
const qualificationKey = 'model-qualification-key';
const absentUpstream = '';
const ready = 'ready';

/** Check whether the backup must also wait for provider workers. */
export function backupProviderMode(environment: NodeJS.ProcessEnv)
{
  return environment['BACKUP_PROVIDER_MODE'] === affirmative;
}

/** Allow the separate qualification server only at its fixed cluster address. */
export const qualificationUpstream = 'model-qualification:43003';

type SecretData = { data?: Record<string, string> };

/** Supply shared model defaults for installation and upgrades. Helm assigns private routes. */
export function modelRuntimeSettings(models: PackageModels | undefined)
{
  const settings: Record<string, string> = {
    MODEL_STATE_DIR: '/var/lib/opencrane/models',
    MODEL_JWKS_FILE: '/run/opencrane/files/model-jwks.json',
    AGENTGATEWAY_BINARY: '/usr/local/bin/agentgateway',
    MODEL_GATEWAY_PORT: '43000',
    MODEL_DECISION_PORT: '43001',
    MODEL_READINESS_PORT: '43002',
    MODEL_GATEWAY_CONTROL_PORT: '43004',
    MEMORY_MCP_UPSTREAM: '127.0.0.1:8080',
  };
  if (models?.qualification) {
    settings[upstreamSetting] = qualificationUpstream;
  }
  if (models?.mode !== PackageMode.Provider) {
    settings[keyFileSetting] = '/run/opencrane/files/model-stub-key';
    settings[upstreamSetting] = localUpstream;
    settings['MODEL_STUB_PORT'] = '43003';
    settings['MODEL_STUB_MCP_GENERATION'] = 'local-package';
    settings['MODEL_STUB_MCP_REVISION'] = 'local-package';
  }
  return settings;
}

/**
 * Reject private commands and the obsolete Approver URL when preparing a fresh install.
 * Active installations can retain the old Secret for rollback. Helm hides that address.
 */
function checkPrivateCommands(data: Record<string, string>)
{
  rejectSharedKeyChecks(data);
  const settings = ['GATEWAY_COMMAND_PORT', 'GATEWAY_COMMAND_URL', 'MODEL_DECISION_URL'];
  for (const name of settings) {
    if (Object.hasOwn(data, name))
      throw new Error('Gateway commands must stay out of shared runtime Secrets');
  }
}

/** Reject inherited role settings before a new install or an upgrade reuses shared Secrets. */
export function rejectSharedKeyChecks(data: Record<string, string>)
{
  const submission = 'GATEWAY_KEY_CHECK_';
  const approval = 'PERSONAL_APPROVAL_';
  for (const name of Object.keys(data))
  {
    if (name.startsWith(submission) || name.startsWith(approval))
      throw new Error('Gateway key check settings must stay out of shared runtime Secrets');
  }
}

/**
 * Keep ChatGPT settings out of shared runtime Secrets and check that the remaining values match
 * the selected provider mode.
 */
export function checkModelSecrets(name: string, stored: SecretData,
  models: PackageModels | undefined)
{
  if (name !== runtimeSettings && name !== runtimeFiles) {
    return;
  }
  const data = stored.data ?? {};
  checkPrivateCommands(data);

  if (Object.hasOwn(data, 'GATEWAY_MAINTENANCE_PORT') || Object.hasOwn(data, 'GATEWAY_MAINTENANCE_URL'))
    throw new Error('Memory preparation must stay out of shared runtime Secrets');

  if (Object.hasOwn(data, 'TOOL_DISPATCH_PORT'))
    throw new Error('Tool dispatch must stay out of shared runtime Secrets');

  if (Object.hasOwn(data, 'BUDGET_SETTLEMENT_PORT') || Object.hasOwn(data, 'BUDGET_SETTLEMENT_URL'))
    throw new Error('Budget settlement must stay out of shared runtime Secrets');

  if (Object.hasOwn(data, 'CHATGPT_LINK_CONFIG_FILE')) {
    throw new Error('ChatGPT linking configuration belongs only to the models container');
  }
  if (models?.mode === PackageMode.Provider) {
    checkProviderSecrets(name, data, models);
    return;
  }
  checkStubSecrets(name, data);
}

/** Keep local keys out of provider settings, including qualification installs. */
function checkProviderSecrets(name: string, data: Record<string, string>, models: PackageModels)
{
  // Allow the fixed upstream so qualification can use its separate stand-in.
  // Refuse embedded stand-in keys to keep the runtime Secrets free of fallback credentials.
  for (const key of Object.keys(data)) {
    if (key === upstreamSetting && models.qualification) {
      const upstreamBytes = Buffer.from(data[key]!, 'base64');
      const upstream = upstreamBytes.toString('utf8');
      if (upstream === qualificationUpstream) {
        continue;
      }
    }
    if (key === upstreamSetting || key === keyFileSetting ||
        key.startsWith('MODEL_STUB_') || key === standInKey ||
        key === qualificationKey) {
      throw new Error('Provider mode refuses stand-in settings');
    }
  }
  if (name === runtimeSettings && models.qualification) {
    const upstreamBytes = Buffer.from(data[upstreamSetting] ?? absentUpstream, 'base64');
    const destination = {
      PACKAGE_PROVIDER_MODE: enabled,
      PACKAGE_PROVIDER_QUALIFICATION: enabled,
      MODEL_UPSTREAM: upstreamBytes.toString('utf8'),
      DEV_REAL_PROVIDER: data['DEV_REAL_PROVIDER'],
    };
    requirePackageProviderDestination(destination);
  }
}

/** Require both the stand-in credentials and its fixed loopback destination. */
function checkStubSecrets(name: string, data: Record<string, string>)
{
  const requiredKeys = name === runtimeSettings ? [upstreamSetting, keyFileSetting] : [standInKey];
  for (const key of requiredKeys) {
    if (!data[key]) {
      throw new Error(`Required secret field is absent: ${name}.${key}`);
    }
  }
  if (name === runtimeSettings) {
    const upstreamBytes = Buffer.from(data[upstreamSetting]!, 'base64');
    const upstream = upstreamBytes.toString('utf8');
    if (upstream !== localUpstream) {
      throw new Error('The package model must use its local stub');
    }
  }
}

/**
 * Restrict ChatGPT linking to live provider runs and keep qualification traffic on its separate
 * test provider.
 */
export function requirePackageProviderDestination(environment: NodeJS.ProcessEnv)
{
  if (environment['CHATGPT_LINK_CONFIG_FILE'] && (environment['PACKAGE_PROVIDER_MODE'] !== enabled
    || environment['PACKAGE_PROVIDER_QUALIFICATION'] === enabled || environment['OPENCRANE_FLEET_TASK'])) {
    throw new Error('ChatGPT linking requires live provider mode');
  }
  if (environment['PACKAGE_PROVIDER_QUALIFICATION'] !== enabled) {
    return;
  }
  if (environment['PACKAGE_PROVIDER_MODE'] !== enabled ||
      environment[upstreamSetting] !== qualificationUpstream ||
      environment[keyFileSetting] !== undefined || environment['DEV_REAL_PROVIDER'] !== undefined) {
    throw new Error('Package qualification requires its separate stand-in');
  }
}

/** Check for the required configuration file without returning its contents to the installer. */
export async function checkChatGptSecret(name: string | undefined, namespace: string,
  read: (args: string[]) => Promise<string>)
{
  if (!name)
    return;
  // Ask kubectl for a presence marker so the installer never receives the client secret.
  const marker = await read(['-n', namespace, 'get', 'secret', name, '--ignore-not-found',
    '-o', 'go-template={{if index .data "config.json"}}ready{{end}}']);
  if (marker.trim() !== ready)
    throw new Error('Required secret field is absent: chatgpt.config.json');
}
