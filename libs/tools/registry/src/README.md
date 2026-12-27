# Reading a registry reply

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Public tool listings](../README.md) › Reading a registry reply

**Adding a tool service**

Server fetches the listings → **Pick suitable addresses** → Administrator reviews the results

A public directory can return repeated or unsuitable entries when an administrator searches
for a service. This code reads one reply of limited size, checks each listing and keeps the
first suitable address for each location.

## What it is responsible for

Read one bounded reply, check each listing and return the first suitable
address for each distinct location.

## Main files

[registry-search.ts](registry-search.ts) reads the response body, checks
listing details and selects addresses in the order received.

## How it connects

Server supplies the reply and offers the selected addresses to the administrator, while the
catalogue handles any later registration.

[Server](../../../../apps/server/src/integrations/registry-search.ts)
supplies the reply. [Isolation](../../../isolation/network/addresses/src/address-policy.ts)
checks the address without opening a network connection.
[Protocol](../../../protocol/json/README.md) preserves nested registry fields.
The [installation contract](../../../protocol/tools/installation/README.md)
sets the limits that Web expects. The
[catalogue](../../catalogue/README.md) handles later registration.

### Business logic

- Addresses stay in the order received, and each is checked without opening a network
  connection.

## How to run or test it

Run the [route tests](../README.md#how-to-run-or-test-it) with local registry replies.
