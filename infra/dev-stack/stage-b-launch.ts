/** @file Bind the local rehearsal network before starting Server or any private service. */
import { readFile } from 'node:fs/promises';

/** Choose which part of the claimed stack to start with the guarded local network. */
export const StageBRole = {
  /** Run the public API on the host. */
  Server: 'server',
  /** Run the private listeners in the isolated rehearsal container. */
  Models: 'models',
} as const;

/** Refuse an absent claim even if the host selected a valid secondary slot. */
export const missingStageBClaim = '';

const networkUnavailable = 'Required network injection unavailable';

/** Refuse a missing or ambiguous call before it can reach a real provider. */
function requireOnce(source: string, expected: string)
{
  if (source.split(expected).length !== 2)
    throw new Error(networkUnavailable);
}

/** Keep every production argument except the selected test network. */
function replaceOnce(source: string, expected: string, replacement: string)
{
  requireOnce(source, expected);
  return source.replace(expected, replacement);
}

/** Check that the key form still uses the private verification client. */
function requireVerificationClient(server: string)
{
  requireOnce(server,
    'const verifyPersonalKey = accountSetup ? await installedKeyCheck(process.env) : undefined;');
  requireOnce(server,
    `settings.personalKeys = {
      custody: accountSetup.key, db: modelDb.db, verify: verifyPersonalKey,
    };`);
}

/** Route all remote checks through the local fixture and refuse ambiguous settings. */
export function stageBLaunchSources(server: string, models: string, gateway: string)
{
  // Installation shares Gateway's dispatch transport. A second route could bypass the fixture.
  if (/\bdiscovery\s*:/u.test(server))
    throw new Error(networkUnavailable);
  requireVerificationClient(server);
  const consentSource = replaceOnce(server,
    'settings.personalOAuth = { custody: accountSetup.consent, db: modelDb.db };',
    'settings.personalOAuth = { custody: accountSetup.consent, db: modelDb.db, network: stageBNetwork };');
  requireOnce(server, 'preparePersonalOAuth = accountSetup.renewal(refreshOptions);');
  const serverSource = replaceOnce(consentSource,
    'const refreshOptions: RenewalSettings = {',
    'const refreshOptions: RenewalSettings = { network: stageBNetwork,');
  const watchSource = replaceOnce(models,
    'remoteCatalogueWatch(locked, events.store, silo, requireDispatchLeader);',
    'remoteCatalogueWatch(locked, events.store, silo, requireDispatchLeader, stageBNetwork);');
  const modelsSource = replaceOnce(watchSource,
    'const dispatchOptions = { acknowledged, routes:',
    'const dispatchOptions = { remoteNetwork: stageBNetwork, acknowledged, routes:');
  const gatewaySource = replaceOnce(gateway,
    'const refreshOptions = { db: database, custody, ' +
      'store: actor.store, binding, loadConfiguration };',
    'const refreshOptions = { db: database, custody, network: stageBNetwork, ' +
      'store: actor.store, binding, loadConfiguration };');
  return { server: serverSource, models: modelsSource, gateway: gatewaySource };
}

/** Read all three modules for the host preflight and the test-only Node loader. */
export async function readStageBLaunch()
{
  const root = new URL('../../', import.meta.url);
  const server = new URL('apps/server/src/main.ts', root);
  const models = new URL('apps/server/src/models-main.ts', root);
  const gateway = new URL('apps/agent-gateway/src/credentials/personal-dispatch.ts', root);
  const serverSource = await readFile(server, 'utf8');
  const modelsSource = await readFile(models, 'utf8');
  const gatewaySource = await readFile(gateway, 'utf8');
  const sources = stageBLaunchSources(serverSource, modelsSource, gatewaySource);
  return new Map([
    [server.href, sources.server],
    [models.href, sources.models],
    [gateway.href, sources.gateway],
  ]);
}

/** Mount only the claimed stack and the local demo socket in the rehearsal container. */
export function stageBComposeOverride(root: string, directory: string, id: string, oauth = false)
{
  // Share only the claim and demo socket; keep the stack's private key folders outside models.
  const volumes = [
    `${directory}/stack-owner:${directory}/stack-owner:ro`,
    `${directory}/stage-b-demo.sock:${directory}/stage-b-demo.sock:ro`,
  ];
  const models = {
    image: 'opencrane-stage-b-local:tls',
    build: { context: root, dockerfile: 'infra/dev-stack/Dockerfile.stage-b' },
    command: ['node', '--experimental-strip-types', 'infra/dev-stack/stage-b-entry.ts', StageBRole.Models],
    environment: { STAGE_B_CLAIMED_ID: id,
      ...(oauth ? { MCP_OAUTH_CONFIGURATION_FILE: `${directory}/models/oauth.json` } : {}) },
    volumes,
  };
  return { services: { models } };
}
