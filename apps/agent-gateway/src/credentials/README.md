# Personal tool credentials

A new key needs an identity check before Server saves it. A later tool
request needs a valid permit before the broker can release a saved key.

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

The [private listener](../private-http.ts) handles shutdown.
The [client and contract](../../../../libs/tools/credentials/verification/README.md)
define the private exchange with Server.
The [launcher](../../../../infra/dev-stack/private-approval.ts) selects local
checks for developer stacks or the dedicated client role in a package.
[The private launcher](../../../../infra/dev-stack/private-gateway.ts) starts
dispatch separately under the budget lease. The identity check can run
without enabling access to saved credentials.

## How to run or test it

Run the [identity and dispatch tests](../../test/credentials/README.md)
with disposable local services.
