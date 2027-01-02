# Failed job commands

## Listing

`npm run ops -- jobs` connects with `DATABASE_URL` and returns JSON with a
`failedJobs` array. `listFailedJobs` returns rows from `pgboss.job` where
`state = 'failed'` and the name does not end in `-dead`. Sort by `name`
then `created_on`. Each row contains `id`, `name`, `stream`, `retry_count`
and `output`. The stream is the nullable `singleton_key`. Output is the
stored JSON value, including null.

`failedJobSummaries` supplies only `id`, `name` and `stream` to the subscription upgrade.
It uses the same order and excludes the same rows as the operator list.

## Cancellation

`npm run ops -- jobs --cancel <id>` requires a UUID. `cancelFailedJob`
sets the original job's state to `cancelled` and records `completed_on`
in one transaction. The command returns `cancelled` with `id` and `name`.
If the update does not match exactly one failed original, roll back the
transaction and report `No failed job was found with that id`. Leave
diagnostic copies, handler receipts and other jobs untouched.

## Verification

The [upgrade tests](../../../tests/integration/handlers/dispatch/test/upgrade.test.ts) run the real commands
against PostgreSQL and check the queue and receipts before and after a cancellation.
