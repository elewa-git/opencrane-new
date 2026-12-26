# Tool route and observation examples

Check valid and invalid destinations without contacting a tool.

## What it is responsible for

Pin the fields a caller may supply and reject addresses that mix a host with a URL.

## Main files

[Route tests](route.test.ts) cover service names, connection identifiers and Memory settings.
They reject an unrelated server, a remote locator and a route with no generation.

[Observation tests](observation.test.ts) check which transport can supply each kind of evidence.

## How it connects

The examples call the [route validator](../src/route.ts) with plain objects.
The [Server tests](../../../../apps/server/test/models/models-memory.test.ts) exercise the environment.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it).
