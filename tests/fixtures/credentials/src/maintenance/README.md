# Credential maintenance fixtures

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Shared test fixtures](../../../README.md) › [Credential test services](../../README.md) › [Local account fixtures](../README.md) › Credential maintenance fixtures

**Testing scans of saved credentials**

Begin scanning private copies → **Stop after a completed page** → Resume and compare the counts

OpenCrane scans private credential copies one page at a time, and a restart can interrupt
that work. These helpers stop a real scan and let a test start it again with the same
storage and private journal. A failure could mean that the scan does not resume reliably
after an interruption.

## What it is responsible for

Give each scan the same profile lock, temporary storage and local event log.
Keep the public counts for every completed page in order.

## Main files

- [Scan controls](scan.ts) start the real loop, record page counts and wait for shutdown.
- [Scan types](scan.types.ts) describe the lock, storage and observations a test uses.

## How it connects

Credential tests run the account scan through these controls and read the page counts in the
order they were completed.

The [credential tests](../../../../integration/models/credential-custody/test/connection-custody.test.ts)
start the [account scan](../../../../../libs/tools/accounts/maintenance/src/connection-scan.ts).
They can reopen [storage](../custody.ts) without losing the private journal.

## How to run or test it

Prepare the [credential test services](../../README.md#how-to-run-or-test-it).
Run `nice -n 10 npx vitest run --maxWorkers=1 connection-custody.test.ts -t scan`.
