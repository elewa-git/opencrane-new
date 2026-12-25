/** @file Inject shutdown and recovery faults only into a Server process started by tests. */

import { registerHooks, type RegisterHooksOptions } from 'node:module';
import { natsHookTargets } from './nats-hooks.ts';

const adapter = '/libs/event-store/main/src/jetstream.ts';
const telemetry = '/libs/observability/main/src/telemetry.ts';

const processHooks: RegisterHooksOptions = {
  /** Apply the requested failure to the matching module and load other modules unchanged. */
  load(url, context, nextLoad)
  {
    const loaded = nextLoad(url, context);
    if (process.env['TEST_CHILD_RECOVERY'] && url.endsWith('/chat/bridge/start.ts')) {
      return { ...loaded, source: 'export async function startBridges() { return async () => {}; }' };
    }
    if (process.env['TEST_CHILD_RECOVERY'] && url.endsWith('/chat/children/child-recovery.ts')) {
      if (!loaded.source)
        throw new Error('Expected recovery source');
      const original = typeof loaded.source === 'string'
        ? loaded.source : new TextDecoder().decode(loaded.source);
      const source = original.replace('export async function watchChildRequests(',
        'async function testWatchChildRequests(');
      return { ...loaded, source: source + `
        export async function watchChildRequests(options, logger, signal) {
          if (process.env['TEST_CHILD_RECOVERY'] === 'fail') {
            await delay(2000); throw new Error('Worker rejected');
          }
          await testWatchChildRequests(options, logger, signal);
          await delay(100);
          await options.db.query('SELECT 1');
          await options.store.head();
        }
      ` };
    }
    if (!url.endsWith(adapter) && !url.endsWith(telemetry))
      return loaded;
    if (!loaded.source)
      throw new Error('Expected TypeScript source');
    const source = typeof loaded.source === 'string'
      ? loaded.source
      : new TextDecoder().decode(loaded.source);
    if (url.endsWith(telemetry)) {
      // The hook needs the start of the function body, independent of the callback type.
      const shutdown = /\bexport\s+async\s+function\s+shutdownTelemetry\s*\([^{}]*\{/u;
      const signature = source.match(shutdown)?.[0];
      if (!signature)
        throw new Error('Telemetry hook no longer matches');
      return { ...loaded, source: source.replace(signature, `${signature}
        process.stdout.write(JSON.stringify({ msg: 'test telemetry close called' }) + '\\n');
        if (process.env['TEST_TELEMETRY'] === 'fail') throw new Error('injected telemetry failure');
      `) };
    }
    const { close, append } = natsHookTargets(source);
    const withClose = source.replace(close, `close: async () => {
      process.stdout.write(JSON.stringify({ msg: 'test NATS close called' }) + '\\n');
      if (process.env['TEST_CLOSE'] === 'fail') throw new Error('injected close failure');
      if (process.env['TEST_CLOSE'] === 'hang') await new Promise(() => {});
      await connection.close();
    }`);
    const withAppend = withClose.replace(append, `${append}
      if (process.env['TEST_APPEND_MS']) {
        process.stdout.write(JSON.stringify({ msg: 'test append started' }) + '\\n');
        await new Promise(resolve => setTimeout(resolve, Number(process.env['TEST_APPEND_MS'])));
      }
    `);
    return { ...loaded, source: withAppend };
  },
};

registerHooks(processHooks);
