# Approver socket tests

Exercise the real listener without a running gateway or a paid provider.

## What it is responsible for

Check that the private service listens on loopback and releases unfinished requests.
Keep candidate keys and caller instructions out of permission checks.

## Main files

[decision-listener.test.ts](decision-listener.test.ts) starts a request for a web pass.
It stops the listener before the destination arrives, checks that no pass was
signed and closes the listener a second time.
[Personal key checks](personal-key.test.ts) pin the reference type and reject
unrecognised fields before reading the event log. A missing member must receive
a membership refusal even when the grant read also failed.
[The saved history](personal-key-history.ts) publishes a free, read-only tool
and changes member and team grants during address lookup. Check that a restored
grant or publication requires a new request and that unrelated changes are safe.
[Exchange tests](approval-exchange.test.ts) verify the private TLS roles, a
single successful delivery to a local MCP, lost connections, altered reviews,
timeouts, challenges replayed on another replica and a replaced grant during DNS.
Two Service names resolve to the same local listener. Only the installation named
in the certificate can complete a check.

## How it connects

The test runs the [application entry point](../src/main.ts) with an in-memory
[model history](../../../libs/models/main/test/support/model-admission.ts).
It needs no provider or separate database.

## How to run or test it

Run `nice -n 10 npx vitest run apps/approver/test` from the repository root.
