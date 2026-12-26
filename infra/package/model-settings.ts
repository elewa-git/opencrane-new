/** @file Prepare shared model settings and reject private service credentials or destinations. */

export type PackageModels = { mode: 'stub' | 'provider'; qualification?: boolean; chatGptLinkSecret?: string };

export function backupProviderMode(environment: NodeJS.ProcessEnv) {
  return environment['BACKUP_PROVIDER_MODE'] === 'true';
}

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
    settings['MODEL_UPSTREAM'] = qualificationUpstream;
  }
  if (models?.mode !== 'provider') {
    settings['MODEL_KEY_FILE'] = '/run/opencrane/files/model-stub-key';
    settings['MODEL_UPSTREAM'] = '127.0.0.1:43003';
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
  models: PackageModels | undefined) {
  if (name !== 'runtime' && name !== 'runtimeFiles') {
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
  if (models?.mode === 'provider') {
    checkProviderSecrets(name, data, models);
    return;
  }
  checkStubSecrets(name, data);
}

function checkProviderSecrets(name: string, data: Record<string, string>, models: PackageModels) {
  // Allow the fixed upstream so qualification can use its separate stand-in.
  // Refuse embedded stand-in keys to keep the runtime Secrets free of fallback credentials.
  for (const key of Object.keys(data)) {
    if (key === 'MODEL_UPSTREAM' && models.qualification) {
      const upstreamBytes = Buffer.from(data[key]!, 'base64');
      const upstream = upstreamBytes.toString('utf8');
      if (upstream === qualificationUpstream) {
        continue;
      }
    }
    if (key === 'MODEL_UPSTREAM' || key === 'MODEL_KEY_FILE' ||
        key.startsWith('MODEL_STUB_') || key === 'model-stub-key' ||
        key === 'model-qualification-key') {
      throw new Error('Provider mode refuses stand-in settings');
    }
  }
  if (name === 'runtime' && models.qualification) {
    const upstreamBytes = Buffer.from(data['MODEL_UPSTREAM'] ?? '', 'base64');
    const destination = {
      PACKAGE_PROVIDER_MODE: '1',
      PACKAGE_PROVIDER_QUALIFICATION: '1',
      MODEL_UPSTREAM: upstreamBytes.toString('utf8'),
      DEV_REAL_PROVIDER: data['DEV_REAL_PROVIDER'],
    };
    requirePackageProviderDestination(destination);
  }
}

function checkStubSecrets(name: string, data: Record<string, string>) {
  const requiredKeys = name === 'runtime' ? ['MODEL_UPSTREAM', 'MODEL_KEY_FILE'] : ['model-stub-key'];
  for (const key of requiredKeys) {
    if (!data[key]) {
      throw new Error(`Required secret field is absent: ${name}.${key}`);
    }
  }
  if (name === 'runtime') {
    const upstreamBytes = Buffer.from(data['MODEL_UPSTREAM']!, 'base64');
    const upstream = upstreamBytes.toString('utf8');
    if (upstream !== '127.0.0.1:43003') {
      throw new Error('The package model must use its local stub');
    }
  }
}

/**
 * Restrict ChatGPT linking to live provider runs and keep qualification traffic on its separate
 * test provider.
 */
export function requirePackageProviderDestination(environment: NodeJS.ProcessEnv) {
  if (environment['CHATGPT_LINK_CONFIG_FILE'] && (environment['PACKAGE_PROVIDER_MODE'] !== '1'
    || environment['PACKAGE_PROVIDER_QUALIFICATION'] === '1' || environment['OPENCRANE_FLEET_TASK'])) {
    throw new Error('ChatGPT linking requires live provider mode');
  }
  if (environment['PACKAGE_PROVIDER_QUALIFICATION'] !== '1') {
    return;
  }
  if (environment['PACKAGE_PROVIDER_MODE'] !== '1' ||
      environment['MODEL_UPSTREAM'] !== qualificationUpstream ||
      environment['MODEL_KEY_FILE'] !== undefined || environment['DEV_REAL_PROVIDER'] !== undefined) {
    throw new Error('Package qualification requires its separate stand-in');
  }
}

/** Check for the required configuration file without returning its contents to the installer. */
export async function checkChatGptSecret(name: string | undefined, namespace: string,
  read: (args: string[]) => Promise<string>) {
  if (!name) return;
  // Ask kubectl for a presence marker so the installer never receives the client secret.
  const marker = await read(['-n', namespace, 'get', 'secret', name, '--ignore-not-found',
    '-o', 'go-template={{if index .data "config.json"}}ready{{end}}']);
  if (marker.trim() !== 'ready') throw new Error('Required secret field is absent: chatgpt.config.json');
}
