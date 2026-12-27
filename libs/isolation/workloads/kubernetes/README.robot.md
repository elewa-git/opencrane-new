# Kubernetes workload client contracts

This guide lists the public entries, identity rules and limits of the package. Start with the [package guide](README.md) for the overall process.

## Entries

| Import | Source | Access |
| --- | --- | --- |
| `@opencrane/isolation-workloads-kubernetes` | [src/kubernetes.ts](src/kubernetes.ts) | Public |
| `@opencrane/isolation-workloads-kubernetes/ownership` | [src/computer-ownership.logic.ts](src/computer-ownership.logic.ts) | Public |
| `@opencrane/isolation-workloads-kubernetes/readiness` | [src/computer-readiness.logic.ts](src/computer-readiness.logic.ts) | Public |
| `@opencrane/isolation-workloads-kubernetes/mcp` | [src/mcp-kubernetes.ts](src/mcp-kubernetes.ts) | Public |
| `@opencrane/isolation-workloads-kubernetes/types` | [src/kubernetes.types.ts](src/kubernetes.types.ts) | Public (type-only) |
| None | [src/computer-template.logic.ts](src/computer-template.logic.ts) | Private |
| None | [src/kubernetes-field.ts](src/kubernetes-field.ts) | Private |
| None | [src/kubernetes-values.ts](src/kubernetes-values.ts) | Private |

## Computer contract

| Export | Contract |
| --- | --- |
| `SandboxClient` | Abstract client that reads computer identity and delivers short-lived grants through authenticated Pod exec |
| `assertComputerLabels(sandbox, name, assistantId)` | Checks the assistant and computer together before a retained Sandbox is reused |
| `isFullySuspended(sandbox)` | Returns a boolean that shows whether termination has been observed |
| `assertHomeOwnership(pvc, sandbox, name)` | Refuses a home volume controlled by any other resource |

- The exec target and its owner must both match, even when a replacement reuses the Pod name.
- A computer Pod needs the expected Sandbox ID in its owner references.
- A terminating Pod keeps its identity for the old Pod check and is never marked ready.
- Bindings are found by kind because missing resources change the order of results.
- A new Pod template carries the identity labels and the existing home volume.
- Writing a retained resource back to Kubernetes preserves every original JSON field, including opaque keys the client does not inspect.
- A stalled write is stopped, cancellation is forwarded and private data stays off stdout.

## Tool server contract

| Export | Contract |
| --- | --- |
| `McpKubernetes` | Stops a personal tool server in the namespace chosen by Ops |
| `mcpCommandFailure` | The string `MCP Kubernetes operation failed`, which withholds private command diagnostics |

- The first matching controller must have the original StatefulSet ID.
- A workload without the identity or version needed for a safe stop is refused.
- The stop waits until the workload and its Pod have gone.

## Public types

Type-only public imports have moved under `@opencrane/isolation-workloads-kubernetes/types` ([src/kubernetes.types.ts](src/kubernetes.types.ts)).

| Export | Contract |
| --- | --- |
| `OperatingMode` | Restricts mode changes to the settings accepted by the Sandbox controller |
| `QueryResult` | Returns only the command output the client needs to read after a successful run |
| `InputProcess` | Sends private data through standard input while retaining only diagnostic output |
| `RunKubectl` | Runs one personal tool server command with optional JSON on standard input |
| `SandboxState` | Describes the current Sandbox and any running Pod that belongs to it |
| `KubernetesValue` | Represents any checked JSON value so every field is preserved when writing a retained resource back |
| `KubernetesResource` | Represents a checked JSON resource object that keeps all original keys when writing back to Kubernetes |

## Reply parsing

Cluster replies are parsed as checked JSON in [src/kubernetes-field.ts](src/kubernetes-field.ts) before fields are read or resources are written back.

- `readResource(output)` expects one JSON resource object and rejects malformed JSON, primitives or lists where `kubectl` was expected to return a single resource.
- `resourceItems(output)` parses a checked list reply and keeps each entry in order, including malformed identities that must prevent an unsafe match or stop, returning `undefined` when no list is present.
- `isResource(value)` checks that a value from a validated reply is an object before reading fields or updating a template.
- Checked resource objects keep all original keys, including opaque fields, so writing a retained resource back to Kubernetes preserves fields the client does not inspect.
- `kubernetesField` returns `undefined` when an optional path is absent.
- Malformed owner entries stay in place with no matching fields.
- A missing or malformed owner list is read as empty and cannot prove ownership.
- A missing or malformed condition list is read as empty and cannot prove readiness.

## Private values

Shared private constants live in [src/kubernetes-values.ts](src/kubernetes-values.ts):

- `ResourceKind`: resource kind names matched against cluster replies before using their contents.
- `SandboxMode`: Sandbox operating modes used when requesting a mode change or comparing with the observed setting.
- `namespacePattern`: namespace format check applied consistently to command arguments and deletion paths.
- `assistantLabel` and `computerLabel`: labels that tie a claim, Pod or home volume to its computer.
- `homeVolume`: name of the volume kept while the Pod is stopped.
- `claimApiVersion`: claim version sent to the Sandbox controller.
- `confirmed`: text Kubernetes uses for a true condition.
- `pollIntervalMs`: wait time (`100` ms) between successive checks while a claim starts or a tool server stops.

## Limitations

- Callers must run `kubectl` with the supplied arguments, deadlines and cancellation signal.
- Ops owns the decision to run a computer or stop a tool server.
- The local worker tests use a stand-in for `kubectl`, so they do not exercise a real cluster.

## Verification

Run these commands from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-workloads-kubernetes
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/computers/kubernetes/kubernetes.test.ts apps/ops/test/tools/mcp-kubernetes.test.ts
```

The [personal tool server checks](../../../../apps/ops/README.robot.md#personal-mcp-stop) describe the tests that need a Kubernetes cluster.
