/** @file Inject one controlled worker failure or pause before loading the dispatcher. */
import { once } from 'node:events';
import { mock } from 'node:test';

import * as lifecycle from '@opencrane/computers-lifecycle/watch';
import * as eventStore from '@opencrane/event-store/jetstream';
import * as nats from '@opencrane/event-store-nats-connection';
import { eventEnvelopeSchema } from '@opencrane/events-envelope';
import { gatewayConfigurationEvent, gatewayConfigurationSchema } from '@opencrane/events-tools-gateway';
import * as handlers from '@opencrane/handlers-queue';
import * as models from '@opencrane/tools-accounts-maintenance/scan';

import { WorkerFault, WorkerSignal } from './worker-controls.ts';

/** Watch only requests to the queue consumer used by the production dispatcher. */
const dispatcherPull = '$JS.API.CONSUMER.MSG.NEXT.EVENTS.handler-dispatcher';

/** Delay the watcher failure until the parent has observed a running dispatcher. */
async function failedWatcher(): Promise<void>
{
  process.send?.(WorkerSignal.WatcherReady);
  await once(process, 'message');
  const failure = new Error('Fixture watcher read failed');
  const details = { authorization: 'synthetic-private-watcher-response' };
  throw Object.assign(failure, details);
}

if (process.env['WORKER_TEST_FAULT'] === WorkerFault.Watcher) {
  const lifecycleExports = { ...lifecycle, watchComputers: failedWatcher };
  mock.module('@opencrane/computers-lifecycle/watch', { namedExports: lifecycleExports });
}

/** Delay the scan failure until the parent can observe how the worker shuts down. */
async function failedScan(): Promise<void>
{
  process.send?.(WorkerSignal.ScanReady);
  await once(process, 'message');
  throw new Error('synthetic-private-scan-response');
}

if (process.env['WORKER_TEST_FAULT'] === WorkerFault.Scan) {
  const modelExports = { ...models, scanConnections: failedScan };
  mock.module('@opencrane/tools-accounts-maintenance/scan', { namedExports: modelExports });
}

/** Report handler shutdown after the real runtime has stopped. */
class ObservedRuntime extends handlers.HandlerRuntime
{
  /** Let the parent compare handler shutdown with connection shutdown. */
  override async stop(): Promise<void>
  {
    await super.stop();
    process.send?.(WorkerSignal.RuntimeStopped);
  }
}

const handlerExports = { ...handlers, HandlerRuntime: ObservedRuntime };
mock.module('@opencrane/handlers-queue', { namedExports: handlerExports });

/** Watch the event store without changing how it opens or saves events. */
async function observedConnection(...args: Parameters<typeof eventStore.connectEventStore>)
{
  const connected = await eventStore.connectEventStore(...args);
  /** Tell the parent exactly when the event store starts closing. */
  async function close()
  {
    process.send?.(WorkerSignal.StorageClosing);
    await connected.close();
  }
  return { ...connected, close };
}

/** Observe only the dispatcher connection requested by the test. */
async function observedPullConnection(...args: Parameters<typeof nats.connectNats>)
{
  const connection = await nats.connectNats(...args);
  if (process.env['WORKER_TEST_FAULT'] !== WorkerFault.Pull) {
    return connection;
  }
  const publish = connection.publish.bind(connection);
  /** Publish normally before reporting the reply address to the parent. */
  function observePull(...args: Parameters<typeof publish>)
  {
    publish(...args);
    const [subject, , options] = args;
    if (subject === dispatcherPull) {
      process.send?.({ pullInbox: options?.reply });
    }
  }
  connection.publish = observePull;
  return connection;
}

const storeExports = { ...eventStore, connectEventStore: observedConnection };
const transportExports = { ...nats, connectNats: observedPullConnection };
if (process.env['WORKER_TEST_FAULT'] !== WorkerFault.Preparation) {
  mock.module('@opencrane/event-store/jetstream', { namedExports: storeExports });
  mock.module('@opencrane/event-store-nats-connection', { namedExports: transportExports });
}

if (process.env['WORKER_TEST_FAULT'] === WorkerFault.Preparation) {
  const original = eventStore.connectEventStore;
  /** Hold preparation for one gateway generation on a real connection. */
  async function pausedConnection(...args: Parameters<typeof original>)
  {
    const connected = await original(...args);
    const append = connected.store.append.bind(connected.store);
    /** Wait for the parent before saving the second gateway generation. */
    async function pausedAppend(command: Parameters<typeof append>[0])
    {
      const schema = eventEnvelopeSchema(gatewayConfigurationSchema);
      const parsed = schema.safeParse(command.event);
      if (parsed.success && parsed.data.type === gatewayConfigurationEvent.type &&
          parsed.data.data.generation === 2) {
        process.send?.(WorkerSignal.Preparing);
        await once(process, 'message');
      }
      return append(command);
    }
    connected.store.append = pausedAppend;
    return connected;
  }
  const pausedExports = { ...eventStore, connectEventStore: pausedConnection };
  mock.module('@opencrane/event-store/jetstream', { namedExports: pausedExports });
}
