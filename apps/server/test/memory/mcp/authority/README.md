# Permission checks for Memory tools

Verify the requester, assistant and selected collection before returning a fact.

## What it is responsible for

Require the saved grant and its OpenFGA permission. OpenFGA records the current
access relationships. Keep slow lookups outside the signed deadline and check
that a later withdrawal still stops the request.

## Main files

- [Scopes](scopes.test.ts) separate a member’s facts, a group’s facts and
  private assistant notes.
- [Admission](admission.test.ts) refuses forged, stale and conflicting identities
  at the gateway or the private backend.
- [Preparation](preparation.test.ts) checks that earlier reads belong to this
  request and that a second use or a changed grant is refused.

## How it connects

The [shared request helpers](../../../support/memory/mcp/requests/README.md)
prepare the selected turn. The [timing helpers](../../../support/memory/timing/README.md)
delay one named lookup without changing how the service authorises a call.

## How to run or test it

Start the [Server test services](../../../README.md) and run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/authority/
```
