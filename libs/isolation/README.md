# Isolation

[OpenCrane](../../README.md) › [Shared libraries](../README.md) › Isolation

**Carrying out an approved action safely**

Action is approved → **Check the real destination** → Connect or refuse

## What this is

Approval for a website covers its name, yet that name could lead to an address inside the organisation. A second check is needed when the assistant tries to connect. The same care applies to finding the right computer, tool or private key.

These libraries make that second check just before an app acts. For example, when a person returns to their assistant, the [Ops worker](../../apps/ops/src/worker.ts) asks Isolation to confirm that the computer and its files belong to that assistant. The worker gets a checked computer to resume, or a refusal.

## Where it fits

Ops, Models, Computers, Server and Computer use these libraries as they work. The private Memory qualification scripts use them to check an installation. The calling process keeps the history of approvals and results.

```mermaid
flowchart LR
  ops["apps/ops<br/>background workers"] -.-> isolation["libs/isolation<br/>safety checks"]
  models["libs/models<br/>approved requests"] -.-> isolation
  computers["libs/computers<br/>computer management"] -.-> isolation
  server["apps/server<br/>tools and personal Memory"] -.-> isolation
  computer["apps/computer<br/>assistant computer"] -.-> isolation
  scripts["scripts<br/>private Memory checks"] -.-> isolation
  isolation -->|turns off process dumps| linux["Linux"]
  isolation -->|checks directory identity and permissions| files["Private key files"]
  isolation -->|reads the saved privacy result| result["Protected result file"]
  isolation -->|checks the running computer| cluster["Kubernetes<br/>computers and tools"]
  isolation -->|looks up site addresses| dns["DNS<br/>address lookup"]
  isolation -->|opens a checked connection| site["Remote site<br/>approved destination"]
```

Dotted arrows show imports. Solid arrows show calls made at runtime.

The code is split into four groups.

| Group | What it does | Example |
| --- | --- | --- |
| [protection](protection/README.md) | Protects processes that handle private text | A service turns off crash dumps before it handles private text |
| [qualification](qualification/README.md) | Matches saved privacy results to the running installation | Server confirms a saved result before private Memory work starts |
| [workloads](workloads/README.md) | Checks computers, tool servers and Memory keys | A worker stops the tool server from one saved run |
| [network](network/README.md) | Checks addresses, sends remote HTTPS requests and handles outbound connections | An assistant opens an approved website |

### Business logic

```mermaid
flowchart TD
  action{"What is about to happen?"} -->|Open a website| address{"Are all addresses public?"}
  action -->|Use a computer| owner{"Do the computer and storage<br/>match the assistant?"}
  action -->|Stop a personal tool| run{"Does it match<br/>the saved run?"}
  action -->|Read personal Memory keys| keys{"Does the key directory<br/>pass its check?"}
  action -->|Start private Memory work| install{"Does the saved result<br/>match this installation?"}
  address -->|Yes| proceed["The action continues"]
  owner -->|Yes| proceed
  run -->|Yes| proceed
  keys -->|Yes| proceed
  install -->|Yes| proceed
  address -->|No| refuse["The action is refused"]
  owner -->|No| refuse
  run -->|No| refuse
  keys -->|No| refuse
  install -->|No| refuse
```

- Every address returned for a website is checked, and one private address is enough to refuse the connection.
- A computer and its storage must match the expected assistant, and a mismatch prevents a temporary pass from being delivered.
- Stopping a personal tool affects only the saved run, so repeating an old request cannot stop its replacement.
- Server has the private key directory checked before using personal Memory, and replacing that directory invalidates a check in progress.
- A saved privacy result counts only while it matches the running installation.

<details>
<summary>Technical details</summary>

[Isolation](../../docs/architecture/areas.md#isolation) supplies shared code to the processes that carry out an approved action. [Models](../models/README.md) decides whether a request may proceed. [Computers](../computers/README.md) decides when an assistant's computer should run.

Each package has its own name and import paths.

| Folder | Import path | Purpose |
| --- | --- | --- |
| [protection](protection/README.md) | `@opencrane/isolation-protection/service`, `/roles`, `/failure` and `/runner` | Process dumps and local challenges |
| [qualification](qualification/README.md) | `@opencrane/isolation-qualification/checks` and `/deployment` | Required checks and the match with the running installation |
| [workloads/kubernetes](workloads/kubernetes/README.md) | `@opencrane/isolation-workloads-kubernetes` and `/mcp` | Clients for computers and personal tool servers |
| [workloads/readiness](workloads/readiness/README.md) | `@opencrane/isolation-workloads-readiness` and `/refusal` | Memory key ownership and the shared refusal |
| `network/addresses` | `@opencrane/isolation-network-addresses` | Address checks |
| `network/egress` | `@opencrane/isolation-network-egress/domains` and `/guard` | Saved web domains and checked outbound connections |
| `network/https` | `@opencrane/isolation-network-https` and `/types` | Remote HTTPS requests |

The [Ops worker](../../apps/ops/src/worker.ts) compares saved requests with what is running in Kubernetes, using clients from the Kubernetes package. The readiness package rechecks Memory key ownership for Server. The network libraries use DNS, the service that looks up a website's addresses.

</details>

## What it is responsible for

- Check the website name and every address returned for it before connecting.
- Confirm that a computer and its storage belong to the expected assistant.
- Stop only the requested instance of a personal tool server.
- Recheck the private key directory before personal Memory is used.
- Confirm that a saved privacy result still applies to the running installation.
- Help processes keep private data out of crash files.

## Processes it handles

1. **An assistant opens a site.** Isolation checks the approved name and the addresses returned by DNS. It opens the connection using a checked address. If any address is private, the connection is refused.
2. **A computer wakes up.** The worker checks the running computer against the saved identity before sending a temporary pass. A mismatch prevents delivery to the wrong computer.
3. **A member stops a tool.** The [stop worker](../tools/instances/main/src/mcp-stop.ts) asks the client to stop the saved run. A newly started replacement cannot be stopped by repeating that old request.
4. **A person's Memory is used.** Server asks for the key directory to be checked. If the directory is replaced during the check, that check no longer counts.
5. **Private Memory work starts.** Server asks for the saved privacy result to be compared with the running installation. If the installation has changed, the operation stops.

## How to run or test it

Run from the repository root. The [computer tests](../../apps/ops/test/computers/kubernetes/kubernetes.test.ts) use a stand-in for the Kubernetes command, so no live cluster is needed.

```sh
nice -n 10 npm run typecheck -w libs/isolation/protection
nice -n 10 npm run typecheck -w @opencrane/isolation-workloads-kubernetes
nice -n 10 npm run typecheck -w @opencrane/isolation-workloads-readiness
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/computers/kubernetes/kubernetes.test.ts
```

Check a single address without creating a connection. This returns `false` because the address refers to the local machine.

```ts
import { isPublicAddress } from '@opencrane/isolation-network-addresses';

const allowed = isPublicAddress({ address: '127.0.0.1', family: 4 });
```

## Where to read more

- [Isolation contracts](README.robot.md) give the technical detail for network, workload and qualification checks.
- [Process protection](protection/README.md) explains how services keep private data out of crash files.
- [Installation checks](qualification/README.md) explain when a saved privacy result still counts.
- [Computer and tool workloads](workloads/README.md) helps you choose between the two workload packages.
- [Computer and tool clients](workloads/kubernetes/README.md) explain how workers manage running services.
- [Memory readiness](workloads/readiness/README.md) covers the key check and the shared refusal.
- [Network checks](network/README.md) describe when a connection is refused.
