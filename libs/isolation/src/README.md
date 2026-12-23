# Isolation implementation

This library checks destinations before OpenCrane opens a network connection.

## What it is responsible for

Keep network checks together. The caller decides which sites a person or assistant may use.

## Main files

- [index.ts](index.ts) lists the operations other packages may use.
- [network](network/README.md) checks site names, addresses and connections.

## How it connects

[Server](../../../apps/server/README.md) and [Models](../../models/README.md)
use the public exports from `@opencrane/isolation`.

## How to run or test it

Run the type check from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/isolation
```
