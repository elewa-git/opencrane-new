# Kubernetes clients for computers and tool servers

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Isolation](../../README.md) › [Computer and tool workloads](../README.md) › Kubernetes clients for computers and tool servers

Decide what should run → **Check and prepare the change** → Run the command in the cluster

## What this is

A Pod can be replaced by another with the same name. A caller that trusts the name alone could send a credential to the wrong computer or stop the wrong tool server.

This package checks identity and ownership first. When the server connects to an assistant's computer, for example, it gets a client that confirms the Pod belongs to that computer before a short-lived credential is delivered.

## Where it fits

The [server](../../../../apps/server/src/computers/sandbox.ts) and [Ops](../../../../apps/ops/src/worker/sandbox.ts) import the computer client and type-only definitions from `@opencrane/isolation-workloads-kubernetes/types`, and run `kubectl` for each request. Ops also runs [each tool server command](../../../../apps/ops/src/worker/mcp-kubectl.ts). The [backup tools](../../../../infra/package/README.md) use the same ownership checks.

```mermaid
flowchart LR
  Server -.->|imports| Computer[Computer client]
  Server -.->|imports| Types[Public types]
  Ops -.->|imports| Computer
  Ops -.->|imports| MCP[Tool server client]
  Ops -.->|imports| Types
  Computer -.->|imports| Fields[Private JSON and field readers]
  Computer -.->|imports| Values[Private values]
  MCP -.->|imports| Fields
  MCP -.->|imports| Values
  Server -->|runs kubectl| Cluster[Kubernetes]
  Ops -->|runs kubectl| Cluster
```

### Business logic

- A credential goes only to a Pod that belongs to the expected computer.
- A retained computer must match both its assistant and its computer name before reuse.
- A computer must be fully suspended and own its home volume before its template is replaced.
- A tool server must match the saved run before it is stopped.

```mermaid
flowchart TD
  A[Replace a computer template] --> B{Fully suspended?}
  B -->|No| C[Wait for termination]
  C --> B
  B -->|Yes| D{Owns its home volume?}
  D -->|No| E[Refuse]
  D -->|Yes| F[Replace the template and keep the volume]
```

```mermaid
flowchart TD
  A[Stop a tool server] --> B{Identity matches the saved run?}
  B -->|No| C[Refuse]
  B -->|Yes| D[Stop the workload]
  D --> E[Wait until the workload and Pod have gone]
```

## What it is responsible for

- Preparing command arguments, deadlines and cancellation signals for a named namespace.
- Checking the JSON replies that come back from the cluster, refusing malformed resource replies and keeping malformed list entries in place so they cannot be skipped.
- Retaining all original fields (including fields the client does not inspect) when writing a resource back to the cluster.
- Proving who owns a Pod or home volume.

Ops decides when a computer should run and when a tool server should stop.

## Processes it handles

- Claiming a computer and checking when it is ready.
- Changing a computer's running mode.
- Delivering short-lived access to a computer.
- Replacing a suspended computer's template while keeping its files.
- Stopping a personal tool server and waiting for it to go.

## How to run or test it

Run the type check from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-workloads-kubernetes
```

Run the worker tests with a local stand-in for `kubectl`.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/computers/kubernetes/kubernetes.test.ts apps/ops/test/tools/mcp-kubernetes.test.ts
```

## Where to read more

- [Technical guide](README.robot.md)
- [Source guide](src/README.md)
- [Personal tool server checks](../../../../apps/ops/README.robot.md#personal-mcp-stop), including tests that need a cluster
