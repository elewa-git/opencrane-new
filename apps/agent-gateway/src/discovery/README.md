# Catalogue installation

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Agent Gateway](../../README.md) › [Private gateway connections](../README.md) › Catalogue installation

**Adding a tool server**

Register the tool server → **Read its tool descriptions** → Save the result or refusal

An administrator who adds a tool server needs its tools checked before anyone can approve
them for use. The catalogue agent asks for the server's descriptions, and the installation
worker saves a result or a refusal. Neither can run the tools during this check.

## What it is responsible for

Read new registrations in one silo and save a discovery result or a refusal.
An installation identity can request descriptions only. It cannot invoke a tool.

## Main files

[main.ts](main.ts) creates a private Fastify instance without a listening port.
[install-worker.ts](install-worker.ts) checks the registration before each
request, reads the inventory and resumes unfinished checks after a restart.

[Approval](approval.ts) uses the [installed access](approval.types.ts) with a
fresh request ID before each remote page. A denied, changed, late or missing
reply stops the job before the address lookup.

[The refresh worker](remote-catalogue-watch.ts) checks for changes after installation.
It reads the current registrations, renews bundled Memory locally and asks remote
servers for their tool lists. Losing the lease stops further requests.

## How it connects

Server saves the registration, then the catalogue agent asks for each page of descriptions
and Discovery checks the replies.

[Server](../../../server/src/integrations/README.md) saves a registration.
The [gateway listener](../tool-listener.ts) supplies the same event store and
network settings used for this silo. The [catalogue agent](../../../../libs/agents/catalogue/README.md)
requests a description and each page. [Discovery](../../../../libs/tools/discovery/README.md)
checks replies and contacts the registered service through Gateway. A conditional write lets only one result follow the registration.

### Business logic

```mermaid
flowchart TD
  decision{"Page approval matches?"} -->|Yes| yesPath["Request the page"]
  decision -->|No| noPath["Stop the job"]
```

- Each remote page needs a fresh approval before its address is looked up.
- A denied, changed, late or missing approval stops the job.
- Unfinished checks resume after a restart, and only one result can follow each
  registration.
- Later refreshes look for changed tools and stop making requests if the worker loses its
  right to continue.

## How to run or test it

Run the [installation test](../../test/discovery/installation.test.ts) from the root.

```sh
nice -n 10 npx vitest run apps/agent-gateway/test/discovery
```
