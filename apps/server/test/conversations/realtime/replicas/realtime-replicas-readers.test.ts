/** @file Check that both replicas can stop their member readers when chat cleanup stalls. */

import { expect, it, vi } from 'vitest';
import { replicasFixture } from './support/realtime-replicas-fixture.ts';

const heldChatCleanup = String.raw`
import { registerHooks } from 'node:module';

function load(url, context, nextLoad) {
  const loaded = nextLoad(url, context);
  if (!url.endsWith('/chat/children/child-recovery.ts')) {
    return loaded;
  }
  const source = typeof loaded.source === 'string'
    ? loaded.source : new TextDecoder().decode(loaded.source);
  const header = /export function startChildRecovery\s*\([^)]*\)\s*\{/;
  const signature = header.exec(source);
  if (!signature) {
    throw new Error('Chat cleanup fault no longer matches');
  }
  const lines = [
    'function holdChatCleanup() {',
    '  function keepOpen() {',
    '    // Keep this unrelated closer pending for the whole test.',
    '  }',
    '  return new Promise(keepOpen);',
    '}',
    "process.stdout.write('test chat cleanup fault installed\\n');",
  ];
  const prefix = lines.join('\n');
  const replacement = prefix + '\n' + signature[0] + '\n  return holdChatCleanup;\n';
  const changed = source.replace(signature[0], replacement);
  return { ...loaded, source: changed };
}

const hooks = { load };
registerHooks(hooks);
`;

/** Keep one unrelated worker open and check both process exits. */
async function runsOnlyMemberReaders()
{
  const noOptions = '';
  const inherited = process.env['NODE_OPTIONS'] ?? noOptions;
  const fault = '--import=data:text/javascript,' + encodeURIComponent(heldChatCleanup);
  vi.stubEnv('NODE_OPTIONS', inherited + ' ' + fault);
  vi.stubEnv('PILOT_RESTORE_READ_ONLY', 'false');
  try {
    const fixture = await replicasFixture();
    for (const server of [fixture.first, fixture.second]) {
      const viewer = await fixture.connect(server);
      viewer.subscribe();
      await viewer.waitFor('ready');
      const output = expect(server.stdout());
      output.toContain('test chat cleanup fault installed');
      await server.stop();
      const exit = await server.exited;
      const status = expect(exit.code);
      status.toBe(0);
    }
  } finally {
    vi.unstubAllEnvs();
  }
}
it('serves member reads and stops without waiting for unrelated chat-worker cleanup',
  runsOnlyMemberReaders, 60_000);
