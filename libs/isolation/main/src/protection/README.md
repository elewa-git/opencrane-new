# Process protection

Keep private text out of process dumps. Let the qualification checks ask
a running service whether it still has protection.

## What it is responsible for

Ask Linux to disable dumps for the current process. Check the result and
process identity again for each request. A failed check has a fixed message
so it cannot reveal private data. Keep each container check and its children
under supervision until they stop.

## Main files

- [deployment.ts](deployment.ts) checks the saved result against the running installation.
- [qualification-checks.ts](qualification-checks.ts) lists all required checks.
- [container-process.ts](container-process.ts) starts a supervised check through local Docker.
- [supervisor.mjs](supervisor.mjs) stops the check and its children inside the container.
- [service-protection.ts](service-protection.ts) answers local checks while the service is ready.
- [runner-protection.ts](runner-protection.ts) loads the [native helper](runner-protection.c).
- [protection-failure.ts](protection-failure.ts) lists safe failure messages.

## How it connects

The [server](../../../../../apps/server/README.md) and [computer](../../../../../apps/computer/README.md)
use `@opencrane/isolation/protection`. The
[collector](../../../../../scripts/private-memory-qualification/README.md)
checks the identity of the process that answers.

## How to run or test it

From the repository root, run the service tests with local socket access.

```sh
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs service-protection.test.ts
```
