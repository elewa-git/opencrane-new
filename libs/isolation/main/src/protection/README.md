# Protection code

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Isolation](../../../README.md) › [Process protection](../../README.md) › [Process protection source](../README.md) › Protection code

A service starts → **Turn off process dumps** → Answer local checks

This folder keeps private text out of process dumps. It also lets a running service show that its protection is still in place.

## What it is responsible for

- Ask Linux to disable dumps for the current process.
- Check the result and the process identity again for each challenge.
- Keep each container check and its children under supervision until they stop.
- Report failures with fixed messages that cannot reveal private data.

## Main files

- [service-protection.ts](service-protection.ts) checks native protection, then gives the app a local address and a function to answer valid challenges.
- [service-protection.types.ts](service-protection.types.ts) gives the apps and the collector the same process roles and socket names.
- [runner-protection.ts](runner-protection.ts) loads the native helper.
- [runner-protection.c](runner-protection.c) is the source of that helper.
- [protection-failure.ts](protection-failure.ts) lists safe failure messages.

These files use only Node.js built-ins and each other. The [qualification package](../../../qualification/README.md) compares saved privacy results with the running installation.

## Who uses it

[Server](../../../../../apps/server/src/service-protection.ts) and [Computer](../../../../../apps/computer/src/supervisor/service-protection.ts) open their own local sockets. Both use this code to check each challenge.

Server also supplies the [supervised container check](../../../../../apps/server/src/qualification/README.md). The [collector](../../../../../scripts/private-memory-qualification/README.md) checks the identity of the process that answers a challenge.

## How to run or test it

Run the service tests from the repository root with local socket access.

```sh
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs service-protection.test.ts
```

## Where to read more

- [Package guide](../../README.md) explains the wider purpose and rules.
- [Contracts and tests](../../README.robot.md) gives the technical detail.
