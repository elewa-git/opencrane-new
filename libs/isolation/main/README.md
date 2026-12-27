# Process protection and private Memory deployment checks

[OpenCrane](../../../README.md) › [Shared libraries](../../README.md) › [Isolation](../README.md) › Process protection and private Memory deployment checks

A service starts → **Protect its private data and check the saved result** → The service continues or refuses

## What this is

People trust their assistants with private files and saved facts. While a service works on them, that text sits in the memory of a running process. If the process crashes, Linux can write its memory to a file that someone else might read. A check that once passed can also stop matching the installation that is running today.

This package deals with both risks. It turns off process dumps, checks challenges on local sockets and confirms that a saved private Memory result still matches the current installation.

For example, [Computer](../../../apps/computer/src/supervisor/service-protection.ts) uses the process protections to keep a person's private text out of crash dumps. It imports the setup by its package path.

```ts
import { prepareServiceProtection } from '@opencrane/isolation/protection';
```

## Where it fits

This package belongs to the [Isolation libraries](../README.md) and the wider [Isolation area](../../../docs/architecture/areas.md#isolation).

- **Computer** protects the processes that handle an assistant's private text.
- **Server** protects its own process and supplies the [launcher](../../../apps/server/src/qualification/README.md) that runs a private Memory check in a container.
- **Private Memory checks** in [the qualification scripts](../../../scripts/private-memory-qualification/README.md) use that launcher and the shared checks in this package.

```mermaid
flowchart LR
  computer["apps/computer<br/>assistant computer"] -.-> isolation["libs/isolation/main<br/>process protection"]
  server["apps/server<br/>chat and personal Memory"] -.-> isolation
  checks["scripts<br/>private Memory checks"] -.-> isolation
  isolation -.-> digest["@opencrane/events-digest"]
  isolation -.-> zod["zod"]
  isolation -.-> node["Node.js"]
  checks -->|run a check through the launcher| server
  isolation -->|turns off process dumps| linux["Linux"]
```

Dotted arrows show imports. Solid arrows show calls made while the apps run.

### Business logic

- A service handles private text only after its process protection passes.
- A challenge on a local socket must pass its check before the caller relies on the answer.
- A saved private Memory result counts only while it matches the current installation.
- A container check and its children must stop before another check can start.

```mermaid
flowchart TD
  request["A service needs a check"] --> kind{"What is being checked?"}
  kind -->|Process protection| dumps{"Are process dumps<br/>turned off?"}
  kind -->|Local socket| challenge{"Does the challenge pass?"}
  kind -->|Private Memory| install{"Does the saved result match<br/>this installation?"}
  dumps -->|Yes| proceed["The caller continues"]
  challenge -->|Yes| proceed
  install -->|Yes| proceed
  dumps -->|No| refuse["The check fails"]
  challenge -->|No| refuse
  install -->|No| refuse
```

## What it is responsible for

- **Service protection.** Turn off process dumps and check each challenge on the local sockets that Server and Computer open.
- **Container checks.** Stop a check and its children before another check can start.
- **Private Memory deployment.** Decide whether a saved result still applies to this installation.

Neighbouring packages handle the other isolation checks.

- [Kubernetes workloads](../workloads/kubernetes/README.md) checks computers and stops personal tool servers.
- [Memory readiness](../workloads/readiness/README.md) rechecks key ownership and holds the shared refusal for unavailable personal context.
- [Network libraries](../network/README.md) cover address checks, remote HTTPS requests and website egress.

## Processes it handles

1. **A service starts.** Server or Computer prepares its protection so that private text stays out of crash dumps.
2. **A caller checks a service.** The caller sends a challenge over a local socket. This package checks it.
3. **A developer checks a deployment.** The collector supplies a fixed command. Server supervises the check in the container and stops any children left behind. This package compares the saved result with the current installation.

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
- [Process protection](src/protection/README.md) explains how services answer local checks.
- [Computer and tool workloads](../workloads/README.md) covers computers, tool servers and Memory keys.
- [Isolation](../README.md) introduces the whole group of libraries.
