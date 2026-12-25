# Persona review examples

Use sample replies to check which persona a member can approve.

## What it is responsible for

Catch an old generation, a changed revision, incomplete receipts and
identifiers that cannot be used to request the draft. Examples cover the first
and last accepted lengths, blanks, punctuation and non-ASCII text.

## Main files

[persona.test.ts](persona.test.ts) exercises the public checks for reading a
draft, comparing it with progress and following a change.

## How it connects

The tests use [the public messages](../src/README.md) in memory. They need
neither a running Server nor a model provider.

## How to run or test it

From the root run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/persona/test`.
