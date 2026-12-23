# Computer operations for applications

Server and Ops import computer and desktop operations from `@opencrane/computers`.

## What it is responsible for

Keep the public names in one place while the two packages own the work.

## Main files

[index.ts](index.ts) names the functions, types and class available to callers.

## How it connects

[Lifecycle](../../lifecycle/README.md) handles wake-ups, worker jobs and computer suspension on departure.
[Viewing](../../viewing/README.md) checks desktop traffic and captures pictures.
Server and Ops use the same bindings as a direct caller of either package.

## How to run or test it

Run the [caller tests](../README.md#how-to-run-or-test-it) to check both packages
through this entry point.
