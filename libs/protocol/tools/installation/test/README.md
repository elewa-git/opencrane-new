# Installation examples

Use independent requests and replies to check search limits and older server details.

## What it is responsible for

Reject unsafe addresses and incomplete registrations. Keep the information
available for older tools visible without claiming a complete definition.

## Main files

[`registry-query.test.ts`](registry-query.test.ts) checks trimmed names,
ambiguous parameters and hidden characters before any public request.
[`tool-installation.test.ts`](tool-installation.test.ts) exercises registry
search, discovery, remote registration and hosted changes.

## How it connects

Vitest checks example messages with the [installation schemas](../src/tool-installation.ts).
The checks need no registry, network connection or running package.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/installation/test` at the root.
