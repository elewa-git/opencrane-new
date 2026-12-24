import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { assert, expect, it } from 'vitest';
import { z } from 'zod';

import { messageJsonSchema } from '@opencrane/protocol-json';
import { defaultImage } from '../../../../tests/fixtures/computer/src/computer-container.ts';
import { memoryFreeConfig } from '../../src/codex/codex-config.ts';

const NativeTool = {
  Recall: 'recall',
  Remember: 'remember',
  Correct: 'correct',
  Forget: 'forget',
  All: 'all',
} as const;
type ToolChoice = typeof NativeTool[keyof typeof NativeTool];

const threadSchema = z.object({
  id: z.string(),
  ephemeral: z.boolean(),
  path: z.null(),
  environments: z.array(messageJsonSchema),
});
const discoverySchema = z.object({
  version: z.string(),
  methods: z.array(z.string()),
  protocols: z.array(z.string()),
  discovered: z.boolean(),
  thread: threadSchema,
  grants: z.int(),
});
const serverSchema = z.object({ tools: z.record(z.string(), messageJsonSchema) });
const catalogueSchema = discoverySchema.extend({
  unapprovedDiscoveries: z.int(),
  beforeApproval: z.int(),
  approvedId: z.string(),
  startedId: z.string(),
  listing: z.object({ data: z.array(serverSchema) }),
});

function guidesChatDiagramsAndPublishedImages()
{
  const config = memoryFreeConfig('test-model');
  assert.include(config, 'Save files to publish under /workspace/artifacts.');
  assert.include(config, 'Publish at most 16 files and 20 MiB in total per turn.');
  assert.include(config, 'Convert SVG images to PNG before publishing.');
  assert.include(config, 'To show a diagram in chat, prefer a mermaid code block.');
  assert.include(config, 'To show an image in chat, save it under /workspace/artifacts and reference it with that full path.');
}

it('guides diagrams and published images in agent replies', guidesChatDiagramsAndPublishedImages);

async function usesNativePrivateProtocol()
{
  const execute = promisify(execFile);
  const image = process.env['COMPUTER_TEST_IMAGE'] ?? defaultImage;
  const source = resolve('apps/computer/src');
  const fixture = resolve('apps/computer/test/qualification/discovery/private-config-native.mjs');
  const argumentsList = ['run', '--rm', '--network=none', '--cap-drop=ALL',
    '--security-opt=no-new-privileges', '--entrypoint=nice',
    '-v', `${source}:/app/src:ro`, '-v', `${fixture}:/app/test/private-config-native.mjs:ro`,
    image, '-n', '10', 'node', '--experimental-strip-types', '/app/test/private-config-native.mjs'];
  const result = await execute('docker', argumentsList, { timeout: 25_000 });
  const observed = discoverySchema.parse(JSON.parse(result.stdout));
  assert.strictEqual(observed.version, 'codex-cli 0.159.2');
  assert.deepEqual(observed.methods, ['server/discover', 'tools/list']);
  assert.deepEqual(observed.protocols, ['2026-07-28', '2026-07-28']);
  assert.strictEqual(observed.discovered, true);
  const receipt = expect(observed.thread);
  receipt.toMatchObject({ ephemeral: true, path: null, environments: [] });
  assert.strictEqual(observed.grants, 0);
}
it('uses native private configuration to discover through the real proxy', usesNativePrivateProtocol);

async function loadsNativePrivateCatalogue(name: ToolChoice)
{
  const execute = promisify(execFile);
  const image = process.env['COMPUTER_TEST_IMAGE'] ?? defaultImage;
  const source = resolve('.');
  const argumentsList = ['run', '--rm', '--network=none', '--cap-drop=ALL',
    '--security-opt=no-new-privileges', '--entrypoint=nice',
    '-v', `${source}:/repo:ro`, image, '-n', '10', 'node', '--experimental-strip-types',
    '/repo/apps/computer/test/qualification/discovery/private-thread-load-native.mjs', name];
  const result = await execute('docker', argumentsList, { timeout: 25_000 });
  const observed = catalogueSchema.parse(JSON.parse(result.stdout));
  assert.strictEqual(observed.version, 'codex-cli 0.159.2');
  assert.include(observed.methods, 'server/discover');
  assert.include(observed.methods, 'tools/list');
  const protocols = observed.protocols;
  assert.deepEqual(new Set(protocols), new Set(['2026-07-28']));
  assert.strictEqual(observed.unapprovedDiscoveries, 1);
  assert.strictEqual(observed.beforeApproval, 0);
  assert.strictEqual(observed.approvedId, observed.startedId);
  assert.strictEqual(observed.thread.id, observed.startedId);
  const servers = observed.listing.data;
  assert.lengthOf(servers, 1);
  const names = Object.keys(servers[0]!.tools);
  if (name === NativeTool.All) {
    names.sort();
    assert.deepEqual(names, ['correct', 'forget', 'recall', 'remember']);
  } else {
    assert.deepEqual(names, [name]);
  }
  assert.strictEqual(observed.discovered, true);
  const thread = expect(observed.thread);
  thread.toMatchObject({ ephemeral: true, path: null, environments: [] });
  assert.strictEqual(observed.grants, 0);
}
it.each(Object.values(NativeTool))(
  'loads approved %s on the same native ephemeral thread', loadsNativePrivateCatalogue);

function keepsMemoryFreeLocalToolsEnabled()
{
  const config = memoryFreeConfig('test-model');
  assert.include(config, 'code_mode_host = true\n');
  assert.include(config, 'shell_tool = true\n');
  assert.include(config, 'unified_exec = true\n');
  assert.include(config, 'sandbox_mode = "danger-full-access"\n');
  assert.include(config, 'inherit = "none"\n');
}
it('enables code mode, shell and unified execution in memory-free launch settings',
  keepsMemoryFreeLocalToolsEnabled);
