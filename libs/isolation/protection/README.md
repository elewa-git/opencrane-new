# Process protection

[OpenCrane](../../../README.md) › [Shared libraries](../../README.md) › [Isolation](../README.md) › Process protection

A service starts → **Protect its private data** → Handle private work

## What this is

People trust their assistants with private files and saved facts. While a service works on them, that text sits in the memory of a running process. If the process crashes, Linux can write its memory to a file that someone else might read.

This package turns off those process dumps. It also checks challenges sent over local sockets, which let a caller ask a running service whether its protection is still in place.

For example, [Computer](../../../apps/computer/src/supervisor/service-protection.ts) prepares its protection when it starts. It gets back a local address and a function that answers valid challenges.

```ts
import { prepareServiceProtection } from '@opencrane/isolation-protection/service';
```

## Where it fits

This package belongs to the [Isolation libraries](../README.md) and the wider [Isolation area](../../../docs/architecture/areas.md#isolation).

- **Computer** protects the processes that handle an assistant's private text.
- **Server** protects its own process and supplies the [launcher](../../../apps/server/src/qualification/README.md) that runs a private Memory check in a container.
- **The [qualification scripts](../../../scripts/private-memory-qualification/README.md)** use the shared process roles, the runner check and the fixed failure codes.

```mermaid
flowchart LR
  computer["apps/computer<br/>assistant computer"] -.-> protection["libs/isolation/protection<br/>process protection"]
  server["apps/server<br/>chat and personal Memory"] -.-> protection
  scripts["scripts<br/>private Memory checks"] -.-> protection
  protection -.-> node["Node.js built-ins"]
  scripts -->|run a check through the launcher| server
  protection -->|turns off process dumps| linux["Linux"]
```

Dotted arrows show imports. Solid arrows show calls made at runtime.

### Business logic

- A service gets a local address and an answering function only after its process protection passes.
- Each challenge is checked separately, and the process protection is checked again each time.
- A later change of process identity cannot reset the protection.

```mermaid
flowchart TD
  event{"What is happening?"} -->|A service starts| dumps{"Are process dumps<br/>turned off?"}
  event -->|A challenge arrives| valid{"Is the challenge valid<br/>and the service ready?"}
  dumps -->|Yes| ready["The service can open<br/>its local socket"]
  dumps -->|No| missing["No protection is returned"]
  valid -->|Yes| answer["The service answers with<br/>its current result"]
  valid -->|No| close["The connection is closed"]
```

## What it is responsible for

- **Process dumps.** Turn them off for the current process and confirm the result.
- **Local challenges.** Check each challenge on the sockets that Server and Computer open.
- **Shared roles.** Give the apps and the qualification scripts the same process names.
- **Safe failures.** Supply fixed failure codes that cannot reveal private data.

Neighbouring packages handle the other isolation checks.

- [Installation checks](../qualification/README.md) match saved privacy results to the running installation.
- [Kubernetes workloads](../workloads/kubernetes/README.md) checks computers and stops personal tool servers.
- [Memory readiness](../workloads/readiness/README.md) rechecks key ownership and holds the shared refusal for unavailable personal context.
- [Network libraries](../network/README.md) cover address checks, remote HTTPS requests and website egress.

## Processes it handles

1. **A service starts.** Server or Computer prepares its protection so that private text stays out of crash dumps. The app then opens the local socket.
2. **A caller checks a service.** The caller sends a challenge over the local socket. The service uses this package to check the challenge and its own protection before answering.
3. **A private Memory check runs.** The qualification scripts use the runner check from this package. Server's launcher starts the container check and supervises it and its children until they stop.

## How to run or test it

Run these commands from the repository root. The tests use local sockets.

```sh
nice -n 10 npm run typecheck -w libs/isolation/protection
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs service-protection.test.ts
```

The first command checks the package's types. The second tests service protection.

## Where to read more

- [Contracts and tests](README.robot.md) gives the technical detail for this package.
- [Source guide](src/README.md) describes each file.
- [Installation checks](../qualification/README.md) covers saved privacy results.
- [Isolation](../README.md) introduces the whole group of libraries.
