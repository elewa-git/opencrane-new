# Agent operations

Keep the welcome questions and the decisions about a saved answer together.

## What it is responsible for

Provide the public operations used by the welcome routes and background workers.

## Main files

- [Shared assistants](shared/README.md) checks group ownership and grants.
- [index.ts](index.ts) lists public imports.
- [Personal agents](personal/README.md) covers the welcome for a new member.

## How it connects

Server and Ops import `@opencrane/agents`. Both keep their own startup code.

## How to run or test it

From the repository root, run `nice -n 10 npm run typecheck -w libs/agents`.
