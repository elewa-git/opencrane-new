# Isolation

[OpenCrane](../../README.md) › [Libraries](../README.md) › Isolation

**Carrying out an approved action safely**

Action is approved → **Check the real destination** → Connect or refuse

## What this is

Approval for a website covers its name, yet that name could lead to an address inside the
organisation. A second check is needed when the assistant tries to connect. The same care
applies to finding the right computer or tool.

## Where it fits

Ops, Models, Computers and Server use these checks just before acting, and the calling
process keeps the history of approvals and results.

```mermaid
flowchart LR
  ops["apps/ops<br/>background workers"] -.-> isolation["libs/isolation<br/>destination and ownership checks"]
  models["libs/models<br/>approved requests"] -.-> isolation
  computers["libs/computers<br/>computer management"] -.-> isolation
  server["apps/server<br/>tools and personal Memory"] -.-> isolation
  isolation -->|checks directory identity and permissions| files["Private key files"]
  isolation -->|checks the running computer| cluster["Kubernetes<br/>computers and tools"]
  isolation -->|looks up site addresses| dns["DNS<br/>address lookup"]
  isolation -->|opens a checked connection| site["Remote site<br/>approved destination"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Are all addresses public?"} -->|Yes| yesPath["Connect to a checked address"]
  decision -->|No| noPath["Refuse the connection"]
```

- Every address returned for a website is checked, and one private address is enough to
  refuse the connection.
- A computer and its storage must match the expected assistant, and a mismatch prevents a
  temporary pass from being delivered.
- Stopping a personal tool affects only the saved run, so repeating an old request cannot
  stop its replacement.
- Server has the private key directory checked before using personal Memory, and replacing
  that directory invalidates a check in progress.

<details>
<summary>Technical details</summary>

[Isolation](../../docs/architecture/areas.md#isolation) supplies shared
code to the processes that carry out an approved action. [Models](../models/README.md)
decides whether a request may proceed. [Computers](../computers/README.md)
decides when an assistant's computer should run. The [main package](main/README.md)
handles process protection and workloads, checking the running computer
before acting on those decisions. The peer [network libraries](network/README.md)
(`network/addresses`, `network/https` and `network/egress`) check website
destinations, send remote HTTPS requests and handle outbound connections.
Server also asks Isolation to check the private key directory before using
personal Memory. Replacing the directory invalidates a check already in progress.

The [Ops worker](../../apps/ops/src/worker.ts) compares saved requests with
what is running in Kubernetes. Isolation supplies the Kubernetes clients.
For network calls it uses DNS, the service that looks up a website's
addresses. The caller keeps the history of approvals and results.

</details>

## What it is responsible for

- Check the website name and every address returned for it before connecting.
- Confirm that a computer and its storage belong to the expected assistant.
- Stop only the requested instance of a personal tool server.
- Help processes keep private data out of crash files.

## Processes it handles

1. **An assistant opens a site.** Isolation checks the approved name and the
   addresses returned by DNS. It opens the connection using a checked address.
   If any address is private, the connection is refused.
2. **A computer wakes up.** The worker checks the running computer against
   the saved identity before sending a temporary pass. A mismatch prevents
   delivery to the wrong computer.
3. **A member stops a tool.** The [stop worker](../tools/instances/main/src/mcp-stop.ts)
   asks the client to stop the saved run. A newly started replacement cannot
   be stopped by repeating that old request.

## How to run or test it

Run from the repository root. The [computer tests](../../apps/ops/test/computers/kubernetes/kubernetes.test.ts)
use a stand-in for the Kubernetes command, so no live cluster is needed.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/computers/kubernetes/kubernetes.test.ts
```

Check a single address without creating a connection. This returns `false`
because the address refers to the local machine.

```ts
import { isPublicAddress } from '@opencrane/isolation-network-addresses';

const allowed = isPublicAddress({ address: '127.0.0.1', family: 4 });
```

## Where to read more

- [Computer and tool clients](main/src/workloads/kubernetes/README.md) explain how workers manage running services.
- [Network checks](network/README.md) describe when a connection is refused.
- [Isolation contracts](main/README.robot.md) cover time limits and process protection.
