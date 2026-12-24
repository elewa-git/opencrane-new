# Isolation

## What this is

Check network destinations, manage assistant computers and stop personal tool servers.
Before sending a short-lived credential, check that the Pod belongs to the
intended assistant.
A tool can name a public website that points to a private network address.
This library checks the address before opening a connection.
It also checks that an assistant asks for the same site that was approved.

## Where it fits

The [computer](../../../apps/computer/README.md) and server use this library to disable
process dumps, which can save private text to disk.
This shared library serves [the server](../../../apps/server/README.md) and
[Models](../../models/README.md), which decides whether a request may go ahead.
[Ops](../../../apps/ops/README.md) uses the Kubernetes clients to manage computers and stop
[personal tool servers](../../../GLOSSARY.md#mcp-server-tool-server).
[Projections](../../projections/README.md) supplies the tool instance type and
checks private key files for the service using personal Memory.
[Tool accounts](../../tools/accounts/README.md), the [catalogue](../../tools/catalogue/README.md)
and Models all use the same HTTPS client. Each caller chooses when a request is allowed.
Network checks use the destination format from [Events](../../events/README.md).
The [private memory collector](../../../scripts/private-memory-qualification/README.md)
uses Isolation to run checks in a container and stop them safely.

```mermaid
flowchart LR
  services["apps/server and apps/computer<br/>back end and computers"] -.->|protect processes and check deployment| isolation["libs/isolation<br/>network and computer checks"]
  collector["private-memory-qualification<br/>memory checks"] -.->|runs supervised checks| isolation
  models["libs/models<br/>request decisions"] -.->|checks outgoing connections| isolation
  tools["libs/tools<br/>accounts and catalogue"] -.->|contacts approved sites| isolation
  ops["apps/ops<br/>workers"] -.->|manages computers and stops tools| isolation
  isolation -->|checks workloads| kube["Kubernetes<br/>computers and tool servers"]
  isolation -.->|reads the current domain list| store["Event Store"]
  isolation -.->|uses destination types| events["libs/events"]
  isolation -.->|checks key files| projections["libs/projections"]
  isolation -->|checks directory identity| files["Private key directory"]
  isolation -->|starts a supervised check| docker["Docker<br/>local container service"]
  isolation -->|looks up and checks addresses| site["DNS and remote sites<br/>network destinations"]
```

## What it is responsible for

- Read the list of permitted web domains and its position in the silo event log.
- Check that the personal key directory and its files still belong to the service.
- Check whether the private Memory result still applies to this installation.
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
   Isolation supervises the check in the container. It stops any children left
   behind before returning the result.

## How to run or test it

Run these commands from the repository root. The tests use local sockets.

```sh
nice -n 10 npm run typecheck -w libs/isolation/main
nice -n 10 npx vitest run libs/models/main/test/egress-guard.test.ts
```

Check a tool address without contacting the site.

```ts
import { remoteEndpoint } from '@opencrane/isolation';

const endpoint = remoteEndpoint('https://tools.example.com/mcp');
```

## Where to read more

- [Kubernetes clients](src/workloads/kubernetes/README.md) explain how the workers manage workloads.
- [Process protection](src/protection/README.md) explains how services answer local checks.
- [Network checks](src/network/README.md) explains where each check happens.
- [Contracts and tests](README.robot.md) covers time limits and ownership of open connections.
- [Models](../../models/README.md) explains how permissions and spending limits apply.
