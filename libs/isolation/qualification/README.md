# Installation checks for private Memory

[OpenCrane](../../../README.md) › [Shared libraries](../../README.md) › [Isolation](../README.md) › Installation checks for private Memory

Run the privacy checks → **Match the saved result to this installation** → Start private work

## What this is

This package checks whether a saved privacy result still applies to the installation that is running now.

Private Memory work relies on privacy checks that passed on a particular installation. Containers and event streams can be replaced after those checks finish. A pass recorded for an earlier container or event stream cannot authorise private work on its replacement, so the package compares the saved result with the live installation before work starts.

For example, when a member starts work, Server asks this package to read the saved result. Server gets back a qualification that it can confirm again just before use. If the installation has changed, the operation stops.

## Where it fits

[Isolation](../README.md) owns these checks. Two callers use them.

- The [collector](../../../scripts/private-memory-qualification/README.md) runs the original checks on a fresh installation and records which ones passed.
- [Server](../../../apps/server/src/qualification/README.md) inspects the container and reads the creation time of its event stream.

Dotted arrows show imports. Solid arrows show what happens at runtime.

```mermaid
flowchart LR
  collector["Privacy collector"] -.-> checks["Installation checks"]
  server["Server"] -.-> checks
  collector -->|writes| result["Protected result file"]
  checks -->|reads| result
  checks -->|requests measurements| reader["Server inspection commands"]
  reader -->|inspects| container["Container and event stream"]
```

### Business logic

Private work can proceed only when every condition below holds. The diagram groups the rules and does not set out the exact order of the code.

```mermaid
flowchart TD
  start["Member starts work"] --> file{"Are the result file's ownership and permissions trusted?"}
  file -->|No| stop["Stop the operation"]
  file -->|Yes| receipts{"Did every required check pass with its own receipt?"}
  receipts -->|No| stop
  receipts -->|Yes| match{"Do the silo, image, container and event stream match?"}
  match -->|No| stop
  match -->|Yes| confirm{"Is everything unchanged just before use?"}
  confirm -->|No| stop
  confirm -->|Yes| proceed["Private work can proceed"]
```

## What it is responsible for

- Check the result file's ownership and permissions before trusting it.
- Require a distinct receipt for each required check.
- Detect a different silo, image, container or event stream before private work starts.

## Processes it handles

1. The collector runs the original checks and writes the result file. It is the only caller that does this.
2. When a member starts work, Server supplies the silo and the inspection commands.
3. The package checks the saved result and compares it with the running installation.
4. The caller can repeat the checks just before using the result. A change stops the operation.

## How to run or test it

Run these commands from the repository root. The tests use the collector's fixtures to check saved results, so they do not need a live installation.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-qualification
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs result.test.ts
```

## Where to read more

- [Source guide](src/README.md) introduces the main files and what callers supply.
- [Contracts and limits](README.robot.md) describes the entry points, commands and deadlines.
- [Process protection](../main/src/protection/README.md) explains the local process checks.
