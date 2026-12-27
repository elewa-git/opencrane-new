# Tool route and observation examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool dispatch](../README.md) › Tool route and observation examples

**Using an approved tool**

Enter a tool destination → **Test the destination rules** → Use the checked destination

Destination settings can contain mistakes, such as a full web address where only a host and
port belong. These tests try valid and invalid settings without contacting a tool. A failure
would mean that a request could be prepared for an unrelated service, or that evidence of
sending could be accepted from the wrong source.

## What it is responsible for

Pin the fields a caller may supply and reject addresses that mix a host with a URL.

## Main files

[Route tests](route.test.ts) cover service names, connection identifiers and Memory settings.
They reject an unrelated server, a remote locator and a route with no generation.

[Observation tests](observation.test.ts) check which transport can supply each kind of evidence.

## How it connects

Developers run these plain examples when changing the destination or evidence checks, while
separate server tests cover settings read from the environment.

The examples call the [route validator](../src/route.ts) with plain objects.
The [Server tests](../../../../apps/server/test/models/models-memory.test.ts) exercise the environment.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it).
