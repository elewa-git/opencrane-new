# Installation examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Tool installation](../README.md) › Installation examples

**Adding a tool server to an organisation**

Supply an example message → **Check its limits and details** → Confirm it is accepted or rejected

Installing a tool server depends on safe searches and complete registration details. These
examples try hidden characters, ambiguous searches, unsafe addresses and incomplete
registrations. They also check that older tools remain visible without claiming a complete
definition.

## What it is responsible for

Reject unsafe addresses and incomplete registrations. Keep the information
available for older tools visible without claiming a complete definition.

## Main files

[`registry-query.test.ts`](registry-query.test.ts) checks trimmed names,
ambiguous parameters and hidden characters before any public request.
[`tool-installation.test.ts`](tool-installation.test.ts) exercises registry
search, discovery, remote registration and hosted changes.

## How it connects

The tests run example messages through the installation checks without a registry or
network, and a failure could mean that an unsafe search leaves the organisation or an admin
sees incorrect installation details.

Vitest checks example messages with the [installation schemas](../src/tool-installation.ts).
The checks need no registry, network connection or running package.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/installation/test` at the root.
