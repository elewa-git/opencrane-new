# Isolation checks for computers, tool servers and private Memory

[OpenCrane](../../../README.md) › [Shared libraries](../../README.md) › [Isolation](../README.md) › Isolation checks for computers, tool servers and private Memory

A person asks for work → **Isolation checks the computer, service or key files** → The calling app continues or refuses

## What this is

People give their assistants private files, saved facts and personal tools.
Each person needs their assistant's computer and keys to stay their own, even
when many assistants run on the same cluster. A Pod can be replaced, a key file
can change hands and an old check can stop matching the current installation.

This package catches those changes before an app acts. It checks who owns a
computer, stops the correct personal tool server, protects service processes
and confirms that the private Memory installation still matches its saved check.

For example, [Ops](../../../apps/ops/src/worker.ts) asks the Kubernetes client
to resume a person's assistant. The client checks the computer and its files
before it changes the Pod.

Callers import each part by its package path.

```ts
import { SandboxClient } from '@opencrane/isolation/workloads/kubernetes';
import { McpKubernetes } from '@opencrane/isolation/workloads/mcp-kubernetes';
import { personalMemoryReadiness } from '@opencrane/isolation/workloads/package-readiness';
import { prepareServiceProtection } from '@opencrane/isolation/protection';
```

These give the caller the computer client, the tool server client, the private
Memory installation check and the setup for service protection.

## Where it fits

This package belongs to the [Isolation libraries](../README.md) and the wider
[Isolation area](../../../docs/architecture/areas.md#isolation).

- **Ops** uses the [Kubernetes clients](src/workloads/kubernetes/README.md) to
  manage assistant computers and stop personal tool servers.
- **Server** [checks the running computer](../../../apps/server/src/computers/sandbox.ts)
  before connecting or sending a short-lived credential. It also
  [checks the key directory](../../../apps/server/src/memory/mcp.ts) before
  writing personal Memory.
- **Computer** uses the
  [process protections](../../../apps/computer/src/supervisor/service-protection.ts)
  to keep private text out of crash dumps.
- **Models** shares the [Memory refusal](src/workloads/loaded-memory-refused.ts)
  with Server, so callers recognise the same failure.
- **Private Memory checks** in
  [the qualification scripts](../../../scripts/private-memory-qualification/README.md)
  use the [Server launcher](../../../apps/server/src/qualification/README.md) to
  run a check in a container.

Each app starts its own commands. Isolation prepares their arguments and checks
what comes back. [Projections](../../projections/README.md) supplies the checks
for the key files.

```mermaid
flowchart LR
  ops["apps/ops<br/>background workers"] -.-> isolation["libs/isolation/main<br/>protection and workloads"]
  server["apps/server<br/>chat and personal Memory"] -.-> isolation
  computer["apps/computer<br/>assistant computer"] -.-> isolation
  models["libs/models<br/>AI access rules"] -.-> isolation
  checks["scripts<br/>private Memory checks"] -.-> isolation
  isolation -.-> projections["libs/projections<br/>key file checks"]
  isolation -.-> auth["libs/auth"]
  isolation -.-> digest["libs/events/digest"]
  ops -->|manages computers and tool servers| kube["Kubernetes"]
  server -->|checks Pods and delivers credentials| kube
```

Dotted arrows show imports. Solid arrows show calls made while the apps run.

### Business logic

- A computer changes only after its Pod labels and home volume ownership pass.
- A personal tool server stops only when it matches the saved run.
- Personal Memory is written only while the key directory and its files still
  belong to the service.
- A saved private Memory result counts only while it matches the current
  installation.

```mermaid
flowchart TD
  request["An app asks to act"] --> kind{"What is affected?"}
  kind -->|Assistant computer| owner{"Do the Pod labels and<br/>home volume match?"}
  kind -->|Personal tool server| run{"Does it match<br/>the saved run?"}
  kind -->|Key files| keys{"Do the directory and files<br/>belong to the service?"}
  kind -->|Private Memory| install{"Does the saved result match<br/>this installation?"}
  owner -->|Yes| proceed["The app continues"]
  run -->|Yes| proceed
  keys -->|Yes| proceed
  install -->|Yes| proceed
  owner -->|No| refuse["The action is refused"]
  run -->|No| refuse
  keys -->|No| refuse
  install -->|No| refuse
```

## What it is responsible for

- **Service protection.** Disable process dumps and check each challenge on the
  local sockets that Server and Computer open. Stop a container check and its
  children before another check can start.
- **Private Memory installation.** Check whether the saved result still applies
  to this installation. Share one refusal for an unavailable key or saved fact.
- **Computer workloads.** Check Pod labels and home volume ownership before
  changing a computer.
- **MCP workloads.** Check that a personal tool server still matches the saved
  run before stopping it. MCP is the protocol assistants use to reach tools.
- **Key directories.** Check that the personal key directory and its files still
  belong to the service.

Address checks, remote HTTPS requests and website egress belong to the sibling
[network libraries](../network/README.md).

## Processes it handles

1. **An assistant resumes work.** The worker chooses when to resume. The
   Kubernetes client checks the computer and its files before changing the Pod.
2. **A person stops a tool server.** Ops checks the saved request. The client
   stops only the matching run and waits until its Pod and controller are gone.
3. **A person's Memory is updated.** Server checks the key directory and its
   files before it writes.
4. **A developer checks a deployment.** The collector supplies a fixed command.
   Server supervises the check in the container and stops any children left
   behind. Isolation compares the saved result with the current installation.

## How to run or test it

Run these commands from the repository root. The tests use local sockets.

```sh
nice -n 10 npm run typecheck -w libs/isolation/main
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs service-protection.test.ts
```

The first command checks the package's types. The second tests service protection.

## Where to read more

- [Contracts and tests](README.robot.md) gives the technical detail for this package.
- [Kubernetes clients](src/workloads/kubernetes/README.md) explains how the workers manage workloads.
- [Process protection](src/protection/README.md) explains how services answer local checks.
- [Network libraries](../network/README.md) covers address checks, remote HTTPS requests and egress.
- [Isolation](../README.md) introduces the whole group of libraries.
- [Projections](../../projections/README.md) covers the key file checks.
- [Models](../../models/README.md) explains how permissions and spending limits apply.
