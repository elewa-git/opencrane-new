# Personal key transport

Keep the candidate private while checking its account.

## What it is responsible for

Check the private request and reply. Send one request to a fixed local address.

## Main files

- [Contract](check.ts) limits the command to identity and revision fields plus one key.
- [Types](check.types.ts) describe the verifier and the mounted certificate files.
- [Client](client.ts) checks the destination and filters the reply.
- [TLS](tls.ts) reads only the current service's credentials.
- [Approval](approval.ts) keeps the reviewed reference, fresh challenge and final
  permission on the same authenticated connection.

## How it connects

Server uses the client. Agent Gateway uses the same schemas. The two processes
load separate certificates. Gateway and Approver both validate the shorter
reference that contains only the member, silo and saved connection revision.

## How to run or test it

Run the [contract tests](../test/README.md) from the repository root.
