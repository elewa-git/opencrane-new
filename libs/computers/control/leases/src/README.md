# Desktop writer sessions

Hold a short permission to send input while an assistant is paused.

## What it is responsible for

Save each change against the original Computer stream position. Stop input before
waiting for outstanding messages and the Computer’s final reply.

## Main files

[Command checks](commands.ts) validate the identifying fields and expiry dates.
[Lease types](lease.types.ts) describe each command and how to check permission.
[Writer leases](writer-lease.ts) handle grants, renewals and returns.
[State checks](state.ts) compare the Computer and requester with the saved lease.
[WriterSlot](session.ts) stops input when the session loses permission.

## How it connects

[Control](../../main/README.md) checks the requester and supplies the access
check. The [Computer summary](../../../../auth/main/src/computer-summary.ts)
reads the saved session and pause receipt. [Event Store](../../../../event-store/main/README.md)
saves each change and lets the writer verify its contents.

## How to run or test it

Use the [lease checks](../README.md#how-to-run-or-test-it) against the local test server.
