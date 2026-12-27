/** @file Refuse an unguarded launch and check every local network override before startup. */
import assert from 'node:assert/strict';
import { execFile, type ExecFileException } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { readStageBLaunch, stageBLaunchSources } from './stage-b-launch.ts';
import { checkStageBApproval } from './stage-b-evidence.ts';
import { approvalEvidence } from './test/stage-b-evidence.ts';

const execute = promisify(execFile);
const root = new URL('../../', import.meta.url);

async function refuseWrongSlot()
{
  const options = { cwd: root, env: { PATH: process.env['PATH'],
    HOME: '/missing-stage-b-home', DEV_STACK_ID: 'owner', STAGE_B_CLAIMED_ID: 'owner' } };
  function refused(failure: ExecFileException & { stderr: string })
  {
    assert.match(failure.stderr, /Secondary slot mismatch/u);
    assert.doesNotMatch(failure.stderr, /OIDC|DATABASE_URL|NATS_URL/u);
    return true;
  }
  for (const name of ['stage-b-entry.ts', 'stage-b-live.ts']) {
    const launch = new URL(name, import.meta.url);
    async function start()
    {
      await execute(process.execPath, ['--experimental-strip-types', launch.pathname, 'server'],
        options);
    }
    await assert.rejects(start, refused);
  }
}
test('the launch entry refuses the owner before loading settings or services', refuseWrongSlot);

async function productionSources()
{
  const server = await readFile(new URL('apps/server/src/main.ts', root), 'utf8');
  const models = await readFile(new URL('apps/server/src/models-main.ts', root), 'utf8');
  const path = 'apps/agent-gateway/src/credentials/personal-dispatch.ts';
  const gateway = await readFile(new URL(path, root), 'utf8');
  return { server, models, gateway };
}

async function preserveProductionWiring()
{
  const { server, models, gateway } = await productionSources();
  const sources = stageBLaunchSources(server, models, gateway);
  assert.doesNotMatch(sources.server, /\bdiscovery\s*:/u);
  assert.match(sources.server, /verify: verifyPersonalKey,/u);
  assert.match(sources.server, /personalOAuth = \{ [^}]+network: stageBNetwork \}/u);
  const restoredConsent = sources.server.replace('db: modelDb.db, network: stageBNetwork',
    'db: modelDb.db');
  const restoredRefresh = restoredConsent.replace('RenewalSettings = { network: stageBNetwork,',
    'RenewalSettings = {');
  assert.equal(restoredRefresh, server);
  const restoredWatch = sources.models.replace('requireDispatchLeader, stageBNetwork);',
    'requireDispatchLeader);');
  const restoredDispatch = restoredWatch.replace('remoteNetwork: stageBNetwork, acknowledged,',
    'acknowledged,');
  assert.equal(restoredDispatch, models);
  const restoredGateway = sources.gateway.replace('custody, network: stageBNetwork, store:',
    'custody, store:');
  assert.equal(restoredGateway, gateway);
}

async function preparesEveryModule()
{
  const { server, models, gateway } = await productionSources();
  const expected = stageBLaunchSources(server, models, gateway);
  const installed = await readStageBLaunch();
  const serverUrl = new URL('apps/server/src/main.ts', root);
  const modelsUrl = new URL('apps/server/src/models-main.ts', root);
  const gatewayUrl = new URL('apps/agent-gateway/src/credentials/personal-dispatch.ts', root);
  assert.equal(installed.size, 3);
  assert.equal(installed.get(serverUrl.href), expected.server);
  assert.equal(installed.get(modelsUrl.href), expected.models);
  assert.equal(installed.get(gatewayUrl.href), expected.gateway);
}
test('the local network override covers exactly the three modules that open connections',
  preparesEveryModule);

test('only discovery, identity, refresh, watch and dispatch transports change in the entrypoints',
  preserveProductionWiring);

