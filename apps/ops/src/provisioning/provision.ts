/** @file Prepare the silo event stream and its durable dispatcher before workers start. */
import { connectNats } from "@opencrane/event-store/nats-connection";
import { createEventStore } from "@opencrane/event-store/jetstream";
import { provisionDispatcher } from "@opencrane/handlers/dispatcher";

// Run this setup job with command credentials; reader services must not run it.
/** Use the operator connection only for setup and close it even if creation fails. */
const connection = await connectNats();
try {
  const store = await createEventStore(connection);
  await store.ensureStream({ replicas: Number(process.env["NATS_REPLICAS"] ?? 3) });
  await provisionDispatcher(connection);
} finally {
  await connection.close();
}
