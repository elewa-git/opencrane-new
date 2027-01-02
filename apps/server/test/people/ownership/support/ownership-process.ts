/** @file Run a competing removal or ownership confirmation in the second test process. */
import type { Serializable } from 'node:child_process';
import { Pool } from 'pg';
import { z } from 'zod';

import { until } from '@opencrane/authz-fixture';
import { connectNats } from '@opencrane/event-store-nats-connection';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { lostReplyStore } from '@opencrane/nats-broker-fixture';
import { parseEventByType } from '@opencrane/events/parse';
import { MemberRole } from '@opencrane/events-people-membership';
import { HandlerRuntime } from '@opencrane/handlers-queue';
import { dispatch, provisionDispatcher } from '@opencrane/handlers-dispatcher';
import { createLogger } from '@opencrane/observability';
import { currentMembership } from '@opencrane/people-ownership/state';
import { ownershipConfirmationHandler } from '@opencrane/people-ownership/confirmation';
import { ownershipCommand } from '@opencrane/people-ownership';
import { pgDb } from '@opencrane/projections-database/postgres';
import { messageJsonSchema } from '@opencrane/protocol-json';

const connection = await connectNats();
const store = await createEventStore(connection);
const bindingSchema = z.object({
  silo: z.string(), apiUrl: z.string(), storeId: z.string(), authorizationModelId: z.string(),
});
const binding = bindingSchema.parse(JSON.parse(process.env['TEST_BINDING']!));
const pool = new Pool({ connectionString: process.env['TEST_DATABASE'] });
let removal: Parameters<typeof store.append>[0];

/** Match the requests sent by the test that controls the order of concurrent changes. */
const Operation = {
  Submit: 'command',
  PrepareRemoval: 'prepare_removal',
  Remove: 'remove',
  Confirm: 'confirm',
  LostConfirmation: 'lost_confirmation',
} as const;

const defaultActor = 'alice';
const abortName = 'AbortError';
const actor = z.string();
const proposedEvent = z.record(z.string(), z.json());
const requestSchema = z.strictObject({
  operation: z.enum(Operation),
  input: messageJsonSchema.optional(),
  actor: actor.optional(),
});

type WorkerRequest = z.infer<typeof requestSchema>;

/** Wait for the confirmation receipt, including when the first append loses its reply. */
async function confirm(message: WorkerRequest)
{
  const request = parseEventByType(message.input);
  if (!request.success)
    throw new Error('Invalid appointment');
  const eventId = request.event.id;
  const lost = await lostReplyStore(connection);
  if (message.operation === Operation.LostConfirmation)
    lost.loseNextReply();
  const handler = ownershipConfirmationHandler(lost.store);
  const db = pgDb(pool);
  const logger = createLogger('confirmation-process', { level: 'silent' });
  const runtime = new HandlerRuntime({ db, logger, silo: 'test', handlers: [handler] });
  const dispatcherEnv = z.record(z.string(), z.string());
  const env = dispatcherEnv.parse(JSON.parse(process.env['TEST_DISPATCHER']!));
  const dispatcher = await connectNats(env);
  const stop = new AbortController();
  await runtime.start();
  await provisionDispatcher(connection);

  /** Process the queued event when the dispatcher starts accepting work. */
  async function work()
  {
    await runtime.work();
  }

  /** Check that this process handled the requested event before stopping it. */
  async function applied()
  {
    const receipt = await db.query('SELECT event_id FROM handler_receipts WHERE event_id = $1',
      [eventId]);
    return receipt.rows.length > 0;
  }

  const running = dispatch(dispatcher, runtime, stop.signal, { ready: work });

  /** Ignore the requested shutdown while propagating any unexpected dispatcher failure. */
  async function stopDispatch()
  {
    stop.abort();
    try {
      await running;
    } catch (error) {
      if (!(error instanceof Error && error.name === abortName))
        throw error;
    }
    await runtime.stop();
    await dispatcher.close();
  }

  try {
    await until(applied);
  } finally {
    await stopDispatch();
  }
  return 'confirmed' as const;
}

/** Leave the removal at its original position so a successful confirmation makes it stale. */
async function perform(message: WorkerRequest)
{
  if (message.operation === Operation.Submit)
    return ownershipCommand(store, binding, message.actor ?? defaultActor, message.input);
  if (message.operation === Operation.PrepareRemoval) {
    const membership = await currentMembership(store, 'test', 'bob');
    if (membership.role === MemberRole.Owner)
      throw new Error('owner_removal_refused');
    removal = { event: proposedEvent.parse(message.input), expectedSequence: await store.head('member-bob') };
    return 'prepared' as const;
  }
  if (message.operation === Operation.Remove)
    return store.append(removal);
  return confirm(message);
}

/** Validate a request from the parent and return one result or failure message. */
async function handle(input: Serializable)
{
  try {
    const request = requestSchema.parse(input);
    const result = await perform(request);
    process.send!({ result });
  } catch (error) {
    process.send!({ error: error instanceof Error ? error.message : String(error) });
  }
}

/** Handle each message without returning a promise to the Node event listener. */
function receive(message: Serializable)
{
  void handle(message);
}

process.on('message', receive);
process.send!({ ready: true });
