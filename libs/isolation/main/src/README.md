# Process protection source

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Isolation](../../README.md) › [Process protection](../README.md) › Process protection source

Find the operation → **Open the protection code** → Check the change

This folder holds the code that keeps private text out of crash dumps. All of it sits in [protection](protection/README.md).

## Main files

- [service-protection.ts](protection/service-protection.ts) prepares a service's protection and checks its local socket challenges.
- [service-protection.types.ts](protection/service-protection.types.ts) holds the shared process roles and types.
- [runner-protection.ts](protection/runner-protection.ts) loads the native helper in [runner-protection.c](protection/runner-protection.c).
- [protection-failure.ts](protection/protection-failure.ts) lists the safe failure messages.
- [The package manifest](../package.json) lists the import paths that callers may use.

## What belongs here

Keep process dumps, local socket challenges and the supervision of child processes here. This code uses only Node.js built-ins and the files in the protection folder.

Related code has its own packages.

- [Qualification](../../qualification/README.md) matches saved privacy results to the running installation.
- [Workloads](../../workloads/README.md) checks computers, tool servers and Memory keys.
- [Network](../../network/README.md) checks site names, addresses and connections.

## Who uses it

[Computer](../../../../apps/computer/src/supervisor/service-protection.ts) and [Server](../../../../apps/server/README.md) import the service protections. The [private Memory qualification scripts](../../../../scripts/private-memory-qualification/README.md) use the same socket names to reach them.

For example, Computer prepares its protection so that a person's private text stays out of a crash dump.

## How to run or test it

Run these commands from the repository root. The tests use local sockets.

```sh
nice -n 10 npm run typecheck -w libs/isolation/main
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs service-protection.test.ts
```

## Where to read more

- [Package guide](../README.md) explains why this protection exists.
- [Contracts and tests](../README.robot.md) gives the technical detail.
