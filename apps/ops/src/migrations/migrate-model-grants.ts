/** @file Open the event store for a single installation’s model grant migration. */
import { connectEventStore } from '@opencrane/event-store/jetstream';
import { migrateModelGrants } from '@opencrane/models-access/grants';

const silo = process.env['SILO_ID']?.trim();
if (!silo) throw new Error('SILO_ID is required');
const connection = await connectEventStore();
try {
  await migrateModelGrants(connection.store, silo);
} finally {
  await connection.close();
}
