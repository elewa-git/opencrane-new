function replaceOnce(source: string, expected: string, replacement: string) {
  if (source.split(expected).length !== 2) {
    throw new Error('Required network injection unavailable');
  }
  return source.replace(expected, replacement);
}

/** Route all remote checks through the local fixture and refuse ambiguous settings. */
export function stageBLaunchSources(server: string, models: string) {
  // Refuse changed entrypoints instead of silently running any real outbound transport.
  // Installation now shares the gateway's dispatch transport. A second route on Server
  // would bypass the local test network.
  if (/\bdiscovery\s*:/u.test(server))
    throw new Error('Required network injection unavailable');
  // The verification agent must reach the fixture through Gateway's remote network.
  const expected = 'personalKeys: { custody: connectionCustody, db: modelDb.db, verify: verifyPersonalKey }';
  if (server.split(expected).length !== 2)
    throw new Error('Required network injection unavailable');
  const consentSource = replaceOnce(server,
    'personalOAuth: { custody: connectionCustody, db: modelDb.db }',
    'personalOAuth: { custody: connectionCustody, db: modelDb.db, network: stageBNetwork }');
  const serverSource = replaceOnce(consentSource,
    'custody: connectionCustody, loadConfiguration:',
    'custody: connectionCustody, network: stageBNetwork, loadConfiguration:');
  const watchSource = replaceOnce(models,
    'remoteCatalogueWatch(locked, events.store, silo, requireDispatchLeader);',
    'remoteCatalogueWatch(locked, events.store, silo, requireDispatchLeader, stageBNetwork);');
  const dispatchSource = replaceOnce(watchSource,
    'const dispatchOptions = { acknowledged, routes:',
    'const dispatchOptions = { remoteNetwork: stageBNetwork, acknowledged, routes:');
  const modelsSource = replaceOnce(dispatchSource,
    'const refreshOptions = { ...credentialDispatch,',
    'const refreshOptions = { ...credentialDispatch, network: stageBNetwork,');
  return { server: serverSource, models: modelsSource };
}

export function stageBComposeOverride(root: string, directory: string, id: string, oauth = false) {
  // Share only the claim and demo socket; keep the stack's private key folders outside models.
  const volumes = [
    `${directory}/stack-owner:${directory}/stack-owner:ro`,
    `${directory}/stage-b-demo.sock:${directory}/stage-b-demo.sock:ro`,
  ];
  const models = {
    image: 'opencrane-stage-b-local:tls',
    build: { context: root, dockerfile: 'infra/dev-stack/Dockerfile.stage-b' },
    command: ['node', '--experimental-strip-types', 'infra/dev-stack/stage-b-entry.ts', 'models'],
    environment: { STAGE_B_CLAIMED_ID: id,
      ...(oauth ? { MCP_OAUTH_CONFIGURATION_FILE: `${directory}/models/oauth.json` } : {}) },
    volumes,
  };
  return { services: { models } };
}
