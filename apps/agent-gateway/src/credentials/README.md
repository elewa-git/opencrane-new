# Personal tool credentials

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Agent Gateway](../../README.md) › [Private gateway connections](../README.md) › Personal tool credentials

**Connecting a personal tool account**

Submit a new key → **Confirm whose key it is** → Save the checked key

Someone adding a personal key needs to know that it belongs to the right account. Agent
Gateway checks the key with the tool's own service before Server saves it. Later tool calls
need a valid permit before the saved key can be used.

## What it is responsible for

Receive one candidate from the Server that belongs to this installation.
Reject requests that try to choose a destination or supply tool arguments.
Prepare a separate reader for approved tool calls and keep renewal private.

## Main files

[Listener](listener.ts) checks the client certificate, method and payload
before handing the request to the verifier. It returns a checked subject only.
[Identity verification](identity.ts) passes the reference to Approver and the
reviewed tool name to the verification agent. It checks permission again after
resolving the address, then attaches the key to one outgoing HTTPS request.
The [approval client](approval.ts) connects to the separate Approver in a package. It
checks the certificate for the installation’s Approver Service before sending a
reference. It compares the two reviews before looking up the MCP destination.

[Dispatch startup](personal-dispatch.ts) gives the broker one credential reader
and a profile lock from the separate pool. It prepares an OAuth renewal callback
without giving the broker the operations that save or retire a key.

## How it connects

Server sends one candidate key and receives only the checked account identity in return.

The [private listener](../private-http.ts) handles shutdown.
The [client and contract](../../../../libs/tools/credentials/verification/README.md)
define the private exchange with Server.
The [launcher](../../../../infra/dev-stack/private-approval.ts) selects local
checks for developer stacks or the dedicated client role in a package.
[The private launcher](../../../../infra/dev-stack/private-gateway.ts) starts
dispatch separately under the budget lease. The identity check can run
without enabling access to saved credentials.

### Business logic

```mermaid
flowchart TD
  decision{"Permission still valid?"} -->|Yes| yesPath["Send key for checking"]
  decision -->|No| noPath["Stop before sending"]
```

- A request is rejected if it tries to choose a destination or supply tool arguments.
- Permission is checked again after the address lookup and before the key is sent.
- Identity checks can run while access to saved keys remains disabled.
- The part that handles approved tool calls can request sign-in renewal but cannot save or
  retire a key itself.

## How to run or test it

Run the [identity and dispatch tests](../../test/credentials/README.md)
with disposable local services.
