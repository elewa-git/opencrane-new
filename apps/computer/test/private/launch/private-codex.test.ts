import { readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { z } from 'zod';
import { assert, expect, it, vi } from 'vitest';
import { parseJson } from '../../../src/json/message.ts';
import { memoryFreeConfig, privateConfig, privateEnvironments }
  from '../../../src/codex/codex-config.ts';
import { codexConnection } from '../../../src/codex/codex-connection.ts';
import { privateCodexLaunch } from '../../../src/codex/private-codex.ts';

function checksPrivateConfiguration()
{
  const config = privateConfig('test-model');
  const required = ['model = "test-model"', 'model_provider = "local"',
    'thread_unload_delay_secs = 0',
    'approval_policy = "never"', 'sandbox_mode = "read-only"', 'web_search = "disabled"',
    'tool_output_token_limit = 2000', 'project_doc_max_bytes = 0', '[model_providers.local]',
    'name = "local authenticated proxy"', 'base_url = "http://127.0.0.1:8080/v1"',
    'wire_api = "responses"', 'env_key = "PROXY_CALLER_TOKEN"', 'request_max_retries = 0',
    'stream_max_retries = 0', '[shell_environment_policy]', 'inherit = "none"',
    '[history]', 'persistence = "none"', '[skills]', 'include_instructions = false',
    '[features]', 'mcp_2026_07_28 = true', 'multi_agent = false', 'memories = false', 'apps = false', 'plugins = false',
    'remote_plugin = false', 'code_mode_host = false', 'shell_tool = false',
    'unified_exec = false', 'shell_snapshot = false'];
  const trimmed = config.trim();
  const settings = trimmed.split('\n');
  assert.deepEqual(settings, required);
  for (const text of [config, memoryFreeConfig('test-model')]) {
    assert.include(text, 'project_doc_max_bytes = 0');
    assert.include(text, 'include_instructions = false');
    assert.notInclude(text, '[projects]');
  }
  assert.strictEqual(privateEnvironments(), 'include_local = false\n');
}
it(
  'disables tools and persistent history in the private config and shared prompt files in both',
  checksPrivateConfiguration
);

async function answersNativeRequests()
{
  const input = new PassThrough();
  const output = new PassThrough();
  const lines: string[] = [];
  function capture(chunk: Buffer)
  {
    lines.push(chunk.toString());
  }
  input.on('data', capture);
  const request = z.object({ id: z.number() });
  function message(value: object)
  {
    const nativeRequest = request.parse(value);
    connection.reply(nativeRequest.id, { code: -32601, message: 'Not available in a private turn' });
  }
  const connection = codexConnection(input, output, { message, failed: vi.fn() });
  output.write('{"id":12,"method":"approval/request","params":{}}\n');
  function hasReply()
  {
    assert.lengthOf(lines, 1);
  }
  await vi.waitFor(hasReply);
  const reply = parseJson(lines[0]!);
  assert.deepEqual(reply, { id: 12,
    error: { code: -32601, message: 'Not available in a private turn' } });
  output.end();
}
it(
  'delivers server requests to the handler and sends its JSON-RPC error reply',
  answersNativeRequests
);

async function keepsMalformedOutputPrivate()
{
  const input = new PassThrough();
  const output = new PassThrough();
  const failed = vi.fn<() => void>();
  const stderr = vi.spyOn(process.stderr, 'write');
  const connection = codexConnection(input, output, { message: vi.fn(), failed });
  const turnStart = 'turn/start';
  const pending = expect(connection.rpc(turnStart, {}));
  try {
    output.write('PRIVATE-malformed-canary\n[]\n');
    await pending.rejects.toThrow(/^Codex connection closed$/);
    const notification = expect(failed);
    notification.toHaveBeenCalledExactlyOnceWith();
    assert.isEmpty(stderr.mock.calls);
  } finally {
    stderr.mockRestore();
    output.end();
  }
}
it(
  'rejects pending calls once without exposing malformed model text anywhere',
  keepsMalformedOutputPrivate
);

function keepsPrivateMemoryLimitsAndBoundsWebStorage()
{
  const source = readFileSync(new URL('../../../sandbox-template.json', import.meta.url), 'utf8');
  const medium = z.string();
  const sizeLimit = z.string();
  const storage = z.object({ medium: medium.optional(), sizeLimit: sizeLimit.optional() });
  const volume = z.object({ name: z.string(), emptyDir: storage.optional() });
  const mount = z.object({ name: z.string(), mountPath: z.string() });
  const container = z.object({ volumeMounts: z.array(mount) });
  const pod = z.object({ volumes: z.array(volume), containers: z.array(container) });
  const podTemplate = z.object({ spec: pod });
  const sandbox = z.object({ spec: z.object({ podTemplate }) });
  const template = sandbox.parse(JSON.parse(source));
  const memoryMedium = 'Memory';
  const spec = template.spec.podTemplate.spec;
  function usesMemory(volume: typeof spec.volumes[number])
  {
    return volume.emptyDir?.medium === memoryMedium;
  }
  const memoryVolumes = spec.volumes.filter(usesMemory);
  assert.deepEqual(memoryVolumes, [
    { name: 'codex', emptyDir: { medium: 'Memory', sizeLimit: '16Mi' } },
    { name: 'control', emptyDir: { medium: 'Memory', sizeLimit: '16Mi' } },
    { name: 'desktop', emptyDir: { medium: 'Memory', sizeLimit: '16Mi' } },
    { name: 'private', emptyDir: { medium: 'Memory', sizeLimit: '16Mi' } },
    { name: 'web', emptyDir: { medium: 'Memory', sizeLimit: '8Mi' } },
  ]);
  const mounts = expect(spec.containers[0]!.volumeMounts);
  mounts.toContainEqual({ name: 'private', mountPath: '/home/private' });
}
it(
  'keeps private homes and existing memory volumes at 16Mi and web storage at 8Mi',
  keepsPrivateMemoryLimitsAndBoundsWebStorage
);

function checksPrivateLaunch()
{
  const launch = privateCodexLaunch('/home/private/turn-1', 'caller');
  assert.strictEqual(launch.command, '/usr/bin/setpriv');
  assert.deepEqual(launch.args, ['--reuid=1003', '--regid=1003', '--clear-groups',
    '--no-new-privs', '--', '/usr/local/bin/node', '--disable-sigusr1',
    '/usr/local/bin/codex', 'app-server', '--stdio']);
  assert.deepEqual(launch.options, { cwd: '/home/private/turn-1/work',
    stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: '/opt/python/bin:/usr/local/bin:/usr/bin:/bin',
      HOME: '/home/private/turn-1', CODEX_HOME: '/home/private/turn-1/codex',
      CODEX_SQLITE_HOME: '/home/private/turn-1/codex', TMPDIR: '/home/private/turn-1/tmp',
      PROXY_CALLER_TOKEN: 'caller' } });
}
it(
  'launches private Codex as UID 1003 with ignored stderr and only its six environment keys',
  checksPrivateLaunch
);
