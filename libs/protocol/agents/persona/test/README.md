# Persona review examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Persona review messages](../README.md) › Persona review examples

**Setting up a personal assistant**

Prepare a sample reply → **Compare the draft with progress** → Confirm which persona can be approved

A member should only be able to approve a persona that matches their latest survey. These
tests use sample replies to try old generations, changed revisions, incomplete receipts and
unusable identifiers. A failure could mean that the website would accept an outdated draft,
trust an unfinished receipt or reject valid text.

## What it is responsible for

Catch an old generation, a changed revision, incomplete receipts and
identifiers that cannot be used to request the draft. Examples cover the first
and last accepted lengths, blanks, punctuation and non-ASCII text.

## Main files

[persona.test.ts](persona.test.ts) exercises the public checks for reading a
draft, comparing it with progress and following a change.

## How it connects

Developers run these examples in memory after changing the persona checks, without a running
server or a model provider.

The tests use [the public messages](../src/README.md) in memory. They need
neither a running Server nor a model provider.

## How to run or test it

From the root run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/persona/test`.
