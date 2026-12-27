# Isolation

[OpenCrane](../../README.md) › [Shared libraries](../README.md) › Isolation

**Carrying out an approved action safely**

Action is approved → **Check the real destination** → Connect or refuse

## What this is

Approval for a website covers its name, yet that name could lead to an address inside the organisation. A second check is needed when the assistant tries to connect. The same care applies to finding the right computer, tool or private key.

These libraries make that second check just before an app acts. For example, when a person returns to their assistant, the [Ops worker](../../apps/ops/src/worker.ts) asks Isolation to confirm that the computer and its files belong to that assistant. The worker gets a checked computer to resume, or a refusal.

## Where it fits

Ops, Models, Computers and Server use these checks just before acting. The calling process keeps the history of approvals and results.

```mermaid
flowchart LR
  ops["apps/ops<br/>background workers"] -.-> isolation["libs/isolation<br/>destination and ownership checks"]
  models["libs/models<br/>approved requests"] -.-> isolation
  computers["libs/computers<br/>computer management"] -.-> isolation
  server["apps/server<br/>tools and personal Memory"] -.-> isolation
  computer["apps/computer<br/>assistant computer"] -.-> isolation
  isolation -->|checks directory identity and permissions| files["Private key files"]
  isolation -->|checks the running computer| cluster["Kubernetes<br/>computers and tools"]
  isolation -->|looks up site addresses| dns["DNS<br/>address lookup"]
  isolation -->|opens a checked connection| site["Remote site<br/>approved destination"]
```

Dotted arrows show imports. Solid arrows show calls made while the apps run.

The code is split into three groups.

| Group | What it does | Example |
| --- | --- | --- |
| [main](main/README.md) | Protects service processes and checks saved private Memory results | A service turns off crash dumps before it handles private text |
| [workloads](workloads/README.md) | Checks computers, tool servers and Memory keys | A worker stops the tool server from one saved run |
| [network](network/README.md) | Checks addresses, sends remote HTTPS requests and handles outbound connections | An assistant opens an approved website |

### Business logic

```mermaid
flowchart TD
  action{"What is about to happen?"} -->|Open a website| address{"Are all addresses public?"}
  action -->|Use a computer| owner{"Do the computer and storage<br/>match the assistant?"}
  action -->|Stop a personal tool| run{"Does it match<br/>the saved run?"}
  action -->|Use personal Memory| keys{"Does the key directory<br/>pass its check?"}
  address -->|Yes| proceed["The action continues"]
  owner -->|Yes| proceed
  run -->|Yes| proceed
  keys -->|Yes| proceed
  address -->|No| refuse["The action is refused"]
  owner -->|No| refuse
  run -->|No| refuse
  keys -->|No| refuse
```

- Every address returned for a website is checked, and one private address is enough to refuse the connection.
- A computer and its storage must match the expected assistant, and a mismatch prevents a temporary pass from being delivered.
- Stopping a personal tool affects only the saved run, so repeating an old request cannot stop its replacement.
- Server has the private key directory checked before using personal Memory, and replacing that directory invalidates a check in progress.

<details>
<summary>Technical details</summary>

[Isolation](../../docs/architecture/areas.md#isolation) supplies shared code to the processes that carry out an approved action. [Models](../models/README.md) decides whether a request may proceed. [Computers](../computers/README.md) decides when an assistant's computer should run.

The [Ops worker](../../apps/ops/src/worker.ts) compares saved requests with what is running in Kubernetes, using clients from the [kubernetes package](workloads/kubernetes/README.md). The [readiness package](workloads/readiness/README.md) rechecks Memory key ownership for Server.

The network libraries are `network/addresses`, `network/https` and `network/egress`. They use DNS, the service that looks up a website's addresses.

</details>

## What it is responsible for

- Check the website name and every address returned for it before connecting.
- Confirm that a computer and its storage belong to the expected assistant.
- Stop only the requested instance of a personal tool server.
- Recheck the private key directory before personal Memory is used.
- Help processes keep private data out of crash files.

## Processes it handles

1. **An assistant opens a site.** Isolation checks the approved name and the addresses returned by DNS. It opens the connection using a checked address. If any address is private, the connection is refused.
2. **A computer wakes up.** The worker checks the running computer against the saved identity before sending a temporary pass. A mismatch prevents delivery to the wrong computer.
3. **A member stops a tool.** The [stop worker](../tools/instances/main/src/mcp-stop.ts) asks the client to stop the saved run. A newly started replacement cannot be stopped by repeating that old request.
4. **A person's Memory is used.** Server asks for the key directory to be checked. If the directory is replaced during the check, that check no longer counts.

## How to run or test it

Run from the repository root. The [computer tests](../../apps/ops/test/computers/kubernetes/kubernetes.test.ts) use a stand-in for the Kubernetes command, so no live cluster is needed.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation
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

- [Computer and tool workloads](workloads/README.md) helps you choose between the two workload packages.
- [Computer and tool clients](workloads/kubernetes/README.md) explain how workers manage running services.
- [Memory readiness](workloads/readiness/README.md) covers the key check and the shared refusal.
- [Network checks](network/README.md) describe when a connection is refused.
- [Process protection](main/README.md) explains how services keep private data out of crash files.
- [Isolation contracts](main/README.robot.md) give the technical detail for the main package.
