# Credential maintenance fixtures

Check how the dispatcher resumes a scan of private credential copies.

## What it is responsible for

Give each scan the same profile lock, temporary storage and local event log.
Keep the public counts for every completed page in order.

## Main files

- [Scan controls](scan.ts) start the real loop, record page counts and wait for shutdown.
- [Scan types](scan.types.ts) describe the lock, storage and observations a test uses.

## How it connects

The [credential tests](../../../../../libs/models/main/test/connection-custody.test.ts)
start the [account scan](../../../../../libs/tools/accounts/src/connection-scan.ts).
They can reopen [storage](../custody.ts) without losing the private journal.

## How to run or test it

Prepare the [credential test services](../../README.md#how-to-run-or-test-it).
Run `nice -n 10 npx vitest run --maxWorkers=1 connection-custody.test.ts -t scan`.
