# Process protection source

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Isolation](../../README.md) › [Process protection](../README.md) › Process protection source

A service starts → **Turn off process dumps** → Answer local checks

This folder keeps private text out of process dumps. It also lets a running service show that its protection is still in place.

## Main files

- [service-protection.ts](service-protection.ts) checks native protection, then gives the app a local address and a function to answer valid challenges.
- [service-protection.types.ts](service-protection.types.ts) gives the apps and the collector the same process roles and types.
- [protection-failure.ts](protection-failure.ts) lists the safe failure codes.
- [runner-protection.ts](runner-protection.ts) loads the native helper.
- [runner-protection.c](runner-protection.c) is the source of that helper.

[The package manifest](../package.json) lists the import paths that callers may use.

## What belongs here

Keep process dump protection, local socket challenges, shared roles and fixed failure codes here. These files use only Node.js built-ins and each other.

Related code has its own place.

- [Server qualification](../../../../apps/server/src/qualification/README.md) launches and supervises container checks.
- [Qualification](../../qualification/README.md) matches saved privacy results to the running installation.
- [Workloads](../../workloads/README.md) checks computers, tool servers and Memory keys.
- [Network](../../network/README.md) checks site names, addresses and connections.

## Who uses it

[Server](../../../../apps/server/src/service-protection.ts) and [Computer](../../../../apps/computer/src/supervisor/service-protection.ts) open their own local sockets. Both use this code to check each challenge.

The [collector](../../../../scripts/private-memory-qualification/README.md) uses the same roles to reach them. It checks the identity of the process that answers.

## How to run or test it

Run these commands from the repository root. The tests use local sockets.

```sh
nice -n 10 npm run typecheck -w libs/isolation/protection
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs service-protection.test.ts
```

## Where to read more

- [Package guide](../README.md) explains why this protection exists.
- [Contracts and tests](../README.robot.md) gives the technical detail.
