# Process protection source

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Isolation](../../README.md) › [Process protection and private Memory deployment checks](../README.md) › Process protection source

Find the operation → **Open the protection code** → Check the change

This folder holds the code that keeps private text out of crash dumps and checks saved private Memory results. All of it sits in [protection](protection/README.md).

## Main files

- [service-protection.ts](protection/service-protection.ts) prepares a service's protection and handles its local socket checks. Its types are in [service-protection.types.ts](protection/service-protection.types.ts).
- [runner-protection.ts](protection/runner-protection.ts) and [runner-protection.c](protection/runner-protection.c) hold the runner's protection code.
- [protection-failure.ts](protection/protection-failure.ts) holds the protection failure code.
- [deployment.ts](protection/deployment.ts) holds the private Memory deployment check.
- [qualification-checks.ts](protection/qualification-checks.ts) holds the checks used in private Memory qualification.
- [The package manifest](../package.json) lists the import paths that callers may use.

## What belongs here

Keep process protection and private Memory deployment checks in this folder. Related code has its own packages.

- [Workloads](../../workloads/README.md) checks computers, tool servers and Memory keys.
- [Network](../../network/README.md) checks site names, addresses and connections.

## Who uses it

[Computer](../../../../apps/computer/src/supervisor/service-protection.ts) and [Server](../../../../apps/server/README.md) import the service protections. The [private Memory qualification scripts](../../../../scripts/private-memory-qualification/README.md) use the qualification checks.

For example, Computer prepares its protection so that a person's private text stays out of a crash dump.

## How to run or test it

Run these commands from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/isolation/main
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs service-protection.test.ts
```

## Where to read more

- [Package guide](../README.md) explains why these checks exist.
- [Contracts and tests](../README.robot.md) gives the technical detail.
