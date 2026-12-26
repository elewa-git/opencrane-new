# Personal key checks

A member's unsaved key has no reference in the secret store yet.

## What it is responsible for

Receive one candidate from the Server that belongs to this installation.
Reject requests that try to choose a destination or supply tool arguments.

## Main files

[Listener](listener.ts) checks the client certificate, method and payload
before handing the request to the verifier. It returns a checked subject only.

## How it connects

The [private listener](../private-http.ts) handles shutdown.
The [client and contract](../../../../libs/tools/credentials/verification/README.md)
define the private exchange with Server.

## How to run or test it

Run the [certificate tests](../../test/credentials/README.md) on loopback.
