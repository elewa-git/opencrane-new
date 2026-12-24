# Admin API socket tests

Check what happens when an admin retries a change on a different listener.

## What it is responsible for

Verify access, recovery and replay without starting Web Server. Check that
a saved demotion blocks both an old command and a fresh read.

## Main files

[permission-setter.test.ts](permission-setter.test.ts) opens two writable
listeners and one read-only listener for the same installation.

## How it connects

The [permission setter](../src/permission-setter/README.md) uses test instances of
NATS, OpenFGA and PostgreSQL. A member lookup maps one signed account to the test admin.

## How to run or test it

Run `nice -n 10 npx vitest run apps/admin-api/test` at the repository root.
