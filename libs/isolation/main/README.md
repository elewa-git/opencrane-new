# Process protection

[OpenCrane](../../../README.md) › [Shared libraries](../../README.md) › [Isolation](../README.md) › Process protection

A service starts → **Protect its private data** → Handle private work

## What this is

People trust their assistants with private files and saved facts. While a service works on them, that text sits in the memory of a running process. If the process crashes, Linux can write its memory to a file that someone else might read.

This package turns off those process dumps. It also checks challenges sent over local sockets, which let a caller ask a running service whether its protection is still in place.

For example, [Computer](../../../apps/computer/src/supervisor/service-protection.ts) prepares its protection when it starts. It gets back a local address and a function that answers valid challenges.

```ts
import { prepareServiceProtection } from '@opencrane/isolation/protection';
```

## Where it fits

This package belongs to the [Isolation libraries](../README.md) and the wider [Isolation area](../../../docs/architecture/areas.md#isolation).

- **Computer** protects the processes that handle an assistant's private text.
- **Server** protects its own process and supplies the [launcher](../../../apps/server/src/qualification/README.md) that runs a private Memory check in a container.
- **The [qualification scripts](../../../scripts/private-memory-qualification/README.md)** use that launcher and share the socket names defined here.

```mermaid
flowchart LR
  computer["apps/computer<br/>assistant computer"] -.-> protection["libs/isolation/main<br/>process protection"]
  server["apps/server<br/>chat and personal Memory"] -.-> protection
  scripts["scripts<br/>private Memory checks"] -.-> protection
  protection -.-> node["Node.js built-ins"]
  scripts -->|run a check through the launcher| server
  protection -->|turns off process dumps| linux["Linux"]
```

Dotted arrows show imports. Solid arrows show calls made at runtime.

### Business logic

- A service handles private text only after its process protection passes.
- Each challenge is checked separately, and the process protection is checked again each time.
- A container check and its children must stop before another check can start.

```mermaid
flowchart TD
  request{"What is happening?"} -->|A service starts| dumps{"Are process dumps<br/>turned off?"}
  request -->|A challenge arrives| challenge{"Are the challenge and<br/>protection valid?"}
  request -->|Another container check is due| children{"Have the last check and<br/>its children stopped?"}
  dumps -->|Yes| start["The service continues"]
  dumps -->|No| fail["The check fails with<br/>a fixed message"]
  challenge -->|Yes| answer["The service answers"]
  challenge -->|No| fail
  children -->|Yes| next["The next check can start"]
  children -->|No| wait["The next check stays blocked"]
```

## What it is responsible for

- **Process dumps.** Turn them off for the current process and confirm the result.
- **Local challenges.** Check each challenge on the sockets that Server and Computer open.
- **Child processes.** Supervise a container check and its children until they stop.
- **Safe failures.** Use fixed messages that cannot reveal private data.

Neighbouring packages handle the other isolation checks.

- [Installation checks](../qualification/README.md) match saved privacy results to the running installation.
- [Kubernetes workloads](../workloads/kubernetes/README.md) checks computers and stops personal tool servers.
- [Memory readiness](../workloads/readiness/README.md) rechecks key ownership and holds the shared refusal for unavailable personal context.
- [Network libraries](../network/README.md) cover address checks, remote HTTPS requests and website egress.

## Processes it handles

1. **A service starts.** Server or Computer prepares its protection so that private text stays out of crash dumps.
2. **A caller checks a service.** The caller sends a challenge over a local socket. The service uses this package to check the challenge and its own protection before answering.
3. **A container check runs.** Server starts the check through its launcher. The check and its children stay under supervision until they stop.

## How to run or test it

Run these commands from the repository root. The tests use local sockets.

```sh
nice -n 10 npm run typecheck -w libs/isolation/main
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs service-protection.test.ts
```

The first command checks the package's types. The second tests service protection.

## Where to read more

- [Contracts and tests](README.robot.md) gives the technical detail for this package.
- [Source guide](src/README.md) shows where the code lives.
- [Protection code](src/protection/README.md) describes each file.
- [Installation checks](../qualification/README.md) covers saved privacy results.
- [Isolation](../README.md) introduces the whole group of libraries.