async function suppliesDispatchNetwork()
{
  const { server, models, gateway } = await productionSources();
  const sources = stageBLaunchSources(server, models, gateway);
  const declaration = /const dispatchOptions = (\{[^;]+\});/u.exec(sources.models);
  assert(declaration?.[1], 'The complete models entrypoint must supply dispatch options');
  const stageBNetwork = {};
  function acknowledged()
  {
    return null;
  }
  function requireDispatchLeader()
  {
    return Promise.resolve();
  }
  function requireCurrent()
  {
    return;
  }
  function childStart()
  {
    return Promise.resolve(null);
  }
  const watch = { requireCurrent };
  const context = { stageBNetwork, acknowledged, mcpRoutes: [], requireDispatchLeader,
    watch, childStart };
  const expression = `(${declaration[1]}).remoteNetwork === stageBNetwork`;
  assert.equal(runInNewContext(expression, context), true);
}
test('the complete models entrypoint supplies the dispatch service transport',
  suppliesDispatchNetwork);

async function mountsOnlyRehearsalFiles()
{
  const launch = await import('./stage-b-launch.ts');
  assert('stageBComposeOverride' in launch, 'The launcher must supply its rehearsal mounts');
  const home = await mkdtemp(`${tmpdir()}/stage-b-mounts-`);
  const directory = `${home}/.config/opencrane/dev-stack-1`;
  const worktree = root.pathname.slice(0, -1);
  function respond(_request: IncomingMessage, response: ServerResponse)
  {
    response.end('local demo reached');
  }
  const server = createServer(respond);
  try {
    await mkdir(`${directory}/personal-keys`, { recursive: true });
    await writeFile(`${directory}/stack-owner`, `worktree=${worktree}\n`);
    await writeFile(`${directory}/personal-keys/private`, 'must stay outside models');
    server.listen(`${directory}/stage-b-demo.sock`);
    await once(server, 'listening');
    const override = launch.stageBComposeOverride(worktree, directory, '1');
    const args = ['run', '--rm', '--network', 'none', '-e', `HOME=${home}`,
      '-v', `${worktree}:${worktree}:ro`];
    for (const mount of override.services.models.volumes)
      args.push('-v', mount);
    const script = `
      import assert from 'node:assert/strict';
      import { access, appendFile } from 'node:fs/promises';
      import { get } from 'node:http';
      import { requireStageBStack } from '${worktree}/infra/dev-stack/stage-b-guard.ts';
      const directory = await requireStageBStack('1', '1', process.env.HOME, '${worktree}');
      await assert.rejects(access(directory + '/personal-keys/private'));
      await assert.rejects(appendFile(directory + '/stack-owner', 'changed'));
      function exchange(resolve, reject) {
        const options = { socketPath: directory + '/stage-b-demo.sock', path: '/' };
        function received(response) {
          let body = '';
          function chunk(value) {
            body += value;
          }
          function finished() {
            resolve(body);
          }
          response.on('data', chunk);
          response.on('end', finished);
        }
        const outgoing = get(options, received);
        outgoing.on('error', reject);
      }
      const reply = await new Promise(exchange);
      assert.equal(reply, 'local demo reached');
    `;
    args.push('node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3',
      'node', '--experimental-strip-types', '--input-type=module', '-e', script);
    await execute('docker', args);
  } finally {
    server.close();
    await rm(home, { recursive: true, force: true });
  }
}
test('models reads its claim and reaches the demo without mounting private keys',
  mountsOnlyRehearsalFiles);

