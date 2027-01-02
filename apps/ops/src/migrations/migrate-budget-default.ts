/** @file Connect the default payer migration to the selected silo and close the event store. */
import { connectEventStore } from '@opencrane/event-store/jetstream';
import { migrateBudgetDefault } from '@opencrane/budgets-ceilings/migration';

const silo = process.env['SILO_ID']?.trim();
if (!silo) throw new Error('SILO_ID is required');
const connection = await connectEventStore();
try {
  await migrateBudgetDefault(connection.store, silo, process.env['DEFAULT_PAYING_GROUP_ID'] ?? 'installation-default');
} finally {
  await connection.close();
}
