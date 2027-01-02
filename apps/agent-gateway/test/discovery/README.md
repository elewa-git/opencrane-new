# Installation tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Agent Gateway](../../README.md) › [Private gateway tests](../README.md) › Installation tests

**Checking new tool servers**

Register a test server → **Run checks without the public web server** → Confirm the saved result

A new tool server should still be checked when the public web server is offline. These tests
register a sample server and interrupt its checks with refusals, delays and policy changes.
A failure could mean that discovery contacts a server without approval or closes before
saving a refusal.

## What it is responsible for

Prove that the gateway uses its own network settings and finishes recording
a refusal before releasing the event store.

## Main files

[Approval tests](approval.test.ts) check the echoed reference, cancellation,
the two-second deadline and a fresh ID for each page.

[installation.test.ts](installation.test.ts) records a remote registration,
supplies a private DNS answer and stops the listener during discovery.
A refused page never starts the lookup.

[Catalogue monitoring](remote-catalogue-watch.test.ts) covers stale reviews, lease loss,
a delayed database read and local renewal of the built-in Memory policy.
The tests check every page sent to the saved host, change the policy
between pages, cancel a listing and
refuse a remote service that borrows the Memory name.

## How it connects

Maintainers run the real installation worker against local services, with a supplied address
that keeps the traffic on the same machine.

The test uses a local NATS server and the [real installation worker](../../src/discovery/README.md).
The supplied resolver returns loopback so the test needs no external service.

## How to run or test it

Run from the root with the repository's NATS test binary available.
Set `PG_TEST_URL` to a disposable PostgreSQL database for catalogue monitoring.

```sh
nice -n 10 npx vitest run apps/agent-gateway/test/discovery
```