async function refuseMissingInjection()
{
  const { server, models, gateway } = await productionSources();
  const cases = [
    [server + '\ndiscovery : unavailable', models, gateway],
    [server + '\ndiscovery: {}', models, gateway],
    [server.replace('verify: verifyPersonalKey', 'verify: other'), models, gateway],
    [server.replace('installedKeyCheck(process.env)', 'other(process.env)'), models, gateway],
    [server.replace('settings.personalOAuth =', 'settings.other ='), models, gateway],
    [server.replace('accountSetup.renewal(refreshOptions)', 'other(refreshOptions)'), models, gateway],
    [server.replace('refreshOptions: RenewalSettings', 'refreshOptions: Other'), models, gateway],
    [server.replace('accountSetup.key', 'other.key'), models, gateway],
    [server.replace('accountSetup.consent', 'other.consent'), models, gateway],
    [server, models.replace('silo, requireDispatchLeader);', 'silo, unavailable);'), gateway],
    [server, models.replace('{ acknowledged, routes:', '{ routes:'), gateway],
    [server, models, gateway.replace('custody, store:', 'other, store:')],
    [server + server, models, gateway],
    [server, models + models, gateway],
    [server, models, gateway + gateway],
  ] as const;
  for (const [serverSource, modelsSource, gatewaySource] of cases)
  {
    function prepare()
    {
      stageBLaunchSources(serverSource, modelsSource, gatewaySource);
    }
    assert.throws(prepare, /Required network injection unavailable/u);
  }
}
test('missing or ambiguous network injection refuses the whole launch', refuseMissingInjection);

function refuseUnprovedWrite()
{
  const directWrite = approvalEvidence();
  Reflect.deleteProperty(directWrite, 'records');
  function checkDirectWrite()
  {
    checkStageBApproval(directWrite);
  }
  assert.throws(checkDirectWrite);
  const earlyWrite = approvalEvidence();
  earlyWrite.records.dispatch.event.time = '2026-10-23T10:00:19Z';
  function checkEarlyWrite()
  {
    checkStageBApproval(earlyWrite);
  }
  assert.throws(checkEarlyWrite);
}
test('one fixture effect without approval records or before approval never qualifies',
  refuseUnprovedWrite);

/** Keep the independent wire examples for a model turn and its tool result. */
const Example = {
  Namespace: 'namespace',
  Message: 'message',
  User: 'user',
  ToolResult: 'function_call_output',
} as const;

async function deterministicCalls()
{
  const { stageBModelCall } = await import('./stage-b-model.ts');
  const tools = [{ type: Example.Namespace, name: 'mcp__demo',
    tools: [{ name: 'read_fixture_quote' }, { name: 'change_delivery_slot' }] }];
  const input = [{ type: Example.Message, role: Example.User, content: 'STAGE_B_WRITE' }];
  const call = stageBModelCall({ input, tools });
  assert(call && 'arguments' in call);
  assert.equal(call?.namespace, 'mcp__demo');
  assert.equal(call?.name, 'change_delivery_slot');
  assert.equal(call?.arguments, '{"quoteId":"DEMO-001","slot":"afternoon"}');
  const result = { type: Example.ToolResult, call_id: call?.call_id, output: 'recorded' };
  const completed = [...input, result];
  assert.equal(stageBModelCall({ input: completed, tools }), undefined);
  const read = [{ type: Example.Message, role: Example.User, content: 'STAGE_B_READ' }];
  assert.equal(stageBModelCall({ input: read, tools })?.name, 'read_fixture_quote');
  function missingTool()
  {
    stageBModelCall({ input, tools: [] });
  }
  assert.throws(missingTool, /Reviewed demo tool was not offered/u);
}
test('the free model calls only an offered demo tool and never repeats after its result',
  deterministicCalls);

async function suppliesRefreshNetworks()
{
  const { server, models, gateway } = await productionSources();
  const sources = stageBLaunchSources(server, models, gateway);
  assert.match(sources.server,
    /const refreshOptions: RenewalSettings = \{ network: stageBNetwork,/u);
  assert.match(sources.gateway,
    /const refreshOptions = \{ db: database, custody, network: stageBNetwork, store: actor.store,/u);
}
test('the local provider transport reaches both runtime refresh callers', suppliesRefreshNetworks);
