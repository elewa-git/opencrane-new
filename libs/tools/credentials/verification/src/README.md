# Personal key transport

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal key verification](../README.md) › Personal key transport

**Connecting a personal tool account**

Server receives a new key → **Send it privately for checking** → Return the account identifier

A member's new key must stay private while its account is being checked. This code sends the
key in one request to a fixed local address and checks the reply before passing it on.

## What it is responsible for

Check the private request and reply. Send one request to a fixed local address.

## Main files

- [Contract](check.ts) limits the command to identity and revision fields plus one key.
- [Types](check.types.ts) describe the verifier and the mounted certificate files.
- [Client](client.ts) checks the destination and filters the reply.
- [TLS](tls.ts) reads only the current service's credentials.

## How it connects

The Server uses the client, Agent Gateway shares the same message rules, and each process
loads its own certificates.

Server uses the client. Agent Gateway uses the same schemas. The two processes
load separate certificates. Gateway and Approver both validate the shorter
reference that contains only the member, silo and saved connection revision.

### Business logic

- A request holds only identity and revision fields plus one key.
- Gateway and Approver both check a shorter reference containing the member, silo and saved
  connection revision.

## How to run or test it

Run the [contract tests](../test/README.md) from the repository root.
