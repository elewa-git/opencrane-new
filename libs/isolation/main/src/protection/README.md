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
- [service-protection.ts](service-protection.ts) checks native protection before giving
  the app a local address and a function to answer valid challenges.
- [Process roles](service-protection.types.ts) give the apps and collector the same socket names.
- [runner-protection.ts](runner-protection.ts) loads the [native helper](runner-protection.c).
- [protection-failure.ts](protection-failure.ts) lists safe failure messages.

## How it connects

[Server](../../../../../apps/server/src/service-protection.ts) and
[Computer](../../../../../apps/computer/src/supervisor/service-protection.ts) own their listeners.
Both ask Isolation to check each challenge. Server also supplies the
[supervised container check](../../../../../apps/server/src/qualification/README.md).
Isolation supplies a validator for each host, container, image and event stream reply. The
[collector](../../../../../scripts/private-memory-qualification/README.md)
checks the identity of the process that answers.

## How to run or test it

From the repository root, run the service tests with local socket access.

```sh
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs service-protection.test.ts
```
