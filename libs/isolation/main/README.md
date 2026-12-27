# Isolation

## What this is

Check network destinations, manage assistant computers and stop personal tool servers.
Before sending a short-lived credential, check that the Pod belongs to the
intended assistant.
A tool can name a public website that points to a private network address.
This library checks the address before opening a connection.
It also checks that an assistant asks for the same site that was approved.

## Where it fits

[Isolation](../README.md) checks the [destination of an approved action](../../../docs/architecture/areas.md#isolation).
[Agent Gateway](../../../apps/agent-gateway/src/credentials/README.md), [Tool accounts](../../tools/accounts/README.md)
and [Tool catalogue](../../tools/catalogue/README.md) decide when to contact a site.
The [HTTPS client](src/network/remote-https.ts) checks the addresses returned
by DNS, the service that looks up a site by name. It connects to a checked
address and verifies the site name. When checking or using a personal key,
it waits for TLS to verify the site before sending the key. If the caller
cancels or the permission expires while it connects, the site receives no
HTTP request. [Egress](../../events/egress/README.md) names the possible refusal reasons.

[Ops](../../../apps/ops/src/worker.ts) uses the [Kubernetes clients](src/workloads/kubernetes/README.md)
to manage assistant computers and stop personal tool servers.
[Server](../../../apps/server/src/computers/sandbox.ts) checks the running computer
before connecting. Each app starts its own commands. Isolation prepares their
arguments and checks what comes back.
[Server](../../../apps/server/src/memory/mcp.ts) also checks the key directory
before writing personal Memory. [Projections](../../projections/README.md)
supplies the checks for the key files.

The [assistant computer](../../../apps/computer/src/supervisor/service-protection.ts)
uses the process protections to keep private text out of crash dumps.
The [private Memory checks](../../../scripts/private-memory-qualification/README.md)
use the [Server launcher](../../../apps/server/src/qualification/README.md) to run
a check in a container. Isolation compares the reply with the saved installation.

```mermaid
flowchart LR
  models["libs/models<br/>AI access rules"] -.-> isolation["libs/isolation/main<br/>network and computer checks"]
  gateway["Agent Gateway"] -.->|limits the time to send a personal key| isolation
  tools["libs/tools<br/>accounts and catalogue"] -.-> isolation
  ops["apps/ops<br/>background workers"] -.->|manages computers and tools| isolation
  server["apps/server<br/>chat and personal Memory"] -.->|checks Pods, keys and installation| isolation
  isolation -->|checks DNS and connects to a verified address| site["Remote site<br/>HTTPS service"]
  ops -->|manages workloads| kube["Kubernetes<br/>computers and tool servers"]
  server -->|checks Pods and delivers credentials| kube
```

## What it is responsible for

- Read the list of permitted web domains and its position in the silo event log.
- Check that the personal key directory and its files still belong to the service.
- Check whether the private Memory result still applies to this installation.
  Share [the refusal](src/workloads/loaded-memory-refused.ts) with Server and Models
  so callers recognise the same failure when a key or saved fact is unavailable.
- Disable process dumps and check each challenge on the local sockets that
  Server and Computer open.
- Stop a container check and its children before another check can start.
- Check Pod labels and home volume ownership before changing a computer.
- Check that a personal tool server still matches the saved run before stopping it.
- Check the format of a remote HTTPS address.
- [Send requests over HTTPS](src/network/remote-https.ts) to the address just checked.
  Check the certificate against the original site name and refuse redirects.
- Check whether a network address is public.
- Match the site named at the start of an encrypted connection to the approved site.
- Open the connection using a checked address without looking the name up again.

## Processes it handles

1. **An admin adds a tool.** The server checks the site address before saving it.
   Before looking up available tools, the server checks every address returned for the site.
2. **An assistant visits a website.** Models checks permission and supplies the approved site.
   Isolation checks the name and every network address, then opens a connection.
   Models forwards the data and closes the connection when permission ends.
3. **An assistant resumes work.** The worker chooses when to resume. The
   Kubernetes client checks the computer and its files before changing the Pod.
4. **A person stops a tool server.** Ops checks the saved request. The client
   stops only the matching run and waits until its Pod and controller are gone.
5. **A developer checks a deployment.** The collector supplies a fixed command.
   Server supervises the check in the container and stops any children left behind.
   Isolation checks the saved result against the current installation.

## How to run or test it

Run these commands from the repository root. The tests use local sockets.

```sh
nice -n 10 npm run typecheck -w libs/isolation/main
nice -n 10 npx vitest run libs/models/main/test/egress-guard.test.ts
```

Check a tool address without contacting the site.

```ts
import { remoteEndpoint } from '@opencrane/isolation/network/address-policy';

const endpoint = remoteEndpoint('https://tools.example.com/mcp');
```

## Where to read more

- [Kubernetes clients](src/workloads/kubernetes/README.md) explain how the workers manage workloads.
- [Process protection](src/protection/README.md) explains how services answer local checks.
- [Network checks](src/network/README.md) explains where each check happens.
- [Contracts and tests](README.robot.md) covers time limits and ownership of open connections.
- [Models](../../models/README.md) explains how permissions and spending limits apply.
