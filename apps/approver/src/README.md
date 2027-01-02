# Private permission listener

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Approver](../README.md) › Private permission listener

**Letting an assistant use a private tool**

Gateway receives the request → **Check the member's permission** → Gateway confirms access and sends

An assistant may ask to use a tool with a member's private key. Before that key goes
anywhere, someone has to check that the member is still allowed to use it. This service
receives the question from the gateway and passes it to the permission checks.

## What it is responsible for

Open the HTTP listener used by Agent Gateway. Close active requests when the
budget leader stops the current process. The personal approval listener can
also start independently without a budget lease.

## Main files

[main.types.ts](main.types.ts) describes which silo credentials and services the caller supplies.
[main.ts](main.ts) binds the port and returns a private address and a close function.

[Catalogue approval](permissions/catalogue.ts) checks a single page in the private
launcher. It opens no listener and accepts no tool credentials.

[Personal key approval](personal-key.ts) checks the member and the saved catalogue.
Gateway must confirm access again just before sending the credential.
The [approval listener](approval.ts) checks both steps over the same TLS
connection. Its replies never include an address or key.
[personal-main.ts](personal-main.ts) reads the [process settings](personal/README.md),
checks the event log and OpenFGA and closes active checks on shutdown.

[Website permissions](permissions/README.md) are connected only by the
Admin API tests. They do not share a listener with other approval requests.

## How it connects

Agent Gateway calls this service and uses its answer when deciding whether to continue with
the request.

The [launcher](../../../infra/dev-stack/private-services.ts) supplies the entry
point to the existing budget leader. The [handler](../../../libs/models/decisions/handler/src/decision.ts)
checks requests using the credentials and writer supplied at startup.
[Agent Gateway](../../agent-gateway/README.md) supplies the permit issuer and
the operations to check public sign-in settings and request renewal.
It keeps the personal credential and profile lock private.
The separate gateway listener accepts the approved request.

### Business logic

```mermaid
flowchart TD
  decision{"Access still allowed?"} -->|Yes| yesPath["Gateway may continue"]
  decision -->|No| noPath["Key stays unsent"]
```

- Gateway must confirm access again just before it sends a personal key, and the replies
  never include an address or key.
- A separate check covers one page of the tool catalogue at a time and accepts no tool
  credentials.
- When the budget leader stops the process, its active requests close.
- The personal approval service can also start on its own, without the budget leader.
- Website permission checks are connected only in the Admin API tests.

## How to run or test it

Run `nice -n 10 npx vitest run apps/approver/test` from the repository root.
