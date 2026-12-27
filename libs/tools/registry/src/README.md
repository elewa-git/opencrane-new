# Reading a registry reply

These checks select public addresses for an administrator to review.

## What it is responsible for

Read one bounded reply, check each listing and return the first suitable
address for each distinct location.

## Main files

[registry-search.ts](registry-search.ts) reads the response body, checks
listing details and selects addresses in the order received.

## How it connects

[Server](../../../../apps/server/src/integrations/registry-search.ts)
supplies the reply. [Isolation](../../../isolation/network/addresses/src/address-policy.ts)
checks the address without opening a network connection.
[Protocol](../../../protocol/json/README.md) preserves nested registry fields.
The [installation contract](../../../protocol/tools/installation/README.md)
sets the limits that Web expects. The
[catalogue](../../catalogue/README.md) handles later registration.

## How to run or test it

Run the [route tests](../README.md#how-to-run-or-test-it) with local registry replies.
