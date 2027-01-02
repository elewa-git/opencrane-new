/** @file Check which credential operations the dispatcher actually gives its two cleanup jobs. */

import assert from 'node:assert/strict';
import { it, onTestFinished, vi } from 'vitest';

import { connectionCleanupHandler } from '@opencrane/tools-accounts-maintenance/cleanup';
import { scanConnections } from '@opencrane/tools-accounts-maintenance/scan';

import { reactionWorker } from './reaction-worker.ts';

/** Restore production imports when the dispatcher has finished. */
function restoreModules()
{
  vi.doUnmock('@opencrane/tools-accounts-maintenance/cleanup');
  vi.doUnmock('@opencrane/tools-accounts-maintenance/scan');
}

/** Keep account material out of both jobs. Only the scheduled scan can list private copies. */
async function limitedMaintenance()
{
  const queue = vi.fn(connectionCleanupHandler);
  const scan = vi.fn(scanConnections);
  /** Record the installed handler's arguments and keep the real handler. */
  function cleanupModule()
  {
    return { connectionCleanupHandler: queue };
  }
  /** Observe the first real scan of the empty test store. */
  function scanModule()
  {
    return { scanConnections: scan };
  }
  vi.doMock('@opencrane/tools-accounts-maintenance/cleanup', cleanupModule);
  vi.doMock('@opencrane/tools-accounts-maintenance/scan', scanModule);
  onTestFinished(restoreModules);

  const setup = await reactionWorker();
  await setup.start();
  const handlerStore = queue.mock.calls[0]?.[2];
  const scanStore = scan.mock.calls[0]?.[2];
  assert.ok(handlerStore);
  assert.ok(scanStore);
  for (const store of [handlerStore, scanStore])
  {
    assert.equal('readAccessMaterial' in store, false);
    assert.equal('readRefreshMaterial' in store, false);
    assert.equal('readRevocationMaterial' in store, false);
    assert.equal('stage' in store, false);
  }
  const handlerMethods = Reflect.ownKeys(handlerStore);
  const scanMethods = Reflect.ownKeys(scanStore);
  handlerMethods.sort();
  scanMethods.sort();
  assert.deepEqual(handlerMethods, ['recover', 'remove', 'retire']);
  assert.deepEqual(scanMethods, ['candidates', 'recover', 'remove', 'retire']);
  assert.equal(scanStore.recover, handlerStore.recover);
  assert.equal(scanStore.remove, handlerStore.remove);
  assert.equal(scanStore.retire, handlerStore.retire);
  assert.equal(setup.candidates.mock.contexts[0], setup.custody);
  await setup.stop();
}
it('limits credential operations at dispatcher startup', limitedMaintenance);
